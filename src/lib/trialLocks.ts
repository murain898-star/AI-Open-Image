import { doc, getDoc, writeBatch } from 'firebase/firestore';
import { auth, db, isFirebaseServiceError } from './firebase';
import {
  getDeviceFingerprint,
  getMachineFingerprint,
  getOrCreateDeviceId,
} from './deviceIdentity';

export type TrialLockType = 'email' | 'ip' | 'hw' | 'dev' | 'uid';

export interface TrialLockDoc {
  lockType: TrialLockType;
  claimedByUid: string;
  claimedAt: string;
  expiresAt: string;
}

const TRIAL_LOCK_SALT = 'ai-openimage-trial-v1:';

export function normalizeEmailForTrialLock(email: string): string {
  const cleaned = String(email || '').trim().toLowerCase();
  if (!cleaned || !cleaned.includes('@')) return '';
  const atIndex = cleaned.lastIndexOf('@');
  let local = cleaned.slice(0, atIndex);
  let domain = cleaned.slice(atIndex + 1);
  if (!local || !domain) return '';

  if (domain === 'googlemail.com') {
    domain = 'gmail.com';
  }
  const plusIndex = local.indexOf('+');
  if (plusIndex !== -1) {
    local = local.slice(0, plusIndex);
  }
  if (domain === 'gmail.com') {
    local = local.replace(/\./g, '');
  }
  if (!local) return '';
  return `${local}@${domain}`;
}

async function sha256Hex(value: string): Promise<string> {
  const normalized = `${TRIAL_LOCK_SALT}${value}`;
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const data = new TextEncoder().encode(normalized);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic 64-hex hash if Web Crypto is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalized.length; i++) {
    const c = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  const chunk = (n: number) => n.toString(16).padStart(8, '0');
  const rev = normalized.split('').reverse().join('');
  let h3 = 0xc2b2ae35;
  let h4 = 0x27d4eb2f;
  for (let i = 0; i < rev.length; i++) {
    const c = rev.charCodeAt(i);
    h3 = Math.imul(h3 ^ c, 0x165667b1) >>> 0;
    h4 = Math.imul(h4 ^ (c + i * 3), 0x2c1b3c6d) >>> 0;
  }
  return `${chunk(h1)}${chunk(h2)}${chunk(h3)}${chunk(h4)}${chunk(h1 ^ h3)}${chunk(h2 ^ h4)}${chunk(h1 ^ h4)}${chunk(h2 ^ h3)}`;
}

async function fetchPublicIpForLock(providedIp?: string): Promise<string> {
  const clean = String(providedIp || '').trim();
  if (clean && clean !== 'unknown') return clean;
  try {
    const res = await fetch('/api/license?action=device-info');
    if (!res.ok) return '';
    const data = await res.json();
    const ip = String(data?.clientIp || '').trim();
    return ip && ip !== 'unknown' ? ip : '';
  } catch {
    return '';
  }
}

export interface ComputedTrialLockRef {
  lockId: string;
  lockType: TrialLockType;
}

export async function buildTrialLockRefs(params: {
  userEmail?: string;
  userId?: string;
  clientIp?: string;
}): Promise<ComputedTrialLockRef[]> {
  const refs: ComputedTrialLockRef[] = [];
  const seen = new Set<string>();

  const pushRef = async (lockType: TrialLockType, rawValue: string) => {
    const clean = rawValue.trim();
    if (!clean) return;
    const hash = await sha256Hex(`${lockType}:${clean}`);
    const lockId = `${lockType}_${hash}`;
    if (!seen.has(lockId)) {
      seen.add(lockId);
      refs.push({ lockId, lockType });
    }
  };

  const canonicalEmail = normalizeEmailForTrialLock(params.userEmail || auth?.currentUser?.email || '');
  if (canonicalEmail) await pushRef('email', canonicalEmail);

  const uid = String(params.userId || auth?.currentUser?.uid || '').trim();
  if (uid && uid !== 'guest' && uid !== 'local_demo_user') {
    await pushRef('uid', uid);
  }

  const deviceId = getOrCreateDeviceId();
  if (deviceId && deviceId !== 'SERVER-ENV') await pushRef('dev', deviceId);

  const machineFp = getMachineFingerprint();
  if (machineFp && machineFp !== 'HW-SERVER') await pushRef('hw', machineFp);

  const ip = await fetchPublicIpForLock(params.clientIp);
  if (ip) await pushRef('ip', ip);

  // If device fingerprint exists and differs from machineFingerprint, keep deviceId + hw + ip + email + uid.
  void getDeviceFingerprint;

  return refs;
}

export interface CloudTrialLockCheckResult {
  blocked: boolean;
  matchedTypes: TrialLockType[];
  knownExpiresAt?: string;
  reason?: string;
}

