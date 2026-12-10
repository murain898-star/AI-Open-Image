import { LicenseInfo } from './licenseUtils';
import {
  getOrCreateDeviceId,
  getDeviceFingerprint,
  getDeviceLabel,
} from './deviceIdentity';

const RAZORPAY_CHECKOUT_SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';
let scriptLoadPromise: Promise<void> | null = null;

export interface LicensePaymentResult {
  license: LicenseInfo;
  paymentId: string;
  orderId: string;
}

export class RazorpayCheckoutError extends Error {
  isCancelled: boolean;
  code?: string;

  constructor(message: string, options?: { isCancelled?: boolean; code?: string }) {
    super(message);
    this.name = 'RazorpayCheckoutError';
    this.isCancelled = Boolean(options?.isCancelled);
    this.code = options?.code;
  }
}

export function loadRazorpayCheckoutScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new RazorpayCheckoutError('Browser environment required for Razorpay checkout.'));
  }

  if (typeof window.Razorpay === 'function') {
    return Promise.resolve();
  }

  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_CHECKOUT_SCRIPT_URL}"]`
    );

    if (existing) {
      existing.addEventListener('load', () => {
        if (typeof window.Razorpay === 'function') {
          resolve();
        } else {
          scriptLoadPromise = null;
          reject(new RazorpayCheckoutError('Razorpay SDK loaded without checkout constructor.'));
        }
      });
      existing.addEventListener('error', () => {
        scriptLoadPromise = null;
        reject(new RazorpayCheckoutError('Failed to load Razorpay Checkout script. Please check internet access.'));
      });
      return;
    }

    const script = document.createElement('script');
    script.src = RAZORPAY_CHECKOUT_SCRIPT_URL;
    script.async = true;

    script.onload = () => {
      if (typeof window.Razorpay === 'function') {
        resolve();
      } else {
        scriptLoadPromise = null;
        reject(new RazorpayCheckoutError('Razorpay Checkout failed to initialize.'));
      }
    };

    script.onerror = () => {
      scriptLoadPromise = null;
      reject(
        new RazorpayCheckoutError(
          'Unable to load Razorpay Checkout (https://checkout.razorpay.com). Please check network or ad-blocker settings.'
        )
      );
    };

    document.body.appendChild(script);
  });

  return scriptLoadPromise;
}

export async function fetchLicensePaymentStatus(): Promise<{ razorpayConfigured: boolean }> {
  try {
    const res = await fetch('/api/license/plans');
    if (!res.ok) return { razorpayConfigured: false };
    const data = await res.json();
    return { razorpayConfigured: Boolean(data?.razorpayConfigured) };
  } catch {
    return { razorpayConfigured: false };
  }
}

export async function initiateLicenseRazorpayPayment(params: {
  planId: 'monthly' | 'annual' | 'lifetime';
  userEmail?: string;
  userName?: string;
  userId?: string;
  onStatusChange?: (status: string) => void;
}): Promise<LicensePaymentResult> {
  const { planId, userEmail = '', userName = '', userId = 'guest', onStatusChange } = params;

  onStatusChange?.('Creating secure Razorpay order...');
  const orderRes = await fetch('/api/license/create-order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      planId,
      customerEmail: userEmail,
      customerName: userName,
      userId,
    }),
  });

  const orderData = await orderRes.json().catch(() => ({}));
  if (!orderRes.ok || !orderData?.order_id || !orderData?.key_id) {
    throw new RazorpayCheckoutError(
      orderData?.error || 'Could not initiate Razorpay order. Please check payment configuration.',
      { code: orderData?.code }
    );
  }

  onStatusChange?.('Loading Razorpay Checkout...');
  await loadRazorpayCheckoutScript();

  onStatusChange?.('Waiting for Razorpay payment...');
  return new Promise<LicensePaymentResult>((resolve, reject) => {
    let settled = false;

    const rzpOptions = {
      key: orderData.key_id,
      amount: orderData.amount,
      currency: orderData.currency || 'INR',
      name: 'AI Open Image Studio',
      description: `${orderData.plan?.name || 'Studio License'} (${orderData.plan?.priceDisplay || ''})`,
      order_id: orderData.order_id,
      prefill: {
        name: userName || undefined,
        email: userEmail || undefined,
      },
      notes: {
        planId,
        userId,
      },
      theme: {
        color: '#4f46e5',
      },
      modal: {
        ondismiss: () => {
          if (!settled) {
            settled = true;
            reject(
              new RazorpayCheckoutError('Payment window closed before payment completion.', {
                isCancelled: true,
              })
            );
          }
        },
      },
      handler: async (response: {
        razorpay_order_id?: string;
        razorpay_payment_id?: string;
        razorpay_signature?: string;
      }) => {
        try {
          onStatusChange?.('Verifying Razorpay signature & locking license to this computer...');
          const verifyRes = await fetch('/api/license/verify-payment', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              deviceId: getOrCreateDeviceId(),
              deviceFingerprint: getDeviceFingerprint(),
              deviceLabel: getDeviceLabel(),
            }),
          });

          const verifyData = await verifyRes.json().catch(() => ({}));
          if (!verifyRes.ok || verifyData?.status !== 'success' || !verifyData?.license) {
            if (!settled) {
              settled = true;
              reject(
                new RazorpayCheckoutError(
                  verifyData?.error || 'Payment verification failed on server. Please contact support.'
                )
              );
            }
            return;
          }

          if (!settled) {
            settled = true;
            resolve({
              license: verifyData.license as LicenseInfo,
              paymentId: verifyData.paymentId || response.razorpay_payment_id || '',
              orderId: verifyData.orderId || response.razorpay_order_id || '',
            });
          }
        } catch (err: any) {
          if (!settled) {
            settled = true;
            reject(
              new RazorpayCheckoutError(
                err?.message || 'Network error while verifying Razorpay payment.'
              )
            );
          }
        }
      },
    };

    try {
      const rzp = new window.Razorpay(rzpOptions);
      if (typeof rzp?.on === 'function') {
        rzp.on('payment.failed', (failureRes: any) => {
          if (!settled) {
            settled = true;
            const reason =
              failureRes?.error?.description ||
              failureRes?.error?.reason ||
              'Razorpay payment failed. Please try again.';
            reject(new RazorpayCheckoutError(reason));
          }
        });
      }
      rzp.open();
    } catch (openErr: any) {
      if (!settled) {
        settled = true;
        reject(
          new RazorpayCheckoutError(
            openErr?.message || 'Unable to open Razorpay payment checkout.'
          )
        );
      }
    }
  });
}
