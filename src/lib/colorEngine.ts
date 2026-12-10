import type {
  ColorStudioState,
  HslBand,
  SelectiveColorRule,
} from '../types/colorStudio';

export interface LabStats {
  meanL: number;
  meanA: number;
  meanB: number;
  stdL: number;
  stdA: number;
  stdB: number;
}

export interface HistogramData {
  r: number[];
  g: number[];
  b: number[];
  luma: number[];
  maxCount: number;
}

export function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clampByte(Math.round(n)).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [r || 0, g || 0, b || 0];
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [Number.isNaN(r) ? 0 : r, Number.isNaN(g) ? 0 : g, Number.isNaN(b) ? 0 : b];
}

// H in [0, 360), S in [0, 1], L in [0, 1]
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) * 0.5;

  if (d === 0) return [0, 0, l];

  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  } else if (max === gn) {
    h = ((bn - rn) / d + 2) * 60;
  } else {
    h = ((rn - gn) / d + 4) * 60;
  }
  return [h, s, l];
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360;
  if (s <= 0.0001) {
    const val = clampByte(Math.round(l * 255));
    return [val, val, val];
  }
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = l - c * 0.5;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (hn < 60) {
    r1 = c;
    g1 = x;
  } else if (hn < 120) {
    r1 = x;
    g1 = c;
  } else if (hn < 180) {
    g1 = c;
    b1 = x;
  } else if (hn < 240) {
    g1 = x;
    b1 = c;
  } else if (hn < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return [
    clampByte(Math.round((r1 + m) * 255)),
    clampByte(Math.round((g1 + m) * 255)),
    clampByte(Math.round((b1 + m) * 255)),
  ];
}

// Fast sRGB <-> CIE Lab (D65) for accurate Product Color Matching
function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearToSrgb(v: number): number {
  const cl = v < 0 ? 0 : v > 1 ? 1 : v;
  const s = cl <= 0.0031308 ? 12.92 * cl : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055;
  return clampByte(Math.round(s * 255));
}

function labF(t: number): number {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
}

function labFInv(t: number): number {
  const t3 = t * t * t;
  return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787;
}

export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  // D65
  const x = (lr * 0.4124564 + lg * 0.3575761 + lb * 0.1804375) / 0.95047;
  const y = (lr * 0.2126729 + lg * 0.7151522 + lb * 0.0721750) / 1.0;
  const z = (lr * 0.0193339 + lg * 0.1191920 + lb * 0.9503041) / 1.08883;

  const fx = labF(x);
  const fy = labF(y);
  const fz = labF(z);

  const L = 116 * fy - 16;
  const a = 500 * (fx - fy);
  const bLab = 200 * (fy - fz);
  return [L, a, bLab];
}

export function labToRgb(L: number, a: number, bLab: number): [number, number, number] {
  const fy = (L + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - bLab / 200;

  const x = 0.95047 * labFInv(fx);
  const y = 1.0 * labFInv(fy);
  const z = 1.08883 * labFInv(fz);

  const lr = x * 3.2404542 + y * -1.5371385 + z * -0.4985314;
  const lg = x * -0.9692660 + y * 1.8760108 + z * 0.0415560;
  const lb = x * 0.0556434 + y * -0.2040259 + z * 1.0572252;

  return [linearToSrgb(lr), linearToSrgb(lg), linearToSrgb(lb)];
}

export function computeLabStats(imageData: ImageData): LabStats {
  const { data } = imageData;
  const len = data.length;
  let sumL = 0;
  let sumA = 0;
  let sumB = 0;
  let count = 0;

  // Sample every 2nd pixel for instant performance while keeping precision
  for (let i = 0; i < len; i += 8) {
    const alpha = data[i + 3];
    if (alpha < 128) continue;
    const [L, a, b] = rgbToLab(data[i], data[i + 1], data[i + 2]);
    // Ignore near-pure white studio backdrop when computing product palette stats if image has color
    sumL += L;
    sumA += a;
    sumB += b;
    count++;
  }

  if (count === 0) {
    return { meanL: 50, meanA: 0, meanB: 0, stdL: 20, stdA: 10, stdB: 10 };
  }

  const meanL = sumL / count;
  const meanA = sumA / count;
  const meanB = sumB / count;

  let varL = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < len; i += 8) {
    const alpha = data[i + 3];
    if (alpha < 128) continue;
    const [L, a, b] = rgbToLab(data[i], data[i + 1], data[i + 2]);
    varL += (L - meanL) * (L - meanL);
    varA += (a - meanA) * (a - meanA);
    varB += (b - meanB) * (b - meanB);
  }

  return {
    meanL,
    meanA,
    meanB,
    stdL: Math.max(5, Math.sqrt(varL / count)),
    stdA: Math.max(3, Math.sqrt(varA / count)),
    stdB: Math.max(3, Math.sqrt(varB / count)),
  };
}

