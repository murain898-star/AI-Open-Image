import React, { useState, useEffect } from 'react';
import { 
  ShieldAlert, 
  KeyRound, 
  ArrowRight, 
  CheckCircle2, 
  Lock, 
  ChevronRight,
  CreditCard,
  RefreshCw,
  Crown,
  ExternalLink,
  Sparkles,
  Zap
} from 'lucide-react';
import {
  LicenseInfo,
  LICENSE_PLANS,
  LicensePlan,
  activateLicenseOnServer,
  startFreeTrialOnServer,
  checkTrialEligibilityOnServer,
  hasUsedFreeTrialLocally
} from '../lib/licenseUtils';
import { initiateLicenseRazorpayPayment, RazorpayCheckoutError } from '../lib/razorpayCheckout';
import { GeminiKeyManager } from './GeminiKeyManager';

interface AccessGateModalProps {
  isLicensed: boolean;
  hasApiKey: boolean;
  hasUsedTrial?: boolean;
  knownTrialExpiresAt?: string | null;
  onLicenseActivated: (info: LicenseInfo) => void;
  onKeyUpdated: (key: string | null) => void;
  onNavigateToLicenseView: () => void;
  userEmail?: string;
  userName?: string;
  userId?: string;
  externalError?: string | null;
}

export function AccessGateModal({
  isLicensed,
  hasApiKey,
  hasUsedTrial = false,
  knownTrialExpiresAt = null,
  onLicenseActivated,
  onKeyUpdated,
  onNavigateToLicenseView,
  userEmail = '',
  userName = '',
  userId = '',
  externalError = null
}: AccessGateModalProps) {
  const [licenseInput, setLicenseInput] = useState('');
  const [licenseError, setLicenseError] = useState<string | null>(externalError);
  const [isVerifyingLicense, setIsVerifyingLicense] = useState(false);
  const [isStartingTrial, setIsStartingTrial] = useState(false);
  const [trialExhausted, setTrialExhausted] = useState<boolean>(() => hasUsedTrial || hasUsedFreeTrialLocally());
  const [processingPlanId, setProcessingPlanId] = useState<string | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<string | null>(null);
  const [activeStepTab, setActiveStepTab] = useState<'license' | 'api'>(!isLicensed ? 'license' : 'api');

  useEffect(() => {
    if (hasUsedTrial) setTrialExhausted(true);
  }, [hasUsedTrial]);

  useEffect(() => {
    if (isLicensed) return;
    let mounted = true;
    checkTrialEligibilityOnServer({ userEmail, userId }).then((res) => {
      if (mounted && res.trialUsed) {
        setTrialExhausted(true);
      }
    });
    return () => {
      mounted = false;
    };
  }, [isLicensed, userEmail, userId]);

  useEffect(() => {
    if (externalError) {
      setLicenseError(externalError);
    }
  }, [externalError]);

  useEffect(() => {
    if (!isLicensed) {
      setActiveStepTab('license');
    }
  }, [isLicensed]);

  const handleStartFreeTrial = async () => {
    if (isStartingTrial || trialExhausted) return;
    setIsStartingTrial(true);
    setLicenseError(null);

    const res = await startFreeTrialOnServer({
      userEmail,
      userId,
      knownTrialExpiresAt: knownTrialExpiresAt || undefined,
    });

    if (!res.valid || !res.info) {
      if (res.trialUsed) setTrialExhausted(true);
      setLicenseError(res.error || '5-Day Free Trial activate nahi ho paya.');
      setIsStartingTrial(false);
      return;
    }

    setTrialExhausted(true);
    onLicenseActivated(res.info);
    setIsStartingTrial(false);
    if (!hasApiKey) {
      setActiveStepTab('api');
    }
  };

  // Step 1: Server-side License & Single-Computer IP Validation
  const handleApplyLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!licenseInput.trim()) {
      setLicenseError('Please enter an authorized software license key.');
      return;
    }

    setIsVerifyingLicense(true);
    setLicenseError(null);

    const res = await activateLicenseOnServer({
      licenseKey: licenseInput,
      userEmail,
      userId,
      knownExpiresAt: knownTrialExpiresAt || undefined,
    });

    if (!res.valid || !res.info) {
      if (res.trialUsed) setTrialExhausted(true);
      setLicenseError(res.error || 'Invalid or computer-locked license key.');
      setIsVerifyingLicense(false);
      return;
    }

    onLicenseActivated(res.info);
    setIsVerifyingLicense(false);
    if (!hasApiKey) {
      setActiveStepTab('api');
    }
  };

  const handleQuickRazorpayPurchase = async (plan: LicensePlan) => {
    if (processingPlanId) return;
    setProcessingPlanId(plan.id);
    setPaymentStatus('Connecting to Razorpay...');
    setLicenseError(null);

    try {
      const result = await initiateLicenseRazorpayPayment({
        planId: plan.licenseType,
        userEmail,
        userName,
        userId,
        onStatusChange: setPaymentStatus,
      });

      onLicenseActivated(result.license);
      if (!hasApiKey) {
        setActiveStepTab('api');
      }
    } catch (err: any) {
      if (err instanceof RazorpayCheckoutError && err.isCancelled) {
        setLicenseError('Payment cancelled. Choose a plan to retry anytime.');
      } else {
        setLicenseError(err?.message || 'Unable to process Razorpay payment.');
      }
    } finally {
      setProcessingPlanId(null);
      setPaymentStatus(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-gray-950/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-3xl max-w-2xl w-full shadow-2xl overflow-hidden my-8 animate-in fade-in zoom-in-95 duration-200">
        
        {/* Modal Header */}
        <div className="bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-700 p-6 md:p-8 text-white relative overflow-hidden">
          <div className="relative z-10">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-white/20 backdrop-blur-xs rounded-full text-xs font-bold mb-3">
              <Lock className="w-3.5 h-3.5 text-amber-300" />
              <span>Studio Authorization Required</span>
            </div>
            <h2 className="text-2xl md:text-3xl font-black tracking-tight">
              Activate License &amp; Gemini Key
            </h2>
            <p className="text-indigo-100 text-xs md:text-sm mt-1 max-w-lg">
              To use AI Open Image, purchase or activate a Studio License via Razorpay and configure your Gemini API Key.
            </p>
          </div>
          <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 rounded-full blur-2xl -translate-y-1/2 translate-x-1/3"></div>
        </div>

        {/* 2-Step Progress Indicator */}
        <div className="grid grid-cols-2 border-b border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/50">
          <button
            type="button"
            onClick={() => setActiveStepTab('license')}
            className={`p-4 flex items-center gap-3 transition-colors text-left ${
              activeStepTab === 'license'
                ? 'border-b-2 border-indigo-600 bg-white dark:bg-gray-900 font-bold'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700'
            }`}
          >
            <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
              isLicensed
                ? 'bg-emerald-500 text-white'
                : activeStepTab === 'license'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-gray-200 dark:bg-gray-800 text-gray-700 dark:text-gray-300'
            }`}>
              {isLicensed ? <CheckCircle2 className="w-4 h-4" /> : '1'}
            </div>
            <div>
              <p className="text-xs font-bold text-gray-900 dark:text-white">Step 1: License Key</p>
              <p className="text-[10px] text-gray-500">
                {isLicensed ? '✓ Activated' : 'Required to unlock app'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              if (isLicensed) {
                setActiveStepTab('api');
              }
            }}
            disabled={!isLicensed}
            className={`p-4 flex items-center gap-3 transition-colors text-left ${
              !isLicensed ? 'opacity-50 cursor-not-allowed' : ''
            } ${
              activeStepTab === 'api'
                ? 'border-b-2 border-indigo-600 bg-white dark:bg-gray-900 font-bold'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700'
            }`}
          >
            <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
              hasApiKey
                ? 'bg-emerald-500 text-white'
                : activeStepTab === 'api'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-gray-200 dark:bg-gray-800 text-gray-700 dark:text-gray-300'
            }`}>
              {hasApiKey ? <CheckCircle2 className="w-4 h-4" /> : '2'}
            </div>
            <div>
              <p className="text-xs font-bold text-gray-900 dark:text-white">Step 2: Gemini API Key</p>
              <p className="text-[10px] text-gray-500">
                {hasApiKey ? '✓ Configured' : !isLicensed ? 'Unlock Step 1 first' : 'Required for AI models'}
              </p>
            </div>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 md:p-8 max-h-[70vh] overflow-y-auto">
          {activeStepTab === 'license' && (
            <div className="space-y-6">
              {isLicensed ? (
                <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-3">
                  <div className="flex items-center gap-3 text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="w-6 h-6 shrink-0" />
                    <div>
                      <h4 className="font-bold text-sm">Studio License is Active</h4>
                      <p className="text-xs text-emerald-700 dark:text-emerald-400">
                        Your software license has been successfully authorized.
                      </p>
                    </div>
                  </div>
                  {!hasApiKey && (
                    <button
                      type="button"
                      onClick={() => setActiveStepTab('api')}
                      className="w-full mt-2 py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <span>Proceed to Step 2: Configure Gemini API Key</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-6">
                  {/* 5-Day Free Trial CTA */}
                  <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-700 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-100">
                        <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                        <span>5-Day Free Trial · ₹0</span>
                      </div>
                      <p className="text-xs font-bold">
                        5 din free try karein (ek server, computer ya email ID se sirf 1 baar) — uske baad app auto-lock ho jayega.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isStartingTrial || trialExhausted}
                      onClick={handleStartFreeTrial}
                      className="px-4 py-2.5 rounded-xl bg-white text-emerald-800 hover:bg-emerald-50 disabled:bg-white/35 disabled:text-white/90 disabled:cursor-not-allowed font-extrabold text-xs shrink-0 cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      {isStartingTrial ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          <span>Starting...</span>
                        </>
                      ) : trialExhausted ? (
                        <>
                          <Lock className="w-3.5 h-3.5" />
                          <span>Trial Used</span>
                        </>
                      ) : (
                        <>
                          <Zap className="w-3.5 h-3.5" />
                          <span>Start 5-Day Free Trial</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Buy License via Razorpay */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CreditCard className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <span className="text-xs font-bold uppercase tracking-wider text-gray-800 dark:text-gray-200">
                          Buy License via Razorpay (Instant Activation)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={onNavigateToLicenseView}
                        className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        Compare Plans
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {LICENSE_PLANS.map((plan) => {
                        const isLoading = processingPlanId === plan.id;
                        return (
                          <button
                            key={plan.id}
                            type="button"
                            disabled={Boolean(processingPlanId)}
                            onClick={() => handleQuickRazorpayPurchase(plan)}
                            className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex flex-col justify-between gap-2 ${
                              plan.popular
                                ? 'bg-indigo-600 text-white border-indigo-500 shadow-md shadow-indigo-600/20 hover:bg-indigo-700'
                                : 'bg-gray-50 dark:bg-gray-800/80 border-gray-200 dark:border-gray-700 hover:border-indigo-400 dark:hover:border-indigo-500 text-gray-900 dark:text-white'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-xs font-bold">{plan.name}</span>
                              {plan.licenseType === 'lifetime' && (
                                <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                              )}
                            </div>
                            <div className="flex items-baseline gap-1">
                              <span className="text-lg font-black">{plan.price}</span>
                              <span className={`text-[10px] ${plan.popular ? 'text-indigo-100' : 'text-gray-500 dark:text-gray-400'}`}>
                                {plan.period}
                              </span>
                            </div>
                            <div className={`text-[11px] font-bold flex items-center gap-1.5 pt-1 ${
                              plan.popular ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'
                            }`}>
                              {isLoading ? (
                                <>
                                  <RefreshCw className="w-3 h-3 animate-spin" />
                                  <span>{paymentStatus || 'Opening...'}</span>
                                </>
                              ) : (
                                <>
                                  <CreditCard className="w-3 h-3" />
                                  <span>Pay with Razorpay</span>
                                </>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {licenseError && (
                    <p className="text-xs text-red-600 dark:text-red-400 font-semibold flex items-center gap-1.5 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl px-3 py-2.5">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <span>{licenseError}</span>
                    </p>
                  )}

                  <div className="relative flex items-center py-1">
                    <div className="flex-grow border-t border-gray-200 dark:border-gray-800" />
                    <span className="shrink mx-3 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                      Or Enter Existing License Key
                    </span>
                    <div className="flex-grow border-t border-gray-200 dark:border-gray-800" />
                  </div>

                  <form onSubmit={handleApplyLicense} className="space-y-3">
                    <div className="relative">
                      <input
                        type="text"
                        value={licenseInput}
                        onChange={(e) => {
                          setLicenseInput(e.target.value.toUpperCase());
                          setLicenseError(null);
                        }}
                        placeholder="e.g. OI-PRO-XXXX-XXXX"
                        className="w-full pl-10 pr-4 py-3 bg-gray-50 dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-2xl text-sm font-mono tracking-wider text-gray-900 dark:text-white uppercase focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                      />
                      <KeyRound className="w-5 h-5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    </div>

                    <button
                      type="submit"
                      disabled={isVerifyingLicense || !licenseInput.trim()}
                      className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 disabled:opacity-50 text-white font-bold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {isVerifyingLicense ? (
                        <span>Validating License...</span>
                      ) : (
                        <>
                          <span>Validate &amp; Unlock Studio</span>
                          <ChevronRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}

          {activeStepTab === 'api' && (
            <div className="space-y-4">
              {!isLicensed ? (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs">
                  <p className="font-bold mb-1">License required first:</p>
                  <p>Please activate your studio license in Step 1 before configuring the Gemini API key.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-gray-600 dark:text-gray-400">
                    License active ho chuka hai! Ab image generation ke liye apni Google Gemini API key configure karein ya neeche enter karein:
                  </p>
                  
                  <div className="max-h-[380px] overflow-y-auto pr-1">
                    <GeminiKeyManager
                      currentKey={hasApiKey ? localStorage.getItem('fashion_ai_gemini_key') : null}
                      onKeyUpdated={(k) => {
                        onKeyUpdated(k);
                      }}
                      isModal={false}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
