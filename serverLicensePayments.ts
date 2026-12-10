import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import Razorpay from "razorpay";
import type { Express, Request, Response } from "express";

export type LicenseTierId = "monthly" | "annual" | "lifetime";

interface ServerLicensePlan {
  id: LicenseTierId;
  name: string;
  licenseType: LicenseTierId;
  amountPaise: number;
  priceDisplay: string;
  currency: "INR";
  durationDays: number | null;
  keyPrefix: "PRO" | "ANNUAL" | "LIFETIME";
  title: string;
  features: string[];
}

export interface IssuedLicenseInfo {
  key: string;
  type: LicenseTierId | "trial";
  title: string;
  expiresAt: string;
  issuedTo?: string;
  features: string[];
  boundIpMasked?: string;
  boundDeviceLabel?: string;
  boundAt?: string;
}

interface LicenseOrderRecord {
  orderId: string;
  planId: LicenseTierId;
  amountPaise: number;
  currency: string;
  receipt: string;
  userId: string;
  customerEmail: string;
  customerName: string;
  status: "created" | "paid";
  createdAt: string;
  paidAt?: string;
  paymentId?: string;
  issuedLicense?: IssuedLicenseInfo;
}

export interface LicenseBindingRecord {
  licenseKey: string;
  licenseType: LicenseTierId | "trial";
  title: string;
  expiresAt: string;
  features: string[];
  boundIp: string;
  boundDeviceId: string;
  boundFingerprint: string;
  boundLabel: string;
  userId: string;
  customerEmail: string;
  boundAt: string;
  lastVerifiedAt: string;
  source: "razorpay" | "manual" | "trial";
  cancelledAt?: string;
}

interface TrialClaimRecord {
  trialKey: string;
  deviceId: string;
  deviceFingerprint: string;
  ip: string;
  userId: string;
  customerEmail: string;
  claimedAt: string;
  expiresAt: string;
  cancelledAt?: string;
}

interface LicenseStore {
  orders: LicenseOrderRecord[];
  bindings: Record<string, LicenseBindingRecord>;
  trialClaims: TrialClaimRecord[];
  cancelledKeys: Record<string, string>;
}

export const SERVER_LICENSE_PLANS: Record<LicenseTierId, ServerLicensePlan> = {
  monthly: {
    id: "monthly",
    name: "Monthly License",
    licenseType: "monthly",
    amountPaise: 99900,
    priceDisplay: "₹999",
    currency: "INR",
    durationDays: 30,
    keyPrefix: "PRO",
    title: "Monthly Creator License",
    features: [
      "Full Access to AI Open Image Studio",
      "Unlimited Studio Generations with your API key",
      "Saree, Salwar & Western Outfit Swapping",
      "Pose, Lighting & Background Controls",
      "Single-Computer & IP Locked Security",
    ],
  },
  annual: {
    id: "annual",
    name: "Annual Pro License",
    licenseType: "annual",
    amountPaise: 699900,
    priceDisplay: "₹6,999",
    currency: "INR",
    durationDays: 365,
    keyPrefix: "ANNUAL",
    title: "Annual Professional License (1 Year)",
    features: [
      "Everything in Monthly License",
      "Full Commercial & Reseller Usage Rights",
      "Multi-Model Poster & Catalogue Studio (Up to 32 pages)",
      "Ultra HD 4K / 8K Super-Resolution Upscaling",
      "Video Animation & Fashion Reel Generation",
      "Single-Computer & IP Locked Security",
    ],
  },
  lifetime: {
    id: "lifetime",
    name: "Lifetime Enterprise",
    licenseType: "lifetime",
    amountPaise: 1499900,
    priceDisplay: "₹14,999",
    currency: "INR",
    durationDays: null,
    keyPrefix: "LIFETIME",
    title: "Lifetime Enterprise Studio License",
    features: [
      "Lifetime Permanent Studio Access (Never expires)",
      "All Future Studio Upgrades & New AI Models",
      "Batch Catalogue High-Speed Processing",
      "Direct Support from Lead Architect",
      "Dedicated Single-Computer & IP Lock",
    ],
  },
};

const SERVER_KNOWN_LICENSES: Record<
  string,
  { type: LicenseTierId | "trial"; title: string; expiresAt: string; features: string[] }
> = {
  "OPENIMAGE-PRO-2026-LIFE": {
    type: "lifetime",
    title: "Lifetime Enterprise Studio License",
    expiresAt: "never",
    features: [
      "Unlimited Ultra HD AI Studio Access",
      "All Future Model Upgrades",
      "4K/8K Upscaling",
      "Poster & Catalogue Studio",
      "Single-Computer Locked License",
    ],
  },
  "OPENIMAGE-VIP-MURA-2026": {
    type: "lifetime",
    title: "Admin Master Lifetime License",
    expiresAt: "never",
    features: [
      "All Studio Tools Unlocked",
      "VIP Priority Speed",
      "Unlimited Commercial Use",
      "Permanent Master Access",
    ],
  },
  "OPENIMAGE-ANNUAL-ULTRA": {
    type: "annual",
    title: "Annual Professional License (1 Year)",
    expiresAt: "2027-12-31T23:59:59Z",
    features: [
      "Full Studio Suite Access",
      "Commercial Rights",
      "Batch Catalogue Generation",
      "Single-Computer Locked License",
    ],
  },
  "OPENIMAGE-MONTHLY-PASS": {
    type: "monthly",
    title: "Monthly Creator License",
    expiresAt: "2026-12-31T23:59:59Z",
    features: ["Full Studio Access", "AI Outfit Swap", "Single-Computer Locked License"],
  },
  "TRIAL-5DAYS-OPENIMAGE": {
    type: "trial",
    title: "5-Day Free Studio Trial",
    expiresAt: "dynamic-5d",
    features: ["5-Day Full AI Studio Access", "All Image, Poster & Video Tools", "Auto-Locks After 5 Days", "Single-Computer Locked License"],
  },
  "TRIAL-7DAYS-OPENIMAGE": {
    type: "trial",
    title: "5-Day Free Studio Trial",
    expiresAt: "dynamic-5d",
    features: ["5-Day Full AI Studio Access", "All Image, Poster & Video Tools", "Auto-Locks After 5 Days", "Single-Computer Locked License"],
  },
};

