import React, { useState, useEffect } from 'react';
import { AppState, Preset } from './types';
import { Sidebar } from './components/Sidebar';
import { ImagePreview } from './components/ImagePreview';
import { NavigationRail } from './components/NavigationRail';
import { HomeView } from './components/HomeView';
import { SettingsView } from './components/SettingsView';
import { ProfileView } from './components/ProfileView';
import { LoginView } from './components/LoginView';
import { VideoUnderstandingView } from './components/VideoUnderstandingView';
import { LicenseView } from './components/LicenseView';
import { UpscaleView } from './components/UpscaleView';
import { StudioCreatorView } from './components/StudioCreatorView';
import { PrintOrdersView } from './components/PrintOrdersView';
import { PrintOrderModal } from './components/PrintOrderModal';
import { ColorStudioModal } from './components/ColorStudioModal';
import { PrivacyPolicyView } from './components/pages/PrivacyPolicyView';
import { TermsView } from './components/pages/TermsView';
import { RefundView } from './components/pages/RefundView';
import { ContactView } from './components/pages/ContactView';
import { GeminiKeyManager } from './components/GeminiKeyManager';
import { AccessGateModal } from './components/AccessGateModal';
import { generateFashionMedia } from './services/aiService';
import {
  validateLicenseKey,
  LicenseInfo,
  verifyLicenseSessionOnServer,
  checkTrialEligibilityOnServer,
  isLicenseExpired,
  hasUsedFreeTrialLocally,
  markFreeTrialUsedLocally,
  cancelLicenseOnServer,
} from './lib/licenseUtils';
import type { PrintOrder } from './types/printOrders';
import { Wand2, Loader2 } from 'lucide-react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { auth, db, isFirebaseServiceError } from './lib/firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';

export type ThemeMode = 'light' | 'dark' | 'system';

