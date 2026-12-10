import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  SlidersHorizontal,
  Pipette,
  RotateCcw,
  Undo2,
  Redo2,
  Download,
  Check,
  X,
  Upload,
  Eye,
  SplitSquareHorizontal,
  Plus,
  Trash2,
  Sparkles,
  Sun,
  Palette,
  Activity,
  Crosshair,
  Loader2,
  Image as ImageIcon,
} from 'lucide-react';
import {
  ColorStudioState,
  HslBand,
  SelectiveColorRule,
  CurvePoints,
  createDefaultColorStudioState,
} from '../types/colorStudio';
import {
  applyColorStudio,
  computeHistogram,
  computeLabStats,
  extractDominantSwatches,
  calculateWhiteBalanceFromRgb,
  createSelectiveRule,
  buildCurveLut,
  rgbToHex,
  LabStats,
  HistogramData,
} from '../lib/colorEngine';

interface ColorStudioModalProps {
  imageUrl?: string | null;
  referenceImageUrl?: string | null;
  standalone?: boolean;
  onClose?: () => void;
  onApplyImage?: (updatedDataUrl: string) => void;
}

type EditorTab = 'camera-raw' | 'product-match' | 'color-change' | 'hsl-grading' | 'curves-levels';
type EyedropperMode = 'none' | 'wb' | 'selective-source' | 'match-target';
type CurveChannel = keyof CurvePoints;
type BalanceZone = 'shadows' | 'midtones' | 'highlights';

const HSL_BANDS: { id: HslBand; label: string; dotColor: string }[] = [
  { id: 'reds', label: 'Reds', dotColor: '#ef4444' },
  { id: 'oranges', label: 'Oranges', dotColor: '#f97316' },
  { id: 'yellows', label: 'Yellows', dotColor: '#eab308' },
  { id: 'greens', label: 'Greens', dotColor: '#22c55e' },
  { id: 'aquas', label: 'Aquas', dotColor: '#06b6d4' },
  { id: 'blues', label: 'Blues', dotColor: '#3b82f6' },
  { id: 'purples', label: 'Purples', dotColor: '#a855f7' },
  { id: 'magentas', label: 'Magentas', dotColor: '#ec4899' },
];

const QUICK_LOOKS: { name: string; patch: Partial<ColorStudioState> }[] = [
  {
    name: 'Natural Studio',
    patch: { exposure: 8, contrast: 8, shadows: 14, highlights: -12, clarity: 10, vibrance: 10 },
  },
  {
    name: 'Rich Catalog Pop',
    patch: { contrast: 16, highlights: -15, shadows: 18, whites: 10, clarity: 18, vibrance: 22, dehaze: 8 },
  },
  {
    name: 'Warm Golden Hour',
    patch: { temperature: 22, tint: 4, highlights: -18, shadows: 12, vibrance: 14 },
  },
  {
    name: 'Crisp Daylight Cool',
    patch: { temperature: -16, tint: -3, exposure: 10, whites: 12, clarity: 12, saturation: 5 },
  },
  {
    name: 'Soft Matte Editorial',
    patch: { contrast: -10, blacks: 22, highlights: -22, shadows: 20, saturation: -8 },
  },
];

function SliderRow({
  label,
  value,
  min,
  max,
  step = 1,
  formatVal,
  onChange,
  onCommit,
  gradientTrack,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  formatVal?: (v: number) => string;
  onChange: (v: number) => void;
  onCommit?: () => void;
  gradientTrack?: string;
}) {
  const display = formatVal ? formatVal(value) : value > 0 ? `+${value}` : `${value}`;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-gray-700 dark:text-gray-300 font-medium">{label}</span>
        <button
          type="button"
          onClick={() => {
            onChange(0);
            onCommit?.();
          }}
          title="Double or click to reset to 0"
          className="font-mono tabular-nums text-[11px] text-gray-500 dark:text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
        >
          {display}
        </button>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onMouseUp={() => onCommit?.()}
        onTouchEnd={() => onCommit?.()}
        style={gradientTrack ? { background: gradientTrack } : undefined}
        className={`w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-indigo-600 ${
          gradientTrack ? '' : 'bg-gray-200 dark:bg-gray-700'
        }`}
      />
    </div>
  );
}

