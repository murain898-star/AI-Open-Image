import React, { useState, useRef, useEffect } from 'react';
import { 
  Camera, 
  Upload, 
  Sparkles, 
  Trash2, 
  Download, 
  Check, 
  AlertCircle, 
  ShieldCheck, 
  Eye, 
  X, 
  RefreshCw, 
  Layers, 
  User, 
  Info,
  CheckCircle2,
  Ratio,
  Package,
  Wand2,
  Shirt,
  Printer,
  SlidersHorizontal
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { getDeviceAuthHeaders, notifyLicenseLocked } from '../lib/deviceIdentity';
import { ColorStudioModal } from './ColorStudioModal';

type StudioMode = 'product' | 'custom' | 'fashion';

interface StudioCreationState {
  studioMode: StudioMode;
  subjectImages: string[];
  secondaryImage: string | null;
  backgroundImage: string | null;
  aiPromptInstruction: string;
  // Product / Custom controls
  productCategory: string;
  shotStyle: string;
  lighting: string;
  // Fashion controls
  garmentType: string;
  gender: 'Female' | 'Male' | 'Non-binary';
  pose: string;
  // Canvas & quality
  aspectRatio: '3:4' | '1:1' | '9:16' | '4:3' | '16:9' | 'Custom';
  customWidth: number;
  customHeight: number;
  customUnit: 'pixels' | 'inches' | 'cm';
  customDPI: number;
  quality: '1K' | '2K' | '4K' | '8K';
}

const DEFAULT_STATE: StudioCreationState = {
  studioMode: 'product',
  subjectImages: [],
  secondaryImage: null,
  backgroundImage: null,
  aiPromptInstruction: '',
  productCategory: 'Auto',
  shotStyle: 'Commercial Studio',
  lighting: 'Softbox Daylight',
  garmentType: 'Auto',
  gender: 'Female',
  pose: 'Natural Standing',
  aspectRatio: '1:1',
  customWidth: 2400,
  customHeight: 2400,
  customUnit: 'pixels',
  customDPI: 300,
  quality: '4K'
};

const PRODUCT_CATEGORIES = [
  'Auto', 'Cosmetics & Skincare', 'Watch & Jewelry', 'Shoes & Bags', 'Electronics & Gadgets', 'Bottle & Packaging', 'Food & Beverage', 'Home & Decor', 'Gift Box / Accessories', 'Other Product'
];

const PRODUCT_SHOT_STYLES = [
  'Commercial Studio', 'Luxury Editorial', 'Lifestyle In-Use', 'Hero Floating Shot', 'Top-Down Flat Lay', 'Macro Close-Up'
];

const CUSTOM_VISUAL_STYLES = [
  'Photorealistic DSLR', 'Commercial Advertisement', 'Social Media Creative', 'Portrait Photography', 'Interior & Architecture', 'Poster / Banner Visual', '3D Product Render'
];

const LIGHTING_PRESETS = [
  'Softbox Daylight', 'Warm Golden Hour', 'Clean Bright White', 'Dramatic Rim Light', 'Moody Luxury Contrast', 'Neon Studio Glow'
];

const GARMENT_PRESETS = [
  'Auto', 'Saree', 'Lehenga', 'Dress', 'Kurti', 'Suit', 'Gown', 'Shirt', 'T-Shirt', 'Jacket', 'Activewear'
];

const POSE_PRESETS = [
  'Natural Standing',
  'Fashion Runway Walk',
  'Royal Seated Stance',
  '3/4 Angle Editorial Pose',
  'Over-the-Shoulder Look',
  'Hands on Waist'
];

const QUICK_CHIPS: Record<StudioMode, string[]> = {
  product: [
    'Clean White E-commerce Studio',
    'Luxury Marble Podium & Reflections',
    'Dynamic Water Splash & Droplets',
    'Warm Wooden Lifestyle Table',
    'Minimalist Pastel Pedestal',
    'Crisp Contact Shadows & 8K Focus'
  ],
  custom: [
    'Ultra-Realistic DSLR 8K Photo',
    'Cinematic Golden Hour Sunlight',
    'Clean Commercial Brand Ad',
    'Festive Promotion Creative',
    'Modern Minimalist Interior',
    'Dramatic Studio Rim Lighting'
  ],
  fashion: [
    'Golden Hour Natural Sunlight',
    'Vogue Editorial Lighting',
    'Luxury Kundan & Pearl Jewelry',
    'Wind-blown Elegant Pallu & Drape',
    'Minimal Studio Softbox',
    'High Fashion Model Look'
  ]
};

const ASPECT_RATIOS: { id: StudioCreationState['aspectRatio']; label: string; desc: string }[] = [
  { id: '1:1', label: '1:1 Square', desc: 'E-commerce, Amazon, FlipKart & Social' },
  { id: '3:4', label: '3:4 Portrait', desc: 'Catalogs, Posters & Editorial' },
  { id: '9:16', label: '9:16 Story', desc: 'Instagram Reels, Status & Vertical Ads' },
  { id: '4:3', label: '4:3 Standard', desc: 'Landscape Product Showcase' },
  { id: '16:9', label: '16:9 Banner', desc: 'Website Hero Banners & YouTube' },
  { id: 'Custom', label: 'Custom Canvas', desc: 'Exact Pixels / Inches / DPI' }
];

interface StudioCreatorViewProps {
  isLicensed: boolean;
  onNavigateToLicense: () => void;
  geminiApiKey?: string | null;
  onOpenKeyModal?: () => void;
  onOrderPrint?: (imageUrl: string) => void;
}

const compressUploadedImage = (file: File, maxDimension = 1536, quality = 0.92): Promise<string> => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(e.target?.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(e.target?.result as string);
      img.src = e.target?.result as string;
    };
    reader.onerror = () => {
      const fallbackReader = new FileReader();
      fallbackReader.onload = () => resolve(fallbackReader.result as string);
      fallbackReader.readAsDataURL(file);
    };
    reader.readAsDataURL(file);
  });
};

