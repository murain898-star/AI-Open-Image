import {
  getOrCreateDeviceId,
  getDeviceFingerprint,
  getDeviceLabel,
} from './deviceIdentity';

// Built-in verified Master License Keys & License Validation Engine
export interface LicenseInfo {
  key: string;
  type: 'lifetime' | 'annual' | 'monthly' | 'trial';
  title: string;
  expiresAt: string; // ISO date or 'never'
  issuedTo?: string;
  features: string[];
  boundIpMasked?: string;
  boundDeviceLabel?: string;
  boundAt?: string;
}

export interface LicensePlan {
  id: string;
  name: string;
  tagline: string;
  price: string;
  period: string;
  popular?: boolean;
  licenseType: 'monthly' | 'annual' | 'lifetime';
  sampleKey: string;
  features: string[];
}

export const LICENSE_PLANS: LicensePlan[] = [
  {
    id: 'monthly',
    name: 'Monthly License',
    tagline: 'Ideal for freelance designers and boutique creators',
    price: '₹999',
    period: '/ month',
    licenseType: 'monthly',
    sampleKey: 'OPENIMAGE-MONTHLY-PASS',
    features: [
      'Full Access to AI Open Image Studio',
      'Unlimited Studio Generations with your API key',
      'Saree, Salwar & Western Outfit Swapping',
      'Pose, Lighting & Background Controls',
      'Single-Computer & IP Locked Security'
    ]
  },
  {
    id: 'annual',
    name: 'Annual Pro License',
    tagline: 'Best value for active studios, agencies & fashion brands',
    price: '₹6,999',
    period: '/ year',
    popular: true,
    licenseType: 'annual',
    sampleKey: 'OPENIMAGE-ANNUAL-ULTRA',
    features: [
      'Everything in Monthly License',
      'Full Commercial & Reseller Usage Rights',
      'Multi-Model Poster & Catalogue Studio (Up to 32 pages)',
      'Ultra HD 4K / 8K Super-Resolution Upscaling',
      'Video Animation & Fashion Reel Generation',
      'Single-Computer & IP Locked Security'
    ]
  },
  {
    id: 'lifetime',
    name: 'Lifetime Enterprise',
    tagline: 'One-time license payment. Unlimited lifetime studio access',
    price: '₹14,999',
    period: 'one-time',
    licenseType: 'lifetime',
    sampleKey: 'OPENIMAGE-PRO-2026-LIFE',
    features: [
      'Lifetime Permanent Studio Access (Never expires)',
      'All Future Studio Upgrades & New AI Models',
      'Batch Catalogue High-Speed Processing',
      'Direct Support from Lead Architect',
      'Dedicated Single-Computer & IP Lock'
    ]
  }
];

export const KNOWN_LICENSES: Record<string, { type: 'lifetime' | 'annual' | 'monthly' | 'trial'; title: string; expiresAt: string; features: string[] }> = {
  'OPENIMAGE-PRO-2026-LIFE': {
    type: 'lifetime',
    title: 'Lifetime Enterprise Studio License',
    expiresAt: 'never',
    features: ['Unlimited Ultra HD AI Studio Access', 'All Future Model Upgrades', '4K/8K Upscaling', 'Poster & Catalogue Studio', 'Single-Computer Locked License']
  },
  'OPENIMAGE-VIP-MURA-2026': {
    type: 'lifetime',
    title: 'Admin Master Lifetime License',
    expiresAt: 'never',
    features: ['All Studio Tools Unlocked', 'VIP Priority Speed', 'Unlimited Commercial Use', 'Permanent Master Access']
  },
  'OPENIMAGE-ANNUAL-ULTRA': {
    type: 'annual',
    title: 'Annual Professional License (1 Year)',
    expiresAt: '2027-12-31T23:59:59Z',
    features: ['Full Studio Suite Access', 'Commercial Rights', 'Batch Catalogue Generation', 'Single-Computer Locked License']
  },
  'OPENIMAGE-MONTHLY-PASS': {
    type: 'monthly',
    title: 'Monthly Creator License',
    expiresAt: '2026-12-31T23:59:59Z',
    features: ['Full Studio Access', 'AI Outfit Swap', 'Single-Computer Locked License']
  },
  'TRIAL-7DAYS-OPENIMAGE': {
    type: 'trial',
    title: '7-Day Full Access Trial Pass',
    expiresAt: '2026-12-31T23:59:59Z',
    features: ['Standard Studio Access', 'Try All Studio Features', 'Single-Computer Locked License']
  }
};

