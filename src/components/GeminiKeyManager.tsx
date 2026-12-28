import React, { useState, useEffect } from 'react';
import { 
  Key, 
  Sparkles, 
  CheckCircle2, 
  AlertCircle, 
  Trash2, 
  ExternalLink, 
  Loader2, 
  ShieldCheck, 
  RefreshCw,
  CreditCard,
  ChevronDown,
  ChevronUp,
  Check,
  BookOpen
} from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { doc, setDoc, getDoc } from 'firebase/firestore';

interface GeminiKeyManagerProps {
  currentKey?: string | null;
  onKeyUpdated: (key: string | null) => void;
  isModal?: boolean;
  onClose?: () => void;
}

// Helper to safely parse JSON and prevent raw HTML SyntaxError
async function parseResponseJson(res: Response, fallbackActionName: string) {
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch (_e) {
    if (!res.ok) {
      if (res.status === 502 || res.status === 503) {
        throw new Error('Server restart hone ya temporarily unavailable hone ke kaaran error aaya (502/503). Kripya thoda ruk kar dubara koshish karein.');
      }
      if (res.status === 504) {
        throw new Error('Server request timed out (504). Please try again.');
      }
    }
    throw new Error(`Google Cloud automated response unexpected. Kripya niche diye gaye direct link (Google AI Studio) se apni muft API key copy karke yahan paste karein.`);
  }
  return data;
}

