import React, { useState, useEffect, useRef } from 'react';
import { Download, Image as ImageIcon, Play, Sparkles, ZoomIn, ZoomOut, Maximize2, Move, Wand2, RefreshCw, Trash2, Check, Printer, SlidersHorizontal } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

import { AppState } from '../types';

interface ImagePreviewProps {
  image: {url: string, type: 'image' | 'video'} | null;
  isGenerating: boolean;
  progressMsg: string | null;
  state: AppState;
  onAnimate?: () => void;
  onUpscale?: () => void;
  onOrderPrint?: () => void;
  onOpenColorStudio?: () => void;
  onRefineImage?: (instruction: string) => void;
  onDownloaded?: () => void;
}

export function ImagePreview({ image, isGenerating, progressMsg, state, onAnimate, onUpscale, onOrderPrint, onOpenColorStudio, onRefineImage, onDownloaded }: ImagePreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);

  // Zoom State
  const [zoomScale, setZoomScale] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });

  // Transform Mode State
  const [isTransformMode, setIsTransformMode] = useState(false);
  const [selectedItem, setSelectedItem] = useState<'logo' | 'design' | null>(null);

  // Layout Positions (percentages of container width/height: 0 to 100)
  const [logoLayout, setLogoLayout] = useState({ x: 80, y: 4, w: 16, h: 8 });
  const [designLayout, setDesignLayout] = useState({ x: 70, y: 90, w: 26, h: 6 });

  // For dragging/resizing state
  const [dragState, setDragState] = useState<{
    type: 'move' | 'resize';
    item: 'logo' | 'design';
    handle?: string; // 'tl', 'tr', 'bl', 'br'
    startX: number;
    startY: number;
    startLayout: { x: number; y: number; w: number; h: number };
  } | null>(null);

  // Keyboard shortcut Ctrl+T / Cmd+T to toggle Transform Mode, and Escape to exit
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
        e.preventDefault();
        setIsTransformMode(prev => {
          const next = !prev;
          if (!next) setSelectedItem(null);
          return next;
        });
      }
      if (e.key === 'Escape') {
        setIsTransformMode(false);
        setSelectedItem(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Reset zoom and positions on new image url
  useEffect(() => {
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
    setIsTransformMode(false);
    setSelectedItem(null);
    // Reset positions to default values when image changes
    setLogoLayout({ x: 80, y: 4, w: 16, h: 8 });
    setDesignLayout({ x: 70, y: 90, w: 26, h: 6 });
  }, [image?.url]);

  // Prevent default scroll when zooming with scroll wheel
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onWheel = (e: WheelEvent) => {
      if (isTransformMode) return; // Ignore scroll wheel zoom during transform editing to prevent accidental zoom
      e.preventDefault();
      const scaleFactor = 0.15;
      setZoomScale(prev => {
        const next = e.deltaY < 0 ? prev + scaleFactor : prev - scaleFactor;
        const clamped = Math.max(1, Math.min(5, next));
        if (clamped === 1) {
          setPanOffset({ x: 0, y: 0 });
        }
        return clamped;
      });
    };

    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, [isTransformMode]);

  const zoomIn = () => {
    setZoomScale(prev => Math.min(5, prev + 0.25));
  };

  const zoomOut = () => {
    setZoomScale(prev => {
      const next = Math.max(1, prev - 0.25);
      if (next === 1) {
        setPanOffset({ x: 0, y: 0 });
      }
      return next;
    });
  };

  const resetZoom = () => {
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
  };

  const handleItemPointerDown = (e: React.PointerEvent, item: 'logo' | 'design') => {
    if (!isTransformMode) return;
    e.stopPropagation();
    setSelectedItem(item);
    
    const startLayout = item === 'logo' ? logoLayout : designLayout;
    setDragState({
      type: 'move',
      item,
      startX: e.clientX,
      startY: e.clientY,
      startLayout: { ...startLayout }
    });
  };

  const handleHandlePointerDown = (e: React.PointerEvent, item: 'logo' | 'design', handle: string) => {
    e.stopPropagation();
    const startLayout = item === 'logo' ? logoLayout : designLayout;
    setDragState({
      type: 'resize',
      item,
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startLayout: { ...startLayout }
    });
  };

  const handleContainerPointerDown = (e: React.PointerEvent) => {
    if (dragState) return;
    
    // Only pan if we are zoomed in and not editing transform
    if (zoomScale > 1 && !isTransformMode) {
      setIsPanning(true);
      setPanStart({
        x: e.clientX - panOffset.x,
        y: e.clientY - panOffset.y
      });
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
  };

  const handleContainerPointerMove = (e: React.PointerEvent) => {
    if (dragState) {
      const deltaX = e.clientX - dragState.startX;
      const deltaY = e.clientY - dragState.startY;
      
      const imageEl = imageRef.current;
      if (!imageEl) return;
      
      const rect = imageEl.getBoundingClientRect();
      const scale1Width = rect.width / zoomScale;
      const scale1Height = rect.height / zoomScale;
      
      const dxPercent = (deltaX / scale1Width) * 100;
      const dyPercent = (deltaY / scale1Height) * 100;
      
      const layout = dragState.startLayout;
      
      if (dragState.type === 'move') {
        const nextX = Math.max(0, Math.min(100 - layout.w, layout.x + dxPercent));
        const nextY = Math.max(0, Math.min(100 - layout.h, layout.y + dyPercent));
        if (dragState.item === 'logo') {
          setLogoLayout(prev => ({ ...prev, x: nextX, y: nextY }));
        } else {
          setDesignLayout(prev => ({ ...prev, x: nextX, y: nextY }));
        }
      } else if (dragState.type === 'resize' && dragState.handle) {
        const handle = dragState.handle;
        let nextX = layout.x;
        let nextY = layout.y;
        let nextW = layout.w;
        let nextH = layout.h;
        
        if (handle.includes('r')) {
          nextW = Math.max(5, Math.min(100 - layout.x, layout.w + dxPercent));
        }
        if (handle.includes('l')) {
          const maxW = layout.x + layout.w;
          nextX = Math.max(0, Math.min(maxW - 5, layout.x + dxPercent));
          nextW = maxW - nextX;
        }
        if (handle.includes('b')) {
          nextH = Math.max(2, Math.min(100 - layout.y, layout.h + dyPercent));
        }
        if (handle.includes('t')) {
          const maxH = layout.y + layout.h;
          nextY = Math.max(0, Math.min(maxH - 2, layout.y + dyPercent));
          nextH = maxH - nextY;
        }
        
        if (dragState.item === 'logo') {
          setLogoLayout({ x: nextX, y: nextY, w: nextW, h: nextH });
        } else {
          setDesignLayout({ x: nextX, y: nextY, w: nextW, h: nextH });
        }
      }
      return;
    }

    if (isPanning) {
      const nextX = e.clientX - panStart.x;
      const nextY = e.clientY - panStart.y;
      
      const maxPanX = (zoomScale - 1) * 400;
      const maxPanY = (zoomScale - 1) * 400;
      
      setPanOffset({
        x: Math.max(-maxPanX, Math.min(maxPanX, nextX)),
        y: Math.max(-maxPanY, Math.min(maxPanY, nextY))
      });
    }
  };

  const handleContainerPointerUp = (e: React.PointerEvent) => {
    if (dragState) {
      setDragState(null);
    }
    if (isPanning) {
      setIsPanning(false);
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch (err) {}
    }
  };

  const renderResizeHandles = (item: 'logo' | 'design') => {
    const handles = ['tl', 'tr', 'bl', 'br'];
    return handles.map(h => {
      let classes = 'absolute w-3 h-3 bg-white border-2 border-indigo-600 rounded-full z-[100]';
      if (h === 'tl') classes += ' -top-1.5 -left-1.5 cursor-nwse-resize';
      if (h === 'tr') classes += ' -top-1.5 -right-1.5 cursor-nesw-resize';
      if (h === 'bl') classes += ' -bottom-1.5 -left-1.5 cursor-nesw-resize';
      if (h === 'br') classes += ' -bottom-1.5 -right-1.5 cursor-nwse-resize';
      return (
        <div
          key={h}
          className={classes}
          onPointerDown={(e) => {
            e.stopPropagation();
            handleHandlePointerDown(e, item, h);
          }}
        />
      );
    });
  };

  const downloadRaw = () => {
    if (!image) return;
    const a = document.createElement('a');
    a.href = image.url;
    
    let extension = 'png';
    if (image.type === 'video') {
      extension = 'mp4';
    } else if (image.url.startsWith('data:image/jpeg')) {
      extension = 'jpg';
    } else if (image.url.startsWith('data:image/webp')) {
      extension = 'webp';
    }

    a.download = `AI-Open-Image-${Date.now()}.${extension}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    if (onDownloaded) {
      setTimeout(() => onDownloaded(), 300);
    }
  };

  const handleDownload = async () => {
    if (!image) return;

    if (image.type === 'image') {
      try {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error("Could not get 2D context");

        const baseImg = new Image();
        baseImg.crossOrigin = 'anonymous';
        await new Promise((resolve, reject) => {
          baseImg.onload = resolve;
          baseImg.onerror = reject;
          baseImg.src = image.url;
        });

        let targetWidth = baseImg.width;
        let targetHeight = baseImg.height;
        let isCustomDimensionsSet = false;

        if (state.customWidth && state.customHeight) {
          isCustomDimensionsSet = true;
          if (state.customUnit === 'inches') {
            const dpi = state.customDPI || 300;
            targetWidth = Math.round(state.customWidth * dpi);
            targetHeight = Math.round(state.customHeight * dpi);
          } else if (state.customUnit === 'cm') {
            const dpi = state.customDPI || 300;
            targetWidth = Math.round((state.customWidth / 2.54) * dpi);
            targetHeight = Math.round((state.customHeight / 2.54) * dpi);
          } else if (state.customUnit === 'pixels') {
            targetWidth = Math.round(state.customWidth);
            targetHeight = Math.round(state.customHeight);
          }
        }

        if (!isCustomDimensionsSet) {
          // Keep actual high-resolution dimensions for 4K and Gigapixel (8K) to prevent quality loss during download
          const currentLongEdge = Math.max(targetWidth, targetHeight);
          let requiredLongEdge = baseImg.width; // Default to generated upscaled source image size
          if (state.quality === '4K') {
            requiredLongEdge = 4096;
          } else if (state.quality === 'Gigapixel') {
            requiredLongEdge = 8192;
          } else if (state.quality === 'Print (5792x8688)') {
            requiredLongEdge = 8688;
          }

          if (currentLongEdge < requiredLongEdge) {
            const scaleFactor = requiredLongEdge / currentLongEdge;
            targetWidth = Math.round(targetWidth * scaleFactor);
            targetHeight = Math.round(targetHeight * scaleFactor);
          }
        }

        canvas.width = targetWidth;
        canvas.height = targetHeight;

        // Perform cover-fit cropping of baseImg onto target custom width/height canvas
        const iw = baseImg.width;
        const ih = baseImg.height;
        const r = Math.min(targetWidth / iw, targetHeight / ih);
        let nw = iw * r;
        let nh = ih * r;
        if (nw < targetWidth) {
          const r2 = targetWidth / nw;
          nw *= r2;
          nh *= r2;
        }
        if (nh < targetHeight) {
          const r2 = targetHeight / nh;
          nw *= r2;
          nh *= r2;
        }
        const cw = targetWidth / (nw / iw);
        const ch = targetHeight / (nh / ih);
        const cx = (iw - cw) * 0.5;
        const cy = (ih - ch) * 0.5;

        ctx.drawImage(
          baseImg,
          Math.max(0, cx),
          Math.max(0, cy),
          Math.min(iw, cw),
          Math.min(ih, ch),
          0,
          0,
          targetWidth,
          targetHeight
        );

        if (state.brandLogo) {
          const logoImg = new Image();
          logoImg.crossOrigin = 'anonymous';
          await new Promise((resolve, reject) => {
            logoImg.onload = resolve;
            logoImg.onerror = reject;
            logoImg.src = state.brandLogo!;
          });
          
          const pillX = (logoLayout.x / 100) * canvas.width;
          const pillY = (logoLayout.y / 100) * canvas.height;
          const pillWidth = (logoLayout.w / 100) * canvas.width;
          const pillHeight = (logoLayout.h / 100) * canvas.height;

          // Draw the transparent PNG logo directly without white background or padding!
          ctx.drawImage(logoImg, pillX, pillY, pillWidth, pillHeight);
        }

        if (state.designNumber) {
          const dX = (designLayout.x / 100) * canvas.width;
          const dY = (designLayout.y / 100) * canvas.height;
          const dW = (designLayout.w / 100) * canvas.width;
          const dH = (designLayout.h / 100) * canvas.height;

          const fontSize = Math.max(20, Math.floor(dH * 0.8));
          ctx.font = `bold ${fontSize}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          
          const textX = dX + dW / 2;
          const textY = dY + dH / 2;

          // Text outline
          ctx.lineWidth = Math.max(2, fontSize * 0.05);
          ctx.strokeStyle = 'black';
          ctx.strokeText(state.designNumber, textX, textY);

          // Text fill
          ctx.fillStyle = 'white';
          ctx.fillText(state.designNumber, textX, textY);
        }

        const dataUrl = canvas.toDataURL('image/jpeg', 0.98);
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `AI-Open-Image-${Date.now()}.jpg`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        if (onDownloaded) {
          setTimeout(() => onDownloaded(), 300);
        }
      } catch (err) {
        console.error("Failed to composite image on download", err);
        downloadRaw();
      }
    } else {
      downloadRaw();
    }
  };

  const [refineText, setRefineText] = useState('');
  const [isApplyingRefinement, setIsApplyingRefinement] = useState(false);

  const handleApplyRefine = (instruction: string) => {
    if (!instruction.trim()) return;
    setIsApplyingRefinement(true);
    if (onRefineImage) {
      onRefineImage(instruction);
    }
  };

  useEffect(() => {
    if (!isGenerating) {
      setIsApplyingRefinement(false);
    }
  }, [isGenerating]);

  const previewAspectRatio = (state.customWidth && state.customHeight)
    ? `${state.customWidth}/${state.customHeight}`
    : undefined;

  return (
    <div className="flex-1 bg-gray-50 dark:bg-gray-900 p-6 relative overflow-hidden transition-colors flex flex-col xl:flex-row gap-6 min-h-0">
      <div className="flex-1 flex flex-col min-h-0 relative">
        <div 
          ref={containerRef}
          className={`w-full h-full flex items-center justify-center border-2 border-dashed border-gray-300 dark:border-gray-700 rounded-2xl bg-gray-100 dark:bg-gray-800/30 overflow-hidden relative ${
            zoomScale > 1 && !isTransformMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
          }`}
          onPointerDown={handleContainerPointerDown}
          onPointerMove={handleContainerPointerMove}
          onPointerUp={handleContainerPointerUp}
        >
        <AnimatePresence mode="wait">
          {isGenerating ? (
            <motion.div
              key="generating"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.05 }}
              className="flex flex-col items-center justify-center space-y-4 absolute inset-0"
            >
              <div className="relative w-24 h-24">
                <div className="absolute inset-0 border-4 border-indigo-100 dark:border-indigo-900/50 rounded-full"></div>
                <div className="absolute inset-0 border-4 border-indigo-600 dark:border-indigo-400 rounded-full border-t-transparent animate-spin"></div>
              </div>
              <p className="text-gray-500 dark:text-gray-400 font-medium animate-pulse text-center max-w-xs transition-colors">
                {progressMsg || "Designing your masterpiece..."}
              </p>
            </motion.div>
          ) : image ? (
            <motion.div
              key="result-image"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="relative w-full h-full flex items-center justify-center transition-colors group"
            >
              {isTransformMode && (
                <div className="absolute top-6 left-1/2 -translate-x-1/2 bg-indigo-600/95 backdrop-blur-sm text-white text-xs font-semibold px-4 py-2 rounded-full shadow-lg z-[60] pointer-events-none animate-bounce flex items-center gap-1.5">
                  <Move className="w-3.5 h-3.5" />
                  <span>Drag & resize logo/design number. Press Esc or Ctrl+T to finish.</span>
                </div>
              )}

              <div 
                style={{
                  transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoomScale})`,
                  transformOrigin: 'center center',
                  transition: isPanning || dragState ? 'none' : 'transform 0.15s ease-out',
                  aspectRatio: previewAspectRatio,
                }}
                className="relative inline-block max-w-full max-h-full h-[95%] shadow-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl overflow-hidden"
              >
                {image.type === 'video' ? (
                  <video src={image.url} autoPlay loop controls className="max-w-full max-h-full object-contain block" />
                ) : (
                  <img 
                    ref={imageRef}
                    src={image.url} 
                    alt="Generated Fashion" 
                    style={{ 
                      aspectRatio: previewAspectRatio,
                      objectPosition: 'center center'
                    }}
                    className="max-w-full max-h-full w-full h-full object-contain block select-none pointer-events-none" 
                  />
                )}
                
                {state.brandLogo && image.type === 'image' && (
                  <div 
                    style={{
                      position: 'absolute',
                      left: `${logoLayout.x}%`,
                      top: `${logoLayout.y}%`,
                      width: `${logoLayout.w}%`,
                      height: `${logoLayout.h}%`,
                      touchAction: 'none'
                    }}
                    className={`z-50 flex items-center justify-center ${
                      isTransformMode 
                        ? `border-2 border-dashed ${selectedItem === 'logo' ? 'border-indigo-600 bg-indigo-50/20' : 'border-indigo-400/50 hover:border-indigo-500'} cursor-move` 
                        : ''
                    }`}
                    onPointerDown={(e) => handleItemPointerDown(e, 'logo')}
                  >
                    <div className="w-full h-full flex items-center justify-center overflow-hidden">
                      <img src={state.brandLogo} alt="Brand Logo" className="w-full h-full object-contain pointer-events-none" />
                    </div>
                    {isTransformMode && selectedItem === 'logo' && renderResizeHandles('logo')}
                  </div>
                )}

                {state.designNumber && image.type === 'image' && (
                  <div 
                    style={{
                      position: 'absolute',
                      left: `${designLayout.x}%`,
                      top: `${designLayout.y}%`,
                      width: `${designLayout.w}%`,
                      height: `${designLayout.h}%`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      touchAction: 'none'
                    }}
                    className={`z-50 ${
                      isTransformMode 
                        ? `border-2 border-dashed ${selectedItem === 'design' ? 'border-indigo-600 bg-indigo-50/20' : 'border-indigo-400/50 hover:border-indigo-500'} cursor-move` 
                        : ''
                    }`}
                    onPointerDown={(e) => handleItemPointerDown(e, 'design')}
                  >
                    <div 
                      className="text-white font-bold select-none text-center leading-none" 
                      style={{ 
                        fontSize: `calc(${designLayout.h}vw * 0.85)`,
                        textShadow: '2px 2px 0 #000, -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 0 4px 8px rgba(0,0,0,0.5)',
                        pointerEvents: 'none'
                      }}
                    >
                      {state.designNumber}
                    </div>
                    {isTransformMode && selectedItem === 'design' && renderResizeHandles('design')}
                  </div>
                )}
              </div>

              {/* Floating top right action bar */}
              <div className="absolute top-4 right-4 flex flex-wrap justify-end gap-2 opacity-95 group-hover:opacity-100 transition-opacity z-[70]">
                {image.type === 'image' && onOpenColorStudio && (
                  <button
                    onClick={onOpenColorStudio}
                    className="flex items-center gap-2 bg-gray-900 hover:bg-gray-800 text-white px-4 py-2 rounded-full shadow-lg font-semibold text-sm transition-all hover:scale-105 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-4 h-4" />
                    Color & Camera Raw
                  </button>
                )}
                {image.type === 'image' && onOrderPrint && (
                  <button
                    onClick={onOrderPrint}
                    className="flex items-center gap-2 bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 rounded-full shadow-lg font-semibold text-sm transition-all hover:scale-105 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    Order Print
                  </button>
                )}
                {image.type === 'image' && onUpscale && (
                  <button
                    onClick={onUpscale}
                    className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-full shadow-lg font-medium text-sm transition-all hover:scale-105 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-emerald-250 animate-pulse" />
                    AI Upscale (Gigapixel)
                  </button>
                )}
                {image.type === 'image' && onAnimate && (
                  <button
                    onClick={onAnimate}
                    className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-full shadow-lg font-medium text-sm transition-all hover:scale-105 cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    Animate
                  </button>
                )}
                <button
                  onClick={handleDownload}
                  className="flex items-center gap-2 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm hover:bg-white dark:hover:bg-gray-800 text-gray-900 dark:text-white px-4 py-2 rounded-full shadow-lg font-medium text-sm transition-all hover:scale-105 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Download
                </button>
              </div>

              {/* Zoom & Transform Controls Floating Bar */}
              <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-white/95 dark:bg-gray-800/95 backdrop-blur-md px-4 py-2.5 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 z-[70] transition-all opacity-90 hover:opacity-100">
                {/* Transform Toggle Button */}
                <button
                  onClick={() => {
                    setIsTransformMode(!isTransformMode);
                    if (isTransformMode) setSelectedItem(null);
                  }}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-xl font-medium text-xs transition-all ${
                    isTransformMode 
                      ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/20' 
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
                  }`}
                  title="Manual Placement / Free Transform (Ctrl + T)"
                >
                  <Move className="w-3.5 h-3.5" />
                  <span>Transform Mode (Ctrl+T)</span>
                </button>

                <div className="w-px h-5 bg-gray-200 dark:bg-gray-700" />

                {/* Zoom Controls */}
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={zoomOut}
                    disabled={zoomScale <= 1}
                    className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-40 transition-colors"
                    title="Zoom Out"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-semibold text-gray-600 dark:text-gray-300 min-w-[48px] text-center font-mono select-none">
                    {Math.round(zoomScale * 100)}%
                  </span>
                  <button
                    onClick={zoomIn}
                    disabled={zoomScale >= 5}
                    className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-40 transition-colors"
                    title="Zoom In"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <button
                    onClick={resetZoom}
                    disabled={zoomScale === 1 && panOffset.x === 0 && panOffset.y === 0}
                    className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-40 transition-colors"
                    title="Reset Zoom"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex flex-col items-center justify-center text-gray-400 dark:text-gray-500 space-y-4 transition-colors absolute inset-0"
            >
              <div className="w-24 h-24 bg-gray-200 dark:bg-gray-700 rounded-full flex items-center justify-center transition-colors">
                <ImageIcon className="w-10 h-10 text-gray-400 dark:text-gray-500 transition-colors" />
              </div>
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400">
                Your generated image will appear here
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>

    {/* Right side: Magic Refiner Card */}
    {image && !isGenerating && (
      <div className="w-full xl:w-96 flex flex-col gap-4 bg-white dark:bg-gray-800/80 p-5 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-xl overflow-y-auto shrink-0 animate-in slide-in-from-right duration-300">
        <div className="flex items-center gap-2 pb-3 border-b border-gray-100 dark:border-gray-700">
          <div className="p-2 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-lg">
            <Wand2 className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-white leading-tight">Magic Design Refiner</h3>
            <p className="text-[10px] text-gray-500 dark:text-gray-400">Refine & modify image details</p>
          </div>
        </div>

        <div className="space-y-3.5">
          <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed font-medium">
            If the outfit drape, print, jewellery, or background needs adjustments, select a quick correction below or describe your desired changes:
          </p>

          {/* Quick-Fix Chips */}
          <div className="space-y-2">
            <label className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider">Quick Corrections</label>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setRefineText("Make the model wear a fully draped elegant saree from head-to-toe with neat pleats and long flowy pallu, no cropping.")}
                className="text-xs px-2.5 py-1.5 rounded-full border border-indigo-100 dark:border-indigo-950 bg-indigo-50/50 dark:bg-indigo-950/20 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer text-left font-medium"
              >
                👗 Complete Saree Drape
              </button>
              <button
                type="button"
                onClick={() => setRefineText("Adorn the model with premium traditional gold Kundan pearl multi-layered necklace, matching statement earrings, and gold bangles.")}
                className="text-xs px-2.5 py-1.5 rounded-full border border-amber-100 dark:border-amber-950 bg-amber-50/50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/50 transition-colors cursor-pointer text-left font-medium"
              >
                ✨ Add Kundan Jewelry
              </button>
              <button
                type="button"
                onClick={() => setRefineText("Make the background a luxury tropical resort pathway next to a crystal-clear turquoise swimming pool, sunny daytime.")}
                className="text-xs px-2.5 py-1.5 rounded-full border border-teal-100 dark:border-teal-950 bg-teal-50/50 dark:bg-teal-950/20 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-950/50 transition-colors cursor-pointer text-left font-medium"
              >
                🏊 Luxury Pool Background
              </button>
              <button
                type="button"
                onClick={() => setRefineText("Ensure the model has a beautiful, highly symmetrical face, glowing skin tone, and a pleasant professional warm smile.")}
                className="text-xs px-2.5 py-1.5 rounded-full border border-purple-100 dark:border-purple-950 bg-purple-50/50 dark:bg-purple-950/20 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-950/50 transition-colors cursor-pointer text-left font-medium"
              >
                👩 Perfect Symmetrical Face
              </button>
              <button
                type="button"
                onClick={() => setRefineText("Enhance color richness, fine stitch details, contrasts, and professional catalog studio lighting.")}
                className="text-xs px-2.5 py-1.5 rounded-full border border-pink-100 dark:border-pink-950 bg-pink-50/50 dark:bg-pink-950/20 text-pink-700 dark:text-pink-300 hover:bg-pink-100 dark:hover:bg-pink-950/50 transition-colors cursor-pointer text-left font-medium"
              >
                ⚡ Enhance Lighting & Contrast
              </button>
            </div>
          </div>

          {/* Prompt input */}
          <div className="space-y-1.5 pt-1.5">
            <div className="flex justify-between items-center">
              <label className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider">Describe Custom Change</label>
              {refineText && (
                <button 
                  onClick={() => setRefineText('')}
                  className="text-[10px] text-red-500 hover:text-red-600 flex items-center gap-1 font-semibold"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              )}
            </div>
            <textarea
              value={refineText}
              onChange={(e) => setRefineText(e.target.value)}
              placeholder="e.g. Change hair to wavy, add gold bangles, make background a luxury showroom..."
              className="w-full h-24 p-3 text-xs bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none resize-none dark:text-white transition-colors"
            />
          </div>

          <button
            type="button"
            onClick={() => handleApplyRefine(refineText)}
            disabled={!refineText.trim() || isApplyingRefinement}
            className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-bold py-3 px-4 rounded-xl text-xs transition-all shadow-lg shadow-indigo-600/15 active:scale-[0.98] cursor-pointer"
          >
            {isApplyingRefinement ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                Applying Changes...
              </>
            ) : (
              <>
                <Wand2 className="w-4 h-4" />
                Apply Correction & Regenerate
              </>
            )}
          </button>
        </div>
      </div>
    )}
  </div>
);
}
