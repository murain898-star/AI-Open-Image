import React from 'react';
import { Wand2, Image as ImageIcon, Video, Zap, ChevronRight, Info, KeyRound, ShieldCheck, Crown, Camera, Printer } from 'lucide-react';
import { AppState } from '../types';
import { AdSenseBanner } from './AdSenseBanner';
import { Footer } from './Footer';

interface HomeViewProps {
  setCurrentView: (view: string) => void;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  isLicensed?: boolean;
}

export function HomeView({ setCurrentView, setState, isLicensed = false }: HomeViewProps) {
  return (
    <div className="flex-1 bg-gray-50 dark:bg-gray-900 overflow-y-auto p-8 transition-colors">
      <div className="max-w-5xl mx-auto space-y-12">
        <div className="bg-gradient-to-br from-indigo-600 to-purple-700 dark:from-indigo-800 dark:to-purple-900 rounded-3xl p-10 text-white shadow-xl relative overflow-hidden">
          <div className="relative z-10 max-w-2xl">
            <div className="flex items-center gap-4 mb-4">
              <img 
                src="/Logo.png" 
                alt="AI Open Image" 
                className="w-16 h-16 object-contain rounded-2xl shadow-lg bg-white p-2"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
              <h1 className="text-4xl font-extrabold">Welcome to AI Open Image</h1>
            </div>
            <p className="text-indigo-100 dark:text-indigo-200 text-lg mb-8">
              Transform your clothing designs into photorealistic model photos in seconds.
            </p>
            <div className="flex flex-wrap gap-3">
              <button 
                onClick={() => setCurrentView('studio')}
                className="bg-white dark:bg-gray-800 text-indigo-600 dark:text-indigo-400 px-6 py-3 rounded-xl font-bold flex items-center gap-2 hover:bg-indigo-50 dark:hover:bg-gray-700 transition-colors shadow-lg cursor-pointer"
              >
                <Camera className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                Upload Photoshoot & Auto-Generate
              </button>
              <button 
                onClick={() => setCurrentView('create')}
                className="bg-indigo-700/60 hover:bg-indigo-700/80 text-white px-5 py-3 rounded-xl font-semibold flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Wand2 className="w-4 h-4" />
                Classic Catalog Studio
              </button>
              <button 
                onClick={() => setCurrentView('print-orders')}
                className="bg-indigo-950/50 hover:bg-indigo-950/70 text-white border border-indigo-400/30 px-5 py-3 rounded-xl font-semibold flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Nearby Print &amp; Order Status</span>
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-400 text-gray-950">
                  Coming Soon
                </span>
              </button>
            </div>
          </div>
          <div className="absolute top-0 right-0 w-96 h-96 bg-white opacity-5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3"></div>
          <div className="absolute bottom-0 right-1/4 w-64 h-64 bg-purple-400 dark:bg-purple-600 opacity-20 rounded-full blur-2xl translate-y-1/2"></div>
        </div>
        
        {/* License Activation Banner */}
        <div className="bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-700 rounded-3xl p-1 shadow-lg cursor-pointer transform transition-transform hover:scale-[1.01]" onClick={() => setCurrentView('license')}>
          <div className="bg-white dark:bg-gray-800 rounded-[23px] p-6 md:p-8 flex flex-col md:flex-row items-center gap-8">
            <div className="flex-1">
              <div className="inline-flex items-center gap-2 px-3 py-1 bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 rounded-full text-xs font-bold mb-4">
                <Crown className="w-4 h-4 text-amber-500" /> Authorized Studio License
              </div>
              <h3 className="text-2xl md:text-3xl font-black text-gray-900 dark:text-white mb-2">
                Studio App License & Access
              </h3>
              <p className="text-gray-600 dark:text-gray-300 mb-6 text-sm md:text-base leading-relaxed">
                This studio operates under an authorized software license. Activate your license key to unlock unlimited high-resolution fashion model and outfit creation.
              </p>
              <button 
                onClick={() => setCurrentView('license')}
                className="bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white px-6 py-2.5 rounded-xl font-bold transition-all shadow-md flex items-center gap-2 text-sm cursor-pointer"
              >
                <KeyRound className="w-4 h-4" /> {isLicensed ? 'Manage Studio License' : 'Activate Studio License'}
              </button>
            </div>
            
            <div className="w-full md:w-1/2 lg:w-5/12 pointer-events-none">
              <div className="bg-gray-100 dark:bg-gray-700 rounded-2xl p-4 border-2 border-dashed border-gray-300 dark:border-gray-600 relative overflow-hidden">
                <div className="absolute top-2 right-2 bg-black/50 backdrop-blur text-white text-xs px-2 py-1 rounded font-medium z-20">Secure</div>
                <div className="aspect-video bg-gray-200 dark:bg-gray-800 rounded-lg flex flex-col items-center justify-center relative overflow-hidden shadow-inner">
                   <div className="absolute inset-0 bg-gradient-to-br from-indigo-500/10 to-purple-500/10 mix-blend-overlay"></div>
                   <div className="flex items-center gap-4 w-full px-6 relative z-10">
                      <div className="flex-1 h-24 sm:h-28 bg-white dark:bg-gray-700 rounded border border-gray-300 dark:border-gray-600 flex flex-col items-center justify-center p-2 text-center shadow-sm">
                        <KeyRound className="w-6 h-6 text-indigo-500 mb-1" />
                        <span className="text-[10px] font-bold text-gray-700 dark:text-gray-300">1. Enter License</span>
                      </div>
                      <div className="w-6 flex justify-center">
                        <ChevronRight className="w-5 h-5 text-gray-400" />
                      </div>
                      <div className="flex-1 h-24 sm:h-28 bg-white dark:bg-gray-700 rounded border border-gray-300 dark:border-gray-600 flex flex-col items-center justify-center p-2 text-center shadow-sm relative overflow-hidden">
                        <div className="absolute inset-0 bg-gradient-to-br from-emerald-400 to-teal-500 opacity-20"></div>
                        <ShieldCheck className="w-6 h-6 text-emerald-500 mb-1 relative z-10" />
                        <span className="text-[10px] font-bold text-gray-700 dark:text-gray-200 relative z-10">2. Unlimited AI</span>
                      </div>
                   </div>
                </div>
                <p className="text-center text-xs font-medium text-gray-500 dark:text-gray-400 mt-3">Lifetime & Commercial Access</p>
              </div>
            </div>
          </div>
        </div>

        {/* Advertisement Banner */}
        <AdSenseBanner adSlot={import.meta.env.VITE_ADSENSE_SLOT_1_ID || "1234567890"} />

        {/* AI Gallery Showcase */}
        <div>
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Inspiration Gallery</h2>
            <button onClick={() => setCurrentView('create')} className="text-indigo-600 dark:text-indigo-400 font-medium hover:underline flex items-center text-sm">
              Create yours <ChevronRight className="w-4 h-4 ml-1" />
            </button>
          </div>
          
          {/* Scrollins Marquee Gallery */}
          <div className="relative w-full overflow-hidden rounded-2xl bg-gray-100 dark:bg-gray-800/50 p-4 border border-gray-200 dark:border-gray-700">
            {/* Gradient Fades for scrolling effect */}
            <div className="absolute left-0 top-0 bottom-0 w-16 bg-gradient-to-r from-gray-100 dark:from-gray-900 to-transparent z-10"></div>
            <div className="absolute right-0 top-0 bottom-0 w-16 bg-gradient-to-l from-gray-100 dark:from-gray-900 to-transparent z-10"></div>
            
            <div className="flex gap-4 overflow-x-auto pb-4 pt-2 hide-scrollbar snap-x snap-mandatory" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
              {[
                "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&q=80&w=400",
                "https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&q=80&w=400",
                "https://images.unsplash.com/photo-1539008835657-9e8e9680c956?auto=format&fit=crop&q=80&w=400",
                "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&q=80&w=400",
                "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=400",
                "https://images.unsplash.com/photo-1512436991641-6745cdb1723f?auto=format&fit=crop&q=80&w=400",
                "https://images.unsplash.com/photo-1502786129293-79981df4e689?auto=format&fit=crop&q=80&w=400",
                "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&q=80&w=400"
              ].map((src, idx) => (
                <div key={idx} className="shrink-0 snap-center group relative overflow-hidden rounded-xl w-64 h-80 bg-gray-200 dark:bg-gray-700 shadow-md">
                  <img src={src} alt="AI Generated Fashion Model" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex flex-col justify-end p-4">
                     <span className="text-white font-medium text-sm flex items-center gap-1">
                       <Wand2 className="w-3 h-3" /> AI Generated
                     </span>
                  </div>
                </div>
              ))}
            </div>
            
            <style>{`
              .hide-scrollbar::-webkit-scrollbar {
                display: none;
              }
            `}</style>
          </div>
        </div>

        <div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-6">What you can do</h2>
          <div className="grid md:grid-cols-3 gap-6">
            <div 
              className="bg-white dark:bg-gray-800 p-6 rounded-2xl shadow-sm border-2 border-purple-200 dark:border-purple-800 hover:shadow-md transition-all cursor-pointer relative overflow-hidden group" 
              onClick={() => {
                setCurrentView('studio');
              }}
            >
              <div className="w-12 h-12 bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400 rounded-xl flex items-center justify-center mb-4">
                <Camera className="w-6 h-6" />
              </div>
              <div className="inline-block px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/50 text-[10px] font-bold text-purple-700 dark:text-purple-300 uppercase mb-2">
                All-Purpose Studio
              </div>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">Product & Creative Studio</h3>
              <p className="text-gray-500 dark:text-gray-400 text-sm">Create product shoots, fashion photos, ads, or any custom image from text or photos. Auto-deletes after download.</p>
            </div>

            <div 
              className="bg-white dark:bg-gray-800 p-6 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 hover:shadow-md transition-shadow cursor-pointer" 
              onClick={() => {
                setState(prev => ({ ...prev, outputFormat: 'image' }));
                setCurrentView('create');
              }}
            >
              <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-xl flex items-center justify-center mb-4">
                <ImageIcon className="w-6 h-6" />
              </div>
              <div className="inline-block px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/50 text-[10px] font-bold text-blue-700 dark:text-blue-300 uppercase mb-2">
                Catalog & Saree
              </div>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">High-Res Photos</h3>
              <p className="text-gray-500 dark:text-gray-400 text-sm">Generate stunning 4K model photos wearing your custom outfits with perfect lighting and poses.</p>
            </div>
            
            <div 
              className="bg-white dark:bg-gray-800 p-6 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 hover:shadow-md transition-shadow cursor-pointer" 
              onClick={() => {
                setState(prev => ({ ...prev, outputFormat: 'video' }));
                setCurrentView('create');
              }}
            >
              <div className="w-12 h-12 bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 rounded-xl flex items-center justify-center mb-4">
                <Video className="w-6 h-6" />
              </div>
              <div className="inline-block px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/50 text-[10px] font-bold text-amber-700 dark:text-amber-300 uppercase mb-2">
                Motion
              </div>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">4K/Ultra Video</h3>
              <p className="text-gray-500 dark:text-gray-400 text-sm">Create cinematic 4K videos of your fashion designs in motion with stunning realism.</p>
            </div>
          </div>
        </div>

        {/* Second Advertisement Banner */}
        <AdSenseBanner adSlot={import.meta.env.VITE_ADSENSE_SLOT_2_ID || "0987654321"} />

        {/* License Model Information */}
        <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 border border-gray-200 dark:border-gray-700 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">App License & Activation Model</h3>
            </div>
            <button
              onClick={() => setCurrentView('license')}
              className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
            >
              <KeyRound className="w-3.5 h-3.5" /> Manage License Keys
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <h4 className="font-semibold text-gray-700 dark:text-gray-300 mb-3 border-b border-gray-100 dark:border-gray-700 pb-2">License-Based Architecture</h4>
              <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
                Zero token deductions or per-image application markups. An authorized studio license key unlocks complete software suite access.
              </p>
            </div>
            <div>
              <h4 className="font-semibold text-gray-700 dark:text-gray-300 mb-3 border-b border-gray-100 dark:border-gray-700 pb-2">Google Gemini Imagen 3</h4>
              <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
                Connect your personal Gemini API key to produce ultra-high-definition fashion images, saree draps, and video animations with unthrottled performance.
              </p>
            </div>
            <div>
              <h4 className="font-semibold text-gray-700 dark:text-gray-300 mb-3 border-b border-gray-100 dark:border-gray-700 pb-2">Full Creative Freedom</h4>
              <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
                Studio model photography, multi-angle drape swapper, multi-page catalog generator, and 4K/8K super-resolution upscaling built-in.
              </p>
            </div>
          </div>
        </div>

        <Footer setCurrentView={setCurrentView} />
      </div>
    </div>
  );
}