export function StudioCreatorView({ isLicensed, onNavigateToLicense, geminiApiKey, onOpenKeyModal, onOrderPrint }: StudioCreatorViewProps) {
  const [form, setForm] = useState<StudioCreationState>(DEFAULT_STATE);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [resultImage, setResultImage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [autoPurgedNotice, setAutoPurgedNotice] = useState<string | null>(null);
  const [showColorStudio, setShowColorStudio] = useState(false);

  const subjectInputRef = useRef<HTMLInputElement>(null);
  const secondaryInputRef = useRef<HTMLInputElement>(null);
  const bgInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoPurgedNotice) {
      const t = setTimeout(() => setAutoPurgedNotice(null), 8000);
      return () => clearTimeout(t);
    }
  }, [autoPurgedNotice]);

  const handleModeSwitch = (mode: StudioMode) => {
    setForm(prev => ({
      ...prev,
      studioMode: mode,
      shotStyle: mode === 'custom' ? 'Photorealistic DSLR' : 'Commercial Studio',
      aspectRatio: mode === 'fashion' ? '3:4' : prev.aspectRatio
    }));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, target: 'subject' | 'secondary' | 'bg') => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    if (target === 'subject') {
      const fileList: File[] = Array.from(files);
      const compressedList = await Promise.all(
        fileList.map((file) => compressUploadedImage(file, 896, 0.80))
      );
      setForm((prev) => ({
        ...prev,
        subjectImages: [...prev.subjectImages, ...compressedList]
      }));
    } else {
      const file: File = files[0];
      const compressed = await compressUploadedImage(file, 896, 0.80);
      if (target === 'secondary') {
        setForm((prev) => ({ ...prev, secondaryImage: compressed }));
      } else {
        setForm((prev) => ({ ...prev, backgroundImage: compressed }));
      }
    }
    e.target.value = '';
  };

  const handleRemoveSubject = (index: number) => {
    setForm(prev => ({
      ...prev,
      subjectImages: prev.subjectImages.filter((_, i) => i !== index)
    }));
  };

  const handleGenerateStudioImage = async () => {
    // 1. Strict License check first
    if (!isLicensed) {
      setErrorMsg('License Required: Bina software license ke aap images create nahi kar sakte. Pehle license activate karein.');
      onNavigateToLicense();
      return;
    }

    // 2. Strict Gemini API Key check
    const rawKey = geminiApiKey || (typeof window !== 'undefined' ? (localStorage.getItem('fashion_ai_gemini_key') || localStorage.getItem('USER_GEMINI_API_KEY')) : '');
    const savedKey = rawKey ? rawKey.trim() : '';
    if (!savedKey || savedKey.length < 15 || savedKey === 'PROXY') {
      setErrorMsg('Gemini API Key Required: Image banane se pehle apni Google Gemini API key add karna zaroori hai.');
      if (onOpenKeyModal) {
        onOpenKeyModal();
      }
      return;
    }

    const userDirectives = form.aiPromptInstruction.trim();
    const hasAnyInput = form.subjectImages.length > 0 || userDirectives.length > 0 || Boolean(form.secondaryImage) || Boolean(form.backgroundImage);
    if (!hasAnyInput) {
      setErrorMsg('Kripya kam se kam ek photo upload karein ya neeche box me likhein ki aapko kaisi image banani hai.');
      return;
    }

    setErrorMsg(null);
    setAutoPurgedNotice(null);
    setIsGenerating(true);
    setProgressMsg(
      form.subjectImages.length > 0
        ? 'Step 1/3: Analyzing your uploaded photos and details...'
        : 'Step 1/3: Preparing your custom Studio scene from prompt...'
    );

    try {
      const parts: any[] = [];

      // 1. Primary Subject / Product / Garment Photos (if uploaded)
      form.subjectImages.forEach((dataUrl, idx) => {
        const matches = dataUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        if (matches && matches.length === 3) {
          parts.push({
            inlineData: { mimeType: matches[1], data: matches[2] }
          });
          const labelText =
            form.studioMode === 'fashion'
              ? `[REFERENCE GARMENT PHOTO #${idx + 1}]: Replicate this exact garment, fabric weave, pattern print, stitch lines, borders, neckline, and color tone with complete photorealistic precision.`
              : `[PRIMARY UPLOADED SUBJECT/PRODUCT PHOTO #${idx + 1}]: Keep this exact product/subject, shape, label/text, colors, texture, and proportions authentic while placing it cleanly into the requested scene.`;
          parts.push({ text: labelText });
        }
      });

      // 2. Secondary Subject / Model / Hand Reference (if provided)
      if (form.secondaryImage) {
        const matches = form.secondaryImage.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        if (matches && matches.length === 3) {
          parts.push({
            inlineData: { mimeType: matches[1], data: matches[2] }
          });
          const secText =
            form.studioMode === 'fashion'
              ? `[REFERENCE MODEL PHOTO]: Replicate this exact model's face, facial features, body structure, skin tone, hair styling, and appearance wearing the garment.`
              : `[SECONDARY / MODEL / PROPS REFERENCE PHOTO]: Incorporate this exact person, hand, or prop naturally with the main subject.`;
          parts.push({ text: secText });
        }
      }

      // 3. Uploaded Background / Environment Photo (if provided)
      if (form.backgroundImage) {
        const matches = form.backgroundImage.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        if (matches && matches.length === 3) {
          parts.push({
            inlineData: { mimeType: matches[1], data: matches[2] }
          });
          parts.push({
            text: `[REFERENCE BACKGROUND PHOTO]: Place the subject naturally inside this exact background scene, matching lighting, shadows, reflections, and perspective.`
          });
        }
      }

      // 4. Mode-aware prompt construction
      let basePrompt = '';
      if (form.studioMode === 'fashion') {
        const garmentName = form.garmentType !== 'Auto' ? form.garmentType : 'designer garment';
        basePrompt = `High-end commercial fashion photography. `;
        if (form.secondaryImage) {
          basePrompt += `Feature the exact model from the reference photo wearing the ${form.subjectImages.length > 0 ? 'uploaded ' : ''}${garmentName}. `;
        } else {
          basePrompt += `A ${form.gender.toLowerCase()} fashion model with natural skin texture wearing the ${form.subjectImages.length > 0 ? 'uploaded ' : ''}${garmentName}. `;
        }
        basePrompt += form.backgroundImage
          ? `Seamlessly placed in the uploaded background environment with realistic lighting and shadows. `
          : `Set in a clean professional photography setting with natural lighting. `;
        basePrompt += `Pose: ${form.pose}. `;
        if (userDirectives) basePrompt += `Creative Directives: ${userDirectives}. `;
      } else if (form.studioMode === 'product') {
        const cat = form.productCategory !== 'Auto' ? `${form.productCategory} ` : '';
        basePrompt = `High-end commercial ${cat}product studio photography. `;
        if (form.subjectImages.length > 0) {
          basePrompt += `Keep the uploaded product completely faithful in shape, label/branding, material, and color. `;
        }
        if (form.secondaryImage) {
          basePrompt += `Naturally include the uploaded hand/model/props reference interacting with the product. `;
        }
        if (form.backgroundImage) {
          basePrompt += `Compose the product cleanly onto the uploaded background scene with accurate surface shadows and reflections. `;
        }
        basePrompt += `Shot style: ${form.shotStyle}. Lighting: ${form.lighting}. `;
        if (userDirectives) {
          basePrompt += `User Requirements: ${userDirectives}. `;
        } else if (form.subjectImages.length > 0) {
          basePrompt += `Place the product on an elegant studio surface with crisp commercial lighting, clean composition, and natural contact shadows. `;
        }
      } else {
        // Custom / Any Image mode
        basePrompt = `Style: ${form.shotStyle}. Lighting: ${form.lighting}. `;
        if (form.subjectImages.length > 0) {
          basePrompt += `Use the uploaded primary image(s) accurately as the main subject. `;
        }
        if (form.secondaryImage) {
          basePrompt += `Include the uploaded secondary subject/style reference. `;
        }
        if (form.backgroundImage) {
          basePrompt += `Use the uploaded background environment cleanly. `;
        }
        if (userDirectives) {
          basePrompt += `${userDirectives}. `;
        } else {
          basePrompt += `Create a crisp, photorealistic, high-definition studio visual. `;
        }
      }

      setProgressMsg(`Step 2/3: Creating native ${form.quality} image directly with Google Gemini Studio Engine...`);

      const chosenAspect = form.aspectRatio === 'Custom' ? '3:4' : form.aspectRatio;

      const response = await fetch('/api/generate-fashion-model', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getDeviceAuthHeaders(),
        },
        body: JSON.stringify({
          prompt: basePrompt,
          userPrompt: userDirectives,
          parts,
          aspectRatio: chosenAspect,
          imageSize: form.quality,
          quality: form.quality,
          studioMode: form.studioMode,
          productCategory: form.productCategory,
          shotStyle: form.shotStyle,
          lighting: form.lighting,
          gender: form.gender,
          garmentType: form.garmentType,
          pose: form.pose,
          background: form.backgroundImage ? 'Uploaded Reference' : form.lighting,
          strictFidelity: true,
          customApiKey: savedKey
        })
      });

      if (!response.ok) {
        let errMsgLocal = 'Failed to generate studio image.';
        try {
          const rawText = await response.text();
          try {
            const errJson = JSON.parse(rawText);
            errMsgLocal = errJson.error || errJson.message || errMsgLocal;
            if (response.status === 403 && (errJson?.expired || errJson?.cancelled || errJson?.code === 'LICENSE_DEVICE_LOCKED')) {
              notifyLicenseLocked({ reason: errMsgLocal, expired: Boolean(errJson?.expired), cancelled: Boolean(errJson?.cancelled) });
            }
          } catch {
            if (response.status === 413) {
              errMsgLocal = 'Uploaded photos are too large. Please use slightly smaller images.';
            } else if (response.status === 504) {
              errMsgLocal = 'AI generation timed out. Please try again.';
            } else if (rawText && rawText.length < 300) {
              errMsgLocal = rawText;
            }
          }
        } catch {}
        throw new Error(errMsgLocal);
      }

      const data = await response.json();
      if (!data || !data.url) {
        throw new Error('No image was returned by the AI engine.');
      }

      setProgressMsg('Step 3/3: Finalizing image in memory...');
      setResultImage(data.url);
      setProgressMsg(null);
    } catch (err: any) {
      console.error('Studio creation error:', err);
      setErrorMsg(err.message || 'An error occurred during generation.');
      setProgressMsg(null);
    } finally {
      setIsGenerating(false);
    }
  };

  // Safe client-side Download + Instant Memory Wipe
  const handleDownloadAndPurge = async () => {
    if (!resultImage) return;
    const currentUrl = resultImage;

    try {
      const baseImg = new Image();
      baseImg.crossOrigin = 'anonymous';
      await new Promise((resolve, reject) => {
        baseImg.onload = resolve;
        baseImg.onerror = reject;
        baseImg.src = currentUrl;
      });

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not create canvas context');

      let targetWidth = baseImg.width;
      let targetHeight = baseImg.height;

      if (form.aspectRatio === 'Custom') {
        if (form.customUnit === 'inches') {
          targetWidth = Math.round(form.customWidth * form.customDPI);
          targetHeight = Math.round(form.customHeight * form.customDPI);
        } else if (form.customUnit === 'cm') {
          targetWidth = Math.round((form.customWidth / 2.54) * form.customDPI);
          targetHeight = Math.round((form.customHeight / 2.54) * form.customDPI);
        } else {
          targetWidth = Math.round(form.customWidth);
          targetHeight = Math.round(form.customHeight);
        }
      }

      canvas.width = targetWidth;
      canvas.height = targetHeight;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(baseImg, 0, 0, targetWidth, targetHeight);

      const downloadUrl = canvas.toDataURL('image/jpeg', 0.98);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `AI-Studio-${form.studioMode}-${Date.now()}.jpg`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setTimeout(() => {
        if (currentUrl.startsWith('blob:')) {
          try { URL.revokeObjectURL(currentUrl); } catch {}
        }
        setResultImage(null);
        setAutoPurgedNotice('Downloaded & Auto-Deleted: Aapki generated image device me save ho gayi hai aur app memory se turant delete kar di gayi hai.');
      }, 350);
    } catch (err: any) {
      console.error('Download error:', err);
      const link = document.createElement('a');
      link.href = currentUrl;
      link.download = `AI-Studio-${form.studioMode}-${Date.now()}.jpg`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setTimeout(() => {
        if (currentUrl.startsWith('blob:')) {
          try { URL.revokeObjectURL(currentUrl); } catch {}
        }
        setResultImage(null);
        setAutoPurgedNotice('Downloaded & Auto-Deleted: Image save ho gayi hai aur app memory se automatically delete ho gayi hai.');
      }, 350);
    }
  };

  const handleManualClear = () => {
    if (resultImage && resultImage.startsWith('blob:')) {
      try { URL.revokeObjectURL(resultImage); } catch {}
    }
    setResultImage(null);
    setAutoPurgedNotice('Image cleared from memory.');
  };

  const canGenerate =
    !isGenerating &&
    (form.subjectImages.length > 0 ||
      form.aiPromptInstruction.trim().length > 0 ||
      Boolean(form.secondaryImage) ||
      Boolean(form.backgroundImage));

  return (
    <div className="flex-1 h-full overflow-y-auto bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 transition-colors">
      <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        
        {/* Header Banner */}
        <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 border border-gray-200 dark:border-gray-700 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-purple-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-indigo-200 dark:shadow-none">
                <Camera className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2 flex-wrap">
                  All-Purpose AI Studio Creator
                  <span className="text-[10px] px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-700">
                    Products • Ads • Fashion • Any Image
                  </span>
                </h1>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Create product shoots, marketing creatives, fashion photos, or any custom image from prompts or uploaded photos. Auto-deletes immediately after download.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Auto-Delete Privacy</span>
            </div>
            {!isLicensed && (
              <button
                onClick={onNavigateToLicense}
                className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors shadow-sm cursor-pointer"
              >
                License Studio
              </button>
            )}
          </div>
        </div>

        {/* Notices */}
        <AnimatePresence>
          {autoPurgedNotice && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-3 text-emerald-900 dark:text-emerald-200 text-xs shadow-xs"
            >
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <p className="font-medium">{autoPurgedNotice}</p>
              </div>
              <button onClick={() => setAutoPurgedNotice(null)} className="text-emerald-600 hover:text-emerald-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}

          {errorMsg && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-start justify-between gap-3 text-red-900 dark:text-red-200 text-xs shadow-xs"
            >
              <div className="flex items-start gap-2.5 flex-1">
                <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <div className="space-y-2">
                  <p className="font-medium leading-relaxed">{errorMsg}</p>
                  <div className="flex flex-wrap gap-2">
                    {onOpenKeyModal && /api key|leaked|billing|quota|permission|401|403|429/i.test(errorMsg) && (
                      <button
                        type="button"
                        onClick={onOpenKeyModal}
                        className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold text-[11px] cursor-pointer transition-colors"
                      >
                        API Key & Billing Setup
                      </button>
                    )}
                    {/license|computer|ip address/i.test(errorMsg) && (
                      <button
                        type="button"
                        onClick={onNavigateToLicense}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-[11px] cursor-pointer transition-colors"
                      >
                        Open License
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <button onClick={() => setErrorMsg(null)} className="text-red-500 hover:text-red-700 cursor-pointer shrink-0">
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Studio Mode Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => handleModeSwitch('product')}
            className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
              form.studioMode === 'product'
                ? 'bg-indigo-50/90 dark:bg-indigo-950/40 border-indigo-600 shadow-sm'
                : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-indigo-300'
            }`}
          >
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              form.studioMode === 'product' ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300'
            }`}>
              <Package className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-bold text-gray-900 dark:text-white">Product Shoot</p>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                Watches, bottles, cosmetics, shoes, electronics, food & e-commerce
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleModeSwitch('custom')}
            className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
              form.studioMode === 'custom'
                ? 'bg-purple-50/90 dark:bg-purple-950/40 border-purple-600 shadow-sm'
                : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-purple-300'
            }`}
          >
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              form.studioMode === 'custom' ? 'bg-purple-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300'
            }`}>
              <Wand2 className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-bold text-gray-900 dark:text-white">Any Image / Custom</p>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                Create any scene, poster, ad, portrait, interior, or idea from text or photo
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleModeSwitch('fashion')}
            className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
              form.studioMode === 'fashion'
                ? 'bg-pink-50/90 dark:bg-pink-950/40 border-pink-600 shadow-sm'
                : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-pink-300'
            }`}
          >
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              form.studioMode === 'fashion' ? 'bg-pink-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300'
            }`}>
              <Shirt className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-bold text-gray-900 dark:text-white">Fashion & Apparel</p>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                Saree, lehenga, kurti, outfits & model lookbook shoots
              </p>
            </div>
          </button>
        </div>

        {/* Workspace Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          
          {/* Left Column: Uploads & Studio Directives (7 Cols) */}
          <div className="lg:col-span-7 space-y-6">
            
            {/* Section 1: Primary Subject / Product / Reference Upload (Optional) */}
            <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 border border-gray-200 dark:border-gray-700 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-xs flex items-center justify-center font-bold">1</span>
                    {form.studioMode === 'product'
                      ? `Upload Product Photo(s) (${form.subjectImages.length}) — Optional`
                      : form.studioMode === 'fashion'
                        ? `Upload Garment / Outfit Photo(s) (${form.subjectImages.length}) — Optional`
                        : `Upload Subject / Reference Photo(s) (${form.subjectImages.length}) — Optional`}
                  </h2>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    {form.studioMode === 'product'
                      ? 'Apne product (bottle, watch, shoe, box, jewelry, etc.) ki photo upload karein, ya bina photo ke sirf prompt likh kar naya product shoot banayein.'
                      : form.studioMode === 'fashion'
                        ? 'Upload your garment photoshoot photos, or leave empty and describe the outfit in your prompt.'
                        : 'Koi bhi reference photo upload karein jise transform ya place karna ho, ya sirf neeche prompt likh kar koi bhi nayi image banayein.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => subjectInputRef.current?.click()}
                  className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Add Photos</span>
                </button>
                <input
                  ref={subjectInputRef}
                  type="file"
                  multiple
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e, 'subject')}
                />
              </div>

              {form.subjectImages.length === 0 ? (
                <div 
                  onClick={() => subjectInputRef.current?.click()}
                  className="border-2 border-dashed border-gray-200 dark:border-gray-700 hover:border-indigo-500 dark:hover:border-indigo-400 rounded-2xl p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors bg-gray-50/50 dark:bg-gray-800/40"
                >
                  <div className="w-11 h-11 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-2.5">
                    <Camera className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-bold text-gray-800 dark:text-gray-200">
                    {form.studioMode === 'product'
                      ? 'Click to upload product photo (Optional)'
                      : form.studioMode === 'fashion'
                        ? 'Click to upload garment photo (Optional)'
                        : 'Click to upload any reference image (Optional)'}
                  </p>
                  <p className="text-[11px] text-gray-400 mt-1">
                    Supports single or multiple angles (JPG, PNG) — or skip & describe below
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                  {form.subjectImages.map((img, idx) => (
                    <div key={idx} className="group relative aspect-square rounded-2xl overflow-hidden border border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-900">
                      <img src={img} alt={`Reference ${idx + 1}`} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                        <button
                          onClick={() => handleRemoveSubject(idx)}
                          className="p-1.5 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors shadow-sm cursor-pointer"
                          title="Remove photo"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/60 text-[10px] text-white font-mono">
                        #{idx + 1}
                      </span>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => subjectInputRef.current?.click()}
                    className="aspect-square rounded-2xl border-2 border-dashed border-gray-300 dark:border-gray-700 hover:border-indigo-500 flex flex-col items-center justify-center text-gray-400 hover:text-indigo-600 transition-colors cursor-pointer bg-gray-50/50 dark:bg-gray-800/20"
                  >
                    <Upload className="w-5 h-5 mb-1" />
                    <span className="text-[10px] font-semibold">+ Add More</span>
                  </button>
                </div>
              )}
            </div>

            {/* Section 2 & 3: Secondary Reference & Background Reference Uploads */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              
              {/* Secondary / Person / Props Card */}
              <div className="bg-white dark:bg-gray-800 rounded-3xl p-5 border border-gray-200 dark:border-gray-700 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-purple-600 text-white text-xs flex items-center justify-center font-bold">2</span>
                    <h3 className="text-xs font-bold text-gray-900 dark:text-white uppercase tracking-wider">
                      {form.studioMode === 'product'
                        ? 'Hand / Model / Props'
                        : form.studioMode === 'fashion'
                          ? 'Model Reference'
                          : 'Secondary Subject / Style'}
                    </h3>
                  </div>
                  {form.secondaryImage && (
                    <button
                      onClick={() => setForm(prev => ({ ...prev, secondaryImage: null }))}
                      className="text-[11px] text-red-500 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  {form.studioMode === 'product'
                    ? 'Optional: Upload a person, hand, or prop to hold/pair with your product.'
                    : form.studioMode === 'fashion'
                      ? 'Optional: Upload a model face/pose photo to wear the garment.'
                      : 'Optional: Upload a style or secondary object/person to include.'}
                </p>

                {form.secondaryImage ? (
                  <div className="relative aspect-video rounded-2xl overflow-hidden border border-gray-200 dark:border-gray-700">
                    <img src={form.secondaryImage} alt="Secondary Reference" className="w-full h-full object-cover" />
                    <button
                      onClick={() => secondaryInputRef.current?.click()}
                      className="absolute bottom-2 right-2 px-2.5 py-1 bg-black/60 hover:bg-black/80 text-white rounded-lg text-[10px] font-medium transition-colors cursor-pointer"
                    >
                      Replace
                    </button>
                  </div>
                ) : (
                  <div 
                    onClick={() => secondaryInputRef.current?.click()}
                    className="border-2 border-dashed border-gray-200 dark:border-gray-700 hover:border-purple-500 rounded-2xl p-5 flex flex-col items-center justify-center text-center cursor-pointer transition-colors bg-gray-50/50 dark:bg-gray-800/40"
                  >
                    <User className="w-6 h-6 text-purple-500 mb-1.5" />
                    <p className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                      {form.studioMode === 'fashion' ? 'Upload Model Photo' : 'Upload Extra Photo'}
                    </p>
                    <p className="text-[10px] text-gray-400 mt-0.5">Optional reference</p>
                  </div>
                )}
                <input
                  ref={secondaryInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e, 'secondary')}
                />
              </div>

              {/* Background Reference Card */}
              <div className="bg-white dark:bg-gray-800 rounded-3xl p-5 border border-gray-200 dark:border-gray-700 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-teal-600 text-white text-xs flex items-center justify-center font-bold">3</span>
                    <h3 className="text-xs font-bold text-gray-900 dark:text-white uppercase tracking-wider">Background / Scene</h3>
                  </div>
                  {form.backgroundImage && (
                    <button
                      onClick={() => setForm(prev => ({ ...prev, backgroundImage: null }))}
                      className="text-[11px] text-red-500 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  Optional: Upload your own studio backdrop, table, room, or outdoor scene.
                </p>

                {form.backgroundImage ? (
                  <div className="relative aspect-video rounded-2xl overflow-hidden border border-gray-200 dark:border-gray-700">
                    <img src={form.backgroundImage} alt="Background Reference" className="w-full h-full object-cover" />
                    <button
                      onClick={() => bgInputRef.current?.click()}
                      className="absolute bottom-2 right-2 px-2.5 py-1 bg-black/60 hover:bg-black/80 text-white rounded-lg text-[10px] font-medium transition-colors cursor-pointer"
                    >
                      Replace
                    </button>
                  </div>
                ) : (
                  <div 
                    onClick={() => bgInputRef.current?.click()}
                    className="border-2 border-dashed border-gray-200 dark:border-gray-700 hover:border-teal-500 rounded-2xl p-5 flex flex-col items-center justify-center text-center cursor-pointer transition-colors bg-gray-50/50 dark:bg-gray-800/40"
                  >
                    <Layers className="w-6 h-6 text-teal-500 mb-1.5" />
                    <p className="text-xs font-semibold text-gray-700 dark:text-gray-300">Upload Background</p>
                    <p className="text-[10px] text-gray-400 mt-0.5">Or let AI create the scene</p>
                  </div>
                )}
                <input
                  ref={bgInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e, 'bg')}
                />
              </div>

            </div>

            {/* Section 4: AI Prompt & Mode Controls */}
            <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 border border-gray-200 dark:border-gray-700 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-amber-600 text-white text-xs flex items-center justify-center font-bold">4</span>
                  <h2 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider">
                    Describe What You Want AI to Create
                  </h2>
                </div>
                <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                  Prompt + Visual AI
                </span>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Simple language me likhein (Hindi/Hinglish/English) — kis tarah ka product shoot, scene, lighting, ya image chahiye.
              </p>

              <div className="space-y-2">
                <textarea
                  rows={3}
                  value={form.aiPromptInstruction}
                  onChange={(e) => setForm(prev => ({ ...prev, aiPromptInstruction: e.target.value }))}
                  placeholder={
                    form.studioMode === 'product'
                      ? 'e.g. Luxury watch placed on black wet slate stone with soft golden rim lighting and water droplets, sharp commercial product shoot...'
                      : form.studioMode === 'fashion'
                        ? 'e.g. Model wearing the outfit in warm golden hour daylight beside a luxury pool with natural expression...'
                        : 'e.g. A modern minimalist cafe interior with warm sunlight, wooden tables, coffee cups, ultra photorealistic DSLR shot...'
                  }
                  className="w-full px-4 py-3 rounded-2xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none transition-all placeholder:text-gray-400"
                />
                
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {QUICK_CHIPS[form.studioMode].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        setForm(prev => ({
                          ...prev,
                          aiPromptInstruction: prev.aiPromptInstruction 
                            ? `${prev.aiPromptInstruction.trim()}, ${chip}` 
                            : chip
                        }));
                      }}
                      className="text-[11px] px-2.5 py-1 rounded-full bg-gray-100 dark:bg-gray-700 hover:bg-indigo-50 dark:hover:bg-indigo-900/40 text-gray-700 dark:text-gray-300 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                    >
                      + {chip}
                    </button>
                  ))}
                </div>
              </div>

              {/* Mode-Specific Quick Preset Dropdowns */}
              {form.studioMode === 'fashion' ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                  <div>
                    <label className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase mb-1">Garment Type</label>
                    <select
                      value={form.garmentType}
                      onChange={(e) => setForm(prev => ({ ...prev, garmentType: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-semibold focus:outline-none"
                    >
                      {GARMENT_PRESETS.map(g => <option key={g} value={g}>{g}</option>)}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase mb-1">Model Gender</label>
                    <select
                      value={form.gender}
                      onChange={(e) => setForm(prev => ({ ...prev, gender: e.target.value as any }))}
                      className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-semibold focus:outline-none"
                    >
                      <option value="Female">Female Model</option>
                      <option value="Male">Male Model</option>
                      <option value="Non-binary">Non-binary</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase mb-1">Model Pose</label>
                    <select
                      value={form.pose}
                      onChange={(e) => setForm(prev => ({ ...prev, pose: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-semibold focus:outline-none"
                    >
                      {POSE_PRESETS.map(p => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                  <div>
                    <label className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase mb-1">
                      {form.studioMode === 'product' ? 'Product Category' : 'Subject Category'}
                    </label>
                    <select
                      value={form.productCategory}
                      onChange={(e) => setForm(prev => ({ ...prev, productCategory: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-semibold focus:outline-none"
                    >
                      {PRODUCT_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase mb-1">
                      {form.studioMode === 'product' ? 'Shoot Style' : 'Visual Style'}
                    </label>
                    <select
                      value={form.shotStyle}
                      onChange={(e) => setForm(prev => ({ ...prev, shotStyle: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-semibold focus:outline-none"
                    >
                      {(form.studioMode === 'product' ? PRODUCT_SHOT_STYLES : CUSTOM_VISUAL_STYLES).map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase mb-1">Studio Lighting</label>
                    <select
                      value={form.lighting}
                      onChange={(e) => setForm(prev => ({ ...prev, lighting: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-semibold focus:outline-none"
                    >
                      {LIGHTING_PRESETS.map(l => <option key={l} value={l}>{l}</option>)}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Section 5: Page Size & Generate Button */}
            <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 border border-gray-200 dark:border-gray-700 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-xs flex items-center justify-center font-bold">5</span>
                  <h2 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider">
                    Canvas Size & Aspect Ratio
                  </h2>
                </div>
                <span className="text-xs text-gray-400">Choose preset or custom dimensions</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {ASPECT_RATIOS.map((item) => {
                  const isSelected = form.aspectRatio === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setForm(prev => ({ ...prev, aspectRatio: item.id }))}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                        isSelected 
                          ? 'border-indigo-600 bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 shadow-xs' 
                          : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 text-gray-700 dark:text-gray-300'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-bold">{item.label}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />}
                      </div>
                      <p className="text-[10px] text-gray-500 dark:text-gray-400 line-clamp-1">{item.desc}</p>
                    </button>
                  );
                })}
              </div>

              {form.aspectRatio === 'Custom' && (
                <div className="p-4 rounded-2xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-700 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-700 dark:text-gray-300">Custom Canvas Dimensions:</span>
                    <div className="flex items-center gap-1 bg-white dark:bg-gray-800 p-1 rounded-xl border border-gray-200 dark:border-gray-700">
                      {(['pixels', 'inches', 'cm'] as const).map(unit => (
                        <button
                          key={unit}
                          type="button"
                          onClick={() => setForm(prev => ({ ...prev, customUnit: unit }))}
                          className={`px-2.5 py-1 text-[11px] font-bold rounded-lg uppercase cursor-pointer transition-colors ${
                            form.customUnit === unit 
                              ? 'bg-indigo-600 text-white' 
                              : 'text-gray-500 hover:text-gray-800 dark:hover:text-white'
                          }`}
                        >
                          {unit}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">Width ({form.customUnit})</label>
                      <input
                        type="number"
                        value={form.customWidth}
                        onChange={(e) => setForm(prev => ({ ...prev, customWidth: Number(e.target.value) || 0 }))}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">Height ({form.customUnit})</label>
                      <input
                        type="number"
                        value={form.customHeight}
                        onChange={(e) => setForm(prev => ({ ...prev, customHeight: Number(e.target.value) || 0 }))}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">DPI / Resolution</label>
                      <input
                        type="number"
                        value={form.customDPI}
                        onChange={(e) => setForm(prev => ({ ...prev, customDPI: Number(e.target.value) || 300 }))}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-bold"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Native Output Quality Selector (Direct 1K / 2K / 4K / 8K — No Upscaling) */}
              <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-gray-700">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                    Image Quality (Direct Native)
                  </span>
                  <span className="text-[10px] text-gray-400">No upscaling — direct AI output</span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {(['1K', '2K', '4K', '8K'] as const).map((q) => {
                    const active = form.quality === q;
                    return (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setForm(prev => ({ ...prev, quality: q }))}
                        className={`py-2.5 px-2 rounded-xl border text-center transition-all cursor-pointer ${
                          active
                            ? 'border-indigo-600 bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold'
                            : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:border-gray-300 dark:hover:border-gray-600'
                        }`}
                      >
                        <div className="text-sm font-extrabold">{q}</div>
                        <div className="text-[10px] text-gray-500 dark:text-gray-400">
                          {q === '1K' ? 'Standard' : q === '2K' ? 'HD' : q === '4K' ? 'Ultra HD' : 'Master'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Master Generate Button */}
              <button
                type="button"
                onClick={handleGenerateStudioImage}
                disabled={!canGenerate}
                className="w-full py-4 px-6 rounded-2xl bg-gradient-to-r from-purple-600 via-indigo-600 to-blue-600 hover:from-purple-700 hover:via-indigo-700 hover:to-blue-700 text-white font-bold text-sm shadow-lg shadow-indigo-200 dark:shadow-none flex items-center justify-center gap-3 transition-all disabled:opacity-50 cursor-pointer"
              >
                {isGenerating ? (
                  <>
                    <RefreshCw className="w-5 h-5 animate-spin" />
                    <span>Creating Your Studio Image...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-5 h-5 text-yellow-300" />
                    <span>
                      {form.studioMode === 'product'
                        ? 'Generate Product Studio Shoot'
                        : form.studioMode === 'fashion'
                          ? 'Generate Fashion Studio Photograph'
                          : 'Generate Studio Image'}
                    </span>
                  </>
                )}
              </button>
            </div>

          </div>

          {/* Right Column: AI Live Result Preview & Instant Download/Purge (5 Cols) */}
          <div className="lg:col-span-5 space-y-6 lg:sticky lg:top-6">
            
            <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 border border-gray-200 dark:border-gray-700 shadow-sm space-y-4">
              
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                    <Eye className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    Live Studio Preview
                  </h3>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">
                    Temporary in-memory preview only
                  </p>
                </div>
                {resultImage && (
                  <button
                    onClick={handleManualClear}
                    className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors cursor-pointer"
                    title="Clear from memory"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="relative w-full aspect-[3/4] rounded-2xl bg-gray-100 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 overflow-hidden flex items-center justify-center">
                {isGenerating ? (
                  <div className="p-6 text-center space-y-4">
                    <div className="w-16 h-16 rounded-3xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center mx-auto">
                      <RefreshCw className="w-8 h-8 text-indigo-600 dark:text-indigo-400 animate-spin" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-gray-900 dark:text-white">Generating Studio Photograph...</p>
                      <p className="text-[11px] text-indigo-600 dark:text-indigo-400 animate-pulse font-medium">{progressMsg}</p>
                    </div>
                  </div>
                ) : resultImage ? (
                  <img
                    src={resultImage}
                    alt="AI Generated Studio Result"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="p-8 text-center space-y-3">
                    <div className="w-14 h-14 rounded-2xl bg-gray-200 dark:bg-gray-800 text-gray-400 flex items-center justify-center mx-auto">
                      <Camera className="w-7 h-7" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-gray-700 dark:text-gray-300">Ready to Create</p>
                      <p className="text-[11px] text-gray-400 max-w-xs leading-relaxed">
                        Upload any product/reference photo or simply write what image you want on the left, then click Generate.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {resultImage && (
                <div className="space-y-3 pt-2">
                  <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-300 flex items-start gap-2">
                    <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                    <p className="leading-relaxed">
                      <strong>Auto-Delete Enabled:</strong> Download click karte hi high-resolution file aapke device me save ho jayegi aur image app memory se turant delete ho jayegi.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setShowColorStudio(true)}
                      className="w-full py-3 px-4 rounded-2xl bg-gray-900 dark:bg-gray-100 hover:opacity-90 text-white dark:text-gray-900 font-bold text-xs shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                      <span>Color Change & Camera Raw (Match Product)</span>
                    </button>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {onOrderPrint && (
                        <button
                          type="button"
                          onClick={() => onOrderPrint(resultImage)}
                          className="w-full py-3.5 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                        >
                          <Printer className="w-4 h-4" />
                          <span>Order Nearby Print</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleDownloadAndPurge}
                        className={`w-full py-3.5 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md shadow-emerald-200 dark:shadow-none flex items-center justify-center gap-2 transition-all cursor-pointer ${
                          onOrderPrint ? '' : 'sm:col-span-2'
                        }`}
                      >
                        <Download className="w-4 h-4" />
                        <span>Download & Auto-Delete</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-gray-100 dark:border-gray-700 text-[11px] text-gray-500 dark:text-gray-400 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-medium">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                    Storage Policy:
                  </span>
                  <span className="font-bold text-gray-800 dark:text-gray-200">Auto-Delete After Download</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Camera className="w-3.5 h-3.5 text-indigo-500" />
                    Studio Engine:
                  </span>
                  <span className="font-bold text-gray-800 dark:text-gray-200">Google Gemini AI Studio</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Ratio className="w-3.5 h-3.5 text-purple-500" />
                    Canvas Output:
                  </span>
                  <span className="font-bold text-gray-800 dark:text-gray-200">
                    {form.aspectRatio === 'Custom' 
                      ? `${form.customWidth}x${form.customHeight} ${form.customUnit}` 
                      : form.aspectRatio}
                  </span>
                </div>
              </div>

            </div>

          </div>

        </div>

      </div>

      {showColorStudio && resultImage && (
        <ColorStudioModal
          imageUrl={resultImage}
          referenceImageUrl={form.subjectImages[0] || form.secondaryImage || null}
          onClose={() => setShowColorStudio(false)}
          onApplyImage={(updatedUrl) => {
            setResultImage(updatedUrl);
            setShowColorStudio(false);
          }}
        />
      )}
    </div>
  );
}
