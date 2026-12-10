export type HslBand =
  | 'reds'
  | 'oranges'
  | 'yellows'
  | 'greens'
  | 'aquas'
  | 'blues'
  | 'purples'
  | 'magentas';

export interface HslAdjustment {
  hue: number; // -100 to 100
  saturation: number; // -100 to 100
  luminance: number; // -100 to 100
}

export interface ColorBalanceTone {
  cyanRed: number; // -100 to 100
  magentaGreen: number; // -100 to 100
  yellowBlue: number; // -100 to 100
}

export interface ColorGradingWheel {
  hue: number; // 0 to 360
  saturation: number; // 0 to 100
  luminance: number; // -50 to 50
}

export interface SelectiveColorRule {
  id: string;
  label: string;
  enabled: boolean;
  sourceHex: string;
  targetHex: string;
  tolerance: number; // 5 to 90
  softness: number; // 0 to 60
  hueShift: number; // -180 to 180
  saturationShift: number; // -100 to 100
  lightnessShift: number; // -100 to 100
  matchStrength: number; // 0 to 100 (blends source toward exact targetHex)
}

export interface CurvePoints {
  rgb: [number, number][]; // normalized [x, y] from 0..255
  red: [number, number][];
  green: [number, number][];
  blue: [number, number][];
}

export interface ProductMatchSettings {
  enabled: boolean;
  colorIntensity: number; // 0 to 100
  luminanceMatch: number; // 0 to 100
  fadeOriginal: number; // 0 to 100
  neutralizeCast: boolean;
}

export interface ColorStudioState {
  // Camera Raw: Basic
  temperature: number; // -100 to 100
  tint: number; // -100 to 100
  exposure: number; // -2.0 to 2.0 (stored as -200 to 200 hundredths for precision)
  contrast: number; // -100 to 100
  highlights: number; // -100 to 100
  shadows: number; // -100 to 100
  whites: number; // -100 to 100
  blacks: number; // -100 to 100
  clarity: number; // -100 to 100
  dehaze: number; // -100 to 100
  vibrance: number; // -100 to 100
  saturation: number; // -100 to 100

  // Photoshop: Levels
  levelsBlack: number; // 0 to 200
  levelsGamma: number; // 20 to 300 (represents 0.20 to 3.00)
  levelsWhite: number; // 55 to 255

  // Photoshop: Tone Curve
  curves: CurvePoints;

  // Photoshop: Color Balance
  colorBalance: {
    shadows: ColorBalanceTone;
    midtones: ColorBalanceTone;
    highlights: ColorBalanceTone;
  };

  // Camera Raw: Color Mixer (HSL)
  hsl: Record<HslBand, HslAdjustment>;

  // Camera Raw: Color Grading (3-way)
  grading: {
    shadows: ColorGradingWheel;
    midtones: ColorGradingWheel;
    highlights: ColorGradingWheel;
    balance: number; // -100 to 100
  };

  // Photoshop: Selective Color Change / Garment Recolor
  selectiveRules: SelectiveColorRule[];

  // Product Color Match (Histogram / Lab transfer)
  productMatch: ProductMatchSettings;
}

export function createDefaultColorStudioState(): ColorStudioState {
  return {
    temperature: 0,
    tint: 0,
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    clarity: 0,
    dehaze: 0,
    vibrance: 0,
    saturation: 0,

    levelsBlack: 0,
    levelsGamma: 100,
    levelsWhite: 255,

    curves: {
      rgb: [
        [0, 0],
        [64, 64],
        [128, 128],
        [192, 192],
        [255, 255],
      ],
      red: [
        [0, 0],
        [128, 128],
        [255, 255],
      ],
      green: [
        [0, 0],
        [128, 128],
        [255, 255],
      ],
      blue: [
        [0, 0],
        [128, 128],
        [255, 255],
      ],
    },

    colorBalance: {
      shadows: { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 },
      midtones: { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 },
      highlights: { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 },
    },

    hsl: {
      reds: { hue: 0, saturation: 0, luminance: 0 },
      oranges: { hue: 0, saturation: 0, luminance: 0 },
      yellows: { hue: 0, saturation: 0, luminance: 0 },
      greens: { hue: 0, saturation: 0, luminance: 0 },
      aquas: { hue: 0, saturation: 0, luminance: 0 },
      blues: { hue: 0, saturation: 0, luminance: 0 },
      purples: { hue: 0, saturation: 0, luminance: 0 },
      magentas: { hue: 0, saturation: 0, luminance: 0 },
    },

    grading: {
      shadows: { hue: 215, saturation: 0, luminance: 0 },
      midtones: { hue: 40, saturation: 0, luminance: 0 },
      highlights: { hue: 45, saturation: 0, luminance: 0 },
      balance: 0,
    },

    selectiveRules: [],

    productMatch: {
      enabled: false,
      colorIntensity: 75,
      luminanceMatch: 45,
      fadeOriginal: 0,
      neutralizeCast: true,
    },
  };
}