const FREE_TRIAL_DAYS = 5;

function isServerlessRuntime(): boolean {
  return Boolean(
    process.env.VERCEL ||
      process.env.VERCEL_ENV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME
  );
}

function getStoreLocations(): { dataDir: string; storePath: string } {
  const dataDir = isServerlessRuntime()
    ? path.resolve(os.tmpdir(), "ai-openimage-data")
    : path.resolve(process.cwd(), "data");
  const storePath = path.resolve(dataDir, "license_orders.json");
  if (!storePath.startsWith(dataDir + path.sep)) {
    throw new Error("Invalid license store path.");
  }
  return { dataDir, storePath };
}

let inMemoryFallbackStore: LicenseStore = { orders: [], bindings: {}, trialClaims: [], cancelledKeys: {} };

function loadLicenseStore(): LicenseStore {
  try {
    const { dataDir, storePath } = getStoreLocations();
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    if (fs.existsSync(storePath)) {
      const raw = fs.readFileSync(storePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<LicenseStore>;
      const loaded: LicenseStore = {
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
        bindings:
          parsed.bindings && typeof parsed.bindings === "object" && !Array.isArray(parsed.bindings)
            ? parsed.bindings
            : {},
        trialClaims: Array.isArray(parsed.trialClaims) ? parsed.trialClaims : [],
        cancelledKeys:
          parsed.cancelledKeys && typeof parsed.cancelledKeys === "object" && !Array.isArray(parsed.cancelledKeys)
            ? parsed.cancelledKeys
            : {},
      };
      inMemoryFallbackStore = loaded;
      return loaded;
    }
    const initial: LicenseStore = { orders: [], bindings: {}, trialClaims: [], cancelledKeys: {} };
    saveLicenseStore(initial);
    return initial;
  } catch (err) {
    console.warn("[LicensePayments] Store read fallback active:", err);
    return inMemoryFallbackStore;
  }
}

function saveLicenseStore(store: LicenseStore): void {
  inMemoryFallbackStore = store;
  try {
    const { dataDir, storePath } = getStoreLocations();
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(storePath, JSON.stringify(store, null, 2), "utf8");
  } catch (err) {
    console.warn("[LicensePayments] Store write fallback active:", err);
  }
}

function getRazorpayCredentials(): { keyId: string; keySecret: string } {
  const keyId = (process.env.RAZORPAY_KEY_ID || "").trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
  return { keyId, keySecret };
}

function cleanString(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

export interface ServerRequestLike {
  headers: Record<string, string | string[] | undefined>;
  body?: any;
  ip?: string;
  method?: string;
  query?: Record<string, any>;
  url?: string;
  socket?: { remoteAddress?: string };
}

export interface ServerResponseLike {
  status: (code: number) => ServerResponseLike;
  json: (body: any) => any;
}

export function getClientIp(req: ServerRequestLike): string {
  const forwarded = req.headers["x-forwarded-for"];
  let rawIp = "";
  if (typeof forwarded === "string" && forwarded.trim()) {
    rawIp = forwarded.split(",")[0].trim();
  } else if (Array.isArray(forwarded) && forwarded.length > 0) {
    rawIp = String(forwarded[0]).split(",")[0].trim();
  } else if (typeof req.headers["x-real-ip"] === "string" && req.headers["x-real-ip"].trim()) {
    rawIp = req.headers["x-real-ip"].trim();
  } else {
    rawIp = req.ip || req.socket?.remoteAddress || "unknown";
  }

  rawIp = rawIp.replace(/^::ffff:/i, "");
  if (rawIp === "::1") rawIp = "127.0.0.1";
  return rawIp.slice(0, 64) || "unknown";
}

export function maskIp(ip: string): string {
  if (!ip || ip === "unknown") return "unknown";
  if (ip.includes(".")) {
    const parts = ip.split(".");
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.xx.${parts[3]}`;
    }
  }
  if (ip.includes(":")) {
    const parts = ip.split(":");
    return `${parts.slice(0, 2).join(":")}:xxxx`;
  }
  return ip;
}

function generateLicenseKeyForPlan(prefix: ServerLicensePlan["keyPrefix"] | "TRIAL"): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(8);
  let block1 = "";
  let block2 = "";
  for (let i = 0; i < 4; i++) {
    block1 += alphabet[bytes[i] % alphabet.length];
    block2 += alphabet[bytes[i + 4] % alphabet.length];
  }
  return `OI-${prefix}-${block1}-${block2}`;
}

export function timingSafeHexEquals(expectedHex: string, actualHex: string): boolean {
  const normalizedExpected = expectedHex.trim().toLowerCase();
  const normalizedActual = actualHex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalizedExpected) || !/^[0-9a-f]{64}$/.test(normalizedActual)) {
    return false;
  }
  const expectedBuf = Buffer.from(normalizedExpected, "hex");
  const actualBuf = Buffer.from(normalizedActual, "hex");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function resolveLicenseMetadata(
  cleanKey: string,
  store: LicenseStore
): { type: LicenseTierId | "trial"; title: string; expiresAt: string; features: string[]; source: "razorpay" | "manual" | "trial" } | null {
  if (SERVER_KNOWN_LICENSES[cleanKey]) {
    const known = SERVER_KNOWN_LICENSES[cleanKey];
    const resolvedExpiresAt =
      known.expiresAt === "dynamic-5d"
        ? new Date(Date.now() + FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString()
        : known.expiresAt;
    return {
      type: known.type,
      title: known.title,
      expiresAt: resolvedExpiresAt,
      features: known.features,
      source: known.type === "trial" ? "trial" : "manual",
    };
  }

  const paidOrder = store.orders.find(
    (o) => o.status === "paid" && o.issuedLicense?.key?.toUpperCase() === cleanKey
  );
  if (paidOrder?.issuedLicense) {
    return {
      type: paidOrder.issuedLicense.type,
      title: paidOrder.issuedLicense.title,
      expiresAt: paidOrder.issuedLicense.expiresAt,
      features: paidOrder.issuedLicense.features,
      source: "razorpay",
    };
  }

  const trialClaim = store.trialClaims.find((c) => c.trialKey.toUpperCase() === cleanKey);
  if (trialClaim) {
    return {
      type: "trial",
      title: "5-Day Free Studio Trial",
      expiresAt: trialClaim.expiresAt,
      features: [
        "5-Day Full AI Studio Access",
        "All Image, Poster & Video Tools",
        "Auto-Locks After 5 Days",
        "Single-Computer & IP Locked",
      ],
      source: "trial",
    };
  }

  const trialPattern = /^OI-TRIAL-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
  if (trialPattern.test(cleanKey) && isServerlessRuntime()) {
    return {
      type: "trial",
      title: "5-Day Free Studio Trial",
      expiresAt: new Date(Date.now() + FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString(),
      features: [
        "5-Day Full AI Studio Access",
        "All Image, Poster & Video Tools",
        "Auto-Locks After 5 Days",
        "Single-Computer & IP Locked",
      ],
      source: "trial",
    };
  }

  const pattern = /^OI-(PRO|ANNUAL|LIFETIME|STUDIO)-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
  if (pattern.test(cleanKey)) {
    const tier = cleanKey.split("-")[1];
    return {
      type: tier === "LIFETIME" ? "lifetime" : tier === "ANNUAL" ? "annual" : "monthly",
      title: `Verified ${tier} AI Studio License`,
      expiresAt: tier === "LIFETIME" ? "never" : "2027-12-31T23:59:59Z",
      features: ["Full Image Studio", "Multi-Outfit Swap", "Single-Computer & IP Locked Security"],
      source: "manual",
    };
  }

  return null;
}

function isLicenseExpired(expiresAt: string): boolean {
  if (!expiresAt || expiresAt === "never") return false;
  const expMs = Date.parse(expiresAt);
  return !Number.isNaN(expMs) && expMs <= Date.now();
}

function verifyOrBindComputerLicense(params: {
  cleanKey: string;
  clientIp: string;
  deviceId: string;
  deviceFingerprint: string;
  deviceLabel: string;
  userId?: string;
  customerEmail?: string;
  allowBindIfUnbound: boolean;
}): {
  ok: boolean;
  lockedToOtherDevice?: boolean;
  expired?: boolean;
  cancelled?: boolean;
  boundIpMasked?: string;
  boundLabel?: string;
  error?: string;
  license?: IssuedLicenseInfo;
} {
  const {
    cleanKey,
    clientIp,
    deviceId,
    deviceFingerprint,
    deviceLabel,
    userId = "",
    customerEmail = "",
    allowBindIfUnbound,
  } = params;

  if (!deviceId || deviceId.length < 6 || !deviceFingerprint || deviceFingerprint.length < 6) {
    return {
      ok: false,
      error: "Computer identity verification failed. Please reload the page and try again.",
    };
  }

  const store = loadLicenseStore();

  if (store.cancelledKeys[cleanKey] || store.bindings[cleanKey]?.cancelledAt) {
    return {
      ok: false,
      cancelled: true,
      error: "Aapka subscription/license cancel ho chuka hai aur app lock hai. Continue karne ke liye naya license activate karein.",
    };
  }

  const existing = store.bindings[cleanKey];
  const meta = resolveLicenseMetadata(cleanKey, store);
  if (!meta && !existing) {
    return {
      ok: false,
      error: "Invalid License Key. Please verify your key or purchase a valid license.",
    };
  }

  const effectiveType = existing?.licenseType || meta!.type;
  const effectiveExpiresAt = existing?.expiresAt || meta!.expiresAt;

  if (isLicenseExpired(effectiveExpiresAt)) {
    return {
      ok: false,
      expired: true,
      error:
        effectiveType === "trial"
          ? "Aapka 5-Day Free Trial khatam ho chuka hai aur app lock ho gaya hai. Continue karne ke liye Monthly, Annual ya Lifetime plan activate karein."
          : "Aapka license expire ho chuka hai aur app lock ho gaya hai. Kripya renew ya naya license activate karein.",
    };
  }

  const nowIso = new Date().toISOString();

  if (existing) {
    const ipMatches = existing.boundIp === clientIp;
    const deviceMatches = existing.boundDeviceId === deviceId;
    const fpMatches = existing.boundFingerprint === deviceFingerprint;

    if (!ipMatches || !deviceMatches || !fpMatches) {
      const lockedMasked = maskIp(existing.boundIp);
      return {
        ok: false,
        lockedToOtherDevice: true,
        boundIpMasked: lockedMasked,
        boundLabel: existing.boundLabel,
        error: `Ye license pehle se kisi aur computer par active hai (${existing.boundLabel}, IP: ${lockedMasked}). Ek license sirf usi ek computer aur IP address par chalega jahan se liya gaya hai.`,
      };
    }

    store.bindings[cleanKey] = {
      ...existing,
      lastVerifiedAt: nowIso,
    };
    saveLicenseStore(store);

    return {
      ok: true,
      boundIpMasked: maskIp(existing.boundIp),
      boundLabel: existing.boundLabel,
      license: {
        key: cleanKey,
        type: existing.licenseType,
        title: existing.title,
        expiresAt: existing.expiresAt,
        issuedTo: existing.customerEmail || undefined,
        features: existing.features,
        boundIpMasked: maskIp(existing.boundIp),
        boundDeviceLabel: existing.boundLabel,
        boundAt: existing.boundAt,
      },
    };
  }

  if (!allowBindIfUnbound) {
    return {
      ok: false,
      error: "License is not bound to this computer yet. Please activate your license key first.",
    };
  }

  const resolvedMeta = meta!;
  const safeLabel = deviceLabel || "Authorized Computer";
  const newBinding: LicenseBindingRecord = {
    licenseKey: cleanKey,
    licenseType: resolvedMeta.type,
    title: resolvedMeta.title,
    expiresAt: resolvedMeta.expiresAt,
    features: resolvedMeta.features,
    boundIp: clientIp,
    boundDeviceId: deviceId,
    boundFingerprint: deviceFingerprint,
    boundLabel: safeLabel,
    userId: userId || "guest",
    customerEmail,
    boundAt: nowIso,
    lastVerifiedAt: nowIso,
    source: resolvedMeta.source,
  };

  store.bindings[cleanKey] = newBinding;
  if (resolvedMeta.type === "trial") {
    store.trialClaims.push({
      trialKey: cleanKey,
      deviceId,
      deviceFingerprint,
      ip: clientIp,
      userId: userId || "guest",
      customerEmail,
      claimedAt: nowIso,
      expiresAt: resolvedMeta.expiresAt,
    });
  }
  saveLicenseStore(store);

  return {
    ok: true,
    boundIpMasked: maskIp(clientIp),
    boundLabel: safeLabel,
    license: {
      key: cleanKey,
      type: resolvedMeta.type,
      title: resolvedMeta.title,
      expiresAt: resolvedMeta.expiresAt,
      issuedTo: customerEmail || undefined,
      features: resolvedMeta.features,
      boundIpMasked: maskIp(clientIp),
      boundDeviceLabel: safeLabel,
      boundAt: nowIso,
    },
  };
}

export function verifyGenerationRequestLicense(req: ServerRequestLike): {
  allowed: boolean;
  statusCode?: number;
  expired?: boolean;
  cancelled?: boolean;
  error?: string;
} {
  const licenseKey = cleanString(req.headers["x-license-key"], 128).toUpperCase();
  const deviceId = cleanString(req.headers["x-device-id"], 128);
  const deviceFingerprint = cleanString(req.headers["x-device-fingerprint"], 128);
  const deviceLabel = cleanString(req.headers["x-device-label"], 120);

  if (!licenseKey) {
    return {
      allowed: false,
      statusCode: 403,
      error: "Active single-computer license required. Please activate or purchase a license first.",
    };
  }

  const clientIp = getClientIp(req);
  const check = verifyOrBindComputerLicense({
    cleanKey: licenseKey,
    clientIp,
    deviceId,
    deviceFingerprint,
    deviceLabel,
    allowBindIfUnbound: isServerlessRuntime(),
  });

  if (!check.ok) {
    return {
      allowed: false,
      statusCode: 403,
      expired: check.expired,
      cancelled: check.cancelled,
      error: check.error || "License verification failed for this computer.",
    };
  }

  return { allowed: true };
}

export function handleGetDeviceInfo(req: ServerRequestLike, res: ServerResponseLike): any {
  const clientIp = getClientIp(req);
  return res.json({
    clientIp,
    maskedIp: maskIp(clientIp),
  });
}

export function handleGetLicensePlans(_req: ServerRequestLike, res: ServerResponseLike): any {
  const { keyId, keySecret } = getRazorpayCredentials();
  const missingKeys: string[] = [];
  if (!keyId) missingKeys.push("RAZORPAY_KEY_ID");
  if (!keySecret) missingKeys.push("RAZORPAY_KEY_SECRET");

  const plans = Object.values(SERVER_LICENSE_PLANS).map((plan) => ({
    id: plan.id,
    name: plan.name,
    licenseType: plan.licenseType,
    amountPaise: plan.amountPaise,
    priceDisplay: plan.priceDisplay,
    currency: plan.currency,
    durationDays: plan.durationDays,
  }));

  return res.json({
    razorpayConfigured: Boolean(keyId && keySecret),
    missingKeys,
    environment: isServerlessRuntime() ? "vercel" : "server",
    plans,
  });
}

export function handleActivateLicense(req: ServerRequestLike, res: ServerResponseLike): any {
  try {
    const cleanKey = cleanString(req.body?.licenseKey, 128).toUpperCase();
    const deviceId = cleanString(req.body?.deviceId, 128);
    const deviceFingerprint = cleanString(req.body?.deviceFingerprint, 128);
    const deviceLabel = cleanString(req.body?.deviceLabel, 120);
    const customerEmail = cleanString(req.body?.userEmail, 160);
    const userId = cleanString(req.body?.userId, 128);

    if (!cleanKey) {
      return res.status(400).json({ valid: false, error: "Please enter a valid License Key." });
    }

    const clientIp = getClientIp(req);
    const result = verifyOrBindComputerLicense({
      cleanKey,
      clientIp,
      deviceId,
      deviceFingerprint,
      deviceLabel,
      userId,
      customerEmail,
      allowBindIfUnbound: true,
    });

    if (!result.ok || !result.license) {
      return res.status(result.lockedToOtherDevice || result.expired || result.cancelled ? 403 : 400).json({
        valid: false,
        lockedToOtherDevice: Boolean(result.lockedToOtherDevice),
        expired: Boolean(result.expired),
        cancelled: Boolean(result.cancelled),
        boundIpMasked: result.boundIpMasked,
        boundLabel: result.boundLabel,
        error: result.error || "License activation failed.",
      });
    }

    return res.json({
      valid: true,
      license: result.license,
      clientIpMasked: result.boundIpMasked,
    });
  } catch (err: any) {
    return res.status(500).json({
      valid: false,
      error: err?.message || "Failed to activate license.",
    });
  }
}

export function handleVerifyLicenseSession(req: ServerRequestLike, res: ServerResponseLike): any {
  try {
    const cleanKey = cleanString(req.body?.licenseKey, 128).toUpperCase();
    const deviceId = cleanString(req.body?.deviceId, 128);
    const deviceFingerprint = cleanString(req.body?.deviceFingerprint, 128);
    const deviceLabel = cleanString(req.body?.deviceLabel, 120);
    const customerEmail = cleanString(req.body?.userEmail, 160);
    const userId = cleanString(req.body?.userId, 128);

    if (!cleanKey) {
      return res.status(400).json({ valid: false, error: "License key missing." });
    }

    const clientIp = getClientIp(req);
    const result = verifyOrBindComputerLicense({
      cleanKey,
      clientIp,
      deviceId,
      deviceFingerprint,
      deviceLabel,
      userId,
      customerEmail,
      allowBindIfUnbound: true,
    });

    if (!result.ok || !result.license) {
      return res.status(result.lockedToOtherDevice || result.expired || result.cancelled ? 403 : 400).json({
        valid: false,
        lockedToOtherDevice: Boolean(result.lockedToOtherDevice),
        expired: Boolean(result.expired),
        cancelled: Boolean(result.cancelled),
        boundIpMasked: result.boundIpMasked,
        boundLabel: result.boundLabel,
        error: result.error || "License is not valid for this computer.",
      });
    }

    return res.json({
      valid: true,
      license: result.license,
      clientIpMasked: result.boundIpMasked,
    });
  } catch (err: any) {
    return res.status(500).json({
      valid: false,
      error: err?.message || "Session verification failed.",
    });
  }
}

export function handleStartFreeTrial(req: ServerRequestLike, res: ServerResponseLike): any {
  try {
    const deviceId = cleanString(req.body?.deviceId, 128);
    const deviceFingerprint = cleanString(req.body?.deviceFingerprint, 128);
    const deviceLabel = cleanString(req.body?.deviceLabel, 120) || "Authorized Computer";
    const customerEmail = cleanString(req.body?.userEmail, 160);
    const userId = cleanString(req.body?.userId, 128) || "guest";

    if (!deviceId || deviceId.length < 6 || !deviceFingerprint || deviceFingerprint.length < 6) {
      return res.status(400).json({
        valid: false,
        error: "Computer identity verification failed. Please reload the page and try again.",
      });
    }

    const clientIp = getClientIp(req);
    const normalizedEmail = customerEmail.toLowerCase();
    const store = loadLicenseStore();

    const existingClaim = store.trialClaims.find((claim) => {
      const sameDevice = claim.deviceId === deviceId || claim.deviceFingerprint === deviceFingerprint;
      const sameIp = clientIp !== "unknown" && claim.ip === clientIp;
      const sameEmail = normalizedEmail && claim.customerEmail.toLowerCase() === normalizedEmail;
      const sameUser =
        userId !== "guest" && userId !== "local_demo_user" && claim.userId === userId;
      return sameDevice || sameIp || sameEmail || sameUser;
    });

    if (existingClaim) {
      const existingBinding = store.bindings[existingClaim.trialKey];
      const existingCancelled = Boolean(
        existingClaim.cancelledAt ||
          store.cancelledKeys[existingClaim.trialKey] ||
          existingBinding?.cancelledAt
      );
      const effectiveExpiresAt = existingBinding?.expiresAt || existingClaim.expiresAt;
      const existingExpired =
        isLicenseExpired(existingClaim.expiresAt) ||
        (existingBinding?.expiresAt ? isLicenseExpired(existingBinding.expiresAt) : false);
      const sameExactComputer =
        existingClaim.deviceId === deviceId && existingClaim.deviceFingerprint === deviceFingerprint;

      if (!existingCancelled && !existingExpired && sameExactComputer) {
        const trialLicense: IssuedLicenseInfo = {
          key: existingClaim.trialKey,
          type: "trial",
          title: "5-Day Free Studio Trial",
          expiresAt: effectiveExpiresAt,
          issuedTo: existingClaim.customerEmail || undefined,
          features: existingBinding?.features || [
            "5-Day Full AI Studio Access",
            "All Image, Poster & Video Tools",
            "Auto-Locks After 5 Days",
            "Single-Computer & IP Locked",
          ],
          boundIpMasked: maskIp(existingBinding?.boundIp || existingClaim.ip),
          boundDeviceLabel: existingBinding?.boundLabel || deviceLabel,
          boundAt: existingClaim.claimedAt,
        };
        return res.json({
          valid: true,
          alreadyActive: true,
          license: trialLicense,
          clientIpMasked: maskIp(existingBinding?.boundIp || existingClaim.ip),
        });
      }

      return res.status(403).json({
        valid: false,
        trialUsed: true,
        trialExpired: existingExpired,
        cancelled: existingCancelled,
        error: existingCancelled
          ? "Aapka 5-Day Free Trial cancel kiya ja chuka hai. App unlock karne ke liye Monthly, Annual ya Lifetime license plan activate karein."
          : "Aapka 5-Day Free Trial is computer/account par pehle hi use/expire ho chuka hai. App unlock karne ke liye license plan kharidein.",
      });
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const trialKey = generateLicenseKeyForPlan("TRIAL");
    const features = [
      "5-Day Full AI Studio Access",
      "All Image, Poster & Video Tools",
      "Auto-Locks After 5 Days",
      "Single-Computer & IP Locked",
    ];

    const trialLicense: IssuedLicenseInfo = {
      key: trialKey,
      type: "trial",
      title: "5-Day Free Studio Trial",
      expiresAt,
      issuedTo: customerEmail || undefined,
      features,
      boundIpMasked: maskIp(clientIp),
      boundDeviceLabel: deviceLabel,
      boundAt: nowIso,
    };

    store.bindings[trialKey] = {
      licenseKey: trialKey,
      licenseType: "trial",
      title: "5-Day Free Studio Trial",
      expiresAt,
      features,
      boundIp: clientIp,
      boundDeviceId: deviceId,
      boundFingerprint: deviceFingerprint,
      boundLabel: deviceLabel,
      userId,
      customerEmail,
      boundAt: nowIso,
      lastVerifiedAt: nowIso,
      source: "trial",
    };

    store.trialClaims.push({
      trialKey,
      deviceId,
      deviceFingerprint,
      ip: clientIp,
      userId,
      customerEmail,
      claimedAt: nowIso,
      expiresAt,
    });

    saveLicenseStore(store);

    return res.json({
      valid: true,
      license: trialLicense,
      clientIpMasked: maskIp(clientIp),
    });
  } catch (err: any) {
    return res.status(500).json({
      valid: false,
      error: err?.message || "Failed to start 5-day free trial.",
    });
  }
}

export function handleCancelLicense(req: ServerRequestLike, res: ServerResponseLike): any {
  try {
    const cleanKey = cleanString(req.body?.licenseKey, 128).toUpperCase();
    const deviceId = cleanString(req.body?.deviceId, 128);
    const deviceFingerprint = cleanString(req.body?.deviceFingerprint, 128);
    const userId = cleanString(req.body?.userId, 128);

    if (!cleanKey) {
      return res.status(400).json({ cancelled: false, error: "License key missing." });
    }

    const store = loadLicenseStore();
    const existing = store.bindings[cleanKey];
    if (existing) {
      const ownerMatch =
        existing.boundDeviceId === deviceId ||
        existing.boundFingerprint === deviceFingerprint ||
        (userId && existing.userId === userId);
      if (!ownerMatch) {
        return res.status(403).json({
          cancelled: false,
          error: "Ye subscription sirf usi computer ya account se cancel ho sakta hai jahan activate hai.",
        });
      }
      existing.cancelledAt = new Date().toISOString();
      store.bindings[cleanKey] = existing;
    }

    const nowIso = new Date().toISOString();
    store.cancelledKeys[cleanKey] = nowIso;

    store.trialClaims = store.trialClaims.map((claim) =>
      claim.trialKey.toUpperCase() === cleanKey
        ? { ...claim, cancelledAt: nowIso }
        : claim
    );

    saveLicenseStore(store);

    return res.json({
      cancelled: true,
      key: cleanKey,
      cancelledAt: nowIso,
      message: "Aapka subscription cancel kar diya gaya hai aur studio lock ho gaya hai.",
    });
  } catch (err: any) {
    return res.status(500).json({
      cancelled: false,
      error: err?.message || "Failed to cancel subscription.",
    });
  }
}

export async function handleCreateLicenseOrder(req: ServerRequestLike, res: ServerResponseLike): Promise<any> {
  try {
    const rawPlanId = cleanString(req.body?.planId, 32).toLowerCase();
    if (rawPlanId !== "monthly" && rawPlanId !== "annual" && rawPlanId !== "lifetime") {
      return res.status(400).json({
        error: "Invalid license plan selected. Please choose Monthly, Annual, or Lifetime.",
      });
    }

    const plan = SERVER_LICENSE_PLANS[rawPlanId];
    const { keyId, keySecret } = getRazorpayCredentials();

    if (!keyId || !keySecret) {
      return res.status(400).json({
        code: "RAZORPAY_NOT_CONFIGURED",
        error:
          "Razorpay payment keys (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET) are not configured on the server yet. Add them in your hosting Environment Variables and redeploy.",
      });
    }

    const customerEmail = cleanString(req.body?.customerEmail, 160);
    const customerName = cleanString(req.body?.customerName, 100);
    const userId = cleanString(req.body?.userId, 128) || "guest";

    const receipt = `lic_${plan.id}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`.slice(0, 40);
    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });

    const order = await razorpay.orders.create({
      amount: plan.amountPaise,
      currency: plan.currency,
      receipt,
      notes: {
        planId: plan.id,
        planName: plan.name,
        userId,
        customerEmail,
        customerName,
      },
    });

    const store = loadLicenseStore();
    store.orders.unshift({
      orderId: order.id,
      planId: plan.id,
      amountPaise: plan.amountPaise,
      currency: plan.currency,
      receipt,
      userId,
      customerEmail,
      customerName,
      status: "created",
      createdAt: new Date().toISOString(),
    });
    if (store.orders.length > 500) {
      store.orders = store.orders.slice(0, 500);
    }
    saveLicenseStore(store);

    return res.json({
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: keyId,
      plan: {
        id: plan.id,
        name: plan.name,
        licenseType: plan.licenseType,
        priceDisplay: plan.priceDisplay,
      },
    });
  } catch (err: any) {
    let statusCode = 500;
    let errorMessage =
      "Failed to create Razorpay order: " +
      (err?.error?.description || err?.message || "Unknown error");
    if (err?.statusCode === 401) {
      statusCode = 401;
      errorMessage =
        "Razorpay authentication failed. Please check RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Environment Variables.";
    }
    return res.status(statusCode).json({ error: errorMessage });
  }
}

export async function handleVerifyLicensePayment(req: ServerRequestLike, res: ServerResponseLike): Promise<any> {
  try {
    const razorpayOrderId = cleanString(req.body?.razorpay_order_id, 128);
    const razorpayPaymentId = cleanString(req.body?.razorpay_payment_id, 128);
    const razorpaySignature = cleanString(req.body?.razorpay_signature, 256);
    const deviceId = cleanString(req.body?.deviceId, 128);
    const deviceFingerprint = cleanString(req.body?.deviceFingerprint, 128);
    const deviceLabel = cleanString(req.body?.deviceLabel, 120);

    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return res.status(400).json({
        status: "failure",
        error: "Missing Razorpay order ID, payment ID, or signature.",
      });
    }

    if (!deviceId || deviceId.length < 6 || !deviceFingerprint || deviceFingerprint.length < 6) {
      return res.status(400).json({
        status: "failure",
        error: "Computer identity missing. Please refresh and verify from the purchasing computer.",
      });
    }

    const { keyId, keySecret } = getRazorpayCredentials();
    if (!keyId || !keySecret) {
      return res.status(500).json({
        status: "failure",
        error: "Razorpay credentials are not configured on the server.",
      });
    }

    const expectedSignature = crypto
      .createHmac("sha256", keySecret)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest("hex");

    if (!timingSafeHexEquals(expectedSignature, razorpaySignature)) {
      return res.status(400).json({
        status: "failure",
        error: "Payment signature verification failed.",
      });
    }

    const store = loadLicenseStore();
    let orderIdx = store.orders.findIndex((o) => o.orderId === razorpayOrderId);

    if (orderIdx === -1) {
      const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
      const remoteOrder: any = await razorpay.orders.fetch(razorpayOrderId).catch(() => null);
      const remotePlanId = cleanString(remoteOrder?.notes?.planId, 32).toLowerCase() as LicenseTierId;
      const remotePlan = SERVER_LICENSE_PLANS[remotePlanId];

      if (
        !remoteOrder ||
        !remotePlan ||
        Number(remoteOrder.amount) !== remotePlan.amountPaise ||
        String(remoteOrder.currency || "").toUpperCase() !== remotePlan.currency
      ) {
        return res.status(404).json({
          status: "failure",
          error: "License order record not found or mismatched on Razorpay.",
        });
      }

      store.orders.unshift({
        orderId: razorpayOrderId,
        planId: remotePlan.id,
        amountPaise: remotePlan.amountPaise,
        currency: remotePlan.currency,
        receipt: cleanString(remoteOrder.receipt, 64) || `lic_${remotePlan.id}`,
        userId: cleanString(remoteOrder?.notes?.userId, 128) || "guest",
        customerEmail: cleanString(remoteOrder?.notes?.customerEmail, 160),
        customerName: cleanString(remoteOrder?.notes?.customerName, 100),
        status: "created",
        createdAt: new Date().toISOString(),
      });
      orderIdx = 0;
    }

    const clientIp = getClientIp(req);
    const orderRecord = store.orders[orderIdx];
    if (orderRecord.status === "paid" && orderRecord.issuedLicense) {
      if (orderRecord.paymentId && orderRecord.paymentId !== razorpayPaymentId) {
        return res.status(409).json({
          status: "failure",
          error: "Order already settled with another payment reference.",
        });
      }
      const recheck = verifyOrBindComputerLicense({
        cleanKey: orderRecord.issuedLicense.key.toUpperCase(),
        clientIp,
        deviceId,
        deviceFingerprint,
        deviceLabel,
        userId: orderRecord.userId,
        customerEmail: orderRecord.customerEmail,
        allowBindIfUnbound: true,
      });
      if (!recheck.ok || !recheck.license) {
        return res.status(403).json({
          status: "failure",
          error: recheck.error || "License is bound to another computer.",
        });
      }
      return res.json({
        status: "success",
        message: "License payment already verified.",
        orderId: orderRecord.orderId,
        paymentId: orderRecord.paymentId,
        license: recheck.license,
      });
    }

    const plan = SERVER_LICENSE_PLANS[orderRecord.planId];
    if (!plan) {
      return res.status(400).json({
        status: "failure",
        error: "Invalid plan associated with order.",
      });
    }

    const expiresAt =
      plan.durationDays === null
        ? "never"
        : new Date(Date.now() + plan.durationDays * 24 * 60 * 60 * 1000).toISOString();

    const nowIso = new Date().toISOString();
    const newKey = generateLicenseKeyForPlan(plan.keyPrefix);
    const safeLabel = deviceLabel || "Authorized Computer";

    const issuedLicense: IssuedLicenseInfo = {
      key: newKey,
      type: plan.licenseType,
      title: plan.title,
      expiresAt,
      issuedTo: orderRecord.customerEmail || orderRecord.customerName || undefined,
      features: plan.features,
      boundIpMasked: maskIp(clientIp),
      boundDeviceLabel: safeLabel,
      boundAt: nowIso,
    };

    store.orders[orderIdx] = {
      ...orderRecord,
      status: "paid",
      paidAt: nowIso,
      paymentId: razorpayPaymentId,
      issuedLicense,
    };

    store.bindings[newKey] = {
      licenseKey: newKey,
      licenseType: plan.licenseType,
      title: plan.title,
      expiresAt,
      features: plan.features,
      boundIp: clientIp,
      boundDeviceId: deviceId,
      boundFingerprint: deviceFingerprint,
      boundLabel: safeLabel,
      userId: orderRecord.userId,
      customerEmail: orderRecord.customerEmail,
      boundAt: nowIso,
      lastVerifiedAt: nowIso,
      source: "razorpay",
    };

    saveLicenseStore(store);

    return res.json({
      status: "success",
      message: "Payment verified and studio license locked to this computer.",
      orderId: razorpayOrderId,
      paymentId: razorpayPaymentId,
      license: issuedLicense,
    });
  } catch (err: any) {
    return res.status(500).json({
      status: "failure",
      error: err?.message || "Failed to verify license payment.",
    });
  }
}

export function registerLicensePaymentRoutes(app: Express): void {
  app.all("/api/license", (req: Request, res: Response) => {
    const action = cleanString(req.query?.action, 48).toLowerCase();
    const method = String(req.method || "GET").toUpperCase();
    if (action === "device-info" && method === "GET") return handleGetDeviceInfo(req, res);
    if (action === "plans" && method === "GET") return handleGetLicensePlans(req, res);
    if (action === "activate" && method === "POST") return handleActivateLicense(req, res);
    if (action === "verify-session" && method === "POST") return handleVerifyLicenseSession(req, res);
    if (action === "start-trial" && method === "POST") return handleStartFreeTrial(req, res);
    if (action === "cancel" && method === "POST") return handleCancelLicense(req, res);
    if (action === "create-order" && method === "POST") return handleCreateLicenseOrder(req, res);
    if (action === "verify-payment" && method === "POST") return handleVerifyLicensePayment(req, res);
    return res.status(404).json({ error: "License endpoint not found." });
  });

  app.get("/api/license/device-info", (req: Request, res: Response) => handleGetDeviceInfo(req, res));
  app.get("/api/license/plans", (req: Request, res: Response) => handleGetLicensePlans(req, res));
  app.post("/api/license/activate", (req: Request, res: Response) => handleActivateLicense(req, res));
  app.post("/api/license/verify-session", (req: Request, res: Response) => handleVerifyLicenseSession(req, res));
  app.post("/api/license/start-trial", (req: Request, res: Response) => handleStartFreeTrial(req, res));
  app.post("/api/license/cancel", (req: Request, res: Response) => handleCancelLicense(req, res));
  app.post("/api/license/create-order", (req: Request, res: Response) => handleCreateLicenseOrder(req, res));
  app.post("/api/license/verify-payment", (req: Request, res: Response) => handleVerifyLicensePayment(req, res));
}