export function ColorStudioModal({
  imageUrl,
  referenceImageUrl,
  standalone = false,
  onClose,
  onApplyImage,
}: ColorStudioModalProps) {
  const [activeImageSrc, setActiveImageSrc] = useState<string | null>(imageUrl || null);
  const [productRefSrc, setProductRefSrc] = useState<string | null>(referenceImageUrl || null);

  const [studioState, setStudioState] = useState<ColorStudioState>(() => createDefaultColorStudioState());
  const latestStateRef = useRef<ColorStudioState>(studioState);
  latestStateRef.current = studioState;
  const [history, setHistory] = useState<ColorStudioState[]>(() => [createDefaultColorStudioState()]);
  const [historyIdx, setHistoryIdx] = useState(0);

  const [activeTab, setActiveTab] = useState<EditorTab>('camera-raw');
  const [eyedropper, setEyedropper] = useState<EyedropperMode>('none');
  const [showSplitCompare, setShowSplitCompare] = useState(false);
  const [splitPercent, setSplitPercent] = useState(50);
  const [holdOriginal, setHoldOriginal] = useState(false);

  const [activeHslBand, setActiveHslBand] = useState<HslBand>('reds');
  const [activeCurveChannel, setActiveCurveChannel] = useState<CurveChannel>('rgb');
  const [activeBalanceZone, setActiveBalanceZone] = useState<BalanceZone>('midtones');

  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(null);
  const [previewMaskRuleId, setPreviewMaskRuleId] = useState<string | null>(null);

  // Sampled match colors for Product Color Match tab
  const [matchImageSampleHex, setMatchImageSampleHex] = useState<string>('#b91c1c');
  const [matchProductSampleHex, setMatchProductSampleHex] = useState<string>('#991b1b');
  const [pickingMatchSide, setPickingMatchSide] = useState<'image' | 'product' | null>(null);
  const [productSwatches, setProductSwatches] = useState<string[]>([]);

  const [histogram, setHistogram] = useState<HistogramData | null>(null);
  const [isProcessingExport, setIsProcessingExport] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Offscreen full-res & preview pixel buffers
  const fullImgElementRef = useRef<HTMLImageElement | null>(null);
  const previewSourceDataRef = useRef<ImageData | null>(null);
  const previewSrcStatsRef = useRef<LabStats | null>(null);
  const productRefDataRef = useRef<ImageData | null>(null);
  const productRefStatsRef = useRef<LabStats | null>(null);

  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const productCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const uploadSourceInputRef = useRef<HTMLInputElement | null>(null);
  const uploadProductInputRef = useRef<HTMLInputElement | null>(null);
  const curveSvgRef = useRef<SVGSVGElement | null>(null);
  const [draggingCurvePointIdx, setDraggingCurvePointIdx] = useState<number | null>(null);

  useEffect(() => {
    if (imageUrl) setActiveImageSrc(imageUrl);
  }, [imageUrl]);

  useEffect(() => {
    if (referenceImageUrl) setProductRefSrc(referenceImageUrl);
  }, [referenceImageUrl]);

  useEffect(() => {
    if (!statusMessage) return;
    const t = setTimeout(() => setStatusMessage(null), 4000);
    return () => clearTimeout(t);
  }, [statusMessage]);

  const commitHistory = useCallback(
    (explicitState?: ColorStudioState) => {
      const targetState = explicitState || latestStateRef.current;
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIdx + 1);
        const updated = [...sliced, targetState].slice(-30);
        setHistoryIdx(updated.length - 1);
        return updated;
      });
    },
    [historyIdx]
  );

  const updateStudio = useCallback((updater: (prev: ColorStudioState) => ColorStudioState, record = false) => {
    setStudioState((prev) => {
      const next = updater(prev);
      latestStateRef.current = next;
      if (record) {
        setHistory((hPrev) => {
          const sliced = hPrev.slice(0, historyIdx + 1);
          const updated = [...sliced, next].slice(-30);
          setHistoryIdx(updated.length - 1);
          return updated;
        });
      }
      return next;
    });
  }, [historyIdx]);

  const handleUndo = () => {
    if (historyIdx <= 0) return;
    const nextIdx = historyIdx - 1;
    setHistoryIdx(nextIdx);
    setStudioState(history[nextIdx]);
  };

  const handleRedo = () => {
    if (historyIdx >= history.length - 1) return;
    const nextIdx = historyIdx + 1;
    setHistoryIdx(nextIdx);
    setStudioState(history[nextIdx]);
  };

  const handleResetAll = () => {
    const def = createDefaultColorStudioState();
    setStudioState(def);
    commitHistory(def);
    setPreviewMaskRuleId(null);
    setSelectedRuleId(null);
    setStatusMessage('All Photoshop & Camera Raw adjustments reset.');
  };

  // Load main image into preview buffer (max 900px) and keep original Image ref for full-res export
  useEffect(() => {
    if (!activeImageSrc) {
      previewSourceDataRef.current = null;
      fullImgElementRef.current = null;
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      fullImgElementRef.current = img;
      const maxDim = 900;
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }

      const offscreen = document.createElement('canvas');
      offscreen.width = w;
      offscreen.height = h;
      const ctx = offscreen.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h);
      previewSourceDataRef.current = data;
      previewSrcStatsRef.current = computeLabStats(data);

      // Draw original comparison canvas
      if (originalCanvasRef.current) {
        originalCanvasRef.current.width = w;
        originalCanvasRef.current.height = h;
        const octx = originalCanvasRef.current.getContext('2d');
        octx?.putImageData(data, 0, 0);
      }

      // Trigger immediate render
      renderPreview(data, studioState);
    };
    img.src = activeImageSrc;
  }, [activeImageSrc]);

  // Load Product Reference photo for Lab matching + swatch extraction
  useEffect(() => {
    if (!productRefSrc) {
      productRefDataRef.current = null;
      productRefStatsRef.current = null;
      setProductSwatches([]);
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const maxDim = 420;
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      productRefDataRef.current = imgData;
      productRefStatsRef.current = computeLabStats(imgData);
      const swatches = extractDominantSwatches(imgData, 6);
      setProductSwatches(swatches);
      if (swatches.length > 0) {
        setMatchProductSampleHex(swatches[0]);
      }

      if (productCanvasRef.current) {
        productCanvasRef.current.width = w;
        productCanvasRef.current.height = h;
        const pctx = productCanvasRef.current.getContext('2d');
        pctx?.putImageData(imgData, 0, 0);
      }
    };
    img.src = productRefSrc;
  }, [productRefSrc]);

  const renderPreview = useCallback(
    (srcData: ImageData, st: ColorStudioState) => {
      const canvas = displayCanvasRef.current;
      if (!canvas) return;
      canvas.width = srcData.width;
      canvas.height = srcData.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const processed = applyColorStudio(srcData, st, {
        srcStats: previewSrcStatsRef.current,
        refStats: productRefStatsRef.current,
        previewMaskRuleId,
      });
      ctx.putImageData(processed, 0, 0);
      setHistogram(computeHistogram(processed, 64));
    },
    [previewMaskRuleId]
  );

  // Re-render canvas smoothly via requestAnimationFrame when parameters change
  useEffect(() => {
    const src = previewSourceDataRef.current;
    if (!src) return;
    const raf = requestAnimationFrame(() => {
      renderPreview(src, studioState);
    });
    return () => cancelAnimationFrame(raf);
  }, [studioState, previewMaskRuleId, renderPreview]);

  // Sample pixel color from main canvas
  const handleMainCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (eyedropper === 'none' && pickingMatchSide !== 'image') return;
    const canvas = displayCanvasRef.current;
    const srcData = previewSourceDataRef.current;
    if (!canvas || !srcData) return;

    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(srcData.width - 1, Math.floor(((e.clientX - rect.left) / rect.width) * srcData.width)));
    const y = Math.max(0, Math.min(srcData.height - 1, Math.floor(((e.clientY - rect.top) / rect.height) * srcData.height)));
    const idx = (y * srcData.width + x) * 4;

    // Sample from original source data for accurate color targeting
    const r = srcData.data[idx];
    const g = srcData.data[idx + 1];
    const b = srcData.data[idx + 2];
    const pickedHex = rgbToHex(r, g, b);

    if (eyedropper === 'wb') {
      const wb = calculateWhiteBalanceFromRgb(r, g, b);
      updateStudio((prev) => ({ ...prev, temperature: wb.temperature, tint: wb.tint }), true);
      setEyedropper('none');
      setStatusMessage(`White Balance sampled (${pickedHex}): Temp ${wb.temperature > 0 ? '+' : ''}${wb.temperature}, Tint ${wb.tint > 0 ? '+' : ''}${wb.tint}`);
    } else if (eyedropper === 'selective-source') {
      if (selectedRuleId) {
        updateStudio(
          (prev) => ({
            ...prev,
            selectiveRules: prev.selectiveRules.map((rule) =>
              rule.id === selectedRuleId ? { ...rule, sourceHex: pickedHex } : rule
            ),
          }),
          true
        );
      } else {
        const newRule = createSelectiveRule(pickedHex, pickedHex, `Target #${studioState.selectiveRules.length + 1}`);
        updateStudio(
          (prev) => ({ ...prev, selectiveRules: [...prev.selectiveRules, newRule] }),
          true
        );
        setSelectedRuleId(newRule.id);
      }
      setEyedropper('none');
      setStatusMessage(`Selected image color ${pickedHex}. Choose your new target color below!`);
    } else if (pickingMatchSide === 'image' || eyedropper === 'match-target') {
      setMatchImageSampleHex(pickedHex);
      setPickingMatchSide(null);
      setEyedropper('none');
      setStatusMessage(`Generated image color sampled: ${pickedHex}`);
    }
  };

  // Sample pixel color from Product Reference canvas
  const handleProductCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = productCanvasRef.current;
    const refData = productRefDataRef.current;
    if (!canvas || !refData) return;

    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(refData.width - 1, Math.floor(((e.clientX - rect.left) / rect.width) * refData.width)));
    const y = Math.max(0, Math.min(refData.height - 1, Math.floor(((e.clientY - rect.top) / rect.height) * refData.height)));
    const idx = (y * refData.width + x) * 4;
    const pickedHex = rgbToHex(refData.data[idx], refData.data[idx + 1], refData.data[idx + 2]);
    setMatchProductSampleHex(pickedHex);
    setPickingMatchSide(null);
    setStatusMessage(`Product color sampled: ${pickedHex}`);
  };

  // Apply Exact Targeted Product Color Match rule
  const handleApplyTargetedProductMatch = () => {
    const existingIdx = studioState.selectiveRules.findIndex((r) => r.label === 'Product Exact Match');
    if (existingIdx >= 0) {
      const targetId = studioState.selectiveRules[existingIdx].id;
      updateStudio(
        (prev) => ({
          ...prev,
          selectiveRules: prev.selectiveRules.map((r) =>
            r.id === targetId
              ? { ...r, enabled: true, sourceHex: matchImageSampleHex, targetHex: matchProductSampleHex, matchStrength: 96 }
              : r
          ),
        }),
        true
      );
      setSelectedRuleId(targetId);
    } else {
      const rule = createSelectiveRule(matchImageSampleHex, matchProductSampleHex, 'Product Exact Match');
      updateStudio((prev) => ({ ...prev, selectiveRules: [...prev.selectiveRules, rule] }), true);
      setSelectedRuleId(rule.id);
    }
    setStatusMessage(`Matched ${matchImageSampleHex} -> ${matchProductSampleHex} (Product Color)!`);
  };

  // Upload custom image in standalone mode
  const handleUploadSourceImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setActiveImageSrc(reader.result as string);
      handleResetAll();
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleUploadProductRef = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setProductRefSrc(reader.result as string);
      setStatusMessage('Product reference photo loaded for color matching.');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Full-resolution pixel render for Apply / Download
  const renderFullResolutionDataUrl = async (): Promise<string | null> => {
    const img = fullImgElementRef.current;
    if (!img) return null;

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, w, h);
    const fullData = ctx.getImageData(0, 0, w, h);
    const fullSrcStats = studioState.productMatch.enabled ? computeLabStats(fullData) : null;

    const processed = applyColorStudio(fullData, studioState, {
      srcStats: fullSrcStats,
      refStats: productRefStatsRef.current,
      previewMaskRuleId: null,
    });
    ctx.putImageData(processed, 0, 0);
    return canvas.toDataURL('image/png');
  };

  const handleApplyAndClose = async () => {
    if (!onApplyImage) return;
    setIsProcessingExport(true);
    try {
      const outUrl = await renderFullResolutionDataUrl();
      if (outUrl) {
        onApplyImage(outUrl);
      }
    } finally {
      setIsProcessingExport(false);
    }
  };

  const handleDownloadCorrected = async () => {
    setIsProcessingExport(true);
    try {
      const outUrl = await renderFullResolutionDataUrl();
      if (!outUrl) return;
      const a = document.createElement('a');
      a.href = outUrl;
      a.download = `AI-ColorStudio-Edited-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setStatusMessage('Color-corrected high-resolution PNG downloaded!');
    } finally {
      setIsProcessingExport(false);
    }
  };

  // Tone curve SVG drag handling
  const currentCurvePts = studioState.curves[activeCurveChannel];
  const currentCurveLut = buildCurveLut(currentCurvePts);
  const curvePolylinePoints = Array.from({ length: 65 }, (_, idx) => {
    const xVal = Math.min(255, idx * 4);
    const yVal = currentCurveLut[xVal];
    const svgX = (xVal / 255) * 200;
    const svgY = 200 - (yVal / 255) * 200;
    return `${svgX.toFixed(1)},${svgY.toFixed(1)}`;
  }).join(' ');

  const handleCurvePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingCurvePointIdx === null || !curveSvgRef.current) return;
    const rect = curveSvgRef.current.getBoundingClientRect();
    const rawX = Math.round(((e.clientX - rect.left) / rect.width) * 255);
    const rawY = Math.round((1 - (e.clientY - rect.top) / rect.height) * 255);

    const clampedY = Math.max(0, Math.min(255, rawY));
    updateStudio((prev) => {
      const pts = [...prev.curves[activeCurveChannel]] as [number, number][];
      const idx = draggingCurvePointIdx;
      const isEndpoint = idx === 0 || idx === pts.length - 1;
      const minX = idx === 0 ? 0 : pts[idx - 1][0] + 6;
      const maxX = idx === pts.length - 1 ? 255 : pts[idx + 1][0] - 6;
      const nextX = isEndpoint ? pts[idx][0] : Math.max(minX, Math.min(maxX, rawX));
      pts[idx] = [nextX, clampedY];
      return {
        ...prev,
        curves: {
          ...prev.curves,
          [activeCurveChannel]: pts,
        },
      };
    });
  };

  const selectedRule = studioState.selectiveRules.find((r) => r.id === selectedRuleId) || studioState.selectiveRules[0] || null;

  const wrapperClasses = standalone
    ? 'flex-1 h-full flex flex-col bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 overflow-hidden'
    : 'fixed inset-0 z-50 bg-gray-950/90 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4';

  const containerClasses = standalone
    ? 'flex-1 flex flex-col h-full overflow-hidden'
    : 'w-full max-w-[1440px] h-[94vh] bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden';

  return (
    <div className={wrapperClasses}>
      <div className={containerClasses}>
        {/* Top Photoshop / Camera Raw Bar */}
        <header className="px-4 sm:px-6 py-3 border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <SlidersHorizontal className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <div>
              <h2 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white tracking-tight whitespace-nowrap">
                Photoshop & Camera Raw Studio
              </h2>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 hidden sm:block">
                Color Correction · Garment/Product Color Change · Exact Product Color Match
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => uploadSourceInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-xs font-medium text-gray-700 dark:text-gray-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{activeImageSrc ? 'Change Image' : 'Upload Image'}</span>
            </button>
            <input
              ref={uploadSourceInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleUploadSourceImage}
            />

            <button
              type="button"
              onClick={handleUndo}
              disabled={historyIdx <= 0}
              className="p-2 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-40 cursor-pointer"
              title="Undo"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={historyIdx >= history.length - 1}
              className="p-2 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-40 cursor-pointer"
              title="Redo"
            >
              <Redo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleResetAll}
              className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-xs font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSplitCompare((v) => !v)}
              disabled={!activeImageSrc}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                showSplitCompare
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
              }`}
            >
              <SplitSquareHorizontal className="w-3.5 h-3.5" />
              <span>Split Compare</span>
            </button>

            <button
              type="button"
              onMouseDown={() => setHoldOriginal(true)}
              onMouseUp={() => setHoldOriginal(false)}
              onMouseLeave={() => setHoldOriginal(false)}
              onTouchStart={() => setHoldOriginal(true)}
              onTouchEnd={() => setHoldOriginal(false)}
              disabled={!activeImageSrc}
              className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-xs font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              title="Hold to view original unedited image"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Hold Original</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadCorrected}
              disabled={!activeImageSrc || isProcessingExport}
              className="px-3.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 hover:opacity-90 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
            >
              {isProcessingExport ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>Download PNG</span>
            </button>

            {onApplyImage && (
              <button
                type="button"
                onClick={handleApplyAndClose}
                disabled={!activeImageSrc || isProcessingExport}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                {isProcessingExport ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>Apply to Preview</span>
              </button>
            )}

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </header>

        {/* Main Workspace Split */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
          {/* LEFT: Live Image Canvas Stage */}
          <div className="lg:col-span-7 xl:col-span-8 bg-gray-100 dark:bg-gray-950 flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-hidden min-h-[340px]">
            {/* Eyedropper / Status HUD */}
            {(eyedropper !== 'none' || pickingMatchSide === 'image' || statusMessage) && (
              <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 bg-gray-900/90 text-white px-4 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 shadow-lg">
                {eyedropper !== 'none' || pickingMatchSide === 'image' ? (
                  <>
                    <Pipette className="w-4 h-4 text-amber-400" />
                    <span>
                      {eyedropper === 'wb'
                        ? 'Click any neutral white or gray spot on the image for Auto White Balance'
                        : eyedropper === 'selective-source'
                          ? 'Click the exact garment or product color on the image you want to change'
                          : 'Click on the generated image color you want to match with your product'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEyedropper('none');
                        setPickingMatchSide(null);
                      }}
                      className="text-gray-300 hover:text-white underline ml-1 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <span>{statusMessage}</span>
                )}
              </div>
            )}

            {!activeImageSrc ? (
              <div
                onClick={() => uploadSourceInputRef.current?.click()}
                className="border-2 border-dashed border-gray-300 dark:border-gray-700 rounded-2xl p-10 text-center space-y-3 cursor-pointer hover:border-indigo-500 transition-colors max-w-md"
              >
                <div className="w-12 h-12 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 flex items-center justify-center mx-auto text-gray-500">
                  <ImageIcon className="w-6 h-6" />
                </div>
                <p className="text-sm font-bold text-gray-800 dark:text-gray-200">
                  Color Correction & Camera Raw ke liye Image Upload Karein
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Ya Studio / Create me image generate karne ke baad seedha "Color & Camera Raw" button dabayein.
                </p>
              </div>
            ) : (
              <div className="relative max-w-full max-h-full flex items-center justify-center select-none">
                <div className="relative rounded-xl overflow-hidden border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-lg">
                  {/* Processed live canvas */}
                  <canvas
                    ref={displayCanvasRef}
                    onClick={handleMainCanvasClick}
                    className={`max-w-full max-h-[72vh] w-auto h-auto object-contain block ${
                      eyedropper !== 'none' || pickingMatchSide === 'image' ? 'cursor-crosshair' : 'cursor-default'
                    }`}
                  />

                  {/* Original canvas (shown on Hold Original OR Split Compare) */}
                  <canvas
                    ref={originalCanvasRef}
                    style={{
                      clipPath: holdOriginal
                        ? 'inset(0 0 0 0)'
                        : showSplitCompare
                          ? `inset(0 ${100 - splitPercent}% 0 0)`
                          : 'inset(0 100% 0 0)',
                    }}
                    className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                  />

                  {showSplitCompare && !holdOriginal && (
                    <>
                      <div
                        style={{ left: `${splitPercent}%` }}
                        className="absolute top-0 bottom-0 w-0.5 bg-white shadow pointer-events-none"
                      />
                      <span className="absolute bottom-3 left-3 px-2 py-0.5 rounded bg-black/70 text-[10px] font-semibold text-white pointer-events-none">
                        Before
                      </span>
                      <span className="absolute bottom-3 right-3 px-2 py-0.5 rounded bg-indigo-600/85 text-[10px] font-semibold text-white pointer-events-none">
                        After (Edited)
                      </span>
                    </>
                  )}
                  {holdOriginal && (
                    <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded bg-black/80 text-xs font-semibold text-white pointer-events-none">
                      Original Image
                    </span>
                  )}
                </div>
              </div>
            )}

            {showSplitCompare && activeImageSrc && (
              <div className="mt-3 w-full max-w-sm flex items-center gap-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 px-4 py-2 rounded-xl">
                <span className="text-[11px] font-medium text-gray-500 whitespace-nowrap">Split Line</span>
                <input
                  type="range"
                  min={5}
                  max={95}
                  value={splitPercent}
                  onChange={(e) => setSplitPercent(Number(e.target.value))}
                  className="flex-1 h-1.5 accent-indigo-600 cursor-pointer"
                />
                <span className="text-[11px] font-mono tabular-nums text-gray-600 dark:text-gray-300">
                  {splitPercent}%
                </span>
              </div>
            )}
          </div>

          {/* RIGHT: Photoshop & Camera Raw Control Inspector */}
          <aside className="lg:col-span-5 xl:col-span-4 bg-white dark:bg-gray-900 border-l border-gray-200 dark:border-gray-800 flex flex-col min-h-0">
            {/* Live RGB Histogram */}
            <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/60 shrink-0">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-semibold text-gray-600 dark:text-gray-400">
                  Live RGB Histogram
                </span>
                <div className="flex items-center gap-2 text-[10px] font-mono tabular-nums text-gray-500">
                  <span>Temp {studioState.temperature > 0 ? `+${studioState.temperature}` : studioState.temperature}</span>
                  <span>·</span>
                  <span>Exp {(studioState.exposure / 100).toFixed(2)} EV</span>
                </div>
              </div>
              <div className="h-14 w-full bg-gray-900 rounded-lg border border-gray-800 overflow-hidden p-1">
                {histogram ? (
                  <svg viewBox="0 0 64 40" preserveAspectRatio="none" className="w-full h-full">
                    {(['r', 'g', 'b', 'luma'] as const).map((ch) => {
                      const arr = histogram[ch];
                      const stroke =
                        ch === 'r'
                          ? 'rgba(239,68,68,0.65)'
                          : ch === 'g'
                            ? 'rgba(34,197,94,0.65)'
                            : ch === 'b'
                              ? 'rgba(59,130,246,0.65)'
                              : 'rgba(255,255,255,0.45)';
                      const pts = arr
                        .map((val, i) => {
                          const h = Math.min(38, (val / histogram.maxCount) * 38);
                          return `${i},${40 - h}`;
                        })
                        .join(' ');
                      return (
                        <polyline
                          key={ch}
                          fill="none"
                          stroke={stroke}
                          strokeWidth="1"
                          points={pts}
                        />
                      );
                    })}
                  </svg>
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[10px] text-gray-500">
                    No image loaded
                  </div>
                )}
              </div>
            </div>

            {/* Tool Tabs */}
            <div className="px-3 py-2 border-b border-gray-200 dark:border-gray-800 flex items-center gap-1 overflow-x-auto shrink-0">
              {(
                [
                  { id: 'camera-raw', label: 'Camera Raw', icon: Sun },
                  { id: 'product-match', label: 'Product Match', icon: Sparkles },
                  { id: 'color-change', label: 'Color Change', icon: Palette },
                  { id: 'hsl-grading', label: 'HSL & Grade', icon: SlidersHorizontal },
                  { id: 'curves-levels', label: 'Curves & Levels', icon: Activity },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      if (tab.id !== 'color-change') setPreviewMaskRuleId(null);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Scrollable Inspector Controls */}
            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {/* TAB 1: CAMERA RAW */}
              {activeTab === 'camera-raw' && (
                <div className="space-y-5">
                  {/* Quick Looks */}
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Quick Studio Looks
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_LOOKS.map((look) => (
                        <button
                          key={look.name}
                          type="button"
                          onClick={() =>
                            updateStudio(
                              () => ({ ...createDefaultColorStudioState(), ...look.patch }),
                              true
                            )
                          }
                          className="px-2.5 py-1 rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 hover:border-indigo-500 text-[11px] font-medium text-gray-700 dark:text-gray-300 cursor-pointer"
                        >
                          {look.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* White Balance */}
                  <div className="space-y-3 pt-3 border-t border-gray-100 dark:border-gray-800">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-gray-900 dark:text-white">White Balance</span>
                      <button
                        type="button"
                        onClick={() => setEyedropper((m) => (m === 'wb' ? 'none' : 'wb'))}
                        className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                          eyedropper === 'wb'
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
                        }`}
                      >
                        <Pipette className="w-3 h-3" />
                        WB Eyedropper
                      </button>
                    </div>
                    <SliderRow
                      label="Temperature"
                      value={studioState.temperature}
                      min={-100}
                      max={100}
                      gradientTrack="linear-gradient(to right, #3b82f6, #e5e7eb, #f59e0b)"
                      onChange={(v) => updateStudio((p) => ({ ...p, temperature: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Tint"
                      value={studioState.tint}
                      min={-100}
                      max={100}
                      gradientTrack="linear-gradient(to right, #22c55e, #e5e7eb, #ec4899)"
                      onChange={(v) => updateStudio((p) => ({ ...p, tint: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                  </div>

                  {/* Tone (Camera Raw Basic) */}
                  <div className="space-y-3 pt-3 border-t border-gray-100 dark:border-gray-800">
                    <span className="text-xs font-bold text-gray-900 dark:text-white block">Light & Tone</span>
                    <SliderRow
                      label="Exposure"
                      value={studioState.exposure}
                      min={-200}
                      max={200}
                      formatVal={(v) => `${v >= 0 ? '+' : ''}${(v / 100).toFixed(2)} EV`}
                      onChange={(v) => updateStudio((p) => ({ ...p, exposure: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Contrast"
                      value={studioState.contrast}
                      min={-100}
                      max={100}
                      onChange={(v) => updateStudio((p) => ({ ...p, contrast: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Highlights"
                      value={studioState.highlights}
                      min={-100}
                      max={100}
                      onChange={(v) => updateStudio((p) => ({ ...p, highlights: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Shadows"
                      value={studioState.shadows}
                      min={-100}
                      max={100}
                      onChange={(v) => updateStudio((p) => ({ ...p, shadows: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Whites"
                      value={studioState.whites}
                      min={-100}
                      max={100}
                      onChange={(v) => updateStudio((p) => ({ ...p, whites: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Blacks"
                      value={studioState.blacks}
                      min={-100}
                      max={100}
                      onChange={(v) => updateStudio((p) => ({ ...p, blacks: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                  </div>

                  {/* Presence */}
                  <div className="space-y-3 pt-3 border-t border-gray-100 dark:border-gray-800">
                    <span className="text-xs font-bold text-gray-900 dark:text-white block">Presence & Detail</span>
                    <SliderRow
                      label="Clarity / Texture"
                      value={studioState.clarity}
                      min={-100}
                      max={100}
                      onChange={(v) => updateStudio((p) => ({ ...p, clarity: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Dehaze"
                      value={studioState.dehaze}
                      min={-100}
                      max={100}
                      onChange={(v) => updateStudio((p) => ({ ...p, dehaze: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Vibrance (Skin-Safe)"
                      value={studioState.vibrance}
                      min={-100}
                      max={100}
                      onChange={(v) => updateStudio((p) => ({ ...p, vibrance: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Saturation"
                      value={studioState.saturation}
                      min={-100}
                      max={100}
                      onChange={(v) => updateStudio((p) => ({ ...p, saturation: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                  </div>
                </div>
              )}

              {/* TAB 2: PRODUCT COLOR MATCH */}
              {activeTab === 'product-match' && (
                <div className="space-y-5">
                  <div className="space-y-1">
                    <h3 className="text-xs font-bold text-gray-900 dark:text-white">
                      Match Image Color With Real Product Photo
                    </h3>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      Apne original product ya kapde ki photo upload karein aur generated image ka color bilkul product se match karein.
                    </p>
                  </div>

                  {/* Product Photo Uploader + Clickable Reference Canvas */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                        Reference Product Photo
                      </span>
                      <button
                        type="button"
                        onClick={() => uploadProductInputRef.current?.click()}
                        className="px-2.5 py-1 rounded-md border border-gray-200 dark:border-gray-700 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer flex items-center gap-1"
                      >
                        <Upload className="w-3 h-3" />
                        {productRefSrc ? 'Change Product Photo' : 'Upload Product Photo'}
                      </button>
                      <input
                        ref={uploadProductInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleUploadProductRef}
                      />
                    </div>

                    {productRefSrc ? (
                      <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 p-2 space-y-2">
                        <canvas
                          ref={productCanvasRef}
                          onClick={handleProductCanvasClick}
                          title="Click anywhere on your product to sample its exact color"
                          className="w-full max-h-44 object-contain rounded-lg cursor-crosshair block mx-auto"
                        />
                        <p className="text-[10px] text-gray-500 text-center">
                          Click anywhere on your product photo above to pick its exact shade.
                        </p>
                      </div>
                    ) : (
                      <div
                        onClick={() => uploadProductInputRef.current?.click()}
                        className="border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-xl p-6 text-center cursor-pointer hover:border-indigo-500 transition-colors"
                      >
                        <Upload className="w-5 h-5 text-gray-400 mx-auto mb-1.5" />
                        <p className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                          Upload Original Product / Saree / Fabric Photo
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Extracted Product Swatches */}
                  {productSwatches.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-semibold text-gray-600 dark:text-gray-400 block">
                        Detected Product Colors (Click to select):
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {productSwatches.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => setMatchProductSampleHex(hex)}
                            className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-mono cursor-pointer ${
                              matchProductSampleHex === hex
                                ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/40'
                                : 'border-gray-200 dark:border-gray-700'
                            }`}
                          >
                            <span
                              style={{ backgroundColor: hex }}
                              className="w-3.5 h-3.5 rounded-sm border border-black/15"
                            />
                            <span>{hex}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Method A: Targeted Exact Fabric/Product Color Match */}
                  <div className="p-3.5 rounded-xl border border-gray-200 dark:border-gray-700 space-y-3">
                    <span className="text-xs font-bold text-gray-900 dark:text-white block">
                      1. Exact Spot-to-Spot Color Match
                    </span>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold text-gray-500 block">
                          From Generated Image
                        </span>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={matchImageSampleHex}
                            onChange={(e) => setMatchImageSampleHex(e.target.value)}
                            className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setPickingMatchSide('image');
                              setEyedropper('match-target');
                            }}
                            className={`flex-1 py-1.5 px-2 rounded-md border text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                              pickingMatchSide === 'image'
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                            }`}
                          >
                            <Crosshair className="w-3 h-3" /> Pick
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold text-gray-500 block">
                          Target Product Color
                        </span>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={matchProductSampleHex}
                            onChange={(e) => setMatchProductSampleHex(e.target.value)}
                            className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent"
                          />
                          <span className="text-[11px] font-mono text-gray-600 dark:text-gray-300">
                            {matchProductSampleHex}
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!activeImageSrc}
                      onClick={handleApplyTargetedProductMatch}
                      className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
                    >
                      Apply Exact Color Match to Area
                    </button>
                  </div>

                  {/* Method B: Photoshop Lab Histogram Match Color */}
                  <div className="p-3.5 rounded-xl border border-gray-200 dark:border-gray-700 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-gray-900 dark:text-white">
                        2. Global Match Color & Lighting (Lab Transfer)
                      </span>
                      <input
                        type="checkbox"
                        checked={studioState.productMatch.enabled}
                        disabled={!productRefSrc}
                        onChange={(e) =>
                          updateStudio(
                            (p) => ({
                              ...p,
                              productMatch: { ...p.productMatch, enabled: e.target.checked },
                            }),
                            true
                          )
                        }
                        className="w-4 h-4 rounded text-indigo-600 cursor-pointer"
                      />
                    </div>

                    <SliderRow
                      label="Color Intensity"
                      value={studioState.productMatch.colorIntensity}
                      min={0}
                      max={100}
                      formatVal={(v) => `${v}%`}
                      onChange={(v) =>
                        updateStudio((p) => ({
                          ...p,
                          productMatch: { ...p.productMatch, enabled: Boolean(productRefSrc), colorIntensity: v },
                        }))
                      }
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Luminance / Exposure Match"
                      value={studioState.productMatch.luminanceMatch}
                      min={0}
                      max={100}
                      formatVal={(v) => `${v}%`}
                      onChange={(v) =>
                        updateStudio((p) => ({
                          ...p,
                          productMatch: { ...p.productMatch, enabled: Boolean(productRefSrc), luminanceMatch: v },
                        }))
                      }
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Fade Toward Original"
                      value={studioState.productMatch.fadeOriginal}
                      min={0}
                      max={100}
                      formatVal={(v) => `${v}%`}
                      onChange={(v) =>
                        updateStudio((p) => ({
                          ...p,
                          productMatch: { ...p.productMatch, enabled: Boolean(productRefSrc), fadeOriginal: v },
                        }))
                      }
                      onCommit={() => commitHistory(studioState)}
                    />
                    <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={studioState.productMatch.neutralizeCast}
                        onChange={(e) =>
                          updateStudio(
                            (p) => ({
                              ...p,
                              productMatch: { ...p.productMatch, neutralizeCast: e.target.checked },
                            }),
                            true
                          )
                        }
                        className="w-4 h-4 rounded text-indigo-600"
                      />
                      <span>Neutralize AI color cast</span>
                    </label>
                  </div>
                </div>
              )}

              {/* TAB 3: SELECTIVE COLOR CHANGE (PHOTOSHOP REPLACE COLOR) */}
              {activeTab === 'color-change' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-gray-900 dark:text-white">
                        Selective Color Change (Photoshop Replace Color)
                      </h3>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">
                        Kisi bhi kapde, border, ya product ka color bina skin tone ya background badle change karein.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEyedropper('selective-source')}
                      className={`flex-1 py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                        eyedropper === 'selective-source'
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800'
                      }`}
                    >
                      <Pipette className="w-3.5 h-3.5" />
                      Pick Color from Image
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const rule = createSelectiveRule(
                          '#dc2626',
                          '#1d4ed8',
                          `Color Rule #${studioState.selectiveRules.length + 1}`
                        );
                        updateStudio((p) => ({ ...p, selectiveRules: [...p.selectiveRules, rule] }), true);
                        setSelectedRuleId(rule.id);
                      }}
                      className="py-2 px-3 rounded-lg bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Rule
                    </button>
                  </div>

                  {/* Rule List */}
                  {studioState.selectiveRules.length > 0 && (
                    <div className="space-y-1.5">
                      {studioState.selectiveRules.map((rule) => {
                        const active = selectedRule?.id === rule.id;
                        return (
                          <div
                            key={rule.id}
                            onClick={() => setSelectedRuleId(rule.id)}
                            className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-2 cursor-pointer ${
                              active
                                ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/30'
                                : 'border-gray-200 dark:border-gray-700'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={rule.enabled}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) =>
                                  updateStudio(
                                    (p) => ({
                                      ...p,
                                      selectiveRules: p.selectiveRules.map((r) =>
                                        r.id === rule.id ? { ...r, enabled: e.target.checked } : r
                                      ),
                                    }),
                                    true
                                  )
                                }
                                className="w-3.5 h-3.5 rounded text-indigo-600"
                              />
                              <span
                                style={{ backgroundColor: rule.sourceHex }}
                                className="w-3.5 h-3.5 rounded-sm border border-black/20 shrink-0"
                              />
                              <span className="text-[10px] text-gray-400">→</span>
                              <span
                                style={{ backgroundColor: rule.targetHex }}
                                className="w-3.5 h-3.5 rounded-sm border border-black/20 shrink-0"
                              />
                              <span className="text-xs font-medium truncate">{rule.label}</span>
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateStudio(
                                  (p) => ({
                                    ...p,
                                    selectiveRules: p.selectiveRules.filter((r) => r.id !== rule.id),
                                  }),
                                  true
                                );
                                if (previewMaskRuleId === rule.id) setPreviewMaskRuleId(null);
                              }}
                              className="p-1 text-gray-400 hover:text-red-500 cursor-pointer"
                              title="Delete Rule"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Selected Rule Sliders */}
                  {selectedRule ? (
                    <div className="space-y-3 pt-2 border-t border-gray-100 dark:border-gray-800">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-gray-500 uppercase">Source Color</span>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={selectedRule.sourceHex}
                              onChange={(e) =>
                                updateStudio((p) => ({
                                  ...p,
                                  selectiveRules: p.selectiveRules.map((r) =>
                                    r.id === selectedRule.id ? { ...r, sourceHex: e.target.value } : r
                                  ),
                                }))
                              }
                              className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent"
                            />
                            <span className="text-xs font-mono">{selectedRule.sourceHex}</span>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-gray-500 uppercase">New Target Color</span>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={selectedRule.targetHex}
                              onChange={(e) =>
                                updateStudio((p) => ({
                                  ...p,
                                  selectiveRules: p.selectiveRules.map((r) =>
                                    r.id === selectedRule.id ? { ...r, targetHex: e.target.value } : r
                                  ),
                                }))
                              }
                              className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent"
                            />
                            <span className="text-xs font-mono">{selectedRule.targetHex}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[11px] font-medium text-gray-600 dark:text-gray-400">
                          Preview Selection Mask
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewMaskRuleId((id) => (id === selectedRule.id ? null : selectedRule.id))
                          }
                          className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                            previewMaskRuleId === selectedRule.id
                              ? 'bg-pink-600 text-white border-pink-600'
                              : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                          }`}
                        >
                          {previewMaskRuleId === selectedRule.id ? 'Mask Visible' : 'Show Mask'}
                        </button>
                      </div>

                      <SliderRow
                        label="Target Match Strength"
                        value={selectedRule.matchStrength}
                        min={0}
                        max={100}
                        formatVal={(v) => `${v}%`}
                        onChange={(v) =>
                          updateStudio((p) => ({
                            ...p,
                            selectiveRules: p.selectiveRules.map((r) =>
                              r.id === selectedRule.id ? { ...r, matchStrength: v } : r
                            ),
                          }))
                        }
                        onCommit={() => commitHistory(studioState)}
                      />
                      <SliderRow
                        label="Tolerance (Color Range)"
                        value={selectedRule.tolerance}
                        min={5}
                        max={90}
                        onChange={(v) =>
                          updateStudio((p) => ({
                            ...p,
                            selectiveRules: p.selectiveRules.map((r) =>
                              r.id === selectedRule.id ? { ...r, tolerance: v } : r
                            ),
                          }))
                        }
                        onCommit={() => commitHistory(studioState)}
                      />
                      <SliderRow
                        label="Edge Softness (Feather)"
                        value={selectedRule.softness}
                        min={2}
                        max={60}
                        onChange={(v) =>
                          updateStudio((p) => ({
                            ...p,
                            selectiveRules: p.selectiveRules.map((r) =>
                              r.id === selectedRule.id ? { ...r, softness: v } : r
                            ),
                          }))
                        }
                        onCommit={() => commitHistory(studioState)}
                      />
                      <SliderRow
                        label="Fine Hue Shift"
                        value={selectedRule.hueShift}
                        min={-180}
                        max={180}
                        formatVal={(v) => `${v > 0 ? '+' : ''}${v}°`}
                        onChange={(v) =>
                          updateStudio((p) => ({
                            ...p,
                            selectiveRules: p.selectiveRules.map((r) =>
                              r.id === selectedRule.id ? { ...r, hueShift: v } : r
                            ),
                          }))
                        }
                        onCommit={() => commitHistory(studioState)}
                      />
                      <SliderRow
                        label="Saturation Adjust"
                        value={selectedRule.saturationShift}
                        min={-100}
                        max={100}
                        onChange={(v) =>
                          updateStudio((p) => ({
                            ...p,
                            selectiveRules: p.selectiveRules.map((r) =>
                              r.id === selectedRule.id ? { ...r, saturationShift: v } : r
                            ),
                          }))
                        }
                        onCommit={() => commitHistory(studioState)}
                      />
                      <SliderRow
                        label="Lightness Adjust"
                        value={selectedRule.lightnessShift}
                        min={-100}
                        max={100}
                        onChange={(v) =>
                          updateStudio((p) => ({
                            ...p,
                            selectiveRules: p.selectiveRules.map((r) =>
                              r.id === selectedRule.id ? { ...r, lightnessShift: v } : r
                            ),
                          }))
                        }
                        onCommit={() => commitHistory(studioState)}
                      />
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl border border-gray-200 dark:border-gray-700 text-xs text-gray-500 text-center">
                      Click "Pick Color from Image" and click on any saree, dress, or product part to change its color cleanly.
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: CAMERA RAW HSL MIXER & 3-WAY COLOR GRADING */}
              {activeTab === 'hsl-grading' && (
                <div className="space-y-5">
                  <div className="space-y-3">
                    <span className="text-xs font-bold text-gray-900 dark:text-white block">
                      Camera Raw Color Mixer (HSL)
                    </span>
                    <div className="grid grid-cols-4 gap-1.5">
                      {HSL_BANDS.map((band) => {
                        const active = activeHslBand === band.id;
                        return (
                          <button
                            key={band.id}
                            type="button"
                            onClick={() => setActiveHslBand(band.id)}
                            className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                              active
                                ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                                : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400'
                            }`}
                          >
                            <span
                              style={{ backgroundColor: band.dotColor }}
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                            />
                            <span className="truncate">{band.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="space-y-3 pt-2">
                      <SliderRow
                        label={`${HSL_BANDS.find((b) => b.id === activeHslBand)?.label} Hue`}
                        value={studioState.hsl[activeHslBand].hue}
                        min={-100}
                        max={100}
                        onChange={(v) =>
                          updateStudio((p) => ({
                            ...p,
                            hsl: {
                              ...p.hsl,
                              [activeHslBand]: { ...p.hsl[activeHslBand], hue: v },
                            },
                          }))
                        }
                        onCommit={() => commitHistory(studioState)}
                      />
                      <SliderRow
                        label={`${HSL_BANDS.find((b) => b.id === activeHslBand)?.label} Saturation`}
                        value={studioState.hsl[activeHslBand].saturation}
                        min={-100}
                        max={100}
                        onChange={(v) =>
                          updateStudio((p) => ({
                            ...p,
                            hsl: {
                              ...p.hsl,
                              [activeHslBand]: { ...p.hsl[activeHslBand], saturation: v },
                            },
                          }))
                        }
                        onCommit={() => commitHistory(studioState)}
                      />
                      <SliderRow
                        label={`${HSL_BANDS.find((b) => b.id === activeHslBand)?.label} Luminance`}
                        value={studioState.hsl[activeHslBand].luminance}
                        min={-100}
                        max={100}
                        onChange={(v) =>
                          updateStudio((p) => ({
                            ...p,
                            hsl: {
                              ...p.hsl,
                              [activeHslBand]: { ...p.hsl[activeHslBand], luminance: v },
                            },
                          }))
                        }
                        onCommit={() => commitHistory(studioState)}
                      />
                    </div>
                  </div>

                  {/* 3-Way Color Grading */}
                  <div className="space-y-4 pt-4 border-t border-gray-100 dark:border-gray-800">
                    <span className="text-xs font-bold text-gray-900 dark:text-white block">
                      3-Way Color Grading (Shadows / Midtones / Highlights)
                    </span>
                    {(['shadows', 'midtones', 'highlights'] as const).map((zone) => (
                      <div key={zone} className="p-3 rounded-xl border border-gray-200 dark:border-gray-700 space-y-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300">
                          {zone}
                        </span>
                        <SliderRow
                          label="Hue"
                          value={studioState.grading[zone].hue}
                          min={0}
                          max={360}
                          formatVal={(v) => `${v}°`}
                          gradientTrack="linear-gradient(to right, #ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #ec4899, #ef4444)"
                          onChange={(v) =>
                            updateStudio((p) => ({
                              ...p,
                              grading: {
                                ...p.grading,
                                [zone]: { ...p.grading[zone], hue: v },
                              },
                            }))
                          }
                          onCommit={() => commitHistory(studioState)}
                        />
                        <SliderRow
                          label="Tint Amount"
                          value={studioState.grading[zone].saturation}
                          min={0}
                          max={100}
                          formatVal={(v) => `${v}%`}
                          onChange={(v) =>
                            updateStudio((p) => ({
                              ...p,
                              grading: {
                                ...p.grading,
                                [zone]: { ...p.grading[zone], saturation: v },
                              },
                            }))
                          }
                          onCommit={() => commitHistory(studioState)}
                        />
                        <SliderRow
                          label="Luminance"
                          value={studioState.grading[zone].luminance}
                          min={-50}
                          max={50}
                          onChange={(v) =>
                            updateStudio((p) => ({
                              ...p,
                              grading: {
                                ...p.grading,
                                [zone]: { ...p.grading[zone], luminance: v },
                              },
                            }))
                          }
                          onCommit={() => commitHistory(studioState)}
                        />
                      </div>
                    ))}
                    <SliderRow
                      label="Grading Balance"
                      value={studioState.grading.balance}
                      min={-100}
                      max={100}
                      onChange={(v) =>
                        updateStudio((p) => ({ ...p, grading: { ...p.grading, balance: v } }))
                      }
                      onCommit={() => commitHistory(studioState)}
                    />
                  </div>
                </div>
              )}

              {/* TAB 5: PHOTOSHOP CURVES, LEVELS & COLOR BALANCE */}
              {activeTab === 'curves-levels' && (
                <div className="space-y-5">
                  {/* Tone Curve */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-gray-900 dark:text-white">Tone Curve</span>
                      <div className="flex items-center gap-1">
                        {(['rgb', 'red', 'green', 'blue'] as CurveChannel[]).map((ch) => (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => setActiveCurveChannel(ch)}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase cursor-pointer ${
                              activeCurveChannel === ch
                                ? 'bg-indigo-600 text-white'
                                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
                            }`}
                          >
                            {ch}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="bg-gray-950 border border-gray-800 rounded-xl p-2">
                      <svg
                        ref={curveSvgRef}
                        viewBox="0 0 200 200"
                        onPointerMove={handleCurvePointerMove}
                        onPointerUp={() => {
                          if (draggingCurvePointIdx !== null) {
                            setDraggingCurvePointIdx(null);
                            commitHistory(studioState);
                          }
                        }}
                        onPointerLeave={() => {
                          if (draggingCurvePointIdx !== null) {
                            setDraggingCurvePointIdx(null);
                            commitHistory(studioState);
                          }
                        }}
                        className="w-full h-44 touch-none select-none cursor-crosshair"
                      >
                        {/* 4x4 Photoshop Curve Grid */}
                        {[50, 100, 150].map((pos) => (
                          <React.Fragment key={pos}>
                            <line x1={pos} y1={0} x2={pos} y2={200} stroke="#27272a" strokeWidth="1" />
                            <line x1={0} y1={pos} x2={200} y2={pos} stroke="#27272a" strokeWidth="1" />
                          </React.Fragment>
                        ))}
                        <line x1={0} y1={200} x2={200} y2={0} stroke="#3f3f46" strokeDasharray="3 3" strokeWidth="1" />
                        <polyline
                          fill="none"
                          stroke={
                            activeCurveChannel === 'red'
                              ? '#ef4444'
                              : activeCurveChannel === 'green'
                                ? '#22c55e'
                                : activeCurveChannel === 'blue'
                                  ? '#3b82f6'
                                  : '#ffffff'
                          }
                          strokeWidth="2"
                          points={curvePolylinePoints}
                        />
                        {currentCurvePts.map(([px, py], idx) => {
                          const cx = (px / 255) * 200;
                          const cy = 200 - (py / 255) * 200;
                          return (
                            <circle
                              key={idx}
                              cx={cx}
                              cy={cy}
                              r={5.5}
                              fill="#ffffff"
                              stroke="#4f46e5"
                              strokeWidth="2"
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setDraggingCurvePointIdx(idx);
                              }}
                              className="cursor-grab active:cursor-grabbing"
                            />
                          );
                        })}
                      </svg>
                    </div>
                  </div>

                  {/* Levels */}
                  <div className="space-y-3 pt-3 border-t border-gray-100 dark:border-gray-800">
                    <span className="text-xs font-bold text-gray-900 dark:text-white block">Photoshop Levels</span>
                    <SliderRow
                      label="Shadow Input (Black Point)"
                      value={studioState.levelsBlack}
                      min={0}
                      max={180}
                      formatVal={(v) => `${v}`}
                      onChange={(v) => updateStudio((p) => ({ ...p, levelsBlack: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Midtone Gamma"
                      value={studioState.levelsGamma}
                      min={30}
                      max={250}
                      formatVal={(v) => (v / 100).toFixed(2)}
                      onChange={(v) => updateStudio((p) => ({ ...p, levelsGamma: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Highlight Input (White Point)"
                      value={studioState.levelsWhite}
                      min={75}
                      max={255}
                      formatVal={(v) => `${v}`}
                      onChange={(v) => updateStudio((p) => ({ ...p, levelsWhite: v }))}
                      onCommit={() => commitHistory(studioState)}
                    />
                  </div>

                  {/* Color Balance */}
                  <div className="space-y-3 pt-3 border-t border-gray-100 dark:border-gray-800">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-gray-900 dark:text-white">Color Balance</span>
                      <div className="flex items-center gap-1">
                        {(['shadows', 'midtones', 'highlights'] as BalanceZone[]).map((z) => (
                          <button
                            key={z}
                            type="button"
                            onClick={() => setActiveBalanceZone(z)}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold capitalize cursor-pointer ${
                              activeBalanceZone === z
                                ? 'bg-indigo-600 text-white'
                                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
                            }`}
                          >
                            {z}
                          </button>
                        ))}
                      </div>
                    </div>

                    <SliderRow
                      label="Cyan ↔ Red"
                      value={studioState.colorBalance[activeBalanceZone].cyanRed}
                      min={-100}
                      max={100}
                      gradientTrack="linear-gradient(to right, #06b6d4, #e5e7eb, #ef4444)"
                      onChange={(v) =>
                        updateStudio((p) => ({
                          ...p,
                          colorBalance: {
                            ...p.colorBalance,
                            [activeBalanceZone]: { ...p.colorBalance[activeBalanceZone], cyanRed: v },
                          },
                        }))
                      }
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Magenta ↔ Green"
                      value={studioState.colorBalance[activeBalanceZone].magentaGreen}
                      min={-100}
                      max={100}
                      gradientTrack="linear-gradient(to right, #ec4899, #e5e7eb, #22c55e)"
                      onChange={(v) =>
                        updateStudio((p) => ({
                          ...p,
                          colorBalance: {
                            ...p.colorBalance,
                            [activeBalanceZone]: { ...p.colorBalance[activeBalanceZone], magentaGreen: v },
                          },
                        }))
                      }
                      onCommit={() => commitHistory(studioState)}
                    />
                    <SliderRow
                      label="Yellow ↔ Blue"
                      value={studioState.colorBalance[activeBalanceZone].yellowBlue}
                      min={-100}
                      max={100}
                      gradientTrack="linear-gradient(to right, #eab308, #e5e7eb, #3b82f6)"
                      onChange={(v) =>
                        updateStudio((p) => ({
                          ...p,
                          colorBalance: {
                            ...p.colorBalance,
                            [activeBalanceZone]: { ...p.colorBalance[activeBalanceZone], yellowBlue: v },
                          },
                        }))
                      }
                      onCommit={() => commitHistory(studioState)}
                    />
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