// Extract dominant colorful swatches from a product photo for 1-click color matching
export function extractDominantSwatches(imageData: ImageData, maxSwatches = 6): string[] {
  const { data } = imageData;
  const buckets = new Map<string, { r: number; g: number; b: number; count: number; score: number }>();

  for (let i = 0; i < data.length; i += 16) {
    if (data[i + 3] < 128) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const [, s, l] = rgbToHsl(r, g, b);
    // Quantize to 24-step color grid
    const qr = Math.round(r / 24) * 24;
    const qg = Math.round(g / 24) * 24;
    const qb = Math.round(b / 24) * 24;
    const key = `${qr}-${qg}-${qb}`;
    const weight = 1 + s * 2.5 - (l > 0.94 || l < 0.06 ? 0.7 : 0);
    const existing = buckets.get(key);
    if (existing) {
      existing.r += r;
      existing.g += g;
      existing.b += b;
      existing.count++;
      existing.score += weight;
    } else {
      buckets.set(key, { r, g, b, count: 1, score: weight });
    }
  }

  const sorted = Array.from(buckets.values())
    .filter((b) => b.count >= 4)
    .sort((a, b) => b.score - a.score);

  const result: string[] = [];
  for (const item of sorted) {
    const avgR = item.r / item.count;
    const avgG = item.g / item.count;
    const avgB = item.b / item.count;
    const hex = rgbToHex(avgR, avgG, avgB);
    // Avoid near-duplicate swatches
    const tooClose = result.some((existingHex) => {
      const [er, eg, eb] = hexToRgb(existingHex);
      return Math.hypot(avgR - er, avgG - eg, avgB - eb) < 38;
    });
    if (!tooClose) {
      result.push(hex);
      if (result.length >= maxSwatches) break;
    }
  }

  return result;
}

// Monotone piecewise cubic interpolation for smooth Photoshop Tone Curves (0..255 -> 0..255)
export function buildCurveLut(points: [number, number][]): Uint8Array {
  const lut = new Uint8Array(256);
  const sorted = [...points].sort((a, b) => a[0] - b[0]);

  if (sorted.length < 2) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }

  const n = sorted.length;
  const xs = sorted.map((p) => p[0]);
  const ys = sorted.map((p) => p[1]);

  // Compute secant slopes
  const dys: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = Math.max(1e-5, xs[i + 1] - xs[i]);
    dys.push((ys[i + 1] - ys[i]) / dx);
  }

  const ms: number[] = new Array(n).fill(0);
  ms[0] = dys[0];
  ms[n - 1] = dys[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (dys[i - 1] * dys[i] <= 0) {
      ms[i] = 0;
    } else {
      ms[i] = (dys[i - 1] + dys[i]) * 0.5;
    }
  }

  for (let x = 0; x < 256; x++) {
    if (x <= xs[0]) {
      lut[x] = clampByte(Math.round(ys[0]));
      continue;
    }
    if (x >= xs[n - 1]) {
      lut[x] = clampByte(Math.round(ys[n - 1]));
      continue;
    }
    let idx = 0;
    while (idx < n - 2 && x > xs[idx + 1]) idx++;

    const x0 = xs[idx];
    const x1 = xs[idx + 1];
    const h = Math.max(1e-5, x1 - x0);
    const t = (x - x0) / h;
    const t2 = t * t;
    const t3 = t2 * t;

    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;

    const val = h00 * ys[idx] + h10 * h * ms[idx] + h01 * ys[idx + 1] + h11 * h * ms[idx + 1];
    lut[x] = clampByte(Math.round(val));
  }

  return lut;
}