export function GeminiKeyManager({ 
  currentKey, 
  onKeyUpdated, 
  isModal = false, 
  onClose 
}: GeminiKeyManagerProps) {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [activeKey, setActiveKey] = useState<string | null>(currentKey || null);
  const [activeProjectId, setActiveProjectId] = useState<string>(() => {
    try {
      return localStorage.getItem('fashion_ai_gemini_project_id') || '';
    } catch {
      return '';
    }
  });

  const [isVerifying, setIsVerifying] = useState(false);
  const [isCheckingBilling, setIsCheckingBilling] = useState(false);
  const [billingStatus, setBillingStatus] = useState<'unknown' | 'active' | 'inactive'>('unknown');
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [showBillingHelp, setShowBillingHelp] = useState<boolean>(() => {
    if (currentKey) return true;
    try {
      const stored = localStorage.getItem('fashion_ai_gemini_key');
      return Boolean(stored && stored.startsWith('AIza'));
    } catch {
      return false;
    }
  });
  const [showSetupGuide, setShowSetupGuide] = useState<boolean>(!isModal);

  useEffect(() => {
    // If no key in props, check localStorage and user profile
    if (!activeKey) {
      const stored = localStorage.getItem('fashion_ai_gemini_key');
      const storedProj = localStorage.getItem('fashion_ai_gemini_project_id');
      if (storedProj) setActiveProjectId(storedProj);

      if (stored && stored.startsWith('AIza')) {
        setActiveKey(stored);
        setShowBillingHelp(true);
        onKeyUpdated(stored);
      } else if (auth?.currentUser && db && !(window as any).__firebase_suspended) {
        getDoc(doc(db, 'users', auth.currentUser.uid))
          .then((snap) => {
            if (snap.exists()) {
              const data = snap.data();
              if (data?.customGeminiApiKey) {
                const k = data.customGeminiApiKey;
                setActiveKey(k);
                setShowBillingHelp(true);
                localStorage.setItem('fashion_ai_gemini_key', k);
                onKeyUpdated(k);
              }
              if (data?.geminiProjectId) {
                setActiveProjectId(data.geminiProjectId);
                localStorage.setItem('fashion_ai_gemini_project_id', data.geminiProjectId);
              }
            }
          })
          .catch(() => {});
      }
    }
  }, [activeKey, onKeyUpdated]);

  // 2. Manual key verify and save
  const handleSaveManualKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = apiKeyInput.trim();
    if (!cleanKey || cleanKey.length < 15) {
      setStatusMsg({ type: 'error', text: 'Please enter a valid Gemini API Key.' });
      return;
    }

    setIsVerifying(true);
    setStatusMsg({ type: 'info', text: 'Verifying API Key credentials...' });

    try {
      const res = await fetch('/api/verify-gemini-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: cleanKey, checkBilling: false })
      });

      const data = await parseResponseJson(res, 'Verify key');
      if (!res.ok || !data.valid) {
        throw new Error(data.error || 'This API Key is invalid or lacks required permissions.');
      }

      setActiveKey(cleanKey);
      setApiKeyInput('');
      localStorage.setItem('fashion_ai_gemini_key', cleanKey);
      localStorage.setItem('USER_GEMINI_API_KEY', cleanKey);
      onKeyUpdated(cleanKey);

      if (data.billingActive) {
        setBillingStatus('active');
      }

      // Save to Firestore safely (merge avoids not-found errors)
      if (auth?.currentUser && db && !(window as any).__firebase_suspended) {
        try {
          await setDoc(doc(db, 'users', auth.currentUser.uid), {
            uid: auth.currentUser.uid,
            email: auth.currentUser.email || '',
            customGeminiApiKey: cleanKey
          }, { merge: true });
        } catch (e) {}
      }

      setStatusMsg({ type: 'success', text: 'API Key verified and saved successfully!' });
      setShowBillingHelp(true);
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Invalid API Key.' });
    } finally {
      setIsVerifying(false);
    }
  };

  // 3. Verify Billing Status via test call
  const handleCheckBillingStatus = async () => {
    const keyToCheck = activeKey;
    if (!keyToCheck) {
      setStatusMsg({ type: 'error', text: 'Please create or save a Gemini API Key first.' });
      return;
    }

    setIsCheckingBilling(true);
    setStatusMsg({ type: 'info', text: 'Verifying Google Cloud Billing and image generation access...' });

    try {
      const res = await fetch('/api/verify-gemini-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: keyToCheck, checkBilling: true })
      });

      const data = await parseResponseJson(res, 'Check billing');
      if (data.valid && data.billingActive) {
        setBillingStatus('active');
        setStatusMsg({ 
          type: 'success', 
          text: 'Great! Google Cloud Billing is active. Image & Video generation is fully enabled!' 
        });
      } else {
        setBillingStatus('inactive');
        setStatusMsg({ 
          type: 'error', 
          text: data.billingMessage || 'Google Billing abhi link nahi hui hai. Niche "Open My API Key Billing" link par click karke billing link karein, phir dubara Verify Billing dabayein.' 
        });
      }
    } catch (err: any) {
      setBillingStatus('inactive');
      setStatusMsg({ type: 'error', text: err.message || 'Error checking billing status.' });
    } finally {
      setIsCheckingBilling(false);
    }
  };

  const handleRemoveKey = async () => {
    setActiveKey(null);
    setActiveProjectId('');
    setBillingStatus('unknown');
    setShowBillingHelp(false);
    localStorage.removeItem('fashion_ai_gemini_key');
    localStorage.removeItem('USER_GEMINI_API_KEY');
    localStorage.removeItem('fashion_ai_gemini_project_id');
    onKeyUpdated(null);

    if (auth?.currentUser && db && !(window as any).__firebase_suspended) {
      try {
        await setDoc(doc(db, 'users', auth.currentUser.uid), {
          uid: auth.currentUser.uid,
          email: auth.currentUser.email || '',
          customGeminiApiKey: '',
          geminiProjectId: ''
        }, { merge: true });
      } catch (e) {}
    }

    setStatusMsg({ type: 'info', text: 'API Key removed successfully.' });
  };

  const maskedKey = activeKey 
    ? `${activeKey.slice(0, 7)}••••••••••••••••${activeKey.slice(-4)}` 
    : null;

  // Compute exact Google API Key Billing URL (opens the signed-in user's own API key / project billing)
  const aiStudioKeysUrl = `https://aistudio.google.com/apikey`;
  const directBillingUrl = activeProjectId
    ? `https://console.cloud.google.com/billing/linkedaccount?project=${activeProjectId}`
    : aiStudioKeysUrl;

  return (
    <div className={`bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 ${isModal ? 'p-6 rounded-2xl max-w-lg w-full shadow-2xl border border-gray-100 dark:border-gray-700 max-h-[90vh] overflow-y-auto' : 'p-6 rounded-2xl border border-gray-100 dark:border-gray-700'}`}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold">
            <Key className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold">Gemini API Key & Billing Setup</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Aapki apni Gemini API key se hi 1K/2K/4K/8K image, upscale, aur video generate honge
            </p>
          </div>
        </div>
        {isModal && onClose && (
          <button 
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-xl font-bold px-2 py-1 cursor-pointer"
          >
            ✕
          </button>
        )}
      </div>

      {/* Status banner */}
      {statusMsg && (
        <div className={`mb-4 p-3.5 rounded-xl text-xs flex flex-col gap-2 ${
          statusMsg.type === 'success' 
            ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' 
            : statusMsg.type === 'error'
            ? 'bg-red-50 dark:bg-red-900/20 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-800'
            : 'bg-indigo-50 dark:bg-indigo-900/20 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
        }`}>
          <div className="flex items-start gap-2">
            {statusMsg.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />}
            {statusMsg.type === 'error' && <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />}
            {statusMsg.type === 'info' && <RefreshCw className="w-4 h-4 shrink-0 mt-0.5 text-indigo-600 animate-spin" />}
            <p className="leading-relaxed flex-1">{statusMsg.text}</p>
          </div>
          {statusMsg.type === 'error' && (
            <div className="pl-6 pt-1 flex items-center gap-2">
              <a
                href={aiStudioKeysUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-red-100 hover:bg-red-200 dark:bg-red-900/40 dark:hover:bg-red-900/60 text-red-900 dark:text-red-200 font-bold rounded-lg transition-colors text-[11px]"
              >
                <span>Direct Google AI Studio se Key Prapt Karein</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      )}

      {/* Active Key Status Card */}
      {activeKey ? (
        <div className="mb-5 p-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between">
          <div className="flex items-center gap-3 overflow-hidden">
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="truncate">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wide">
                  Active API Key
                </span>
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              </div>
              <p className="text-xs font-mono text-gray-600 dark:text-gray-300 truncate mt-0.5">
                {maskedKey}
              </p>
              {activeProjectId && (
                <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                  Project: <span className="font-semibold text-gray-700 dark:text-gray-200">{activeProjectId}</span>
                </p>
              )}
            </div>
          </div>
          <button
            onClick={handleRemoveKey}
            className="text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 p-2 rounded-lg flex items-center gap-1 transition-colors shrink-0 cursor-pointer"
            title="Remove Key"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="mb-5 p-4 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <span className="font-semibold">No personal API Key linked:</span>
            <p className="mt-0.5 text-gray-600 dark:text-gray-300">
              Google AI Studio se apni API Key banayein aur Step 1 me paste karke save karein.
            </p>
          </div>
        </div>
      )}

      {/* Primary Option: Free API Key Setup */}
      <div className="mb-5 p-4 rounded-2xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800/60 space-y-3">
        <div className="flex items-center justify-between">
          <label className="block text-xs font-bold uppercase tracking-wider text-indigo-900 dark:text-indigo-300">
            Step 1: Free API Key Setup
          </label>
          <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 rounded-full">
            Recommended
          </span>
        </div>

        <p className="text-xs text-gray-600 dark:text-gray-300">
          Google AI Studio par jaakar 1-click me apni free key banayein aur yahan paste karein:
        </p>

        <a
          href={aiStudioKeysUrl}
          target="_blank"
          rel="noreferrer"
          className="w-full py-2.5 px-3 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-indigo-600 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700 font-bold rounded-xl text-xs transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
          <span>Google AI Studio se Free API Key Prapt Karein (Naye Tab Me)</span>
          <ExternalLink className="w-3.5 h-3.5 ml-0.5" />
        </a>

        <form onSubmit={handleSaveManualKey} className="flex gap-2 pt-1">
          <input
            type="password"
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder="Paste your Gemini Key yahan dalein (e.g. AIzaSy...)"
            className="flex-1 px-3.5 py-2.5 text-xs bg-white dark:bg-gray-900 border border-indigo-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-hidden text-gray-900 dark:text-white font-mono"
          />
          <button
            type="submit"
            disabled={isVerifying || !apiKeyInput.trim()}
            className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-colors disabled:opacity-50 cursor-pointer shrink-0 shadow-sm flex items-center gap-1.5"
          >
            {isVerifying ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Verifying...</span>
              </>
            ) : (
              <span>Save & Connect Key</span>
            )}
          </button>
        </form>
      </div>

      {/* STEP 2: Direct API Key Billing Link (Collapsed by default until Step 1 key is saved) */}
      <div className="pt-4 border-t border-gray-100 dark:border-gray-700">
        <button
          type="button"
          onClick={() => setShowBillingHelp((prev) => !prev)}
          className="w-full flex items-center justify-between text-left py-1.5 px-2 -mx-2 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 flex items-center justify-center font-bold shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-gray-900 dark:text-white uppercase tracking-wider">
                Step 2: Link Google Cloud Billing
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                {activeKey
                  ? 'Apni saved API key par billing chalu karein (Image & Video generation ke liye)'
                  : 'Step 1 me API Key save karne ke baad khulega'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {billingStatus === 'active' ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                <Check className="w-3 h-3" /> Billing Active
              </span>
            ) : (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300">
                Billing Required
              </span>
            )}
            {showBillingHelp ? (
              <ChevronUp className="w-4 h-4 text-gray-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-gray-400" />
            )}
          </div>
        </button>

        {showBillingHelp && (
          <div className="mt-3 p-4 rounded-2xl bg-gradient-to-br from-indigo-50/70 via-purple-50/40 to-pink-50/30 dark:from-gray-900 dark:via-indigo-950/20 dark:to-purple-950/20 border border-indigo-100 dark:border-indigo-900/40 space-y-3">
            <p className="text-[11px] text-gray-600 dark:text-gray-300 leading-relaxed">
              Niche diye gaye link par click karne par aapke apne Google account ki wahi API Key page khulegi. Wahan apni API key ke saamne <strong>"Set up billing"</strong> par click karke billing link karein taaki image aur video generate ho sakein.
            </p>

            <div className="flex flex-wrap gap-2">
              <a
                href={directBillingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Open My API Key Billing</span>
                <ExternalLink className="w-3 h-3 ml-0.5" />
              </a>

              <button
                type="button"
                onClick={handleCheckBillingStatus}
                disabled={isCheckingBilling || !activeKey}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-xl text-xs font-semibold text-gray-800 dark:text-gray-200 transition-colors disabled:opacity-50 cursor-pointer"
                title="Check if billing is active for your saved API key"
              >
                {isCheckingBilling ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                )}
                <span>Verify Billing</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Complete API Key & Billing Setup Guide */}
      <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700">
        <button
          type="button"
          onClick={() => setShowSetupGuide((prev) => !prev)}
          className="w-full flex items-center justify-between text-left py-1.5 px-2 -mx-2 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-gray-900 dark:text-white uppercase tracking-wider">
                Setup & Billing Guide (Zaroor Padhein)
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                API key me billing kyun zaroori hai aur sahi setup kaise karein
              </p>
            </div>
          </div>
          {showSetupGuide ? (
            <ChevronUp className="w-4 h-4 text-gray-400 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />
          )}
        </button>

        {showSetupGuide && (
          <div className="mt-3 p-4 rounded-2xl bg-gray-50 dark:bg-gray-900/70 border border-gray-200 dark:border-gray-700 space-y-3.5 text-xs text-gray-700 dark:text-gray-300 leading-relaxed">
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200">
              <p className="font-bold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                Zaroori Jaankari: Billing Hona Zaroori Hai
              </p>
              <p className="mt-1 text-[11px]">
                Is app me saari <strong>Images (1K / 2K / 4K / 8K)</strong>, <strong>AI Upscale</strong>, aur <strong>Videos (720p / 1080p / 4K)</strong> sirf <strong>aapki apni Google Gemini API Key</strong> se hi generate hoti hain. <strong>Bina Google Cloud Billing (Pay-as-you-go) enable kiye image ya video generate nahi hoga</strong> (free tier par sirf text/prompt analysis chalta hai).
              </p>
            </div>

            <div className="space-y-2.5">
              <p className="font-bold text-gray-900 dark:text-white text-[11px] uppercase tracking-wider">
                Proper Setup Instructions (4 Aasaan Steps)
              </p>

              <div className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">1</span>
                <p className="text-[11px]">
                  <strong>Apni API Key Banayein:</strong> Upar diye <em>Google AI Studio</em> button par click karein, apne Gmail account se sign in karein, aur <strong>"Create API Key"</strong> par click karke nayi key (`AIza...`) copy karein.
                </p>
              </div>

              <div className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">2</span>
                <p className="text-[11px]">
                  <strong>App me Save &amp; Verify Karein:</strong> Copy ki hui key ko upar <strong>Step 1: Free API Key Setup</strong> box me paste karein aur <strong>"Save &amp; Connect Key"</strong> dabayein.
                </p>
              </div>

              <div className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">3</span>
                <p className="text-[11px]">
                  <strong>Usi API Key par Billing On Karein:</strong> Key save hone ke baad <strong>Step 2: Link Google Cloud Billing</strong> khul jayega. Wahan <strong>"Open My API Key Billing"</strong> link par click karein, aur apni key ke saamne <strong>"Set up billing"</strong> par click karke payment method / billing account link karein.
                </p>
              </div>

              <div className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">4</span>
                <p className="text-[11px]">
                  <strong>Billing Confirm Karke Use Karein:</strong> Billing link hone ke baad app me wapas aakar <strong>"Verify Billing"</strong> button dabayein. <em>"Billing Active"</em> dikhte hi aap Create, Studio Creator, Upscale Studio, aur Video features use kar sakte hain.
                </p>
              </div>
            </div>

            <div className="pt-2.5 border-t border-gray-200 dark:border-gray-700 space-y-1.5 text-[11px]">
              <p className="font-bold text-gray-900 dark:text-white">Common Errors &amp; Solution:</p>
              <ul className="list-disc pl-4 space-y-1 text-gray-600 dark:text-gray-400">
                <li><strong>Quota / 429 / Billing Disabled:</strong> Aapki API key ke project me billing active nahi hai — Step 2 link se billing on karein.</li>
                <li><strong>Key Reported as Leaked (403):</strong> Purani key Google ne block kar di hai — AI Studio se bilkul nayi key banakar save karein. Apni key kisi ke saath share ya screenshot me public na karein.</li>
                <li><strong>Invalid Key (401):</strong> Poori key sahi se copy karke dubara paste karein (`AIza` se shuru hoti hai).</li>
                <li><strong>8K Error:</strong> Agar 8K generate ya upscale na ho, to pehle 4K select karke try karein (8K upscale ke liye source image ≥ 2K honi chahiye).</li>
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
