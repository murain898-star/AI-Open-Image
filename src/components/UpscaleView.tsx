import React, { useState, useRef, useEffect } from 'react';
import { 
  Sparkles, 
  Upload, 
  Maximize2, 
  Download, 
  ArrowLeft, 
  Check, 
  Zap, 
  RefreshCw, 
  AlertCircle,
  HelpCircle,
  Sliders,
  Image as ImageIcon,
  ChevronRight,
  ShieldCheck,
  Lock,
  KeyRound,
  Printer,
  SlidersHorizontal
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ColorStudioModal } from './ColorStudioModal';
import { upscaleImageWithAI } from '../services/aiService';

interface UpscaleViewProps {
  initialImage?: string | null;
  isLicensed?: boolean;
  geminiApiKey?: string | null;
  onOpenKeyModal?: () => void;
  onPurged?: () => void;
  onOrderPrint?: (imageUrl: string) => void;
  onRedirectToLicense: () => void;
  onBackToCreate?: () => void;
}

export function UpscaleView({ 
  initialImage, 
  isLicensed = false,
  geminiApiKey,
  onOpenKeyModal,
  onPurged,
  onOrderPrint,
  onRedirectToLicense,
  onBackToCreate
}: UpscaleViewProps) {
  const [originalImage, setOriginalImage] = useState<string | null>(initialImage || null);
  const [upscaledImage, setUpscaledImage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressStep, setProgressStep] = useState(0);
  const [progressMsg, setProgressMsg] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [autoPurgedNotice, setAutoPurgedNotice] = useState<string | null>(null);
  const [showColorStudio, setShowColorStudio] = useState(false);

  useEffect(() => {
    if (!autoPurgedNotice) return;
    const t = setTimeout(() => setAutoPurgedNotice(null), 7000);
    return () => clearTimeout(t);
  }, [autoPurgedNotice]);

  // Upscale Config (Real Gemini AI Super-Resolution)
  const [targetRes, setTargetRes] = useState<'2K' | '4K' | '8K'>('4K');
  const [format, setFormat] = useState<'png' | 'jpeg'>('png');
  const [upscaleEngine, setUpscaleEngine] = useState<string>('');
  const [upscaledDims, setUpscaledDims] = useState<{ w: number; h: number } | null>(null);

  // Canvas refs
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Before/After comparison slider
  const [sliderPosition, setSliderPosition] = useState(50);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isSliding, setIsSliding] = useState(false);

  // Dimensions
  const [origSize, setOrigSize] = useState<{ w: number; h: number } | null>(null);
  const [targetSize, setTargetSize] = useState<{ w: number; h: number } | null>(null);

  // Load image dimensions
  useEffect(() => {
    if (originalImage) {
      const img = new Image();
      img.onload = () => {
        setOrigSize({ w: img.width, h: img.height });
        const longTarget = targetRes === '8K' ? 8192 : targetRes === '4K' ? 4096 : 2048;
        const maxOrig = Math.max(img.width, img.height) || 1;
        const ratio = longTarget / maxOrig;
        setTargetSize({ w: Math.round(img.width * ratio), h: Math.round(img.height * ratio) });
      };
      img.src = originalImage;
    } else {
      setOrigSize(null);
      setTargetSize(null);
      setUpscaledDims(null);
    }
  }, [originalImage, targetRes]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        setOriginalImage(reader.result as string);
        setUpscaledImage(null);
        setError(null);
      };
      reader.onerror = () => {
        setError("Failed to read image file.");
      };
      reader.readAsDataURL(file);
    }
  };

  const triggerUpload = () => {
    fileInputRef.current?.click();
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => {
        setOriginalImage(reader.result as string);
        setUpscaledImage(null);
        setError(null);
      };
      reader.readAsDataURL(file);
    }
  };

  // Real Gemini AI Super-Resolution Upscale (gemini-nano-banana-3, task: "upscale")
  const runUpscale = async () => {
    if (!originalImage) return;
    if (!isLicensed) {
      setError("An active app license is required for AI upscaling. Please activate your license key.");
      return;
    }

    const savedKey = geminiApiKey || localStorage.getItem('fashion_ai_gemini_key') || localStorage.getItem('USER_GEMINI_API_KEY') || '';
    if (!savedKey.trim() || savedKey.trim().length < 15 || savedKey.trim() === 'PROXY') {
      setError("Gemini API Key Required: Upscale karne se pehle apni Google Gemini API key add karein.");
      if (onOpenKeyModal) onOpenKeyModal();
      return;
    }

    // Gemini 8K upscale requires >= 2K input image
    if (targetRes === '8K' && origSize && Math.max(origSize.w, origSize.h) < 1900) {
      setError(`8K AI upscale ke liye input image kam se kam 2K (~2000px) honi chahiye (abhi ${origSize.w}×${origSize.h}px hai). Pehle 4K upscale select karein.`);
      return;
    }

    setAutoPurgedNotice(null);
    setIsProcessing(true);
    setProgressStep(2);
    setProgressMsg(`Sending image to Google Gemini AI for true ${targetRes} upscale...`);
    setError(null);

    try {
      const res = await upscaleImageWithAI(originalImage, targetRes, savedKey);

      setProgressStep(6);
      setProgressMsg(`Receiving native ${res.imageSize} upscaled image...`);

      // Read real returned pixel dimensions
      const outImg = new Image();
      await new Promise<void>((resolve) => {
        outImg.onload = () => {
          setUpscaledDims({ w: outImg.width, h: outImg.height });
          resolve();
        };
        outImg.onerror = () => resolve();
        outImg.src = res.url;
      });

      setUpscaledImage(res.url);
      setUpscaleEngine(res.engine);
      setProgressStep(8);
      setProgressMsg(`AI ${res.imageSize} Super-Resolution complete!`);
    } catch (err: any) {
      console.error("Upscale error:", err);
      setError(err?.message || `Failed to upscale image to ${targetRes}.`);
    } finally {
      setIsProcessing(false);
      setProgressStep(0);
    }
  };

  const handleDownload = async () => {
    if (!upscaledImage) return;
    let downloadUrl = upscaledImage;
    let ext = format;

    try {
      if (format === 'jpeg' && !upscaledImage.startsWith('data:image/jpeg')) {
        const img = new Image();
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
          img.src = upscaledImage;
        });
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          downloadUrl = c.toDataURL('image/jpeg', 0.96);
        }
      } else if (format === 'png' && upscaledImage.startsWith('data:image/jpeg')) {
        ext = 'png';
      }
    } catch {}

    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = `AI-Open-Image-upscale-${targetRes}-${Date.now()}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    setTimeout(() => {
      setUpscaledImage(null);
      setOriginalImage(null);
      if (onPurged) onPurged();
      setAutoPurgedNotice('Downloaded & Auto-Deleted: Upscaled image save ho gayi hai aur app memory se automatically delete kar di gayi hai.');
    }, 300);
  };

  // Compare split slider events
  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isSliding || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const percentage = Math.max(0, Math.min(100, (x / rect.width) * 100));
    setSliderPosition(percentage);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isSliding || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = e.touches[0].clientX - rect.left;
    const percentage = Math.max(0, Math.min(100, (x / rect.width) * 100));
    setSliderPosition(percentage);
  };

  return (
    <div className="flex-1 bg-gray-50 dark:bg-gray-900 overflow-y-auto h-full p-6 md:p-8 transition-colors flex flex-col">
      {/* Title Bar */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-6 border-b border-gray-200 dark:border-gray-800">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold text-gray-950 dark:text-white flex items-center gap-2 tracking-tight">
              <Sparkles className="w-6 h-6 text-indigo-500" />
              AI Gigapixel Upscale Studio
            </h2>
            <span className="bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 text-xs px-2.5 py-1 rounded-full font-bold uppercase tracking-wider">PRO</span>
          </div>
          <p className="text-gray-500 dark:text-gray-400 text-sm mt-1">Super-Resolution & fine details optimizer. Enhance quality beyond 4K & UHD.</p>
        </div>
        
        <div className="flex items-center gap-3">
          {onBackToCreate && (
            <button
              onClick={onBackToCreate}
              className="flex items-center gap-2 px-4 py-2 border border-gray-200 dark:border-gray-800 rounded-xl text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 text-sm font-medium transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Return to Catalog
            </button>
          )}
          {isLicensed ? (
            <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-xl px-4 py-2 flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-semibold text-sm">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              License Active (Unlimited HD)
            </div>
          ) : (
            <button 
              onClick={onRedirectToLicense}
              className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl px-4 py-2 transition-all flex items-center gap-2 font-semibold text-sm cursor-pointer shadow-md shadow-indigo-600/20"
            >
              <KeyRound className="w-4 h-4" />
              Activate License
            </button>
          )}
        </div>
      </div>

      {autoPurgedNotice && (
        <div className="mt-4 p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 rounded-2xl text-xs sm:text-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="font-medium">{autoPurgedNotice}</span>
          </div>
          <button onClick={() => setAutoPurgedNotice(null)} className="text-emerald-600 hover:text-emerald-800 cursor-pointer font-bold">
            &times;
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 mt-8 flex-1">
        {/* Input/Design Panel */}
        <div className="lg:col-span-4 lg:border-r lg:border-gray-100 lg:dark:border-gray-800 lg:pr-8 space-y-6">
          
          {/* Sizing & Multiplier Selector */}
          <div className="bg-white dark:bg-gray-800 p-5 rounded-2xl border border-gray-100 dark:border-gray-700/60 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
              <Maximize2 className="w-4 h-4 text-indigo-500" />
              AI Target Resolution
            </h3>
            
            <div className="grid grid-cols-3 gap-3">
              {(['2K', '4K', '8K'] as const).map((resOpt) => (
                <button
                  key={resOpt}
                  onClick={() => setTargetRes(resOpt)}
                  disabled={isProcessing}
                  className={`flex flex-col items-center justify-center py-3.5 px-3 rounded-xl border-2 transition-all cursor-pointer ${
                    targetRes === resOpt
                      ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/20 text-indigo-600 dark:text-indigo-400'
                      : 'border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900 text-gray-700 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'
                  }`}
                >
                  <span className="text-xl font-black">{resOpt}</span>
                  <span className="text-[10px] font-bold text-gray-400 mt-1 uppercase">
                    {resOpt === '2K' ? 'HD' : resOpt === '4K' ? 'Ultra HD' : '8K Master'}
                  </span>
                </button>
              ))}
            </div>
            
            <div className="bg-indigo-50/40 dark:bg-indigo-950/10 p-3 rounded-xl border border-indigo-100/40 dark:border-indigo-950/30 text-[11px] text-gray-600 dark:text-gray-300 leading-relaxed">
              True Gemini AI Super-Resolution (<span className="font-semibold">gemini-nano-banana-3</span>). 8K upscale ke liye source image ≥ 2K honi chahiye.
            </div>
          </div>

          {/* Export Config */}
          <div className="bg-white dark:bg-gray-800 p-5 rounded-2xl border border-gray-100 dark:border-gray-700/60 shadow-sm space-y-5">
            <h3 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
              <Sliders className="w-4 h-4 text-indigo-500" />
              Export Settings
            </h3>

            <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
              Original colors, embroidery, logos, aur facial details ko AI faithfully preserve karke native <strong>{targetRes}</strong> resolution me reconstruct karta hai.
            </p>

            {/* Downloader file format */}
            <div className="pt-3 border-t border-gray-100 dark:border-gray-700 flex items-center justify-between">
              <span className="text-xs font-bold text-gray-700 dark:text-gray-300">Output Export Filetype</span>
              <div className="flex bg-gray-100 dark:bg-gray-900 p-1 rounded-lg">
                {(['png', 'jpeg'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    onClick={() => setFormat(fmt)}
                    disabled={isProcessing}
                    className={`px-3 py-1 text-[11px] font-black uppercase rounded-md transition-colors ${
                      format === fmt 
                        ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm' 
                        : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Upscale Action Trigger */}
          <button
            onClick={runUpscale}
            disabled={!originalImage || isProcessing}
            className="w-full py-4 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-300 dark:disabled:bg-gray-800 disabled:cursor-not-allowed text-white text-base font-bold rounded-2xl shadow-md cursor-pointer transition-all flex items-center justify-center gap-3 border-none hover:scale-[1.01] active:translate-y-[1px]"
          >
            {isProcessing ? (
              <>
                <RefreshCw className="w-5 h-5 animate-spin" />
                Generating Super-Resolution...
              </>
            ) : (
              <>
                <Sparkles className="w-5 h-5 text-indigo-200" />
                Run AI Gigapixel Upscale
              </>
            )}
          </button>

          {error && (
            <div className="p-4 bg-red-50 dark:bg-red-900/10 border border-red-100 dark:border-red-900/30 text-red-700 dark:text-red-400 rounded-xl text-sm flex gap-2.5 items-start">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="space-y-2 flex-1">
                <p>{error}</p>
                <div className="flex flex-wrap gap-2">
                  {onOpenKeyModal && /api key|gemini/i.test(error) && (
                    <button
                      type="button"
                      onClick={onOpenKeyModal}
                      className="px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Add Gemini API Key
                    </button>
                  )}
                  {/license/i.test(error) && (
                    <button
                      type="button"
                      onClick={onRedirectToLicense}
                      className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Activate License
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Display Canvas Preview / Image Viewer Screen */}
        <div className="lg:col-span-8 flex flex-col justify-center items-center min-h-[450px] relative bg-white dark:bg-gray-850 border border-gray-100 dark:border-gray-850 rounded-3xl p-6 shadow-sm overflow-hidden select-none">
          
          <AnimatePresence mode="wait">
            {/* 1. Processing animation state */}
            {isProcessing && (
              <motion.div
                key="loading-upscale"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 1.02 }}
                className="absolute inset-0 z-40 bg-white/95 dark:bg-gray-900/95 backdrop-blur-md flex flex-col justify-center items-center p-8 space-y-6"
              >
                <div className="relative w-28 h-28 flex items-center justify-center">
                  {/* Neural scanner active graphics */}
                  <motion.div 
                    animate={{ rotate: 360 }}
                    transition={{ repeat: Infinity, duration: 4, ease: "linear" }}
                    className="absolute inset-0 border-4 border-indigo-500/10 dark:border-indigo-400/10 border-t-indigo-600 dark:border-t-indigo-400 border-r-purple-500 rounded-full"
                  />
                  <motion.div 
                    animate={{ rotate: -360 }}
                    transition={{ repeat: Infinity, duration: 8, ease: "linear" }}
                    className="absolute inset-2 border-2 border-indigo-500/5 dark:border-indigo-400/5 border-b-pink-500 border-l-cyan-400 rounded-full"
                  />
                  <Sparkles className="w-8 h-8 text-indigo-600 dark:text-indigo-400" />
                </div>
                
                <div className="text-center space-y-2 max-w-sm">
                  <h4 className="text-xl font-extrabold text-gray-900 dark:text-white tracking-tight">AI Multi-Grid Upscaling</h4>
                  <p className="text-sm text-gray-500 dark:text-gray-400 font-mono transition-all duration-300">
                    {progressMsg || "Initializing modules..."}
                  </p>
                </div>

                {/* Micro step dots */}
                <div className="flex items-center gap-1.5 pt-4">
                  {[1, 2, 3, 4, 5, 6, 7].map((stepNum) => (
                    <div 
                      key={stepNum} 
                      className={`h-2.5 rounded-full transition-all duration-500 ${
                        progressStep >= stepNum 
                          ? 'w-6 bg-gradient-to-r from-indigo-500 to-purple-500' 
                          : 'w-2.5 bg-gray-100 dark:bg-gray-800'
                      }`}
                    />
                  ))}
                </div>
              </motion.div>
            )}

            {/* 2. Before / After comparison slider */}
            {!isProcessing && upscaledImage && originalImage ? (
              <motion.div
                key="comparison-active"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="w-full h-full flex flex-col justify-between items-center"
              >
                {/* Visual Title Details */}
                <div className="w-full flex justify-between items-center px-2 pb-4">
                  <div className="text-xs font-bold text-gray-400 dark:text-gray-500 space-y-0.5">
                    <p className="flex items-center gap-1">
                      <span className="text-gray-500 dark:text-gray-400">Dimensions:</span>
                      <span className="font-mono text-gray-700 dark:text-gray-300 font-black">
                        {origSize?.w}×{origSize?.h} → {(upscaledDims || targetSize)?.w}×{(upscaledDims || targetSize)?.h} pixels
                      </span>
                    </p>
                    <p className="flex items-center gap-1">
                      <span className="text-gray-500 dark:text-gray-400">Engine:</span>
                      <span className="font-mono text-gray-700 dark:text-gray-300 font-bold">
                        {upscaleEngine || `Gemini AI (${targetRes})`}
                      </span>
                    </p>
                  </div>
                  
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => setShowColorStudio(true)}
                      className="bg-gray-900 dark:bg-gray-100 hover:opacity-90 text-white dark:text-gray-900 font-bold text-sm py-2.5 px-4 rounded-2xl shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-all"
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                      Color & Camera Raw
                    </button>
                    {onOrderPrint && (
                      <button
                        onClick={() => onOrderPrint(upscaledImage)}
                        className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm py-2.5 px-4 rounded-2xl shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-all"
                      >
                        <Printer className="w-4 h-4" />
                        Order Print
                      </button>
                    )}
                    <button
                      onClick={handleDownload}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm py-2.5 px-5 rounded-2xl shadow-lg shadow-indigo-100 dark:shadow-none flex items-center justify-center gap-2 cursor-pointer transition-all hover:scale-105"
                    >
                      <Download className="w-4 h-4" />
                      Download Lossless {format.toUpperCase()}
                    </button>
                  </div>
                </div>

                {/* Slider stage */}
                <div 
                  ref={containerRef}
                  onMouseMove={handleMouseMove}
                  onMouseDown={() => setIsSliding(true)}
                  onMouseUp={() => setIsSliding(false)}
                  onMouseLeave={() => setIsSliding(false)}
                  onTouchMove={handleTouchMove}
                  onTouchStart={() => setIsSliding(true)}
                  onTouchEnd={() => setIsSliding(false)}
                  className="relative flex justify-center items-center w-full max-h-[500px] aspect-[4/5] md:aspect-[3/4] bg-gray-50 dark:bg-gray-900 rounded-2xl overflow-hidden cursor-ew-resize border border-gray-100 dark:border-gray-800"
                >
                  {/* Original image as the background */}
                  <img src={originalImage} alt="Original preset" className="absolute top-0 left-0 w-full h-full object-contain select-none pointer-events-none" />
                  
                  {/* Upscaled image as the foreground layer with clip-path */}
                  <div 
                    className="absolute top-0 left-0 w-full h-full"
                    style={{ clipPath: `polygon(0 0, ${sliderPosition}% 0, ${sliderPosition}% 100%, 0 100%)` }}
                  >
                    <img src={upscaledImage} alt="Upscaled preset" className="absolute top-0 left-0 w-full h-full object-contain scale-[1.002] select-none pointer-events-none" />
                  </div>

                  {/* Standard Drag line selector bar */}
                  <div 
                    className="absolute top-0 bottom-0 w-[3px] bg-white shadow-[0_0_15px_rgba(0,0,0,0.5)] z-30"
                    style={{ left: `${sliderPosition}%` }}
                  >
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white text-indigo-600 p-2 rounded-full shadow-lg border border-indigo-100 flex items-center justify-center shrink-0 w-8 h-8">
                      <Maximize2 className="w-3.5 h-3.5 rotate-45" />
                    </div>
                  </div>

                  {/* Banner notifications */}
                  <div className="absolute bottom-4 left-4 bg-gray-900/80 backdrop-blur-md px-3 py-1 rounded-lg text-white text-[10px] uppercase font-bold tracking-wider z-20 select-none pointer-events-none">
                    Before: Original
                  </div>
                  <div className="absolute bottom-4 right-4 bg-indigo-600/80 backdrop-blur-md px-3 py-1 rounded-lg text-white text-[10px] uppercase font-bold tracking-wider z-20 select-none pointer-events-none">
                    After: AI Gigapixel
                  </div>
                </div>

                <div className="w-full text-center mt-3 text-xs text-gray-400">
                  Drag the slider arrow left and right to inspect the ultra-crisp detail and high-definition difference.
                </div>
              </motion.div>
            ) : originalImage ? (
              // 3. Image uploaded but not processed yet
              <motion.div
                key="uploaded-raw"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-col items-center justify-between w-full h-full max-h-[500px]"
              >
                <div className="relative w-full max-h-[400px] aspect-[4/5] md:aspect-[3/4] bg-gray-50 dark:bg-gray-900/50 rounded-2xl overflow-hidden flex items-center justify-center border border-gray-100 dark:border-gray-800">
                  <img src={originalImage} alt="Uploaded source" className="max-w-full max-h-full object-contain rounded-xl" />
                  <button 
                    onClick={() => { setOriginalImage(null); setUpscaledImage(null); }}
                    className="absolute top-3 right-3 bg-red-100 hover:bg-red-200 dark:bg-red-950/40 dark:hover:bg-red-900/40 text-red-700 dark:text-red-400 p-2.5 rounded-full shadow-sm transition-all text-xs font-bold"
                  >
                    Remove Image
                  </button>
                </div>
                
                <div className="text-center mt-4">
                  <p className="text-sm font-semibold text-gray-800 dark:text-white">
                    Image imported perfectly. Ready to upscale.
                  </p>
                  <p className="text-xs text-gray-500 mt-1">
                    Configure your multipliers and click "Run AI Gigapixel Upscale" on the left panel.
                  </p>
                </div>
              </motion.div>
            ) : (
              // 4. Default Empty State: Prompts user to upload
              <motion.div
                key="empty-stage"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                onDragOver={handleDragOver}
                onDrop={handleDrop}
                className="w-full h-full flex flex-col justify-center items-center py-16 px-4 cursor-pointer"
                onClick={triggerUpload}
              >
                <div className="w-24 h-24 bg-indigo-50 dark:bg-indigo-950/20 border-2 border-dashed border-indigo-200 dark:border-indigo-800 rounded-3xl flex items-center justify-center mb-6 text-indigo-500 transition-colors">
                  <Upload className="w-10 h-10" />
                </div>
                
                <div className="text-center max-w-sm space-y-2">
                  <h3 className="text-lg font-bold text-gray-900 dark:text-white">Drop your image here to upscale</h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    Supports any fashion design, catalog model, or clothing photo. Upscales to 2X, 4X, and 8X resolution.
                  </p>
                  <div className="inline-flex items-center gap-1.5 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 text-xs font-bold px-3 py-1.5 rounded-xl border border-gray-200/50 dark:border-gray-700/50 pointer-events-none mt-4">
                    Or Click to browse files
                  </div>
                </div>

                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  accept="image/*"
                  className="hidden"
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
      {showColorStudio && upscaledImage && (
        <ColorStudioModal
          imageUrl={upscaledImage}
          referenceImageUrl={originalImage}
          onClose={() => setShowColorStudio(false)}
          onApplyImage={(updatedUrl) => {
            setUpscaledImage(updatedUrl);
            setShowColorStudio(false);
          }}
        />
      )}
    </div>
  );
}