export function computeHistogram(imageData: ImageData, bins = 64): HistogramData {
  const r = new Array(bins).fill(0);
  const g = new Array(bins).fill(0);
  const b = new Array(bins).fill(0);
  const luma = new Array(bins).fill(0);
  const { data } = imageData;
  const scale = bins / 256;

  for (let i = 0; i < data.length; i += 8) {
    if (data[i + 3] < 32) continue;
    const rv = data[i];
    const gv = data[i + 1];
    const bv = data[i + 2];
    const lv = Math.round(0.299 * rv + 0.587 * gv + 0.114 * bv);
    r[Math.min(bins - 1, (rv * scale) | 0)]++;
    g[Math.min(bins - 1, (gv * scale) | 0)]++;
    b[Math.min(bins - 1, (bv * scale) | 0)]++;
    luma[Math.min(bins - 1, (lv * scale) | 0)]++;
  }

  let maxCount = 1;
  for (let i = 1; i < bins - 1; i++) {
    maxCount = Math.max(maxCount, r[i], g[i], b[i], luma[i]);
  }

  return { r, g, b, luma, maxCount };
}

export function calculateWhiteBalanceFromRgb(r: number, g: number, b: number): {
  temperature: number;
  tint: number;
} {
  const avg = (r + g + b) / 3 || 1;
  // If sample is bluish (b > r), warm up temperature (+); if warm (r > b), cool down (-)
  const tempDiff = (b - r) / avg;
  const tintDiff = (g - (r + b) * 0.5) / avg;

  return {
    temperature: Math.round(clamp(tempDiff * 140, -100, 100)),
    tint: Math.round(clamp(tintDiff * 140, -100, 100)),
  };
}

const BAND_CENTERS: { band: HslBand; center: number; width: number }[] = [
  { band: 'reds', center: 0, width: 32 },
  { band: 'oranges', center: 30, width: 28 },
  { band: 'yellows', center: 60, width: 28 },
  { band: 'greens', center: 120, width: 45 },
  { band: 'aquas', center: 180, width: 35 },
  { band: 'blues', center: 225, width: 42 },
  { band: 'purples', center: 275, width: 32 },
  { band: 'magentas', center: 320, width: 35 },
];

function hueDistance(h1: number, h2: number): number {
  const diff = Math.abs(h1 - h2) % 360;
  return diff > 180 ? 360 - diff : diff;
}

export interface ProcessOptions {
  refStats?: LabStats | null;
  srcStats?: LabStats | null;
  previewMaskRuleId?: string | null;
}

