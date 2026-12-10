const DEVICE_ID_STORAGE_KEY = 'fashion_ai_device_id';

function randomHex(bytes = 12): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  let out = '';
  for (let i = 0; i < bytes * 2; i++) {
    out += Math.floor(Math.random() * 16).toString(16).toUpperCase();
  }
  return out;
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'SERVER-ENV';
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^PC-[A-Z0-9-]{8,64}$/.test(existing.trim())) {
      return existing.trim();
    }
    const created = `PC-${randomHex(10)}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return `PC-${randomHex(10)}`;
  }
}

function getBrowserFamily(ua: string): string {
  const lower = ua.toLowerCase();
  if (lower.includes('edg/')) return 'Edge';
  if (lower.includes('opr/') || lower.includes('opera')) return 'Opera';
  if (lower.includes('chrome/') && !lower.includes('edg/')) return 'Chrome';
  if (lower.includes('firefox/')) return 'Firefox';
  if (lower.includes('safari/') && !lower.includes('chrome/')) return 'Safari';
  return 'Browser';
}

function getOsFamily(ua: string, platform: string): string {
  const combined = `${platform} ${ua}`.toLowerCase();
  if (combined.includes('win')) return 'Windows';
  if (combined.includes('mac')) return 'macOS';
  if (combined.includes('android')) return 'Android';
  if (combined.includes('iphone') || combined.includes('ipad') || combined.includes('ios')) return 'iOS';
  if (combined.includes('linux')) return 'Linux';
  return platform || 'Desktop';
}

function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').toUpperCase();
}

export function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Unknown Computer';
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  return `${getOsFamily(ua, platform)} · ${getBrowserFamily(ua)}`;
}

export function getDeviceFingerprint(): string {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'FP-SERVER';
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const os = getOsFamily(ua, platform);
  const browser = getBrowserFamily(ua);
  const cores = String((navigator as any).hardwareConcurrency || '');
  const mem = String((navigator as any).deviceMemory || '');
  const tz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      return '';
    }
  })();
  const screenSig =
    typeof screen !== 'undefined'
      ? `${screen.width}x${screen.height}x${screen.colorDepth}`
      : '0x0x0';
  const lang = navigator.language || 'en';

  const raw = [os, browser, platform, cores, mem, tz, screenSig, lang].join('|');
  return `FP-${fnv1aHash(raw)}-${fnv1aHash(raw.split('').reverse().join(''))}`;
}

export function getDeviceAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'x-device-id': getOrCreateDeviceId(),
    'x-device-fingerprint': getDeviceFingerprint(),
    'x-device-label': getDeviceLabel(),
  };

  if (typeof window !== 'undefined') {
    try {
      const storedLic = localStorage.getItem('fashion_ai_license');
      if (storedLic) {
        const parsed = JSON.parse(storedLic);
        if (parsed?.key) {
          headers['x-license-key'] = String(parsed.key).trim().toUpperCase();
        }
      }
    } catch {}

    try {
      const storedUser = localStorage.getItem('fashion_ai_local_user');
      if (storedUser) {
        const parsedUser = JSON.parse(storedUser);
        if (parsedUser?.email) {
          headers['x-user-email'] = String(parsedUser.email).trim();
        }
      }
      if (!headers['x-user-email']) {
        const activeEmail = localStorage.getItem('fashion_ai_active_email');
        if (activeEmail && activeEmail.trim()) {
          headers['x-user-email'] = activeEmail.trim();
        }
      }
    } catch {}
  }

  return headers;
}
