import React, { useState, useEffect } from 'react';
import { 
  KeyRound,
  ShieldCheck, 
  CheckCircle2, 
  AlertCircle, 
  Lock, 
  Check, 
  Crown,
  RefreshCw,
  Zap,
  Info,
  CreditCard,
  Shield,
  Clock,
  Sparkles,
  XCircle
} from 'lucide-react';
import {
  LicenseInfo,
  LICENSE_PLANS,
  LicensePlan,
  activateLicenseOnServer,
  fetchClientDeviceIpInfo,
  startFreeTrialOnServer,
  checkTrialEligibilityOnServer,
  getLicenseRemainingLabel,
  hasUsedFreeTrialLocally
} from '../lib/licenseUtils';
import {
  initiateLicenseRazorpayPayment,
  fetchLicensePaymentStatus,
  RazorpayCheckoutError,
  LicensePaymentStatus
} from '../lib/razorpayCheckout';
import { auth, db } from '../lib/firebase';
import { doc, setDoc } from 'firebase/firestore';

interface LicenseViewProps {
  currentLicense: LicenseInfo | null;
  onLicenseActivated: (info: LicenseInfo) => void;
  onCancelSubscription?: () => Promise<{ cancelled: boolean; error?: string }> | void;
  hasUsedTrial?: boolean;
  knownTrialExpiresAt?: string | null;
  userEmail?: string;
  userName?: string;
  userId?: string;
  externalError?: string | null;
}