export default function App() {
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedImage, setGeneratedImage] = useState<{url: string, type: 'image' | 'video'} | null>(null);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoPurgeNotice, setAutoPurgeNotice] = useState<string | null>(null);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [currentView, setCurrentViewState] = useState<string>(() => {
    const path = window.location.pathname;
    if (path === '/privacy' || path === '/privacy.html') return 'privacy';
    if (path === '/terms' || path === '/terms.html') return 'terms';
    if (path === '/refund' || path === '/refund.html') return 'refund';
    if (path === '/contact' || path === '/contact.html') return 'contact';
    return 'home';
  });

  const setCurrentView = (view: string) => {
    setCurrentViewState(view);
    let path = '/';
    if (view === 'privacy') path = '/privacy';
    else if (view === 'terms') path = '/terms';
    else if (view === 'refund') path = '/refund';
    else if (view === 'contact') path = '/contact';
    
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
  };
  const [user, setUser] = useState<User | null>(null);
  const [localUser, setLocalUser] = useState<{ uid: string; email: string; displayName?: string } | null>(() => {
    try {
      const stored = localStorage.getItem('fashion_ai_local_user');
      return stored ? JSON.parse(stored) : null;
    } catch (e) {
      return null;
    }
  });

  useEffect(() => {
    try {
      if (localUser) {
        localStorage.setItem('fashion_ai_local_user', JSON.stringify(localUser));
      } else {
        localStorage.removeItem('fashion_ai_local_user');
      }
    } catch (e) {}
  }, [localUser]);

  const activeUser = localUser || user;

  useEffect(() => {
    try {
      if (activeUser?.email) {
        localStorage.setItem('fashion_ai_active_email', activeUser.email);
      } else {
        localStorage.removeItem('fashion_ai_active_email');
      }
    } catch {}
  }, [activeUser?.email]);

  const [authReady, setAuthReady] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>('system');
  const [geminiApiKey, setGeminiApiKey] = useState<string | null>(() => {
    try {
      return localStorage.getItem('fashion_ai_gemini_key') || localStorage.getItem('USER_GEMINI_API_KEY');
    } catch (e) {
      return null;
    }
  });
  const [showKeyModal, setShowKeyModal] = useState(false);

  const getValidUserGeminiKey = () => {
    try {
      const candidate = geminiApiKey || localStorage.getItem('fashion_ai_gemini_key') || localStorage.getItem('USER_GEMINI_API_KEY') || '';
      const trimmed = candidate.trim();
      return trimmed.length >= 15 && trimmed !== 'PROXY' ? trimmed : null;
    } catch {
      return null;
    }
  };
  const hasValidGeminiKey = Boolean(getValidUserGeminiKey());

  useEffect(() => {
    if (!autoPurgeNotice) return;
    const t = setTimeout(() => setAutoPurgeNotice(null), 7000);
    return () => clearTimeout(t);
  }, [autoPurgeNotice]);

  const [initialExpiryNotice] = useState<string | null>(() => {
    try {
      const stored = localStorage.getItem('fashion_ai_license');
      if (stored) {
        const parsed = JSON.parse(stored) as LicenseInfo;
        if (isLicenseExpired(parsed)) {
          localStorage.removeItem('fashion_ai_license');
          if (parsed.type === 'trial') {
            markFreeTrialUsedLocally();
            localStorage.removeItem('fashion_ai_local_user');
            if (parsed.expiresAt && parsed.expiresAt !== 'never') {
              localStorage.setItem('fashion_ai_trial_expires_at', parsed.expiresAt);
            }
            return 'Aapka 5-Day Free Trial khatam ho gaya hai aur app automatically lock ho chuka hai. Continue karne ke liye sign in karke license plan activate karein.';
          }
          return 'Aapka license expire ho chuka hai aur app lock ho gaya hai. Continue karne ke liye plan renew karein.';
        }
      }
    } catch {}
    return null;
  });

  const [license, setLicense] = useState<LicenseInfo | null>(() => {
    try {
      const stored = localStorage.getItem('fashion_ai_license');
      if (stored) {
        const parsed = JSON.parse(stored) as LicenseInfo;
        if (isLicenseExpired(parsed)) {
          localStorage.removeItem('fashion_ai_license');
          return null;
        }
        return parsed;
      }
      return null;
    } catch (e) {
      return null;
    }
  });

  const [trialUsed, setTrialUsed] = useState<boolean>(() => hasUsedFreeTrialLocally());
  const [knownTrialExpiresAt, setKnownTrialExpiresAt] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem('fashion_ai_trial_expires_at');
      return saved && saved.trim() ? saved.trim() : null;
    } catch {
      return null;
    }
  });
  const [isLicenseFetched, setIsLicenseFetched] = useState(false);
  const [licenseLockError, setLicenseLockError] = useState<string | null>(initialExpiryNotice);

  const isLicensed = Boolean(license) && !isLicenseExpired(license);

  useEffect(() => {
    if (license?.type === 'trial') {
      markFreeTrialUsedLocally();
      setTrialUsed(true);
      if (license.expiresAt && license.expiresAt !== 'never') {
        setKnownTrialExpiresAt(license.expiresAt);
        try {
          localStorage.setItem('fashion_ai_trial_expires_at', license.expiresAt);
        } catch {}
      }
    }
  }, [license?.type, license?.expiresAt]);

  // Immediate UI lock when any backend AI request rejects with 403 (expired / cancelled / device-locked)
  useEffect(() => {
    const forceLogoutForExpiredTrial = (expiredReason: string, isTrial: boolean) => {
      if (isTrial) {
        markFreeTrialUsedLocally();
        setTrialUsed(true);
      }
      setLicense(null);
      setLicenseLockError(expiredReason);
      try {
        localStorage.removeItem('fashion_ai_license');
      } catch {}

      if (isTrial) {
        try {
          localStorage.removeItem('fashion_ai_local_user');
          localStorage.removeItem('fashion_ai_active_email');
        } catch {}
        setLocalUser(null);
        if (auth?.currentUser) {
          signOut(auth).catch(() => {});
        }
      }
    };

    const onLicenseLockedEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ reason?: string; expired?: boolean; cancelled?: boolean }>).detail || {};
      const reason =
        detail.reason ||
          'Aapka 5-Day Free Trial / License khatam ya cancel ho chuka hai aur app automatically lock ho gaya hai.';
      const looksLikeTrial =
        Boolean(detail.expired) &&
        (reason.toLowerCase().includes('trial') || trialUsed);

      if (detail.expired && user && auth?.currentUser && !localUser && db && !(window as any).__firebase_suspended) {
        setDoc(
          doc(db, 'users', user.uid),
          { uid: user.uid, email: user.email || '', licenseStatus: 'expired' },
          { merge: true }
        ).catch(() => {});
      }

      forceLogoutForExpiredTrial(reason, looksLikeTrial);
    };
    window.addEventListener('fashion_ai_license_locked', onLicenseLockedEvent);
    return () => window.removeEventListener('fashion_ai_license_locked', onLicenseLockedEvent);
  }, [user, localUser, trialUsed]);

  // Automatic Lock Timer when Free Trial (5 Days) or Time-Limited License Expires
  useEffect(() => {
    if (!license || !license.expiresAt || license.expiresAt === 'never') return;

    const handleExpiredAutoLock = async () => {
      const isTrial = license.type === 'trial';
      const expiredMsg = isTrial
        ? 'Aapka 5-Day Free Trial khatam ho gaya hai aur app automatically lock ho chuka hai. Continue karne ke liye sign in karke license plan kharidein.'
        : 'Aapka subscription/license period khatam ho gaya hai aur app automatically lock ho gaya hai.';

      if (isTrial) {
        markFreeTrialUsedLocally();
        setTrialUsed(true);
      }
      setLicense(null);
      setLicenseLockError(expiredMsg);
      try {
        localStorage.removeItem('fashion_ai_license');
      } catch {}

      if (user && auth?.currentUser && !localUser && db && !(window as any).__firebase_suspended) {
        try {
          await setDoc(
            doc(db, 'users', user.uid),
            {
              uid: user.uid,
              email: user.email || '',
              licenseStatus: 'expired',
            },
            { merge: true }
          );
        } catch {}
      }

      if (isTrial) {
        try {
          localStorage.removeItem('fashion_ai_local_user');
          localStorage.removeItem('fashion_ai_active_email');
        } catch {}
        setLocalUser(null);
        if (auth?.currentUser) {
          signOut(auth).catch(() => {});
        }
      }
    };

    const checkAndLock = () => {
      if (isLicenseExpired(license)) {
        void handleExpiredAutoLock();
        return true;
      }
      return false;
    };

    if (checkAndLock()) return;

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return;
      if (checkAndLock()) return;
      // Re-verify against the server when returning after idle/sleep.
      verifyLicenseSessionOnServer({
        licenseKey: license.key,
        userEmail: activeUser?.email || '',
        userId: activeUser?.uid || '',
        knownExpiresAt: license.type === 'trial' ? (knownTrialExpiresAt || license.expiresAt) : license.expiresAt,
      }).then((res) => {
        if (!res.valid) {
          const isTrial = license.type === 'trial';
          if (res.expired && isTrial) {
            markFreeTrialUsedLocally();
            setTrialUsed(true);
          }
          setLicense(null);
          setLicenseLockError(
            res.error || 'Aapka 5-Day Free Trial / License expire ya cancel ho chuka hai aur app lock ho gaya hai.'
          );
          try {
            localStorage.removeItem('fashion_ai_license');
          } catch {}
          if (res.expired && user && auth?.currentUser && !localUser && db && !(window as any).__firebase_suspended) {
            setDoc(
              doc(db, 'users', user.uid),
              { uid: user.uid, email: user.email || '', licenseStatus: 'expired' },
              { merge: true }
            ).catch(() => {});
          }
          if (res.expired && isTrial) {
            try {
              localStorage.removeItem('fashion_ai_local_user');
              localStorage.removeItem('fashion_ai_active_email');
            } catch {}
            setLocalUser(null);
            if (auth?.currentUser) {
              signOut(auth).catch(() => {});
            }
          }
        }
      });
    };

    const expMs = Date.parse(license.expiresAt);
    const msRemaining = Math.max(0, expMs - Date.now());
    const clampedDelay = Math.min(msRemaining + 500, 2_000_000_000);
    const timeoutId = window.setTimeout(() => {
      checkAndLock();
    }, clampedDelay);
    const intervalId = window.setInterval(() => {
      checkAndLock();
    }, 30_000);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      window.clearTimeout(timeoutId);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [license, user, localUser, activeUser?.email, activeUser?.uid, knownTrialExpiresAt]);

  // Load user license and profile from Firestore upon login
  useEffect(() => {
    if (!activeUser) {
      setIsLicenseFetched(false);
      return;
    }

    const adminCancelled = (() => {
      try {
        return sessionStorage.getItem('fashion_ai_admin_cancelled') === '1';
      } catch {
        return false;
      }
    })();

    // Auto-apply admin license on first login only if not cancelled or locked
    if (
      activeUser.email &&
      activeUser.email.toLowerCase() === 'mura.in898@gmail.com' &&
      !license &&
      !licenseLockError &&
      !adminCancelled
    ) {
      const adminLic = {
        key: 'OPENIMAGE-VIP-MURA-2026',
        type: 'lifetime' as const,
        title: 'Admin Master Lifetime License',
        expiresAt: 'never',
        features: ['All Features Unlocked', 'Unlimited HD Studio Creations', 'Imagen 3 Access']
      };
      setLicense(adminLic);
      try { localStorage.setItem('fashion_ai_license', JSON.stringify(adminLic)); } catch (e) {}
    }

    let isMounted = true;

    // Always verify whether this computer, hardware, server/IP, or email ID has already used its 1-time 5-day free trial
    checkTrialEligibilityOnServer({
      userEmail: activeUser.email || '',
      userId: activeUser.uid || '',
    }).then((eligibility) => {
      if (!isMounted) return;
      if (eligibility.trialUsed) {
        markFreeTrialUsedLocally();
        setTrialUsed(true);
        if (eligibility.knownExpiresAt && eligibility.knownExpiresAt !== 'never') {
          setKnownTrialExpiresAt((prev) => {
            if (!prev) return eligibility.knownExpiresAt!;
            const pMs = Date.parse(prev);
            const nMs = Date.parse(eligibility.knownExpiresAt!);
            if (!Number.isNaN(pMs) && !Number.isNaN(nMs)) {
              return nMs < pMs ? eligibility.knownExpiresAt! : prev;
            }
            return prev;
          });
        }
      }
    });

    if (!db || !user || localUser || !auth?.currentUser || (window as any).__firebase_suspended) {
      setIsLicenseFetched(true);
      return () => {
        isMounted = false;
      };
    }

    const fetchUserData = async () => {
      try {
        const userDocRef = doc(db, 'users', activeUser.uid);
        const userSnap = await getDoc(userDocRef);

        if (userSnap.exists()) {
          const userData = userSnap.data();
          if (userData.customGeminiApiKey && !geminiApiKey) {
            setGeminiApiKey(userData.customGeminiApiKey);
            try {
              localStorage.setItem('fashion_ai_gemini_key', userData.customGeminiApiKey);
              localStorage.setItem('USER_GEMINI_API_KEY', userData.customGeminiApiKey);
            } catch (e) {}
          }
          const usedTrialInCloud =
            userData.licenseType === 'trial' ||
            String(userData.licenseKey || '').toUpperCase().includes('TRIAL');
          if (usedTrialInCloud) {
            markFreeTrialUsedLocally();
            if (isMounted) setTrialUsed(true);
            if (userData.licenseExpiresAt && userData.licenseExpiresAt !== 'never') {
              if (isMounted) setKnownTrialExpiresAt(userData.licenseExpiresAt);
              try {
                localStorage.setItem('fashion_ai_trial_expires_at', userData.licenseExpiresAt);
              } catch {}
            }
          }

          const cloudExpired =
            userData.licenseStatus === 'expired' ||
            (Boolean(userData.licenseExpiresAt) &&
              userData.licenseExpiresAt !== 'never' &&
              isLicenseExpired({ expiresAt: userData.licenseExpiresAt }));

          if (cloudExpired && userData.licenseStatus !== 'inactive' && isMounted) {
            setLicense(null);
            setLicenseLockError(
              usedTrialInCloud
                ? 'Aapka 5-Day Free Trial khatam ho gaya hai aur app automatically lock ho chuka hai. Continue karne ke liye sign in karke license plan activate karein.'
                : 'Aapka license expire ho chuka hai aur app lock ho gaya hai.'
            );
            try { localStorage.removeItem('fashion_ai_license'); } catch (e) {}
            if (userData.licenseStatus !== 'expired') {
              setDoc(
                userDocRef,
                { uid: activeUser.uid, email: activeUser.email || '', licenseStatus: 'expired' },
                { merge: true }
              ).catch(() => {});
            }
            if (usedTrialInCloud) {
              try {
                localStorage.removeItem('fashion_ai_local_user');
                localStorage.removeItem('fashion_ai_active_email');
              } catch {}
              setLocalUser(null);
              if (auth?.currentUser) {
                signOut(auth).catch(() => {});
              }
            }
          } else if (
            userData.licenseKey &&
            userData.licenseStatus === 'active' &&
            !adminCancelled &&
            isMounted
          ) {
            const val = validateLicenseKey(userData.licenseKey);
            if (val.valid && val.info) {
              const sessionCheck = await verifyLicenseSessionOnServer({
                licenseKey: val.info.key,
                userEmail: activeUser.email || '',
                userId: activeUser.uid || '',
                knownExpiresAt:
                  userData.licenseExpiresAt && userData.licenseExpiresAt !== 'never'
                    ? userData.licenseExpiresAt
                    : val.info.expiresAt,
              });
              if (isMounted) {
                if (sessionCheck.valid && sessionCheck.info && !isLicenseExpired(sessionCheck.info)) {
                  setLicense(sessionCheck.info);
                  setLicenseLockError(null);
                  try { localStorage.setItem('fashion_ai_license', JSON.stringify(sessionCheck.info)); } catch (e) {}
                } else {
                  setLicense(null);
                  setLicenseLockError(
                    sessionCheck.error || 'Ye license expire, cancel, ya kisi aur computer par locked hai.'
                  );
                  try { localStorage.removeItem('fashion_ai_license'); } catch (e) {}
                  if (sessionCheck.expired) {
                    setDoc(
                      userDocRef,
                      { uid: activeUser.uid, email: activeUser.email || '', licenseStatus: 'expired' },
                      { merge: true }
                    ).catch(() => {});
                    if (val.info.type === 'trial' || usedTrialInCloud) {
                      try {
                        localStorage.removeItem('fashion_ai_local_user');
                        localStorage.removeItem('fashion_ai_active_email');
                      } catch {}
                      setLocalUser(null);
                      if (auth?.currentUser) {
                        signOut(auth).catch(() => {});
                      }
                    }
                  }
                }
              }
            }
          }
        } else if (isMounted) {
          // Initialize user doc adhering to firestore.rules schema
          const isAdminEmail = activeUser.email?.toLowerCase() === 'mura.in898@gmail.com';
          const newUserDoc: Record<string, any> = {
            uid: activeUser.uid,
            email: activeUser.email || '',
            displayName: activeUser.displayName || '',
            licenseStatus: isAdminEmail ? 'active' : 'inactive',
            createdAt: new Date().toISOString()
          };
          if (isAdminEmail) {
            newUserDoc.licenseKey = 'OPENIMAGE-VIP-MURA-2026';
          }
          await setDoc(userDocRef, newUserDoc);
        }
        if (isMounted) setIsLicenseFetched(true);
      } catch (err) {
        if (isFirebaseServiceError(err)) {
          try { (window as any).__firebase_suspended = true; } catch (_e) {}
        } else {
          console.warn("Firestore user profile sync skipped:", err);
        }
        if (isMounted) setIsLicenseFetched(true);
      }
    };

    fetchUserData();
    return () => {
      isMounted = false;
    };
  }, [activeUser, user, localUser]);

  // Verify locally cached license against server-side Single-Computer & IP Lock on startup
  useEffect(() => {
    if (!license?.key) return;

    let cancelled = false;
    verifyLicenseSessionOnServer({
      licenseKey: license.key,
      userEmail: activeUser?.email || '',
      userId: activeUser?.uid || '',
      knownExpiresAt: license.type === 'trial' ? (knownTrialExpiresAt || license.expiresAt) : license.expiresAt,
    }).then((res) => {
      if (cancelled) return;
      if (!res.valid) {
        const isTrial = license.type === 'trial';
        if (res.expired && isTrial) {
          markFreeTrialUsedLocally();
          setTrialUsed(true);
        }
        setLicense(null);
        setLicenseLockError(
          res.error ||
            'Ye license dusre computer par locked hai. Ek license sirf ek computer aur IP par chalega.'
        );
        try {
          localStorage.removeItem('fashion_ai_license');
        } catch {}
        if (res.expired && user && auth?.currentUser && !localUser && db && !(window as any).__firebase_suspended) {
          setDoc(
            doc(db, 'users', user.uid),
            { uid: user.uid, email: user.email || '', licenseStatus: 'expired' },
            { merge: true }
          ).catch(() => {});
        }
        if (res.expired && isTrial) {
          try {
            localStorage.removeItem('fashion_ai_local_user');
            localStorage.removeItem('fashion_ai_active_email');
          } catch {}
          setLocalUser(null);
          if (auth?.currentUser) {
            signOut(auth).catch(() => {});
          }
        }
      } else if (
        res.info &&
        (res.info.expiresAt !== license.expiresAt || (!license.boundIpMasked && res.info.boundIpMasked))
      ) {
        setLicense(res.info);
        setLicenseLockError(null);
        try {
          localStorage.setItem('fashion_ai_license', JSON.stringify(res.info));
        } catch {}
      }
    });

    return () => {
      cancelled = true;
    };
  }, [license?.key, activeUser?.email, activeUser?.uid, knownTrialExpiresAt, user, localUser]);

  const handleLicenseActivated = async (info: LicenseInfo) => {
    try {
      sessionStorage.removeItem('fashion_ai_admin_cancelled');
    } catch {}
    if (info.type === 'trial') {
      markFreeTrialUsedLocally();
      setTrialUsed(true);
    }
    setLicense(info);
    setLicenseLockError(null);
    try {
      localStorage.setItem('fashion_ai_license', JSON.stringify(info));
    } catch (e) {}

    if (user && auth?.currentUser && !localUser && db && !(window as any).__firebase_suspended) {
      try {
        const userDocRef = doc(db, 'users', user.uid);
        await setDoc(userDocRef, {
          uid: user.uid,
          email: user.email || '',
          licenseKey: info.key,
          licenseStatus: 'active',
          licenseType: info.type,
          licenseExpiresAt: info.expiresAt
        }, { merge: true });
      } catch (e) {
        console.warn("Firestore license sync skipped:", e);
      }
    }
  };

  const handleCancelSubscription = async (): Promise<{ cancelled: boolean; error?: string }> => {
    const activeKey = license?.key;
    if (activeKey) {
      const serverRes = await cancelLicenseOnServer({
        licenseKey: activeKey,
        userEmail: activeUser?.email || '',
        userId: activeUser?.uid || '',
      });
      if (!serverRes.cancelled) {
        return {
          cancelled: false,
          error: serverRes.error || 'Subscription cancel nahi ho paya. Kripya dobara try karein.',
        };
      }
    }

    try {
      sessionStorage.setItem('fashion_ai_admin_cancelled', '1');
    } catch {}

    if (license?.type === 'trial') {
      markFreeTrialUsedLocally();
      setTrialUsed(true);
    }

    setLicense(null);
    setLicenseLockError(
      'Aapka subscription cancel kar diya gaya hai aur app lock ho gaya hai. Dubara use karne ke liye naya license activate karein.'
    );
    try {
      localStorage.removeItem('fashion_ai_license');
    } catch (e) {}

    if (user && auth?.currentUser && !localUser && db && !(window as any).__firebase_suspended) {
      try {
        const userDocRef = doc(db, 'users', user.uid);
        // Preserve original licenseExpiresAt (especially for 5-day trials) so Firestore rules keep it immutable.
        await setDoc(userDocRef, {
          uid: user.uid,
          email: user.email || '',
          licenseKey: '',
          licenseStatus: 'inactive',
        }, { merge: true });
      } catch (e) {}
    }

    return { cancelled: true };
  };
  const [upscaleTargetUrl, setUpscaleTargetUrl] = useState<string | null>(null);
  const [printModalImage, setPrintModalImage] = useState<string | null>(null);
  const [showColorStudioModal, setShowColorStudioModal] = useState(false);

  const [showSplash, setShowSplash] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setShowSplash(false);
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem('fashion_ai_theme') as ThemeMode;
      if (savedTheme) {
        setTheme(savedTheme);
      }
    } catch (e) {
      console.warn("localStorage is not available");
    }
  }, []);

  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');

    if (theme === 'system') {
      const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      root.classList.add(systemTheme);
    } else {
      root.classList.add(theme);
    }
    
    try {
      localStorage.setItem('fashion_ai_theme', theme);
    } catch (e) {}
  }, [theme]);

  const [state, setState] = useState<AppState>({
    apiProvider: 'google',
    mode: 'saree',
    creationType: 'Photo',
    modelCount: 1,
    cataloguePages: 12,
    posterPages: 1,
    posterMainPageModels: 6,
    catalogueModels: Array.from({ length: 12 }, (_, i) => ({
      id: i + 1,
      outfitImage: null, dressTopImage: null, dressBottomImage: null, dressDupattaImage: null, sareeImage: null, blouseImage: null, garmentType: 'Auto'
    })),
    posterModels: Array.from({ length: 7 }, (_, i) => ({
      id: i + 1,
      outfitImage: null, dressTopImage: null, dressBottomImage: null, dressDupattaImage: null, sareeImage: null, blouseImage: null, garmentType: 'Auto'
    })),
    coverCloseup: true,
    coverCloseupImage: null,
    coverSareeImage: null,
    coverBlouseImage: null,
    coverDressTopImage: null,
    coverDressBottomImage: null,
    coverDressDupattaImage: null,
    modelReferenceImage: null,
    useProModel: true,
    imageModel: 'gemini-fast',
    sareeImage: null,
    blouseImage: null,
    outfitImage: null,
    dressTopImage: null,
    dressBottomImage: null,
    dressDupattaImage: null,
    garmentType: 'Auto',
    gender: 'Female',
    pose: 'Standing',
    styleExtra: 'None',
    background: 'Outdoor',
    customBackground: '',
    backgroundImage: null,
    aiBackgroundStyle: '',
    customPrompt: '',
    outputFormat: 'image',
    videoDuration: 5,
    videoResolution: '1080p',
    quality: '4K',
    aspectRatio: '3:4',
    customWidth: 6,
    customHeight: 9,
    customUnit: 'inches',
    customDPI: 300,
    enableOutfitColor: false,
    outfitColor: '#ff0000',
    enableJewellery: false,
    jewelleryImage: null,
    jewelleryDescription: '',
    colorModifications: [],
    brandLogo: null,
    removeLogoBackground: true,
    brandWatermark: false,
    brandName: '',
    designNumber: '',
    fidelityMode: 'Ultra (Strict Design Matching)',
    structureReference: true,
    denoisingStrength: 0.1,
    inPaintingMode: false,
    inPaintingMask: null,
    animateReferenceImage: null,
  });

  const handleAnimate = async () => {
    if (!generatedImage || generatedImage.type !== 'image') return;

    if (!isLicensed) {
      setError("An active app license is required to use this feature. Please activate your license key from the 'License' tab.");
      return;
    }

    if (!getValidUserGeminiKey()) {
      setError("Video/Image generation ke liye pehle apni Google Gemini API key add karein.");
      setShowKeyModal(true);
      return;
    }

    const newState: AppState = {
      ...state,
      outputFormat: 'video',
      imageModel: 'veo-fast',
      animateReferenceImage: generatedImage.url
    };
    
    setState(newState);
    
    setIsGenerating(true);
    setError(null);
    setProgressMsg(null);
    try {
      const result = await generateFashionMedia(newState, setProgressMsg);
      setGeneratedImage(result);
    } catch (err: any) {
      console.error("Animate error:", err);
      setError(err.message || 'Failed to animate image.');
    } finally {
      setIsGenerating(false);
      setProgressMsg(null);
    }
  };

  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      return;
    }
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    try {
      const savedPresets = localStorage.getItem('fashion_ai_presets');
      if (savedPresets) {
        try {
          setPresets(JSON.parse(savedPresets));
        } catch (e) {
          console.error("Failed to parse presets", e);
        }
      }
    } catch (e) {
      console.warn("localStorage not available for presets");
    }
  }, []);

  const handleSavePreset = (name: string) => {
    const { sareeImage, blouseImage, outfitImage, dressTopImage, dressBottomImage, dressDupattaImage, jewelleryImage, ...presetState } = state;
    const newPreset: Preset = {
      id: Date.now().toString(),
      name,
      state: presetState
    };
    const updated = [...presets, newPreset];
    setPresets(updated);
    try {
      localStorage.setItem('fashion_ai_presets', JSON.stringify(updated));
    } catch (e) {}
  };

  const handleLoadPreset = (preset: Preset) => {
    setState(prev => ({
      ...prev,
      ...preset.state
    }));
  };

  const handleDeletePreset = (id: string) => {
    const updated = presets.filter(p => p.id !== id);
    setPresets(updated);
    try {
      localStorage.setItem('fashion_ai_presets', JSON.stringify(updated));
    } catch (e) {}
  };

  const handleOpenKeySelector = async () => {
    // @ts-ignore
    if (window.aistudio && window.aistudio.openSelectKey) {
      try {
        // @ts-ignore
        await window.aistudio.openSelectKey();
        setError(null);
      } catch (e) {
        console.error("Failed to open key selector:", e);
      }
    }
  };

  const handleGenerate = async () => {
    setIsGenerating(true);
    setError(null);
    setProgressMsg(null);
    
    // Clear any previous animation reference when starting a fresh generation
    const currentState = { ...state, animateReferenceImage: null };
    setState(currentState);

    try {
      // 1. Strict License Enforcement
      if (!isLicensed) {
        setError("Bina software license ke aap images create nahi kar sakte. Kripya pehle License activate karein.");
        setCurrentView('license');
        setIsGenerating(false);
        return;
      }

      // 2. Strict Gemini API Key Enforcement
      const activeKey = getValidUserGeminiKey();
      if (!activeKey) {
        setError("Image banane se pehle Google Gemini API key add karna zaroori hai. Kripya apni API key add karein.");
        setShowKeyModal(true);
        setIsGenerating(false);
        return;
      }
           
      const result = await generateFashionMedia(currentState, setProgressMsg);
      setGeneratedImage(result);
    } catch (err: any) {
      console.error("Generation error:", err);
      let errorMessage = 'An error occurred during generation.';
      
      if (err instanceof Error) {
        errorMessage = err.message;
      } else if (typeof err === 'string') {
        errorMessage = err;
      } else if (typeof err === 'object' && err !== null) {
        errorMessage = JSON.stringify(err);
      }
      
      const errorStr = errorMessage.toUpperCase();
      const alreadyDescriptive =
        errorStr.includes('LEAKED') ||
        errorStr.includes('LICENSE') ||
        errorStr.includes('COMPUTER') ||
        errorStr.includes('IP ADDRESS') ||
        errorStr.includes('BILLING') ||
        errorStr.includes('QUOTA') ||
        errorStr.includes('API KEY');
      if (!alreadyDescriptive && (errorStr.includes('403') || errorStr.includes('PERMISSION_DENIED') || errorStr.includes('REQUESTED ENTITY WAS NOT FOUND'))) {
        errorMessage = "API Key Permission Denied: Kripya apni Google Gemini API key aur billing verify karein.";
      }
      
      setError(errorMessage);
    } finally {
      setIsGenerating(false);
      setProgressMsg(null);
    }
  };

  const handleRefineImage = async (instruction: string) => {
    setIsGenerating(true);
    setError(null);
    setProgressMsg(null);

    const updatedState = {
      ...state,
      customPrompt: state.customPrompt 
        ? `${state.customPrompt}\nCorrection: ${instruction}` 
        : `Correction: ${instruction}`
    };
    setState(updatedState);

    try {
      if (!isLicensed) {
        setError("An active app license is required to refine or edit images.");
        setIsGenerating(false);
        return;
      }

      if (!getValidUserGeminiKey()) {
        setError("Image edit/generate karne se pehle apni Google Gemini API key add karein.");
        setShowKeyModal(true);
        setIsGenerating(false);
        return;
      }
           
      const result = await generateFashionMedia(updatedState, setProgressMsg);
      setGeneratedImage(result);
    } catch (err: any) {
      console.error("Refinement error:", err);
      let errorMessage = 'An error occurred during refinement.';
      if (err instanceof Error) {
        errorMessage = err.message;
      }
      setError(errorMessage);
    } finally {
      setIsGenerating(false);
      setProgressMsg(null);
    }
  };

  const isPrepaymentError = error && (
    error.toLowerCase().includes('prepayment') || 
    error.toLowerCase().includes('resource_exhausted') || 
    error.toLowerCase().includes('429') || 
    error.toLowerCase().includes('depleted')
  );

  if (showSplash) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-white transition-colors">
        <div className="flex flex-col items-center gap-6 animate-pulse">
          <img src="/Logo.png" alt="AI Open Image Logo" className="w-40 h-40 object-contain drop-shadow-2xl bg-white rounded-3xl p-4" />
        </div>
      </div>
    );
  }

  if (!authReady) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-gray-50 dark:bg-gray-900 transition-colors">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-8 h-8 text-indigo-600 dark:text-indigo-400 animate-spin transition-colors" />
          <p className="text-gray-500 dark:text-gray-400 font-medium transition-colors">Loading AI Fashion Studio...</p>
        </div>
      </div>
    );
  }

  if (!activeUser && auth) {
    return (
      <LoginView
        hasUsedTrial={trialUsed}
        knownTrialExpiresAt={knownTrialExpiresAt}
        externalNotice={licenseLockError}
        onLocalLogin={(email) => setLocalUser({ uid: 'local_demo_user', email, displayName: 'Fashion Creator (Sandbox)' })}
        onTrialLogin={(info, trialEmail, trialUid) => {
          markFreeTrialUsedLocally();
          setTrialUsed(true);
          if (info.expiresAt && info.expiresAt !== 'never') {
            setKnownTrialExpiresAt(info.expiresAt);
            try {
              localStorage.setItem('fashion_ai_trial_expires_at', info.expiresAt);
            } catch {}
          }
          setLicense(info);
          setLicenseLockError(null);
          try {
            localStorage.setItem('fashion_ai_license', JSON.stringify(info));
          } catch {}
          setLocalUser({
            uid: trialUid,
            email: trialEmail,
            displayName: '5-Day Trial Creator',
          });
          setCurrentView(hasValidGeminiKey ? 'home' : 'settings');
        }}
      />
    );
  }

  return (
    <div className="flex h-[100dvh] fixed inset-0 w-full bg-gray-50 dark:bg-gray-900 overflow-hidden font-sans transition-colors">
      <NavigationRail currentView={currentView} setCurrentView={setCurrentView} isLicensed={isLicensed} />
      
      {currentView === 'home' && <HomeView setCurrentView={setCurrentView} setState={setState} isLicensed={isLicensed} />}
      
      {currentView === 'settings' && (
        <SettingsView 
          theme={theme} 
          setTheme={setTheme} 
          apiKey={geminiApiKey}
          onKeyUpdated={(k) => {
            setGeminiApiKey(k);
            if (k) {
              localStorage.setItem('fashion_ai_gemini_key', k);
              localStorage.setItem('USER_GEMINI_API_KEY', k);
            } else {
              localStorage.removeItem('fashion_ai_gemini_key');
              localStorage.removeItem('USER_GEMINI_API_KEY');
            }
          }}
        />
      )}
      
      {currentView === 'profile' && (
        <ProfileView 
          state={state} 
          setState={setState} 
          activeUser={activeUser} 
          license={license}
          onNavigateToLicense={() => setCurrentView('license')}
          onCancelSubscription={handleCancelSubscription}
        />
      )}

      {currentView === 'license' && (
        <LicenseView 
          currentLicense={license}
          onLicenseActivated={handleLicenseActivated}
          onCancelSubscription={handleCancelSubscription}
          hasUsedTrial={trialUsed}
          knownTrialExpiresAt={knownTrialExpiresAt}
          userEmail={activeUser?.email || ''}
          userName={activeUser?.displayName || ''}
          userId={activeUser?.uid || ''}
          externalError={licenseLockError}
        />
      )}

      {currentView === 'video' && (
        <VideoUnderstandingView
          isLicensed={isLicensed}
          onNavigateToLicense={() => setCurrentView('license')}
          geminiApiKey={geminiApiKey}
          onOpenKeyModal={() => setShowKeyModal(true)}
        />
      )}

      {currentView === 'studio' && (
        <StudioCreatorView 
          isLicensed={isLicensed}
          onNavigateToLicense={() => setCurrentView('license')}
          geminiApiKey={geminiApiKey}
          onOpenKeyModal={() => setShowKeyModal(true)}
          onOrderPrint={(url) => setPrintModalImage(url)}
        />
      )}

      {currentView === 'upscale' && (
        <UpscaleView 
          initialImage={upscaleTargetUrl} 
          isLicensed={isLicensed}
          geminiApiKey={geminiApiKey}
          onOpenKeyModal={() => setShowKeyModal(true)}
          onPurged={() => setUpscaleTargetUrl(null)}
          onOrderPrint={(url) => setPrintModalImage(url)}
          onRedirectToLicense={() => setCurrentView('license')}
          onBackToCreate={() => { setUpscaleTargetUrl(null); setCurrentView('create'); }}
        />
      )}

      {currentView === 'print-orders' && (
        <PrintOrdersView
          activeUser={activeUser}
          onOpenCreate={() => setCurrentView('create')}
        />
      )}

      {currentView === 'color-studio' && (
        <ColorStudioModal
          standalone={true}
          imageUrl={generatedImage?.type === 'image' ? generatedImage.url : null}
          referenceImageUrl={
            state.sareeImage ||
            state.outfitImage ||
            state.dressTopImage ||
            state.blouseImage ||
            null
          }
        />
      )}

      {currentView === 'privacy' && <PrivacyPolicyView setCurrentView={setCurrentView} />}
      {currentView === 'terms' && <TermsView setCurrentView={setCurrentView} />}
      {currentView === 'refund' && <RefundView setCurrentView={setCurrentView} />}
      {currentView === 'contact' && <ContactView setCurrentView={setCurrentView} />}
      
      {currentView === 'create' && (
        <>
          <Sidebar
            state={state}
            setState={setState}
            onGenerate={handleGenerate}
            isGenerating={isGenerating}
            onUpgradeToPro={() => setCurrentView('license')}
            presets={presets}
            onSavePreset={handleSavePreset}
            onLoadPreset={handleLoadPreset}
            onDeletePreset={handleDeletePreset}
            geminiApiKey={geminiApiKey}
            onOpenKeyModal={() => setShowKeyModal(true)}
            isLicensed={isLicensed}
            onOpenLicenseModal={() => setCurrentView('license')}
          />
          <div className="flex-1 flex flex-col relative min-h-0">
            {error && isPrepaymentError ? (
              <div className="absolute inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                <div className="bg-white dark:bg-gray-800 rounded-3xl border border-red-100 dark:border-red-900/50 p-6 md:p-8 max-w-lg w-full shadow-2xl relative animate-in fade-in zoom-in-95 duration-200 text-left">
                  <button 
                    onClick={() => setError(null)} 
                    className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-2xl transition-colors cursor-pointer"
                  >
                    &times;
                  </button>
                  
                  <div className="flex items-center gap-3.5 mb-5 text-red-500 dark:text-red-400">
                    <div className="p-3 bg-red-50 dark:bg-red-900/30 rounded-2xl">
                      <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                      </svg>
                    </div>
                    <div>
                      <h2 className="text-xl font-extrabold text-gray-900 dark:text-white leading-tight">Prepayment Credits Depleted</h2>
                      <p className="text-xs text-red-500 dark:text-red-400/85 font-medium mt-0.5">RESOURCE_EXHAUSTED (Error 429)</p>
                    </div>
                  </div>

                  <div className="space-y-4 text-gray-700 dark:text-gray-300 text-sm md:text-base leading-relaxed">
                    <div className="p-4 bg-red-50/50 dark:bg-red-950/10 border border-red-100/50 dark:border-red-900/20 rounded-2xl">
                      <p className="font-bold text-red-800 dark:text-red-300 mb-2">🚨 Error Reason:</p>
                      <p className="text-gray-700 dark:text-gray-300 text-sm">
                        Your Google AI Studio project has depleted its prepaid credits or quota, causing the image generation request to pause.
                      </p>
                    </div>

                    <div className="space-y-3">
                      <p className="font-bold text-gray-900 dark:text-white">💡 How to resolve:</p>
                      
                      <ol className="list-decimal list-inside space-y-2.5 text-xs md:text-sm pl-1">
                        <li>
                          <span className="font-semibold text-indigo-600 dark:text-indigo-400">Update Billing:</span>{' '}
                          Visit{' '}
                          <a 
                            href="https://aistudio.google.com/apikey" 
                            target="_blank" 
                            rel="noopener noreferrer" 
                            className="underline hover:text-indigo-700 dark:hover:text-indigo-300 font-medium text-indigo-600 dark:text-indigo-400"
                          >
                            aistudio.google.com/apikey
                          </a>{' '}
                          to verify your project billing or add prepaid credit.
                        </li>
                        <li>
                          <span className="font-semibold text-indigo-600 dark:text-indigo-400">Switch API Key:</span>{' '}
                          Select or configure an active Gemini API key using the button below.
                        </li>
                      </ol>
                    </div>
                  </div>

                  <div className="mt-7 flex flex-col sm:flex-row gap-3">
                    <button
                      onClick={() => {
                        setError(null);
                        setShowKeyModal(true);
                      }}
                      className="flex-1 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-bold py-3 px-4 rounded-xl text-sm transition-all shadow-lg shadow-indigo-600/20 cursor-pointer text-center flex items-center justify-center gap-2"
                    >
                      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
                      Setup Billing & API Key
                    </button>
                    {/* @ts-ignore */}
                    {window.aistudio && (
                      <button
                        onClick={handleOpenKeySelector}
                        className="bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-900 dark:text-white font-bold py-3 px-4 rounded-xl text-sm transition-colors text-center shadow-sm cursor-pointer"
                      >
                        Select Key
                      </button>
                    )}
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-900 dark:text-white font-bold py-3 px-4 rounded-xl text-sm transition-colors text-center shadow-sm"
                    >
                      Open My API Key Billing &rarr;
                    </a>
                  </div>
                </div>
              </div>
            ) : error ? (
              <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 max-w-xl w-[calc(100%-2rem)] bg-red-50 dark:bg-red-900/90 text-red-700 dark:text-red-200 px-4 py-3 rounded-xl shadow-lg border border-red-200 dark:border-red-800/70 flex flex-wrap items-center justify-between gap-2 transition-colors">
                <span className="font-medium text-xs sm:text-sm flex-1 min-w-[200px]">{error}</span>
                <div className="flex items-center gap-2 shrink-0">
                  {/api key|leaked|billing|quota|permission|401|403|429/i.test(error) && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setShowKeyModal(true);
                      }}
                      className="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      API Key Setup
                    </button>
                  )}
                  {/license|computer|ip/i.test(error) && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setCurrentView('license');
                      }}
                      className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      Open License
                    </button>
                  )}
                  <button onClick={() => setError(null)} className="p-1 hover:bg-red-100 dark:hover:bg-red-900/50 rounded-full transition-colors cursor-pointer">
                    &times;
                  </button>
                </div>
              </div>
            ) : null}
            {autoPurgeNotice && (
              <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-emerald-50 dark:bg-emerald-950/90 text-emerald-800 dark:text-emerald-200 px-4 py-3 rounded-xl shadow-lg border border-emerald-200 dark:border-emerald-800 flex items-center gap-3 transition-colors">
                <span className="font-medium text-xs sm:text-sm">{autoPurgeNotice}</span>
                <button onClick={() => setAutoPurgeNotice(null)} className="p-1 hover:bg-emerald-100 dark:hover:bg-emerald-900 rounded-full transition-colors cursor-pointer">
                  &times;
                </button>
              </div>
            )}
            <ImagePreview 
              image={generatedImage} 
              isGenerating={isGenerating} 
              progressMsg={progressMsg} 
              state={state}
              onAnimate={handleAnimate}
              onRefineImage={handleRefineImage}
              onOrderPrint={() => {
                if (generatedImage?.type === 'image') {
                  setPrintModalImage(generatedImage.url);
                }
              }}
              onOpenColorStudio={() => {
                if (generatedImage?.type === 'image') {
                  setShowColorStudioModal(true);
                }
              }}
              onUpscale={() => { 
                if (generatedImage) {
                  setUpscaleTargetUrl(generatedImage.url);
                  setCurrentView('upscale');
                }
              }}
              onDownloaded={() => {
                if (generatedImage?.url?.startsWith('blob:')) {
                  try { URL.revokeObjectURL(generatedImage.url); } catch {}
                }
                setUpscaleTargetUrl(null);
                setGeneratedImage(null);
                setAutoPurgeNotice('Downloaded & Auto-Deleted: Image device me save ho gayi hai aur app memory se automatically delete kar di gayi hai.');
              }}
            />
          </div>
        </>
      )}

      {showKeyModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <GeminiKeyManager
            currentKey={geminiApiKey}
            onKeyUpdated={(key) => {
              setGeminiApiKey(key);
              if (key) {
                localStorage.setItem('fashion_ai_gemini_key', key);
                localStorage.setItem('USER_GEMINI_API_KEY', key);
              } else {
                localStorage.removeItem('fashion_ai_gemini_key');
                localStorage.removeItem('USER_GEMINI_API_KEY');
              }
            }}
            isModal={true}
            onClose={() => setShowKeyModal(false)}
          />
        </div>
      )}

      {/* Mandatory Access Gate: License & Gemini API Key Requirement */}
      {(!isLicensed || !hasValidGeminiKey) && ['create', 'studio', 'video', 'upscale'].includes(currentView) && (
        <AccessGateModal
          isLicensed={isLicensed}
          hasApiKey={hasValidGeminiKey}
          hasUsedTrial={trialUsed}
          knownTrialExpiresAt={knownTrialExpiresAt}
          onLicenseActivated={handleLicenseActivated}
          onKeyUpdated={(k) => {
            setGeminiApiKey(k);
            if (k) {
              localStorage.setItem('fashion_ai_gemini_key', k);
              localStorage.setItem('USER_GEMINI_API_KEY', k);
            } else {
              localStorage.removeItem('fashion_ai_gemini_key');
              localStorage.removeItem('USER_GEMINI_API_KEY');
            }
          }}
          onNavigateToLicenseView={() => setCurrentView('license')}
          userEmail={activeUser?.email || ''}
          userName={activeUser?.displayName || ''}
          userId={activeUser?.uid || ''}
          externalError={licenseLockError}
        />
      )}
      {printModalImage && (
        <PrintOrderModal
          imageUrl={printModalImage}
          userId={activeUser?.uid || 'guest'}
          userEmail={activeUser?.email || ''}
          defaultName={activeUser?.displayName || ''}
          onClose={() => setPrintModalImage(null)}
          onOrderPlaced={(_order: PrintOrder) => {
            setPrintModalImage(null);
            setCurrentView('print-orders');
          }}
        />
      )}
      {showColorStudioModal && generatedImage?.type === 'image' && (
        <ColorStudioModal
          imageUrl={generatedImage.url}
          referenceImageUrl={
            state.sareeImage ||
            state.outfitImage ||
            state.dressTopImage ||
            state.blouseImage ||
            null
          }
          onClose={() => setShowColorStudioModal(false)}
          onApplyImage={(updatedUrl) => {
            setGeneratedImage({ url: updatedUrl, type: 'image' });
            setShowColorStudioModal(false);
          }}
        />
      )}
    </div>
  );
}
