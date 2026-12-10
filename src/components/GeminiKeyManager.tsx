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
  QrCode,
  Smartphone,
  Check
} from 'lucide-react';
import { signInWithPopup, GoogleAuthProvider } from 'firebase/auth';
import { auth, db, isFirebaseServiceError } from '../lib/firebase';
import { doc, updateDoc, getDoc } from 'firebase/firestore';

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

  const [isProvisioning, setIsProvisioning] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isCheckingBilling, setIsCheckingBilling] = useState(false);
  const [billingStatus, setBillingStatus] = useState<'unknown' | 'active' | 'inactive'>('unknown');
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [showBillingHelp, setShowBillingHelp] = useState(true);

  useEffect(() => {
    // If no key in props, check localStorage and user profile
    if (!activeKey) {
      const stored = localStorage.getItem('fashion_ai_gemini_key');
      const storedProj = localStorage.getItem('fashion_ai_gemini_project_id');
      if (storedProj) setActiveProjectId(storedProj);

      if (stored && stored.startsWith('AIza')) {
        setActiveKey(stored);
        onKeyUpdated(stored);
      } else if (auth?.currentUser && db && !(window as any).__firebase_suspended) {
        getDoc(doc(db, 'users', auth.currentUser.uid))
          .then((snap) => {
            if (snap.exists()) {
              const data = snap.data();
              if (data?.customGeminiApiKey) {
                const k = data.customGeminiApiKey;
                setActiveKey(k);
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

  // 1. Auto-generate key via Google OAuth Cloud Platform scope
  const handleAutoProvision = async () => {
    setIsProvisioning(true);
    setStatusMsg({ type: 'info', text: 'Connecting to Google...' });

    try {
      if (!auth) {
        throw new Error('Firebase Auth is not ready. Please refresh the page.');
      }

      const provider = new GoogleAuthProvider();
      provider.addScope('https://www.googleapis.com/auth/cloud-platform');
      provider.setCustomParameters({ prompt: 'select_account' });

      setStatusMsg({ type: 'info', text: 'Opening Google Cloud sign-in authorization popup...' });
      const userCred = await signInWithPopup(auth, provider);
      const oauthCred = GoogleAuthProvider.credentialFromResult(userCred);
      const accessToken = oauthCred?.accessToken;

      if (!accessToken) {
        throw new Error('Failed to obtain access token from Google.');
      }

      setStatusMsg({ type: 'info', text: 'Provisioning Gemini API Key in Google Cloud...' });

      const res = await fetch('/api/provision-gemini-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${accessToken}`
        }
      });

      const data = await parseResponseJson(res, 'Auto-provision key');

      if (!res.ok || !data.success || !data.apiKey) {
        throw new Error(data.error || 'Failed to auto-generate Gemini API Key.');
      }

      const generatedKey = data.apiKey;
      const projId = data.projectId || '';
      setActiveKey(generatedKey);
      if (projId) {
        setActiveProjectId(projId);
        localStorage.setItem('fashion_ai_gemini_project_id', projId);
      }
      localStorage.setItem('fashion_ai_gemini_key', generatedKey);
      onKeyUpdated(generatedKey);

      // Save to Firestore if user logged in
      if (auth.currentUser && db && !(window as any).__firebase_suspended) {
        try {
          await updateDoc(doc(db, 'users', auth.currentUser.uid), {
            customGeminiApiKey: generatedKey,
            geminiProjectId: projId
          });
        } catch (dbErr) {
          console.warn('Firestore key save notice:', dbErr);
        }
      }

      setStatusMsg({ 
        type: 'success', 
        text: `Success! Your Gemini API Key (${projId || 'Google Cloud'}) has been created and saved!` 
      });
      setShowBillingHelp(true);
    } catch (err: any) {
      let msg = err.message || 'Key generation failed.';
      if (isFirebaseServiceError(err)) {
        msg = 'Google Sign-In auto-provisioning is unavailable right now. Please paste your Gemini API Key manually below.';
      } else if (err.code === 'auth/popup-closed-by-user') {
        msg = 'The Google sign-in window was closed.';
      } else {
        console.warn('Auto provision notice:', err);
      }
      setStatusMsg({ type: 'error', text: msg });
    } finally {
      setIsProvisioning(false);
    }
  };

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
        body: JSON.stringify({ apiKey: cleanKey, checkBilling: true })
      });

      const data = await parseResponseJson(res, 'Verify key');
      if (!res.ok || !data.valid) {
        throw new Error(data.error || 'This API Key is invalid or lacks required permissions.');
      }

      setActiveKey(cleanKey);
      setApiKeyInput('');
      localStorage.setItem('fashion_ai_gemini_key', cleanKey);
      onKeyUpdated(cleanKey);

      if (data.billingActive) {
        setBillingStatus('active');
      }

      // Save to Firestore
      if (auth?.currentUser && db) {
        try {
          await updateDoc(doc(db, 'users', auth.currentUser.uid), {
            customGeminiApiKey: cleanKey
          });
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
    setStatusMsg({ type: 'info', text: 'Verifying Google Cloud Billing and Imagen 3 access...' });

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
          text: '🎉 Great! Google Cloud Billing is active. Imagen 3 image generation is fully enabled!' 
        });
      } else {
        setBillingStatus('inactive');
        setStatusMsg({ 
          type: 'error', 
          text: 'Google Billing is not linked yet. Scan the QR code with your mobile camera or click Open Billing to link a card, then re-check.' 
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
    localStorage.removeItem('fashion_ai_gemini_key');
    localStorage.removeItem('fashion_ai_gemini_project_id');
    onKeyUpdated(null);

    if (auth?.currentUser && db) {
      try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), {
          customGeminiApiKey: '',
          geminiProjectId: ''
        });
      } catch (e) {}
    }

    setStatusMsg({ type: 'info', text: 'API Key removed successfully.' });
  };

  const maskedKey = activeKey 
    ? `${activeKey.slice(0, 7)}••••••••••••••••${activeKey.slice(-4)}` 
    : null;

  // Compute exact Google Billing & AI Studio URLs
  const directBillingUrl = activeProjectId
    ? `https://console.cloud.google.com/billing/linkedaccount?project=${activeProjectId}`
    : `https://console.cloud.google.com/billing`;
  const aiStudioKeysUrl = `https://aistudio.google.com/apikey`;

  // Generate dynamic Barcode/QR Code pointing directly to Google Billing
  const barcodeQrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(directBillingUrl)}&margin=8&color=111827&bgcolor=ffffff`;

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
              Configure your Gemini API key and link billing for Imagen 3 high-resolution generation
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
              Generate a Gemini API key with the 1-click button below, or scan the QR code to connect billing.
            </p>
          </div>
        </div>
      )}

      {/* Primary Recommended Option: Direct API Key Paste */}
      <div className="mb-5 p-4 rounded-2xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800/60 space-y-3">
        <div className="flex items-center justify-between">
          <label className="block text-xs font-bold uppercase tracking-wider text-indigo-900 dark:text-indigo-300">
            Step 1: Enter Gemini API Key (Sabse Aasan & 100% Free)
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

      {/* Alternative Option: In-App Google OAuth Auto Provision */}
      <div className="mb-5">
        <details className="group">
          <summary className="text-xs text-gray-600 dark:text-gray-400 hover:text-indigo-600 cursor-pointer font-semibold flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors">
            <span>Alternative: Google Account se Auto-Generate karein (Advanced)</span>
            <ChevronDown className="w-3.5 h-3.5 group-open:rotate-180 transition-transform" />
          </summary>
          <div className="mt-3 space-y-2.5 px-1">
            <button
              type="button"
              onClick={handleAutoProvision}
              disabled={isProvisioning || isVerifying}
              className="w-full flex items-center justify-center gap-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-medium py-2.5 px-4 rounded-xl shadow-xs transition-all disabled:opacity-60 cursor-pointer text-xs"
            >
              {isProvisioning ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Connecting to Google Cloud...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 text-yellow-300" />
                  <span>Auto-Generate via Google OAuth</span>
                </>
              )}
            </button>
            <div className="text-[11px] text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl border border-gray-100 dark:border-gray-800 space-y-1">
              <p className="font-semibold text-gray-700 dark:text-gray-300">
                ℹ️ Google Popup note:
              </p>
              <p>
                Agar Google popup me "Google hasn't verified this app" aaye to <span className="font-bold">"Advanced"</span> &gt; <span className="font-bold">"Go to ... (unsafe)"</span> par click karein, ya upar direct Google AI Studio se key copy karein.
              </p>
            </div>
          </div>
        </details>
      </div>

      {/* STEP 2: Instant QR Barcode & 1-Click Billing Link for Imagen 3 */}
      <div className="pt-4 border-t border-gray-100 dark:border-gray-700">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 flex items-center justify-center font-bold">
              <QrCode className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-gray-900 dark:text-white uppercase tracking-wider">
                Step 2: Link Google Cloud Billing (QR Code or Link)
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Required for Imagen 3 image generation on Google Cloud
              </p>
            </div>
          </div>
          {billingStatus === 'active' ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
              <Check className="w-3 h-3" /> Billing Active
            </span>
          ) : (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300">
              Billing Required
            </span>
          )}
        </div>

        {/* QR Code Barcode Box */}
        <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-50/70 via-purple-50/40 to-pink-50/30 dark:from-gray-900 dark:via-indigo-950/20 dark:to-purple-950/20 border border-indigo-100 dark:border-indigo-900/40">
          <div className="flex flex-col sm:flex-row items-center gap-4">
            
            {/* The Live Barcode (QR Code) */}
            <div className="bg-white p-2.5 rounded-xl shadow-xs border border-gray-200 shrink-0 text-center">
              <img 
                src={barcodeQrUrl} 
                alt="Google Billing Setup QR Barcode" 
                className="w-28 h-28 object-contain rounded-md"
                loading="eager"
              />
              <span className="block text-[9px] font-bold text-gray-500 uppercase tracking-wider mt-1">
                Google Billing Barcode
              </span>
            </div>

            {/* Instruction and Direct Action */}
            <div className="flex-1 space-y-2 text-center sm:text-left">
              <div className="flex items-center justify-center sm:justify-start gap-1.5 text-xs font-bold text-indigo-950 dark:text-indigo-200">
                <Smartphone className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Scan Barcode with Mobile</span>
              </div>
              <p className="text-[11px] text-gray-600 dark:text-gray-300 leading-relaxed">
                Google Cloud Billing Console open karein ya QR scan karke card link karein. Aap Google AI Studio API Keys page par apni key ke saamne <strong>"Set up billing"</strong> par click karke bhi billing chalu kar sakte hain.
              </p>

              <div className="pt-1 flex flex-wrap gap-2">
                <a
                  href={directBillingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Open Billing Console</span>
                  <ExternalLink className="w-3 h-3 ml-0.5" />
                </a>

                <a
                  href={aiStudioKeysUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-800 rounded-xl text-xs font-semibold text-amber-900 dark:text-amber-200 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>AI Studio Set Up Billing</span>
                  <ExternalLink className="w-3 h-3" />
                </a>

                <button
                  type="button"
                  onClick={handleCheckBillingStatus}
                  disabled={isCheckingBilling || !activeKey}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-xl text-xs font-semibold text-gray-800 dark:text-gray-200 transition-colors disabled:opacity-50 cursor-pointer"
                  title="Check if card or billing account is linked"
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
          </div>

          {/* Quick Notice about Google's $300 Free Credit & Rates */}
          <div className="mt-3 pt-2.5 border-t border-indigo-100/80 dark:border-indigo-900/40 text-[10px] text-gray-500 dark:text-gray-400 flex items-center justify-between">
            <span>💡 New Google Cloud users receive <strong>$300 in free credits</strong>.</span>
            <span className="font-semibold text-indigo-600 dark:text-indigo-400">~₹2.5/image rate</span>
          </div>
        </div>
      </div>
    </div>
  );
}