export function LicenseView({
  currentLicense,
  onLicenseActivated,
  onCancelSubscription,
  hasUsedTrial = false,
  knownTrialExpiresAt = null,
  userEmail = '',
  userName = '',
  userId = '',
  externalError = null
}: LicenseViewProps) {
  const [licenseInput, setLicenseInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(externalError);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isStartingTrial, setIsStartingTrial] = useState(false);
  const [trialExhausted, setTrialExhausted] = useState<boolean>(() => hasUsedTrial || hasUsedFreeTrialLocally());
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [processingPlanId, setProcessingPlanId] = useState<string | null>(null);
  const [paymentStatusText, setPaymentStatusText] = useState<string | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<LicensePaymentStatus | null>(null);
  const [deviceInfo, setDeviceInfo] = useState<{ maskedIp: string; deviceLabel: string } | null>(null);
  const [paymentReceipt, setPaymentReceipt] = useState<{
    key: string;
    paymentId: string;
    planName: string;
  } | null>(null);

  useEffect(() => {
    if (hasUsedTrial) setTrialExhausted(true);
  }, [hasUsedTrial]);

  useEffect(() => {
    if (externalError) setErrorMsg(externalError);
  }, [externalError]);

  useEffect(() => {
    let mounted = true;
    fetchLicensePaymentStatus().then((res) => {
      if (mounted) setPaymentStatus(res);
    });
    fetchClientDeviceIpInfo().then((info) => {
      if (mounted && info) {
        setDeviceInfo({ maskedIp: info.maskedIp, deviceLabel: info.deviceLabel });
        if (info.trialUsed) setTrialExhausted(true);
      }
    });
    if (!currentLicense) {
      checkTrialEligibilityOnServer({ userEmail, userId }).then((res) => {
        if (mounted && res.trialUsed) {
          setTrialExhausted(true);
        }
      });
    }
    return () => {
      mounted = false;
    };
  }, [userEmail, userId, currentLicense]);

  const syncLicenseToStorageAndCloud = async (info: LicenseInfo) => {
    try {
      localStorage.setItem('fashion_ai_license', JSON.stringify(info));
    } catch {}

    if (auth?.currentUser && db && !(window as any).__firebase_suspended) {
      try {
        await setDoc(doc(db, 'users', auth.currentUser.uid), {
          uid: auth.currentUser.uid,
          email: auth.currentUser.email || '',
          licenseKey: info.key,
          licenseStatus: 'active',
          licenseExpiresAt: info.expiresAt,
          licenseType: info.type
        }, { merge: true });
      } catch (dbErr) {
        console.warn('Firestore license sync notice:', dbErr);
      }
    }
  };

  const handleStartTrial = async () => {
    if (isStartingTrial || trialExhausted) return;
    setIsStartingTrial(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setPaymentReceipt(null);

    const result = await startFreeTrialOnServer({
      userEmail,
      userId,
      knownTrialExpiresAt: knownTrialExpiresAt || undefined,
    });

    if (!result.valid || !result.info) {
      if (result.trialUsed) setTrialExhausted(true);
      setErrorMsg(result.error || '5-Day Free Trial activate nahi ho paya.');
      setIsStartingTrial(false);
      return;
    }

    setTrialExhausted(true);
    await syncLicenseToStorageAndCloud(result.info);
    onLicenseActivated(result.info);
    const expiryDate = new Date(result.info.expiresAt).toLocaleDateString();
    setSuccessMsg(
      `5-Day Free Trial activated! Trial ${expiryDate} ko automatically expire hokar app lock ho jayega.`
    );
    setIsStartingTrial(false);
  };

  const handleConfirmCancel = async () => {
    if (!onCancelSubscription || isCancelling) return;
    setIsCancelling(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await onCancelSubscription();
      if (res && res.cancelled === false) {
        setErrorMsg(res.error || 'Subscription cancel nahi ho paya.');
      } else {
        setConfirmCancelOpen(false);
        setPaymentReceipt(null);
        setSuccessMsg('Aapka subscription cancel kar diya gaya hai aur app lock ho gaya hai.');
      }
    } finally {
      setIsCancelling(false);
    }
  };

  const handleActivate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const key = licenseInput.trim().toUpperCase();
    if (!key) {
      setErrorMsg('Please enter your License Key.');
      return;
    }

    setIsValidating(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setPaymentReceipt(null);

    const result = await activateLicenseOnServer({
      licenseKey: key,
      userEmail,
      userId,
      knownExpiresAt: knownTrialExpiresAt || undefined,
    });

    if (!result.valid || !result.info) {
      if (result.trialUsed) setTrialExhausted(true);
      setErrorMsg(result.error || 'Invalid or device-locked License Key.');
      setIsValidating(false);
      return;
    }

    await syncLicenseToStorageAndCloud(result.info);
    onLicenseActivated(result.info);
    setSuccessMsg(
      `Congratulations! ${result.info.title} is now locked & activated on this computer${
        result.info.boundIpMasked ? ` (IP: ${result.info.boundIpMasked})` : ''
      }.`
    );
    setLicenseInput('');
    setIsValidating(false);
  };

  const handleBuyWithRazorpay = async (plan: LicensePlan) => {
    if (processingPlanId) return;
    setProcessingPlanId(plan.id);
    setPaymentStatusText('Preparing Razorpay order...');
    setErrorMsg(null);
    setSuccessMsg(null);
    setPaymentReceipt(null);

    try {
      const result = await initiateLicenseRazorpayPayment({
        planId: plan.licenseType,
        userEmail,
        userName,
        userId,
        onStatusChange: (status) => setPaymentStatusText(status),
      });

      await syncLicenseToStorageAndCloud(result.license);
      onLicenseActivated(result.license);
      setPaymentReceipt({
        key: result.license.key,
        paymentId: result.paymentId,
        planName: plan.name,
      });
      setSuccessMsg(
        `Payment Successful! ${plan.name} is now active. License Key: ${result.license.key}`
      );
    } catch (err: any) {
      if (err instanceof RazorpayCheckoutError && err.isCancelled) {
        setErrorMsg('Razorpay payment window closed. You can click Get License anytime to try again.');
      } else {
        setErrorMsg(err?.message || 'Unable to complete Razorpay payment. Please try again.');
      }
    } finally {
      setProcessingPlanId(null);
      setPaymentStatusText(null);
    }
  };

  return (
    <div className="flex-1 bg-gray-50 dark:bg-gray-900 overflow-y-auto p-6 md:p-10 transition-colors">
      <div className="max-w-5xl mx-auto space-y-10">
        
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-600/20">
                <KeyRound className="w-5 h-5" />
              </div>
              <h1 className="text-2xl md:text-3xl font-extrabold text-gray-900 dark:text-white">
                Studio App License & Plans
              </h1>
            </div>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
              Pay instantly via Razorpay (UPI, Cards, NetBanking) or activate an existing license key below.
            </p>
          </div>

          {currentLicense && (
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 text-xs font-bold self-start md:self-auto">
              <ShieldCheck className="w-4 h-4" />
              <span>License Active</span>
            </div>
          )}
        </div>

        {/* Current Active License Card */}
        {currentLicense ? (
          <div className="p-6 md:p-8 rounded-3xl bg-gradient-to-br from-indigo-900 via-indigo-800 to-purple-900 text-white shadow-xl relative overflow-hidden">
            <div className="absolute right-0 top-0 translate-x-8 -translate-y-8 w-64 h-64 bg-white/5 rounded-full blur-2xl pointer-events-none" />
            
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 relative z-10">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <Crown className="w-5 h-5 text-amber-400" />
                  <span className="text-xs font-bold tracking-widest uppercase text-indigo-200">
                    {currentLicense.type === 'trial' ? '5-DAY FREE TRIAL' : `${currentLicense.type.toUpperCase()} LICENSE`}
                  </span>
                </div>
                <h3 className="text-xl md:text-2xl font-bold">{currentLicense.title}</h3>
                <p className="text-xs text-indigo-200/90 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>
                    Validity: {getLicenseRemainingLabel(currentLicense)}
                    {currentLicense.type === 'trial' ? ' · Auto-locks when trial ends' : ''}
                  </span>
                </p>
              </div>

              {onCancelSubscription && !confirmCancelOpen && (
                <button
                  type="button"
                  onClick={() => setConfirmCancelOpen(true)}
                  className="text-xs bg-red-500/20 hover:bg-red-500/35 text-red-100 font-semibold py-2 px-3.5 rounded-xl transition-colors cursor-pointer border border-red-300/30 flex items-center gap-1.5 self-start shrink-0"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>{currentLicense.type === 'trial' ? 'Cancel Free Trial' : 'Cancel Subscription'}</span>
                </button>
              )}
            </div>

            {confirmCancelOpen && onCancelSubscription && (
              <div className="mt-4 p-4 rounded-2xl bg-red-950/60 border border-red-400/40 relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-red-100 space-y-0.5">
                  <p className="font-bold">Subscription Cancel Karein?</p>
                  <p className="text-red-200/90">
                    Cancel karne ke baad aapka license band ho jayega aur app turant lock ho jayega.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isCancelling}
                    onClick={() => setConfirmCancelOpen(false)}
                    className="text-xs px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold cursor-pointer"
                  >
                    Keep Active
                  </button>
                  <button
                    type="button"
                    disabled={isCancelling}
                    onClick={handleConfirmCancel}
                    className="text-xs px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {isCancelling ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Cancelling...</span>
                      </>
                    ) : (
                      <span>Confirm Cancel</span>
                    )}
                  </button>
                </div>
              </div>
            )}

            <div className="mt-6 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <span className="text-[11px] text-indigo-300 block mb-0.5">Active License Key:</span>
                <span className="font-mono text-xs md:text-sm font-semibold tracking-wider bg-black/30 px-3 py-1.5 rounded-lg inline-block select-all">
                  {currentLicense.key}
                </span>
                {(currentLicense.boundIpMasked || deviceInfo) && (
                  <p className="text-[11px] text-indigo-200/90 mt-1.5 flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    <span>
                      Locked to Computer: {currentLicense.boundDeviceLabel || deviceInfo?.deviceLabel || 'This PC'} · IP:{' '}
                      <strong className="font-mono">{currentLicense.boundIpMasked || deviceInfo?.maskedIp}</strong>
                    </span>
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-xs font-semibold text-emerald-300">
                  Single-Computer License Active
                </span>
              </div>
            </div>

            {/* Features badges */}
            <div className="mt-5 flex flex-wrap gap-2">
              {currentLicense.features.map((feat, idx) => (
                <span key={idx} className="text-[11px] bg-white/10 backdrop-blur-xs px-2.5 py-1 rounded-lg text-indigo-100 flex items-center gap-1">
                  <Check className="w-3 h-3 text-emerald-400" /> {feat}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-6 md:p-7 rounded-3xl bg-amber-50 dark:bg-amber-950/20 border-2 border-dashed border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200">
              <div className="flex items-start gap-3.5">
                <Lock className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-bold text-base">Studio App Access is Currently Locked</h3>
                  <p className="text-xs mt-1 text-amber-800 dark:text-amber-300 leading-relaxed">
                    Image, poster, catalogue, and video generation require an active app license. Start a 5-Day Free Trial below or purchase any plan using Razorpay for instant activation.
                  </p>
                </div>
              </div>
            </div>

            {/* 5-Day Free Trial Offer Banner */}
            <div className="p-6 rounded-3xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-700 text-white shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider bg-white/15 px-2.5 py-0.5 rounded-full">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  <span>5-Day Free Trial · ₹0</span>
                </div>
                <h3 className="text-lg md:text-xl font-extrabold">
                  Try Full AI Studio Free for 5 Days
                </h3>
                <p className="text-xs text-emerald-50/90 max-w-xl">
                  5 din tak sabhi Studio tools free me use karein. Ek server, computer ya email ID se sirf 1 baar hi free trial milta hai — 5 din pure hone ke baad app automatically lock ho jayega.
                </p>
              </div>
              <button
                type="button"
                disabled={isStartingTrial || trialExhausted}
                onClick={handleStartTrial}
                className="px-5 py-3 rounded-2xl bg-white text-emerald-800 hover:bg-emerald-50 disabled:bg-white/40 disabled:text-white/90 disabled:cursor-not-allowed font-extrabold text-xs sm:text-sm shadow-md transition-all flex items-center justify-center gap-2 shrink-0 cursor-pointer"
              >
                {isStartingTrial ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Starting Trial...</span>
                  </>
                ) : trialExhausted ? (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>Free Trial Already Used</span>
                  </>
                ) : (
                  <>
                    <Zap className="w-4 h-4" />
                    <span>Start 5-Day Free Trial</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Single-Computer & IP Lock Info */}
        <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-indigo-950 dark:text-indigo-200">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>
              <strong>Single-Computer IP Protection:</strong> Aapka license sirf isi computer aur iske IP address par kaam karega. Dusre computer par ye license nahi chalega.
            </span>
          </div>
          {deviceInfo && (
            <span className="font-mono text-[11px] bg-white/80 dark:bg-gray-900/70 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 shrink-0">
              {deviceInfo.deviceLabel} · IP {deviceInfo.maskedIp}
            </span>
          )}
        </div>

        {/* Payment Receipt / Feedback Banner */}
        {paymentReceipt && (
          <div className="p-5 rounded-3xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 space-y-2 shadow-sm">
            <div className="flex items-center gap-2 font-bold text-sm">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Razorpay Payment Verified &amp; {paymentReceipt.planName} Activated!</span>
            </div>
            <div className="text-xs flex flex-wrap gap-4 pl-7">
              <span>
                Issued Key: <strong className="font-mono select-all">{paymentReceipt.key}</strong>
              </span>
              {paymentReceipt.paymentId && (
                <span>
                  Payment ID: <strong className="font-mono select-all">{paymentReceipt.paymentId}</strong>
                </span>
              )}
            </div>
          </div>
        )}

        {/* App License Plans Section (Razorpay Instant Checkout) */}
        <div className="space-y-6">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
              <CreditCard className="w-3.5 h-3.5" />
              Razorpay Instant License Checkout
            </span>
            <h2 className="text-2xl md:text-3xl font-extrabold text-gray-900 dark:text-white">
              Choose Your Studio License
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Click any plan below to pay securely with Razorpay (UPI, Debit/Credit Card, NetBanking). Your license unlocks automatically upon payment verification.
            </p>
          </div>

          {paymentStatus && !paymentStatus.razorpayConfigured && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              {paymentStatus.reason === 'api_route_unavailable' ? (
                <div>
                  <span className="font-bold">Payment API Route Unavailable{paymentStatus.httpStatus ? ` (HTTP ${paymentStatus.httpStatus})` : ''}:</span>{' '}
                  Deployed server par{' '}
                  <code className="font-mono bg-amber-100 dark:bg-amber-900/50 px-1 py-0.5 rounded">/api/license?action=plans</code>{' '}
                  JSON return nahi kar raha. Agar aap Vercel par deploy kar rahe hain to ensure karein ki <code className="font-mono">api/</code> folder push hua hai aur latest build redeploy karein.
                </div>
              ) : (
                <div>
                  <span className="font-bold">Razorpay Keys Required on Server:</span> Hosting Environment Variables (Vercel Settings &rarr; Environment Variables) me{' '}
                  <code className="font-mono bg-amber-100 dark:bg-amber-900/50 px-1 py-0.5 rounded">
                    {paymentStatus.missingKeys.length > 0 ? paymentStatus.missingKeys.join(', ') : 'RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET'}
                  </code>{' '}
                  add karke <strong>Redeploy</strong> karein taaki Razorpay orders create ho sakein.
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && !paymentReceipt && (
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {LICENSE_PLANS.map((plan: LicensePlan) => {
              const isCurrent = currentLicense?.type === plan.licenseType;
              const isThisProcessing = processingPlanId === plan.id;
              return (
                <div 
                  key={plan.id}
                  className={`rounded-3xl p-6 md:p-7 flex flex-col justify-between transition-all relative ${
                    plan.popular 
                      ? 'bg-gradient-to-b from-indigo-900 via-indigo-950 to-gray-900 text-white shadow-xl ring-2 ring-indigo-500' 
                      : 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white border border-gray-200 dark:border-gray-700 shadow-sm'
                  }`}
                >
                  {plan.popular && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-gradient-to-r from-amber-400 to-amber-500 text-gray-950 text-[11px] font-black px-3.5 py-1 rounded-full uppercase tracking-wider shadow-md">
                      Most Popular Plan
                    </div>
                  )}

                  <div className="space-y-5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <h3 className="text-lg font-bold">{plan.name}</h3>
                        {plan.licenseType === 'lifetime' && (
                          <Crown className="w-5 h-5 text-amber-400" />
                        )}
                      </div>
                      <p className={`text-xs ${plan.popular ? 'text-indigo-200' : 'text-gray-500 dark:text-gray-400'}`}>
                        {plan.tagline}
                      </p>
                    </div>

                    <div className="flex items-baseline gap-1.5 pt-2 border-t border-gray-100 dark:border-gray-700/60">
                      <span className="text-3xl md:text-4xl font-black tracking-tight">{plan.price}</span>
                      <span className={`text-xs font-semibold ${plan.popular ? 'text-indigo-200' : 'text-gray-500 dark:text-gray-400'}`}>
                        {plan.period}
                      </span>
                    </div>

                    <div className="space-y-2.5 pt-2">
                      <span className={`text-[11px] font-bold uppercase tracking-wider block ${
                        plan.popular ? 'text-indigo-300' : 'text-gray-400 dark:text-gray-500'
                      }`}>
                        Included Features:
                      </span>
                      <ul className="space-y-2 text-xs">
                        {plan.features.map((feat, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <Check className={`w-4 h-4 shrink-0 mt-0.5 ${
                              plan.popular ? 'text-amber-400' : 'text-emerald-500'
                            }`} />
                            <span className={plan.popular ? 'text-gray-200' : 'text-gray-600 dark:text-gray-300'}>
                              {feat}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="mt-8 pt-4 border-t border-gray-100 dark:border-gray-700/60 space-y-2">
                    {isCurrent ? (
                      <div className="w-full py-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 font-bold text-xs text-center border border-emerald-500/30 flex items-center justify-center gap-1.5">
                        <Check className="w-4 h-4" /> Current Active License
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleBuyWithRazorpay(plan)}
                          disabled={Boolean(processingPlanId)}
                          className={`w-full py-3 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-60 disabled:cursor-not-allowed ${
                            plan.popular
                              ? 'bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-gray-950'
                              : 'bg-indigo-600 hover:bg-indigo-700 text-white dark:bg-indigo-500 dark:hover:bg-indigo-600'
                          }`}
                        >
                          {isThisProcessing ? (
                            <>
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              <span>{paymentStatusText || 'Opening Razorpay...'}</span>
                            </>
                          ) : (
                            <>
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>Get {plan.name} ({plan.price})</span>
                            </>
                          )}
                        </button>
                        <p className={`text-[10px] text-center flex items-center justify-center gap-1 ${
                          plan.popular ? 'text-indigo-200/80' : 'text-gray-400 dark:text-gray-500'
                        }`}>
                          <Shield className="w-3 h-3" />
                          <span>Secured by Razorpay · UPI, Cards, NetBanking</span>
                        </p>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* License Input Activation Form */}
        <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 md:p-8 border border-gray-100 dark:border-gray-700 shadow-sm space-y-6">
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Zap className="w-5 h-5 text-indigo-600" />
              Already Have a License Key? Activate Here
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Paste your existing authorized license key below and click Activate License.
            </p>
          </div>

          <form onSubmit={handleActivate} className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={licenseInput}
              onChange={(e) => setLicenseInput(e.target.value)}
              placeholder="e.g. OPENIMAGE-PRO-2026-LIFE or OI-PRO-XXXX-XXXX"
              className="flex-1 px-4 py-3 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl font-mono text-sm uppercase tracking-wider text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isValidating || !licenseInput.trim()}
              className="px-6 py-3 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 disabled:opacity-50 text-white font-bold text-sm rounded-2xl transition-all shadow-md shadow-indigo-600/20 cursor-pointer flex items-center justify-center gap-2 shrink-0"
            >
              {isValidating ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Validating Key...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>Activate License</span>
                </>
              )}
            </button>
          </form>
        </div>

        {/* License Policy & Direct Administrator Contact */}
        <div className="p-6 md:p-8 rounded-3xl bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/40 space-y-4">
          <div className="flex items-center gap-2 font-bold text-sm text-indigo-950 dark:text-indigo-100">
            <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>App License Architecture &amp; Policy</span>
          </div>
          <ul className="list-disc pl-5 space-y-2 text-xs text-indigo-900/90 dark:text-indigo-300/90 leading-relaxed">
            <li><strong>Instant Razorpay Activation:</strong> License keys are issued and activated immediately after payment verification.</li>
            <li><strong>Zero Per-Image Surcharges:</strong> The app license covers software usage. You are never billed any per-image generation markups through this app.</li>
            <li><strong>Commercial &amp; Studio Rights:</strong> Professional and Enterprise licenses include full rights to print, publish, and commercially distribute all generated imagery.</li>
            <li><strong>Need Custom Invoicing or Team Licenses?</strong> Contact the app administrator directly at <a href="mailto:mura.in898@gmail.com" className="font-bold underline text-indigo-700 dark:text-indigo-300">mura.in898@gmail.com</a>.</li>
          </ul>
        </div>

      </div>
    </div>
  );
}