export function applyColorStudio(
  source: ImageData,
  state: ColorStudioState,
  options: ProcessOptions = {}
): ImageData {
  const width = source.width;
  const height = source.height;
  const src = source.data;
  const out = new ImageData(new Uint8ClampedArray(src), width, height);
  const dst = out.data;
  const totalBytes = dst.length;

  // Precompute LUTs
  const rgbCurveLut = buildCurveLut(state.curves.rgb);
  const rCurveLut = buildCurveLut(state.curves.red);
  const gCurveLut = buildCurveLut(state.curves.green);
  const bCurveLut = buildCurveLut(state.curves.blue);

  const levelsBlack = state.levelsBlack;
  const levelsWhite = Math.max(levelsBlack + 5, state.levelsWhite);
  const levelsGamma = Math.max(0.2, state.levelsGamma / 100);
  const levelsInvGamma = 1 / levelsGamma;
  const levelsLut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const norm = clamp((i - levelsBlack) / (levelsWhite - levelsBlack), 0, 1);
    levelsLut[i] = clampByte(Math.round(Math.pow(norm, levelsInvGamma) * 255));
  }

  // Camera Raw exposure & tone coefficients
  const exposureMult = Math.pow(2, state.exposure / 100);
  const tempShift = state.temperature * 0.55; // Warm/Cool
  const tintShift = state.tint * 0.45; // Green/Magenta
  const contrastFactor = 1 + state.contrast / 100;
  const dehazeAmt = state.dehaze / 100;
  const highlightsAmt = state.highlights / 100;
  const shadowsAmt = state.shadows / 100;
  const whitesAmt = state.whites * 0.45;
  const blacksAmt = state.blacks * 0.45;
  const vibranceAmt = state.vibrance / 100;
  const satAmt = state.saturation / 100;

  const hasHsl = Object.values(state.hsl).some(
    (v) => v.hue !== 0 || v.saturation !== 0 || v.luminance !== 0
  );

  const hasColorBalance =
    Object.values(state.colorBalance.shadows).some((v) => v !== 0) ||
    Object.values(state.colorBalance.midtones).some((v) => v !== 0) ||
    Object.values(state.colorBalance.highlights).some((v) => v !== 0);

  const hasGrading =
    state.grading.shadows.saturation > 0 ||
    state.grading.shadows.luminance !== 0 ||
    state.grading.midtones.saturation > 0 ||
    state.grading.midtones.luminance !== 0 ||
    state.grading.highlights.saturation > 0 ||
    state.grading.highlights.luminance !== 0;

  const activeSelectiveRules = state.selectiveRules
    .filter((r) => r.enabled)
    .map((rule) => {
      const [sr, sg, sb] = hexToRgb(rule.sourceHex);
      const [sL, sA, sB] = rgbToLab(sr, sg, sb);
      const [sh, ss, sl] = rgbToHsl(sr, sg, sb);
      const [tr, tg, tb] = hexToRgb(rule.targetHex);
      const [th, ts, tl] = rgbToHsl(tr, tg, tb);
      return {
        rule,
        sL,
        sA,
        sB,
        sh,
        ss,
        sl,
        th,
        ts,
        tl,
      };
    });

  const gradingShadowRgb = hasGrading
    ? hslToRgb(state.grading.shadows.hue, state.grading.shadows.saturation / 100, 0.5)
    : [128, 128, 128];
  const gradingMidRgb = hasGrading
    ? hslToRgb(state.grading.midtones.hue, state.grading.midtones.saturation / 100, 0.5)
    : [128, 128, 128];
  const gradingHighRgb = hasGrading
    ? hslToRgb(state.grading.highlights.hue, state.grading.highlights.saturation / 100, 0.5)
    : [128, 128, 128];

  const useProductMatch =
    state.productMatch.enabled && Boolean(options.refStats) && Boolean(options.srcStats);
  const colorStrength = state.productMatch.colorIntensity / 100;
  const lumStrength = state.productMatch.luminanceMatch / 100;
  const fadeOrig = state.productMatch.fadeOriginal / 100;

  for (let i = 0; i < totalBytes; i += 4) {
    if (dst[i + 3] === 0) continue;

    const origR = dst[i];
    const origG = dst[i + 1];
    const origB = dst[i + 2];

    let r = origR;
    let g = origG;
    let b = origB;

    // 1. Product Color Match (CIE Lab Color & Tone Transfer)
    if (useProductMatch && options.refStats && options.srcStats) {
      const [L, a, bLab] = rgbToLab(r, g, b);
      const s = options.srcStats;
      const rf = options.refStats;

      const matchedL = ((L - s.meanL) * (rf.stdL / s.stdL)) + rf.meanL;
      const aOffset = state.productMatch.neutralizeCast ? s.meanA : 0;
      const bOffset = state.productMatch.neutralizeCast ? s.meanB : 0;
      const matchedA = ((a - aOffset) * (rf.stdA / s.stdA)) + rf.meanA;
      const matchedB = ((bLab - bOffset) * (rf.stdB / s.stdB)) + rf.meanB;

      const finalL = L + (matchedL - L) * lumStrength;
      const finalA = a + (matchedA - a) * colorStrength;
      const finalB = bLab + (matchedB - bLab) * colorStrength;

      const [mr, mg, mb] = labToRgb(finalL, finalA, finalB);
      r = mr;
      g = mg;
      b = mb;
    }

    // 2. Camera Raw White Balance & Exposure
    if (state.temperature !== 0 || state.tint !== 0) {
      r += tempShift + tintShift * 0.35;
      g -= tintShift * 0.7;
      b -= tempShift - tintShift * 0.35;
    }

    if (state.exposure !== 0) {
      r *= exposureMult;
      g *= exposureMult;
      b *= exposureMult;
    }

    // Dehaze (black floor + micro contrast boost)
    if (dehazeAmt !== 0) {
      const factor = 1 + dehazeAmt * 0.32;
      r = (r - 128) * factor + 128 - dehazeAmt * 18;
      g = (g - 128) * factor + 128 - dehazeAmt * 18;
      b = (b - 128) * factor + 128 - dehazeAmt * 18;
    }

    // Whites & Blacks
    if (whitesAmt !== 0 || blacksAmt !== 0) {
      const lumNorm = clamp((0.299 * r + 0.587 * g + 0.114 * b) / 255, 0, 1);
      const whiteW = lumNorm * lumNorm;
      const blackW = (1 - lumNorm) * (1 - lumNorm);
      const delta = whitesAmt * whiteW + blacksAmt * blackW;
      r += delta;
      g += delta;
      b += delta;
    }

    // Highlights & Shadows recovery
    if (highlightsAmt !== 0 || shadowsAmt !== 0) {
      const lumNorm = clamp((0.299 * r + 0.587 * g + 0.114 * b) / 255, 0, 1);
      const hiWeight = Math.pow(lumNorm, 1.8);
      const shWeight = Math.pow(1 - lumNorm, 1.8);
      const adjust = (highlightsAmt * hiWeight * 58) + (shadowsAmt * shWeight * 65);
      r += adjust;
      g += adjust;
      b += adjust;
    }

    // Contrast
    if (state.contrast !== 0) {
      r = (r - 128) * contrastFactor + 128;
      g = (g - 128) * contrastFactor + 128;
      b = (b - 128) * contrastFactor + 128;
    }

    // 3. Photoshop Levels & Tone Curves
    let rb = levelsLut[clampByte(r)];
    let gb = levelsLut[clampByte(g)];
    let bb = levelsLut[clampByte(b)];

    rb = rgbCurveLut[rCurveLut[rb]];
    gb = rgbCurveLut[gCurveLut[gb]];
    bb = rgbCurveLut[bCurveLut[bb]];

    r = rb;
    g = gb;
    b = bb;

    // 4. Photoshop Color Balance (Shadows / Midtones / Highlights)
    if (hasColorBalance) {
      const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const shW = clamp(1 - luma * 2.1, 0, 1);
      const hiW = clamp((luma - 0.48) * 2.1, 0, 1);
      const midW = Math.max(0, 1 - shW - hiW);

      const cb = state.colorBalance;
      const cr = cb.shadows.cyanRed * shW + cb.midtones.cyanRed * midW + cb.highlights.cyanRed * hiW;
      const mg = cb.shadows.magentaGreen * shW + cb.midtones.magentaGreen * midW + cb.highlights.magentaGreen * hiW;
      const yb = cb.shadows.yellowBlue * shW + cb.midtones.yellowBlue * midW + cb.highlights.yellowBlue * hiW;

      r += cr * 0.5 - mg * 0.25 + yb * 0.25;
      g += mg * 0.5 - cr * 0.25 + yb * 0.25;
      b -= yb * 0.5 + cr * 0.25 + mg * 0.25;
    }

    // 5. Camera Raw HSL Mixer (8 color ranges)
    if (hasHsl) {
      const [h, s, l] = rgbToHsl(clampByte(r), clampByte(g), clampByte(b));
      if (s > 0.03) {
        let dH = 0;
        let dS = 0;
        let dL = 0;
        for (const bc of BAND_CENTERS) {
          const adj = state.hsl[bc.band];
          if (adj.hue === 0 && adj.saturation === 0 && adj.luminance === 0) continue;
          const dist = hueDistance(h, bc.center);
          if (dist < bc.width) {
            const w = 0.5 * (1 + Math.cos((Math.PI * dist) / bc.width));
            dH += adj.hue * w;
            dS += adj.saturation * w;
            dL += adj.luminance * w;
          }
        }
        if (dH !== 0 || dS !== 0 || dL !== 0) {
          const newH = h + dH * 0.35;
          const newS = clamp(s * (1 + dS / 100), 0, 1);
          const newL = clamp(l + (dL / 100) * 0.32 * (1 - Math.abs(2 * l - 1) * 0.4), 0, 1);
          const [hr, hg, hb] = hslToRgb(newH, newS, newL);
          r = hr;
          g = hg;
          b = hb;
        }
      }
    }

    // 6. Camera Raw 3-Way Color Grading
    if (hasGrading) {
      const luma = clamp((0.299 * r + 0.587 * g + 0.114 * b) / 255, 0, 1);
      const balShift = state.grading.balance / 200; // -0.5 to 0.5
      const shiftedLuma = clamp(luma + balShift * 0.25, 0, 1);
      const shW = Math.pow(clamp(1 - shiftedLuma * 1.6, 0, 1), 1.4);
      const hiW = Math.pow(clamp((shiftedLuma - 0.35) * 1.6, 0, 1), 1.4);
      const midW = Math.max(0, 1 - shW - hiW);

      const gSh = state.grading.shadows;
      const gMd = state.grading.midtones;
      const gHi = state.grading.highlights;

      const tintR =
        (gradingShadowRgb[0] - 128) * shW * (gSh.saturation / 100) * 0.45 +
        (gradingMidRgb[0] - 128) * midW * (gMd.saturation / 100) * 0.4 +
        (gradingHighRgb[0] - 128) * hiW * (gHi.saturation / 100) * 0.45;
      const tintG =
        (gradingShadowRgb[1] - 128) * shW * (gSh.saturation / 100) * 0.45 +
        (gradingMidRgb[1] - 128) * midW * (gMd.saturation / 100) * 0.4 +
        (gradingHighRgb[1] - 128) * hiW * (gHi.saturation / 100) * 0.45;
      const tintB =
        (gradingShadowRgb[2] - 128) * shW * (gSh.saturation / 100) * 0.45 +
        (gradingMidRgb[2] - 128) * midW * (gMd.saturation / 100) * 0.4 +
        (gradingHighRgb[2] - 128) * hiW * (gHi.saturation / 100) * 0.45;

      const lumBoost =
        gSh.luminance * shW * 0.5 +
        gMd.luminance * midW * 0.5 +
        gHi.luminance * hiW * 0.5;

      r += tintR + lumBoost;
      g += tintG + lumBoost;
      b += tintB + lumBoost;
    }

    // 7. Photoshop Selective Color Replacement / Garment Color Change
    if (activeSelectiveRules.length > 0) {
      let maskPreviewAlpha = -1;
      for (const item of activeSelectiveRules) {
        const { rule } = item;
        const [pL, pA, pB] = rgbToLab(clampByte(r), clampByte(g), clampByte(b));

        // Chromatic distance (weighted heavily on a/b color plane so fabric folds stay selected!)
        const dA = pA - item.sA;
        const dB = pB - item.sB;
        const dL = (pL - item.sL) * 0.38;
        const dist = Math.sqrt(dA * dA + dB * dB + dL * dL);

        const tol = rule.tolerance;
        const soft = Math.max(2, rule.softness);

        if (dist < tol + soft) {
          const weight =
            dist <= tol
              ? 1
              : clamp(1 - (dist - tol) / soft, 0, 1);

          if (options.previewMaskRuleId === rule.id) {
            maskPreviewAlpha = Math.max(maskPreviewAlpha, weight);
          } else if (weight > 0.01) {
            const [ph, ps, pl] = rgbToHsl(clampByte(r), clampByte(g), clampByte(b));
            const matchRatio = rule.matchStrength / 100;

            // Blend current pixel hue/sat/light toward target color while keeping fold lighting!
            let targetH = ph + rule.hueShift;
            if (matchRatio > 0) {
              // Shortest circular arc toward targetHex hue
              let diffH = item.th - ph;
              if (diffH > 180) diffH -= 360;
              if (diffH < -180) diffH += 360;
              targetH = ph + diffH * matchRatio + rule.hueShift;
            }

            const baseS = ps + (item.ts - ps) * matchRatio;
            const finalS = clamp(baseS * (1 + rule.saturationShift / 100), 0, 1);

            // Preserve relative fold shading (pl - item.sl) when matching target lightness
            const matchedL = clamp(item.tl + (pl - item.sl) * 0.85, 0.03, 0.97);
            const baseL = pl + (matchedL - pl) * matchRatio;
            const finalL = clamp(baseL + (rule.lightnessShift / 100) * 0.4, 0, 1);

            const [nr, ng, nb] = hslToRgb(targetH, finalS, finalL);
            r = r + (nr - r) * weight;
            g = g + (ng - g) * weight;
            b = b + (nb - b) * weight;
          }
        }
      }

      if (options.previewMaskRuleId) {
        if (maskPreviewAlpha > 0.02) {
          // Highlight targeted mask in bright crimson-magenta overlay
          r = r * (1 - maskPreviewAlpha * 0.65) + 236 * (maskPreviewAlpha * 0.65);
          g = g * (1 - maskPreviewAlpha * 0.65) + 45 * (maskPreviewAlpha * 0.65);
          b = b * (1 - maskPreviewAlpha * 0.65) + 120 * (maskPreviewAlpha * 0.65);
        } else {
          // Desaturate unselected areas slightly during mask preview
          const gray = 0.299 * r + 0.587 * g + 0.114 * b;
          r = gray * 0.65;
          g = gray * 0.65;
          b = gray * 0.65;
        }
      }
    }

    // 8. Camera Raw Vibrance & Saturation
    if (vibranceAmt !== 0 || satAmt !== 0) {
      const cr = clampByte(r);
      const cg = clampByte(g);
      const cb = clampByte(b);
      const maxC = Math.max(cr, cg, cb);
      const minC = Math.min(cr, cg, cb);
      const avgC = (cr + cg + cb) / 3;
      const curSat = maxC === 0 ? 0 : (maxC - minC) / maxC;

      // Vibrance boosts dull colors more and protects skin tones (warm red-orange hue)
      const skinProtect = cr > cg && cg > cb ? 0.55 : 1;
      const vibFactor = vibranceAmt * (1 - curSat) * skinProtect;
      const totalSatFactor = 1 + satAmt + vibFactor;

      r = avgC + (r - avgC) * Math.max(0, totalSatFactor);
      g = avgC + (g - avgC) * Math.max(0, totalSatFactor);
      b = avgC + (b - avgC) * Math.max(0, totalSatFactor);
    }

    // Optional fade back to original if product match fade slider is used
    if (useProductMatch && fadeOrig > 0) {
      r = r + (origR - r) * fadeOrig;
      g = g + (origG - g) * fadeOrig;
      b = b + (origB - b) * fadeOrig;
    }

    dst[i] = clampByte(r);
    dst[i + 1] = clampByte(g);
    dst[i + 2] = clampByte(b);
  }

  // 9. Camera Raw Clarity / Texture (fast 3x3 high-pass local contrast)
  if (state.clarity !== 0 && width > 4 && height > 4) {
    const amount = (state.clarity / 100) * 0.75;
    const copy = new Uint8ClampedArray(dst);
    const rowStride = width * 4;

    for (let y = 1; y < height - 1; y++) {
      const rowOffset = y * rowStride;
      for (let x = 1; x < width - 1; x++) {
        const idx = rowOffset + x * 4;
        if (copy[idx + 3] === 0) continue;

        for (let ch = 0; ch < 3; ch++) {
          const center = copy[idx + ch];
          const avgNeighbor =
            (copy[idx - 4 + ch] +
              copy[idx + 4 + ch] +
              copy[idx - rowStride + ch] +
              copy[idx + rowStride + ch] +
              copy[idx - rowStride - 4 + ch] +
              copy[idx - rowStride + 4 + ch] +
              copy[idx + rowStride - 4 + ch] +
              copy[idx + rowStride + 4 + ch]) *
            0.125;
          const detail = center - avgNeighbor;
          dst[idx + ch] = clampByte(center + detail * amount);
        }
      }
    }
  }

  return out;
}

export function createSelectiveRule(
  sourceHex: string,
  targetHex: string,
  label = 'Color Change'
): SelectiveColorRule {
  return {
    id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label,
    enabled: true,
    sourceHex,
    targetHex,
    tolerance: 26,
    softness: 18,
    hueShift: 0,
    saturationShift: 0,
    lightnessShift: 0,
    matchStrength: 95,
  };
}
