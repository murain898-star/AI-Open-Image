import React, { useState, useEffect } from 'react';
import { 
  signInWithPopup, 
  signInWithRedirect, 
  getRedirectResult,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword
} from 'firebase/auth';
import { auth, googleProvider, isFirebaseServiceError } from '../lib/firebase';
import {
  LicenseInfo,
  startFreeTrialOnServer,
  checkTrialEligibilityOnServer,
  hasUsedFreeTrialLocally,
  markFreeTrialUsedLocally,
} from '../lib/licenseUtils';
import { getOrCreateDeviceId } from '../lib/deviceIdentity';
import { Sparkles, AlertCircle, Mail, Lock, Zap, RefreshCw } from 'lucide-react';

interface LoginViewProps {
  onLocalLogin?: (email: string) => void;
  onTrialLogin?: (info: LicenseInfo, trialEmail: string, trialUid: string) => void;
  hasUsedTrial?: boolean;
  knownTrialExpiresAt?: string | null;
  externalNotice?: string | null;
}

export function LoginView({
  onLocalLogin,
  onTrialLogin,
  hasUsedTrial = false,
  knownTrialExpiresAt = null,
  externalNotice = null,
}: LoginViewProps) {
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showSandboxFallback, setShowSandboxFallback] = useState(false);
  const [isStartingTrial, setIsStartingTrial] = useState(false);
  const [trialEligible, setTrialEligible] = useState(false);
  const [trialBlockedMessage, setTrialBlockedMessage] = useState<string | null>(null);

  useEffect(() => {
    const checkSuspension = () => {
      if ((window as any).__firebase_suspended) {
        setError("Firebase Project API key is suspended or disabled. You can still test the complete application using Offline Sandbox Mode!");
        setShowSandboxFallback(true);
        return true;
      }
      return false;
    };

    if (!checkSuspension()) {
      const interval = setInterval(() => {
        if (checkSuspension()) {
          clearInterval(interval);
        }
      }, 250);

      const timeout = setTimeout(() => {
        clearInterval(interval);
      }, 5000); // Poll for up to 5 seconds

      return () => {
        clearInterval(interval);
        clearTimeout(timeout);
      };
    }
  }, []);

  useEffect(() => {
    // Check if we are returnins from a redirect login
    if (auth) {
      getRedirectResult(auth)
        .then((result) => {
          if (result) {
            // Successfully logged in via redirect
            setError(null);
          }
          setIsLoading(false);
        })
        .catch((err: any) => {
          console.error("Redirect sign-in error:", err);
          handleAuthError(err);
          setIsLoading(false);
        });
    } else {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (hasUsedTrial || hasUsedFreeTrialLocally()) {
      setTrialEligible(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      checkTrialEligibilityOnServer({
        userEmail: email.trim(),
      }).then((res) => {
        if (cancelled) return;
        if (res.trialUsed || !res.eligible) {
          markFreeTrialUsedLocally();
          setTrialEligible(false);
          if (res.reason) {
            setTrialBlockedMessage(res.reason);
          }
        } else {
          setTrialEligible(true);
          setTrialBlockedMessage(null);
        }
      });
    }, email.trim() ? 350 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hasUsedTrial, email]);

  const handleStartFreeTrialLogin = async () => {
    if (isStartingTrial || !trialEligible || hasUsedTrial || hasUsedFreeTrialLocally()) return;
    setIsStartingTrial(true);
    setError(null);
    setTrialBlockedMessage(null);

    const deviceId = getOrCreateDeviceId();
    const typedEmail = email.trim().toLowerCase();
    const trialEmail =
      typedEmail && typedEmail.includes('@')
        ? typedEmail
        : `trial-${deviceId.toLowerCase()}@openimage.app`;
    const trialUid = `trial_${deviceId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)}`;

    const res = await startFreeTrialOnServer({
      userEmail: trialEmail,
      userId: trialUid,
      knownTrialExpiresAt: knownTrialExpiresAt || undefined,
    });

    if (!res.valid || !res.info) {
      if (res.trialUsed) {
        markFreeTrialUsedLocally();
        setTrialEligible(false);
      }
      const msg =
        res.error ||
        'Is computer, server/IP ya email ID par 5-Day Free Trial pehle hi use ho chuka hai.';
      setTrialBlockedMessage(msg);
      setError(msg);
      setIsStartingTrial(false);
      return;
    }

    markFreeTrialUsedLocally();
    setTrialEligible(false);
    if (onTrialLogin) {
      onTrialLogin(res.info, trialEmail, trialUid);
    } else if (onLocalLogin) {
      onLocalLogin(trialEmail);
    }
    setIsStartingTrial(false);
  };

  const handleAuthError = (err: any) => {
    if (isFirebaseServiceError(err)) {
      try {
        (window as any).__firebase_suspended = true;
      } catch (_e) {}
      setError("Firebase Authentication service is currently unavailable for this project. You can continue using Local Sandbox Mode below.");
      setShowSandboxFallback(true);
      return;
    }

    if (err.code === 'auth/unauthorized-domain') {
      setError(`Domain (${window.location.hostname}) is not authorized. Add it in Firebase Console > Authentication > Settings > Authorized domains.`);
    } else if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') {
      // Ignore this error gracefully
      setError(null);
    } else if (err.code === 'auth/popup-blocked') {
      setError("Sign-in popup was blocked by your browser. Please allow popups or use the redirect option.");
    } else if (err.code === 'auth/email-already-in-use') {
      setError("This email is already registered. Please sign in instead.");
    } else if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
      setError("Invalid email or password.");
    } else if (err.code === 'auth/weak-password') {
      setError("Password should be at least 6 characters.");
    } else if (err.code === 'auth/user-not-found') {
      setError("No account found with this email. Please sign up.");
    } else if (err.code === 'auth/operation-not-allowed') {
      setError("Email/Password login is not enabled. Please use Google Sign-In or Local Sandbox Mode.");
    } else {
      setError(`Error (${err.code || 'Unknown'}): ${err.message || "An error occurred during sign in."}`);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setError("Please enter both email and password.");
      return;
    }
    
    setError(null);
    setIsSubmitting(true);

    if (!auth || (window as any).__firebase_suspended) {
      if (onLocalLogin) {
        onLocalLogin(email);
      } else {
        setError("Firebase auth is not initialized.");
      }
      setIsSubmitting(false);
      return;
    }

    try {
      if (isSignUp) {
        await createUserWithEmailAndPassword(auth, email, password);
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    } catch (err: any) {
      if (isFirebaseServiceError(err) && onLocalLogin) {
        console.warn("Firebase Auth unavailable. Falling back to Local Sandbox Mode.");
        try { (window as any).__firebase_suspended = true; } catch (_e) {}
        onLocalLogin(email);
      } else {
        console.warn("Email auth notice:", err?.code || err?.message);
        handleAuthError(err);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLoginPopup = async () => {
    if (!auth) {
      setError("Firebase auth is not initialized. Please check your configuration.");
      return;
    }
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      if (err.code !== 'auth/popup-closed-by-user' && err.code !== 'auth/cancelled-popup-request') {
        if (isFirebaseServiceError(err)) {
          console.warn("Firebase Auth unavailable during Google Popup Login.");
        } else {
          console.error("Error signing in with Google Popup:", err);
        }
      }
      handleAuthError(err);
    }
  };

  const handleLoginRedirect = async () => {
    if (!auth) {
      setError("Firebase auth is not initialized.");
      return;
    }
    setError(null);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err: any) {
      if (isFirebaseServiceError(err)) {
        console.warn("Firebase Auth unavailable during Google Redirect Login.");
      } else {
        console.error("Error signing in with Google Redirect:", err);
      }
      handleAuthError(err);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen w-full bg-gray-50 dark:bg-gray-900 p-4 transition-colors">
      <div className="max-w-md w-full bg-white dark:bg-gray-800 rounded-2xl shadow-xl overflow-hidden border border-gray-100 dark:border-gray-700 transition-colors">
        <div className="p-8 text-center">
          <div className="relative mx-auto mb-6 w-24 h-24">
            <img 
              src="/Logo.png" 
              alt="AI Open Image Logo" 
              className="w-full h-full object-contain rounded-2xl shadow-sm bg-white p-2"
              onError={(e) => {
                // Fallback if loso.png is not found
                e.currentTarget.style.display = 'none';
                const fallback = document.getElementById('logo-fallback');
                if (fallback) fallback.style.display = 'flex';
              }}
            />
            <div id="logo-fallback" className="hidden w-full h-full bg-indigo-100 dark:bg-indigo-900/50 rounded-2xl items-center justify-center shadow-inner transition-colors">
              <Sparkles className="w-10 h-10 text-indigo-600 dark:text-indigo-400" />
            </div>
          </div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2 tracking-tight transition-colors">ai open image</h1>
          <p className="text-gray-500 dark:text-gray-400 mb-2 transition-colors">ai open image is an artificial intelligence platform for image and video generation and processing.</p>
          <p className="text-gray-500 dark:text-gray-400 mb-8 transition-colors">Sign in to create your cinematic fashion masterpieces.</p>
          
          {(externalNotice || trialBlockedMessage) && (
            <div className="mb-5 p-3.5 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/60 rounded-xl flex items-start text-left gap-2.5 transition-colors">
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-800 dark:text-amber-200 leading-relaxed break-words">
                {externalNotice || trialBlockedMessage}
              </p>
            </div>
          )}

          {error && !showSandboxFallback && error !== trialBlockedMessage && (
            <div className="mb-6 p-4 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-800/50 rounded-xl flex items-start text-left gap-3 transition-colors">
              <AlertCircle className="w-5 h-5 text-red-500 dark:text-red-400 shrink-0 mt-0.5" />
              <p className="text-sm text-red-700 dark:text-red-300 break-words">{error}</p>
            </div>
          )}

          {isLoading ? (
            <div className="flex justify-center p-4">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600 dark:border-indigo-400"></div>
            </div>
          ) : showSandboxFallback ? (
            <div className="space-y-6">
              <div className="p-5 bg-gradient-to-br from-indigo-50/50 to-purple-50/50 dark:from-indigo-950/20 dark:to-purple-950/10 border border-indigo-100 dark:border-indigo-900/40 rounded-2xl text-left shadow-sm">
                <h3 className="text-indigo-900 dark:text-indigo-300 font-bold mb-2.5 flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                  Local Sandbox Mode
                </h3>
                <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">
                  The Firebase configuration might be unavailable. Click below to enter the fully operational offline Studio sandbox mode!
                </p>
              </div>

              {onLocalLogin && (
                <button
                  type="button"
                  onClick={() => onLocalLogin(email || 'demo@ai-openimage.com')}
                  className="w-full flex items-center justify-center gap-3 bg-gradient-to-r from-indigo-600 via-purple-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white px-6 py-4 rounded-xl font-bold text-lg shadow-lg shadow-indigo-500/25 hover:shadow-indigo-500/40 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <Sparkles className="w-5 h-5 animate-pulse text-yellow-300" />
                  Enter Sandbox Mode
                </button>
              )}
            </div>
          ) : (
            <>
              <form onSubmit={handleEmailAuth} className="space-y-4 mb-6 text-left">
                <div>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400 dark:text-gray-500 transition-colors" />
                    <input 
                      type="email" 
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email address" 
                      className="w-full pl-10 pr-4 py-3 bg-gray-50 dark:bg-gray-700/50 border border-gray-200 dark:border-gray-600 rounded-xl text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all"
                      required
                    />
                  </div>
                </div>
                <div>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400 dark:text-gray-500 transition-colors" />
                    <input 
                      type="password" 
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password (min 6 chars)" 
                      className="w-full pl-10 pr-4 py-3 bg-gray-50 dark:bg-gray-700/50 border border-gray-200 dark:border-gray-600 rounded-xl text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all"
                      required
                      minLength={6}
                    />
                  </div>
                </div>
                <button 
                  type="submit" 
                  disabled={isSubmitting}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-3.5 rounded-xl font-medium transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 disabled:opacity-70"
                >
                  {isSubmitting ? 'Wait...' : (isSignUp ? 'Create Account' : 'Sign In')}
                </button>
              </form>

              <div className="flex items-center gap-2 mb-6">
                <div className="h-px bg-gray-200 dark:bg-gray-700 flex-1 transition-colors"></div>
                <span className="text-xs text-gray-400 dark:text-gray-500 font-medium uppercase tracking-wider transition-colors">Or continue with</span>
                <div className="h-px bg-gray-200 dark:bg-gray-700 flex-1 transition-colors"></div>
              </div>

              <div className="space-y-3">
                <button
                  onClick={handleLoginPopup}
                  className="w-full flex items-center justify-center gap-3 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 px-6 py-3.5 rounded-xl font-medium hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                  </svg>
                  Google
                </button>

                {trialEligible && !hasUsedTrial && !hasUsedFreeTrialLocally() && (
                  <button
                    type="button"
                    disabled={isStartingTrial}
                    onClick={handleStartFreeTrialLogin}
                    className="w-full flex flex-col items-center justify-center gap-0.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-70 text-white px-6 py-3.5 rounded-xl font-bold shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
                  >
                    <span className="flex items-center justify-center gap-2 text-sm">
                      {isStartingTrial ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Starting 5-Day Free Trial...</span>
                        </>
                      ) : (
                        <>
                          <Zap className="w-4 h-4 text-amber-200" />
                          <span>Start 5-Day Free Trial &amp; Login</span>
                        </>
                      )}
                    </span>
                    <span className="text-[11px] font-medium text-emerald-50/90">
                      1-click entry · Setup your API key · Auto-locks after 5 days
                    </span>
                  </button>
                )}
              </div>

              <div className="mt-6 text-center space-y-2">
                <button 
                  type="button" 
                  onClick={() => {
                    setIsSignUp(!isSignUp);
                    setError(null);
                  }}
                  className="block w-full text-sm text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 font-medium transition-colors"
                >
                  {isSignUp ? 'Already have an account? Sign in' : "Don't have an account? Sign up"}
                </button>
                {onLocalLogin && (
                  <button
                    type="button"
                    onClick={() => onLocalLogin(email || 'demo@ai-openimage.com')}
                    className="text-xs text-gray-500 dark:text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400 font-normal transition-colors underline decoration-dotted"
                  >
                    Trouble signing in? Enter Offline Sandbox Mode
                  </button>
                )}
              </div>
            </>
          )}
        </div>
        <div className="bg-gray-50 dark:bg-gray-800/50 px-8 py-4 border-t border-gray-100 dark:border-gray-700 text-center transition-colors">
          <div className="flex justify-center gap-4 mb-2 text-xs text-indigo-600 dark:text-indigo-400">
            <a href="/privacy" target="_blank" rel="noopener noreferrer" className="hover:underline">Privacy Policy</a>
            <a href="/terms" target="_blank" rel="noopener noreferrer" className="hover:underline">Terms of Service</a>
          </div>
          <p className="text-[10px] text-gray-400 dark:text-gray-500 font-mono transition-colors">
            ai open image
          </p>
        </div>
      </div>
    </div>
  );
}
