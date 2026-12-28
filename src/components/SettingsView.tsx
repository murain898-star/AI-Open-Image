import React, { useState } from 'react';
import { FileText, Shield, HelpCircle, Palette, Monitor, Moon, Sun, Key, BookOpen, AlertCircle, ExternalLink } from 'lucide-react';
import { ThemeMode } from '../App';
import { GeminiKeyManager } from './GeminiKeyManager';

interface SettingsViewProps {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  apiKey?: string | null;
  onKeyUpdated?: (key: string | null) => void;
}

export function SettingsView({ theme, setTheme, apiKey, onKeyUpdated }: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState('gemini-key');

  return (
    <div className="flex-1 bg-gray-50 dark:bg-gray-900 overflow-y-auto p-8 transition-colors">
      <div className="max-w-4xl mx-auto">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-8">Settings</h1>
        
        <div className="flex flex-col md:flex-row gap-8">
          <div className="w-full md:w-64 shrink-0">
            <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden transition-colors">
              <button
                onClick={() => setActiveTab('gemini-key')}
                className={`w-full flex items-center gap-3 px-4 py-4 text-left text-sm font-medium transition-colors ${activeTab === 'gemini-key' ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border-l-4 border-indigo-600' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 border-l-4 border-transparent'}`}
              >
                <Key className="w-5 h-5 text-indigo-600 dark:text-indigo-400" /> Gemini API Key
              </button>
              <button
                onClick={() => setActiveTab('guide')}
                className={`w-full flex items-center gap-3 px-4 py-4 text-left text-sm font-medium transition-colors ${activeTab === 'guide' ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border-l-4 border-indigo-600' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 border-l-4 border-transparent'}`}
              >
                <BookOpen className="w-5 h-5 text-amber-600 dark:text-amber-400" /> Setup &amp; Billing Guide
              </button>
              <button
                onClick={() => setActiveTab('appearance')}
                className={`w-full flex items-center gap-3 px-4 py-4 text-left text-sm font-medium transition-colors ${activeTab === 'appearance' ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border-l-4 border-indigo-600' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 border-l-4 border-transparent'}`}
              >
                <Palette className="w-5 h-5" /> Appearance
              </button>
              <button
                onClick={() => setActiveTab('tc')}
                className={`w-full flex items-center gap-3 px-4 py-4 text-left text-sm font-medium transition-colors ${activeTab === 'tc' ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border-l-4 border-indigo-600' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 border-l-4 border-transparent'}`}
              >
                <FileText className="w-5 h-5" /> Terms & Conditions
              </button>
              <button
                onClick={() => setActiveTab('privacy')}
                className={`w-full flex items-center gap-3 px-4 py-4 text-left text-sm font-medium transition-colors ${activeTab === 'privacy' ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border-l-4 border-indigo-600' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 border-l-4 border-transparent'}`}
              >
                <Shield className="w-5 h-5" /> Privacy Policy
              </button>
              <button
                onClick={() => setActiveTab('faq')}
                className={`w-full flex items-center gap-3 px-4 py-4 text-left text-sm font-medium transition-colors ${activeTab === 'faq' ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border-l-4 border-indigo-600' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 border-l-4 border-transparent'}`}
              >
                <HelpCircle className="w-5 h-5" /> FAQ
              </button>
            </div>
          </div>
          
          <div className="flex-1 bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-8 transition-colors">
            {activeTab === 'gemini-key' && (
              <div>
                <GeminiKeyManager 
                  currentKey={apiKey} 
                  onKeyUpdated={onKeyUpdated || (() => {})} 
                />
              </div>
            )}

            {activeTab === 'guide' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white">API Key &amp; Billing Setup Guide</h2>
                  <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                    Is app ko sahi tarah chalane ke liye apni Gemini API key aur Google Cloud Billing kaise setup karein.
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-sm text-amber-900 dark:text-amber-200 flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <div>
                    <p className="font-bold">Important: Billing ke bina Image ya Video generate nahi hoga</p>
                    <p className="mt-1 text-xs leading-relaxed">
                      Ye app <strong>100% aapki apni Google Gemini API Key</strong> se chalta hai. Google AI Studio ke free tier par sirf text/analysis chalta hai — direct <strong>1K / 2K / 4K / 8K Image</strong>, <strong>AI Upscale</strong>, aur <strong>720p / 1080p / 4K Video</strong> generate karne ke liye aapke usi API key project par <strong>Billing (Pay-as-you-go)</strong> ON hona zaroori hai.
                    </p>
                  </div>
                </div>

                <div className="space-y-4">
                  {[
                    {
                      step: '1',
                      title: 'Google AI Studio se apni API Key banayein',
                      body: 'Google AI Studio (aistudio.google.com/apikey) open karein, apne Gmail account se login karein, aur "Create API Key" par click karke nayi key copy karein. Apni API key kisi ko share na karein.'
                    },
                    {
                      step: '2',
                      title: 'App ke Gemini API Key tab me key save karein',
                      body: 'Settings → Gemini API Key me "Step 1: Free API Key Setup" box me apni key (AIza...) paste karein aur "Save & Connect Key" par click karein.'
                    },
                    {
                      step: '3',
                      title: 'Usi API Key project par Billing enable karein',
                      body: 'Key save hone ke baad "Step 2: Link Google Cloud Billing" khul jayega. "Open My API Key Billing" par click karein, aur apni key ke saamne "Set up billing" click karke payment/billing link karein.'
                    },
                    {
                      step: '4',
                      title: 'Verify Billing dabayein aur generate karein',
                      body: 'Billing link karne ke baad app me "Verify Billing" par click karein. "Billing Active" dikhte hi Create, Studio Creator, Upscale Studio, aur Video features puri tarah kaam karenge.'
                    }
                  ].map((item) => (
                    <div key={item.step} className="flex gap-3.5 p-4 rounded-2xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-700">
                      <span className="w-7 h-7 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {item.step}
                      </span>
                      <div>
                        <h3 className="text-sm font-bold text-gray-900 dark:text-white">{item.title}</h3>
                        <p className="text-xs text-gray-600 dark:text-gray-300 mt-1 leading-relaxed">{item.body}</p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('gemini-key')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    <Key className="w-4 h-4" />
                    API Key Setup Kholen
                  </button>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-gray-700 rounded-xl text-xs font-bold"
                  >
                    <span>Open Google AI Studio</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                <div className="pt-4 border-t border-gray-200 dark:border-gray-700 space-y-2">
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">Common Errors aur unka Fix</h3>
                  <ul className="list-disc pl-5 text-xs text-gray-600 dark:text-gray-300 space-y-1.5 leading-relaxed">
                    <li><strong>Quota / 429 / Billing Disabled:</strong> Is key par Google Cloud billing on nahi hai. "Open My API Key Billing" se billing chalu karein.</li>
                    <li><strong>Leaked Key / 403 Permission Denied:</strong> Key public hone par Google use block kar deta hai. AI Studio se nayi key banakar save karein.</li>
                    <li><strong>Invalid API Key / 401:</strong> Poori key sahi se copy karke paste karein.</li>
                    <li><strong>8K Error:</strong> Agar 8K generate ya upscale fail ho to 4K select karein (8K upscale ke liye source photo ≥ 2K honi chahiye).</li>
                  </ul>
                </div>
              </div>
            )}

            {activeTab === 'appearance' && (
              <div>
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Appearance</h2>
                <p className="text-gray-600 dark:text-gray-300 mb-6">Customize how AI Open Image looks on your device.</p>
                
                <div className="space-y-4">
                  <h3 className="text-sm font-medium text-gray-900 dark:text-white">Theme</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <button
                      onClick={() => setTheme('light')}
                      className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all ${theme === 'light' ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-900/20' : 'border-gray-200 dark:border-gray-700 hover:border-indigo-300 dark:hover:border-gray-600'}`}
                    >
                      <Sun className={`w-8 h-8 mb-2 ${theme === 'light' ? 'text-indigo-600 dark:text-indigo-400' : 'text-gray-500 dark:text-gray-400'}`} />
                      <span className={`text-sm font-medium ${theme === 'light' ? 'text-indigo-900 dark:text-indigo-300' : 'text-gray-700 dark:text-gray-300'}`}>Light</span>
                    </button>
                    
                    <button
                      onClick={() => setTheme('dark')}
                      className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all ${theme === 'dark' ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-900/20' : 'border-gray-200 dark:border-gray-700 hover:border-indigo-300 dark:hover:border-gray-600'}`}
                    >
                      <Moon className={`w-8 h-8 mb-2 ${theme === 'dark' ? 'text-indigo-600 dark:text-indigo-400' : 'text-gray-500 dark:text-gray-400'}`} />
                      <span className={`text-sm font-medium ${theme === 'dark' ? 'text-indigo-900 dark:text-indigo-300' : 'text-gray-700 dark:text-gray-300'}`}>Dark</span>
                    </button>
                    
                    <button
                      onClick={() => setTheme('system')}
                      className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all ${theme === 'system' ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-900/20' : 'border-gray-200 dark:border-gray-700 hover:border-indigo-300 dark:hover:border-gray-600'}`}
                    >
                      <Monitor className={`w-8 h-8 mb-2 ${theme === 'system' ? 'text-indigo-600 dark:text-indigo-400' : 'text-gray-500 dark:text-gray-400'}`} />
                      <span className={`text-sm font-medium ${theme === 'system' ? 'text-indigo-900 dark:text-indigo-300' : 'text-gray-700 dark:text-gray-300'}`}>System</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
            
            {activeTab === 'tc' && (
              <div>
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Terms & Conditions</h2>
                <div className="prose prose-indigo dark:prose-invert text-gray-600 dark:text-gray-300 space-y-4">
                  <p>Welcome to AI Open Image. By using our service, you agree to these terms.</p>
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white mt-6">1. Usage Rights</h3>
                  <p>You retain all rights to the original images you upload. Images and videos generated using the Free plan are for personal use only. Commercial rights are granted only to Studio Pro and Agency plan subscribers.</p>
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white mt-6">2. Your Own API Key &amp; Google Billing</h3>
                  <p>All AI image generation (direct native 1K, 2K, 4K, and 8K), AI upscaling, and video generation run using your own Google Gemini API key. Google Cloud Billing (Pay-as-you-go) must be active on your API key project for image and video generation to work.</p>
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white mt-6">3. Content Guidelines</h3>
                  <p>You agree not to upload or generate inappropriate, offensive, or illegal content in both images and videos. We reserve the right to suspend accounts violating these guidelines.</p>
                </div>
              </div>
            )}
            
            {activeTab === 'privacy' && (
              <div>
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Privacy Policy</h2>
                <div className="prose prose-indigo dark:prose-invert text-gray-600 dark:text-gray-300 space-y-4">
                  <p>Your privacy is important to us. This policy explains how we handle your data.</p>
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white mt-6">Data Collection</h3>
                  <p>We collect information you provide directly, such as uploaded images and account details. We also collect usage data to improve our AI image and video models.</p>
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white mt-6">Data Usage</h3>
                  <p>Uploaded images are processed temporarily to generate your requested image or video output. We do not use your personal images to train our public models unless you are on an Enterprise plan with custom training enabled.</p>
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white mt-6">Data Security</h3>
                  <p>We implement industry-standard security measures to protect your data during transmission and storage.</p>
                </div>
              </div>
            )}
            
            {activeTab === 'faq' && (
              <div>
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Frequently Asked Questions</h2>
                <div className="space-y-6">
                  <div>
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">How does API billing work?</h3>
                    <p className="text-gray-600 dark:text-gray-300 mt-1">This app uses your own Google Gemini API key. You pay Google directly on your Google Cloud Billing account only for the images, upscales, or videos you generate. Enable billing on your API key project before generating media.</p>
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Can I use the generated images and videos commercially?</h3>
                    <p className="text-gray-600 dark:text-gray-300 mt-1">Commercial use is allowed only if you are subscribed to the Studio Pro or Agency plans.</p>
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">What happens if a generation fails?</h3>
                    <p className="text-gray-600 dark:text-gray-300 mt-1">If an error occurs during image or video generation, your credits will not be deducted.</p>
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">How long does generation take?</h3>
                    <p className="text-gray-600 dark:text-gray-300 mt-1">Image generation uses advanced AI and can take anywhere from 5 to 15 seconds. Video generation can take a few minutes depending on server load.</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