const LOCK_TYPE_LABELS: Record<TrialLockType, string> = {
  email: 'email ID',
  ip: 'server / IP address',
  hw: 'computer',
  dev: 'computer',
  uid: 'account',
};

export function formatTrialBlockedReason(types: TrialLockType[]): string {
  const uniqueLabels = Array.from(new Set(types.map((t) => LOCK_TYPE_LABELS[t])));
  const target = uniqueLabels.length > 0 ? uniqueLabels.join(', ') : 'computer / server / email ID';
  return `Is ${target} par 5-Day Free Trial pehle hi use kiya ja chuka hai. Ek server, computer ya email ID se sirf 1 baar hi free trial mil sakta hai — continue karne ke liye license plan kharidein.`;
}

export async function checkCloudTrialLocks(params: {
  userEmail?: string;
  userId?: string;
  clientIp?: string;
}): Promise<CloudTrialLockCheckResult> {
  if (
    typeof window === 'undefined' ||
    !db ||
    !auth?.currentUser ||
    (window as any).__firebase_suspended
  ) {
    return { blocked: false, matchedTypes: [] };
  }

  try {
    const refs = await buildTrialLockRefs({
      userEmail: params.userEmail || auth.currentUser.email || '',
      userId: params.userId || auth.currentUser.uid,
      clientIp: params.clientIp,
    });
    if (refs.length === 0) return { blocked: false, matchedTypes: [] };

    const snaps = await Promise.all(
      refs.map(async (r) => {
        try {
          const snap = await getDoc(doc(db, 'trial_locks', r.lockId));
          return { ref: r, snap };
        } catch (err) {
          if (isFirebaseServiceError(err)) {
            try { (window as any).__firebase_suspended = true; } catch {}
          }
          return { ref: r, snap: null };
        }
      })
    );

    const matchedTypes: TrialLockType[] = [];
    let earliestExpMs: number | null = null;
    let earliestExpIso: string | undefined;

    for (const item of snaps) {
      if (item.snap && item.snap.exists()) {
        matchedTypes.push(item.ref.lockType);
        const data = item.snap.data() as Partial<TrialLockDoc>;
        if (data?.expiresAt && data.expiresAt !== 'never') {
          const ms = Date.parse(data.expiresAt);
          if (!Number.isNaN(ms) && (earliestExpMs === null || ms < earliestExpMs)) {
            earliestExpMs = ms;
            earliestExpIso = new Date(ms).toISOString();
          }
        }
      }
    }

    if (matchedTypes.length > 0) {
      return {
        blocked: true,
        matchedTypes,
        knownExpiresAt: earliestExpIso,
        reason: formatTrialBlockedReason(matchedTypes),
      };
    }

    return { blocked: false, matchedTypes: [] };
  } catch (err) {
    console.warn('[TrialLocks] Cloud check notice:', err);
    return { blocked: false, matchedTypes: [] };
  }
}

export async function recordCloudTrialLocks(params: {
  userEmail?: string;
  userId?: string;
  clientIp?: string;
  expiresAt: string;
}): Promise<{ ok: boolean; conflict?: boolean; error?: string }> {
  if (
    typeof window === 'undefined' ||
    !db ||
    !auth?.currentUser ||
    (window as any).__firebase_suspended
  ) {
    return { ok: true };
  }

  const uid = auth.currentUser.uid;
  const claimedAt = new Date().toISOString();
  const expiresAt = params.expiresAt && params.expiresAt !== 'never'
    ? params.expiresAt
    : new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();

  try {
    const refs = await buildTrialLockRefs({
      userEmail: params.userEmail || auth.currentUser.email || '',
      userId: uid,
      clientIp: params.clientIp,
    });
    if (refs.length === 0) return { ok: true };

    const batch = writeBatch(db);
    for (const r of refs) {
      const lockDoc: TrialLockDoc = {
        lockType: r.lockType,
        claimedByUid: uid,
        claimedAt,
        expiresAt,
      };
      batch.set(doc(db, 'trial_locks', r.lockId), lockDoc);
    }

    await batch.commit();
    return { ok: true };
  } catch (err: any) {
    if (isFirebaseServiceError(err)) {
      try { (window as any).__firebase_suspended = true; } catch {}
      return { ok: true };
    }
    const code = String(err?.code || '').toLowerCase();
    const msg = String(err?.message || '').toLowerCase();
    if (code.includes('permission-denied') || msg.includes('permission')) {
      return {
        ok: false,
        conflict: true,
        error:
          'Is computer, server/IP ya email ID par 5-Day Free Trial pehle hi use kiya ja chuka hai. Dubara free trial allowed nahi hai.',
      };
    }
    console.warn('[TrialLocks] Cloud lock write notice:', err);
    return { ok: true };
  }
}