/**
 * Validates a license key string format locally.
 */
export function validateLicenseKey(rawKey: string): { valid: boolean; info?: LicenseInfo; error?: string } {
  if (!rawKey || typeof rawKey !== 'string') {
    return { valid: false, error: 'Please enter a valid License Key.' };
  }

  const clean = rawKey.trim().toUpperCase();

  if (KNOWN_LICENSES[clean]) {
    const meta = KNOWN_LICENSES[clean];
    return {
      valid: true,
      info: {
        key: clean,
        type: meta.type,
        title: meta.title,
        expiresAt: meta.expiresAt,
        features: meta.features
      }
    };
  }

  const pattern = /^OI-(PRO|ANNUAL|LIFETIME|STUDIO)-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
  if (pattern.test(clean)) {
    const parts = clean.split('-');
    const tier = parts[1];
    return {
      valid: true,
      info: {
        key: clean,
        type: tier === 'LIFETIME' ? 'lifetime' : tier === 'ANNUAL' ? 'annual' : 'monthly',
        title: `Verified ${tier} AI Studio License`,
        expiresAt: tier === 'LIFETIME' ? 'never' : '2027-12-31T23:59:59Z',
        features: ['Full Image Studio', 'Multi-Outfit Swap', 'Single-Computer & IP Locked Security']
      }
    };
  }

  return { 
    valid: false, 
    error: 'Invalid License Key. Please verify your key or purchase a valid license.' 
  };
}

export async function activateLicenseOnServer(params: {
  licenseKey: string;
  userEmail?: string;
  userId?: string;
}): Promise<{
  valid: boolean;
  info?: LicenseInfo;
  lockedToOtherDevice?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/license?action=activate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        licenseKey: params.licenseKey.trim().toUpperCase(),
        deviceId: getOrCreateDeviceId(),
        deviceFingerprint: getDeviceFingerprint(),
        deviceLabel: getDeviceLabel(),
        userEmail: params.userEmail || '',
        userId: params.userId || '',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.valid || !data?.license) {
      return {
        valid: false,
        lockedToOtherDevice: Boolean(data?.lockedToOtherDevice),
        error: data?.error || 'License could not be activated on this computer.',
      };
    }
    return { valid: true, info: data.license as LicenseInfo };
  } catch (err: any) {
    return {
      valid: false,
      error: err?.message || 'Network error while verifying computer license lock.',
    };
  }
}

export async function verifyLicenseSessionOnServer(params: {
  licenseKey: string;
  userEmail?: string;
  userId?: string;
}): Promise<{
  valid: boolean;
  info?: LicenseInfo;
  lockedToOtherDevice?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/license?action=verify-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        licenseKey: params.licenseKey.trim().toUpperCase(),
        deviceId: getOrCreateDeviceId(),
        deviceFingerprint: getDeviceFingerprint(),
        deviceLabel: getDeviceLabel(),
        userEmail: params.userEmail || '',
        userId: params.userId || '',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.valid || !data?.license) {
      return {
        valid: false,
        lockedToOtherDevice: Boolean(data?.lockedToOtherDevice),
        error: data?.error || 'License is locked to another computer.',
      };
    }
    return { valid: true, info: data.license as LicenseInfo };
  } catch {
    return { valid: true };
  }
}

export async function fetchClientDeviceIpInfo(): Promise<{
  clientIp: string;
  maskedIp: string;
  deviceLabel: string;
} | null> {
  try {
    const res = await fetch('/api/license?action=device-info');
    if (!res.ok) return null;
    const data = await res.json();
    return {
      clientIp: data.clientIp || 'unknown',
      maskedIp: data.maskedIp || data.clientIp || 'unknown',
      deviceLabel: getDeviceLabel(),
    };
  } catch {
    return null;
  }
}

