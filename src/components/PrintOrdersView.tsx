import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Printer,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  Truck,
  Package,
  ShieldCheck,
  Link2,
  Copy,
  Check,
  KeyRound,
  Camera,
  Upload,
  AlertCircle,
  Send,
  Eye,
  X,
  Phone,
  MapPin,
  Store,
  Sparkles,
} from 'lucide-react';
import type { PrintOrder, PrintOrderStatus, PartnerBridgeConfig } from '../types/printOrders';

interface PrintOrdersViewProps {
  activeUser: { uid?: string; email?: string | null; displayName?: string | null } | null;
  onOpenCreate: () => void;
}

type ActiveTab = 'tracking' | 'approvals' | 'partner';

const TRACKING_STEPS: { key: PrintOrderStatus | 'placed'; label: string }[] = [
  { key: 'placed', label: 'Order Placed' },
  { key: 'pending_cash_approval', label: 'App Approval' },
  { key: 'sent_to_printer', label: 'Sent to Printer' },
  { key: 'accepted_by_printer', label: 'Accepted' },
  { key: 'printing', label: 'Printing' },
  { key: 'out_for_delivery', label: 'Out for Delivery' },
  { key: 'delivered', label: 'Delivered' },
];

function getStepIndex(order: PrintOrder): number {
  switch (order.status) {
    case 'pending_cash_approval':
    case 'cash_rejected':
      return 1;
    case 'sent_to_printer':
      return 2;
    case 'accepted_by_printer':
      return 3;
    case 'printing':
    case 'ready_for_delivery':
      return 4;
    case 'out_for_delivery':
      return 5;
    case 'delivered':
      return 6;
    default:
      return 0;
  }
}

function getStatusText(status: PrintOrderStatus): string {
  switch (status) {
    case 'pending_cash_approval':
      return 'Waiting for Cash/Bill App Approval';
    case 'cash_rejected':
      return 'Cash Proof Rejected · Re-upload Required';
    case 'sent_to_printer':
      return 'Approved & Sent to Printer App';
    case 'accepted_by_printer':
      return 'Accepted by Printer Shop';
    case 'printing':
      return 'Printing in Progress';
    case 'ready_for_delivery':
      return 'Printed & Ready for Dispatch';
    case 'out_for_delivery':
      return 'Out for Delivery / Ready for Pickup';
    case 'delivered':
      return 'Delivered';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status;
  }
}

function getStatusPillClass(status: PrintOrderStatus): string {
  switch (status) {
    case 'pending_cash_approval':
      return 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
    case 'cash_rejected':
    case 'cancelled':
      return 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800';
    case 'delivered':
      return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    default:
      return 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800';
  }
}

function compressReuploadFile(file: File, maxDim = 1200, quality = 0.85): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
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
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export function PrintOrdersView({ activeUser, onOpenCreate }: PrintOrdersViewProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>('tracking');
  const [orders, setOrders] = useState<PrintOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null);

  // Cash approval reviewer notes keyed by orderId
  const [approvalNotes, setApprovalNotes] = useState<Record<string, string>>({});
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  // Re-upload cash photo target order
  const [reuploadTargetId, setReuploadTargetId] = useState<string | null>(null);
  const reuploadCameraRef = useRef<HTMLInputElement>(null);
  const reuploadGalleryRef = useRef<HTMLInputElement>(null);

  // Partner app bridge config
  const [partnerConfig, setPartnerConfig] = useState<PartnerBridgeConfig | null>(null);
  const [webhookInput, setWebhookInput] = useState('');
  const [partnerAppNameInput, setPartnerAppNameInput] = useState('Printer Partner App');
  const [autoForwardInput, setAutoForwardInput] = useState(true);
  const [savingPartnerConfig, setSavingPartnerConfig] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [partnerTrackingCodes, setPartnerTrackingCodes] = useState<Record<string, string>>({});

  const fetchOrders = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const res = await fetch('/api/print-orders?scope=all');
      const data = await res.json();
      if (res.ok && Array.isArray(data.orders)) {
        setOrders(data.orders);
      }
    } catch (err) {
      console.error('Failed to load print orders:', err);
    } finally {
      setLoading(false);
      if (!silent) setRefreshing(false);
    }
  }, []);

  const fetchPartnerConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/partner/config');
      const data = await res.json();
      if (res.ok) {
        setPartnerConfig(data);
        setWebhookInput(data.partnerWebhookUrl || '');
        setPartnerAppNameInput(data.partnerAppName || 'Printer Partner App');
        setAutoForwardInput(data.autoForwardApprovedOrders ?? true);
      }
    } catch (err) {
      console.error('Failed to load partner config:', err);
    }
  }, []);

  useEffect(() => {
    fetchOrders(false);
    fetchPartnerConfig();
    const interval = setInterval(() => {
      fetchOrders(true);
    }, 8000);
    return () => clearInterval(interval);
  }, [fetchOrders, fetchPartnerConfig]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const handleCopy = (label: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(label);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleCashDecision = async (orderId: string, decision: 'approved' | 'rejected') => {
    setBusyOrderId(orderId);
    setNotice(null);
    try {
      const res = await fetch(`/api/print-orders/${orderId}/approve-cash`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          note: approvalNotes[orderId] || '',
          reviewerEmail: activeUser?.email || 'App Verifier',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Approval update failed.');

      await fetchOrders(true);
      setNotice({
        type: 'success',
        text:
          decision === 'approved'
            ? `Order ${orderId} approved! Printer Partner App par dispatch kar diya gaya hai.`
            : `Order ${orderId} rejected. Customer ab naya bill/cash photo upload kar sakta hai.`,
      });
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || 'Approval action failed.' });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleReuploadCashProof = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const orderId = reuploadTargetId;
    e.target.value = '';
    if (!file || !orderId) return;

    setBusyOrderId(orderId);
    try {
      const compressed = await compressReuploadFile(file);
      const res = await fetch(`/api/print-orders/${orderId}/cash-proof`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cashBillPhoto: compressed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update cash photo.');

      await fetchOrders(true);
      setNotice({
        type: 'success',
        text: `Naya cash & bill photo upload ho gaya. Order ${orderId} wapas App Approval ke liye queue me hai.`,
      });
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || 'Cash photo update failed.' });
    } finally {
      setBusyOrderId(null);
      setReuploadTargetId(null);
    }
  };

  const handleSavePartnerConfig = async (e: React.FormEvent, regenerateKey = false) => {
    e.preventDefault();
    setSavingPartnerConfig(true);
    setNotice(null);
    try {
      const res = await fetch('/api/partner/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          partnerAppName: partnerAppNameInput.trim(),
          partnerWebhookUrl: webhookInput.trim(),
          autoForwardApprovedOrders: autoForwardInput,
          regenerateKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save partner config.');
      setPartnerConfig(data);
      setNotice({
        type: 'success',
        text: regenerateKey
          ? 'New Partner API Key generated. Update this key in your second Printer App.'
          : 'Printer Partner App connection settings saved.',
      });
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || 'Could not update partner settings.' });
    } finally {
      setSavingPartnerConfig(false);
    }
  };

  const handlePartnerStatusPush = async (orderId: string, status: PrintOrderStatus) => {
    if (!partnerConfig?.partnerApiKey) {
      setNotice({ type: 'error', text: 'Partner API Key load nahi hui. Refresh karke dubara koshish karein.' });
      return;
    }
    setBusyOrderId(orderId);
    setNotice(null);
    try {
      const res = await fetch(`/api/partner/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-partner-key': partnerConfig.partnerApiKey,
        },
        body: JSON.stringify({
          status,
          trackingCode: partnerTrackingCodes[orderId] || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update status.');
      await fetchOrders(true);
      setNotice({
        type: 'success',
        text: `Order ${orderId} status updated to "${getStatusText(status)}".`,
      });
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || 'Status push failed.' });
    } finally {
      setBusyOrderId(null);
    }
  };

  const pendingApprovals = orders.filter((o) => o.status === 'pending_cash_approval');
  const cashHistory = orders.filter((o) => o.paymentMethod === 'cash' && o.status !== 'pending_cash_approval');
  const partnerActiveOrders = orders.filter(
    (o) => o.status !== 'pending_cash_approval' && o.status !== 'cash_rejected'
  );

  const originUrl = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <div className="flex-1 h-full overflow-y-auto bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 transition-colors">
      <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Coming Soon Headline Banner */}
        <div className="bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-indigo-500/10 dark:from-amber-950/60 dark:via-orange-950/40 dark:to-indigo-950/40 border border-amber-300 dark:border-amber-700/70 rounded-2xl px-5 py-3.5 flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Clock className="w-4 h-4" />
          </div>
          <h2 className="text-sm sm:text-base font-extrabold uppercase tracking-wider text-amber-950 dark:text-amber-100">
            Coming Soon
          </h2>
        </div>

        {/* Top Header */}
        <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-bold text-gray-900 dark:text-white tracking-tight">
                  Print Orders &amp; Nearby Printer Bridge
                </h1>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                  Coming Soon
                </span>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Order print status track karein, Cash &amp; Bill photo verify karke approve karein, aur apni dusri Printer App connect karein.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => fetchOrders(false)}
              disabled={refreshing}
              className="px-3.5 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-200 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh Status
            </button>
            <button
              type="button"
              onClick={onOpenCreate}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Create &amp; Print
            </button>
          </div>
        </div>

        {/* Hidden inputs for cash re-upload */}
        <input
          ref={reuploadCameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={handleReuploadCashProof}
        />
        <input
          ref={reuploadGalleryRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleReuploadCashProof}
        />

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-gray-200 dark:border-gray-800 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('tracking')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition-colors cursor-pointer ${
              activeTab === 'tracking'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700'
            }`}
          >
            <Truck className="w-4 h-4" />
            <span>My Print Orders & Live Status</span>
            <span className="font-mono tabular-nums opacity-80">({orders.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('approvals')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition-colors cursor-pointer ${
              activeTab === 'approvals'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Cash & Bill Approval Queue</span>
            {pendingApprovals.length > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[10px] font-mono tabular-nums">
                {pendingApprovals.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('partner')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition-colors cursor-pointer ${
              activeTab === 'partner'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700'
            }`}
          >
            <Link2 className="w-4 h-4" />
            <span>Connect Printer Partner App</span>
          </button>
        </div>

        {/* Banner Notice */}
        {notice && (
          <div
            className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              notice.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {notice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span className="font-medium">{notice.text}</span>
            </div>
            <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* TAB 1: MY PRINT ORDERS & LIVE STATUS */}
        {activeTab === 'tracking' && (
          <div className="space-y-4">
            {loading ? (
              <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-10 text-center text-xs text-gray-500">
                Loading print orders...
              </div>
            ) : orders.length === 0 ? (
              <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-10 text-center space-y-3">
                <div className="w-12 h-12 rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300 flex items-center justify-center mx-auto">
                  <Package className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">Abhi tak koi print order nahi hai</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 max-w-md mx-auto">
                  Studio ya Create mode me image generate karein aur uske baad <strong>"Order Print"</strong> button dabakar apne nazdiki printer ko bhejein.
                </p>
                <button
                  type="button"
                  onClick={onOpenCreate}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Go to Create Mode
                </button>
              </div>
            ) : (
              orders.map((order) => {
                const currentStep = getStepIndex(order);
                return (
                  <div
                    key={order.id}
                    className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-5 space-y-5"
                  >
                    {/* Header Row */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100 dark:border-gray-700">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="text-sm font-bold text-gray-900 dark:text-white font-mono tabular-nums">
                            {order.id}
                          </span>
                          <span
                            className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-md border ${getStatusPillClass(
                              order.status
                            )}`}
                          >
                            {getStatusText(order.status)}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          {order.printerName} · {order.printerArea}, {order.printerCity} ·{' '}
                          <span className="font-mono tabular-nums">
                            {new Date(order.createdAt).toLocaleString()}
                          </span>
                        </p>
                      </div>

                      <div className="text-left sm:text-right">
                        <p className="text-sm font-bold text-gray-900 dark:text-white font-mono tabular-nums">
                          ₹{order.estimatedPrice}
                        </p>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400">
                          {order.paperSize} · {order.paperFinish} · {order.copies}x ·{' '}
                          {order.paymentMethod === 'cash' ? 'Cash (Bill Verified)' : 'UPI'}
                        </p>
                      </div>
                    </div>

                    {/* Visual Step Progress */}
                    {order.status !== 'cancelled' && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                        {TRACKING_STEPS.map((step, idx) => {
                          const completed = idx <= currentStep && order.status !== 'cash_rejected';
                          const isRejectedStep = order.status === 'cash_rejected' && idx === 1;
                          return (
                            <div
                              key={step.key}
                              className={`p-2.5 rounded-xl border text-center transition-colors ${
                                isRejectedStep
                                  ? 'border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                                  : completed
                                    ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300'
                                    : 'border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/40 text-gray-400'
                              }`}
                            >
                              <div className="flex justify-center mb-1">
                                {isRejectedStep ? (
                                  <XCircle className="w-4 h-4 text-red-600" />
                                ) : completed ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Clock className="w-4 h-4 text-gray-400" />
                                )}
                              </div>
                              <p className="text-[10px] font-semibold leading-tight">{step.label}</p>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Cash Rejection Action Banner */}
                    {order.status === 'cash_rejected' && (
                      <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-xs text-red-800 dark:text-red-200 space-y-0.5">
                          <p className="font-bold">Cash / Bill Photo Rejected by App Verifier</p>
                          <p>{order.approvalNote || 'Bill ya cash ka photo saaf nahi tha. Kripya dubara photo click karke upload karein.'}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busyOrderId === order.id}
                            onClick={() => {
                              setReuploadTargetId(order.id);
                              reuploadCameraRef.current?.click();
                            }}
                            className="px-3 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" /> Re-click Photo
                          </button>
                          <button
                            type="button"
                            disabled={busyOrderId === order.id}
                            onClick={() => {
                              setReuploadTargetId(order.id);
                              reuploadGalleryRef.current?.click();
                            }}
                            className="px-3 py-2 rounded-lg border border-red-300 dark:border-red-700 bg-white dark:bg-gray-900 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" /> Upload
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Body Grid: Print Thumb, Proof, Delivery, Timeline */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                      {/* Media Previews */}
                      <div className="lg:col-span-4 flex gap-3">
                        <button
                          type="button"
                          onClick={() => setLightboxImage({ url: order.imageDataUrl, title: `Print Image · ${order.id}` })}
                          className="flex-1 rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-900 aspect-[3/4] relative group cursor-pointer"
                        >
                          <img src={order.imageDataUrl} alt="Ordered Print" className="w-full h-full object-cover" />
                          <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[10px] text-white font-medium flex items-center gap-1">
                            <Eye className="w-3 h-3" /> Print File
                          </span>
                        </button>

                        {order.cashBillPhoto && (
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxImage({ url: order.cashBillPhoto!, title: `Cash & Bill Proof · ${order.id}` })
                            }
                            className="flex-1 rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-900 aspect-[3/4] relative group cursor-pointer"
                          >
                            <img src={order.cashBillPhoto} alt="Cash Proof" className="w-full h-full object-cover" />
                            <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[10px] text-white font-medium flex items-center gap-1">
                              <Eye className="w-3 h-3" /> Bill + Cash
                            </span>
                          </button>
                        )}
                      </div>

                      {/* Delivery & Timeline */}
                      <div className="lg:col-span-8 space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div className="p-3 rounded-xl bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 space-y-1">
                            <p className="font-bold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                              {order.deliveryType === 'pickup' ? <Store className="w-3.5 h-3.5" /> : <MapPin className="w-3.5 h-3.5" />}
                              {order.deliveryType === 'pickup' ? 'Shop Counter Pickup' : 'Delivery Address'}
                            </p>
                            <p className="text-gray-600 dark:text-gray-400">
                              {order.customerName} · {order.customerPhone}
                            </p>
                            <p className="text-gray-500 dark:text-gray-400">
                              {order.deliveryAddress} {order.pincode ? `(${order.pincode})` : ''}
                            </p>
                          </div>

                          <div className="p-3 rounded-xl bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 space-y-1">
                            <p className="font-bold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                              <Phone className="w-3.5 h-3.5" /> Connected Printer Shop
                            </p>
                            <p className="text-gray-700 dark:text-gray-200 font-medium">{order.printerName}</p>
                            <p className="text-gray-500 dark:text-gray-400">
                              {order.printerPhone} ·{' '}
                              {order.trackingCode ? `Tracking: ${order.trackingCode}` : 'Printer App Sync Active'}
                            </p>
                          </div>
                        </div>

                        {/* Live Event Timeline */}
                        <div className="space-y-2">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                            Order Status History
                          </p>
                          <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                            {[...order.timeline].reverse().map((ev, i) => (
                              <div
                                key={`${order.id}-ev-${i}`}
                                className="flex items-start justify-between gap-3 text-xs py-1.5 border-b border-gray-100 dark:border-gray-700/60 last:border-b-0"
                              >
                                <div className="space-y-0.5">
                                  <p className="font-semibold text-gray-800 dark:text-gray-200">{ev.label}</p>
                                  <p className="text-[11px] text-gray-500 dark:text-gray-400">{ev.note}</p>
                                </div>
                                <span className="text-[10px] text-gray-400 font-mono tabular-nums shrink-0">
                                  {new Date(ev.timestamp).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 2: CASH & BILL APPROVAL QUEUE */}
        {activeTab === 'approvals' && (
          <div className="space-y-6">
            <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-5 flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <h2 className="font-bold text-gray-900 dark:text-white text-sm">
                  Cash & Bill Photo App Approval Gate
                </h2>
                <p className="text-gray-600 dark:text-gray-400">
                  Jab user <strong>Cash Payment</strong> chunta hai aur Bill + Cash ka photo click karke upload karta hai, to order sabse pehle yahan App Approval ke liye rukta hai. Jab tak app se <strong>Approve</strong> nahi hota, Printer Partner App ko order nahi bheja jata.
                </p>
              </div>
            </div>

            {pendingApprovals.length === 0 ? (
              <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-8 text-center text-xs text-gray-500 dark:text-gray-400">
                Koi bhi cash order approval ke liye pending nahi hai.
              </div>
            ) : (
              <div className="space-y-4">
                {pendingApprovals.map((order) => (
                  <div
                    key={order.id}
                    className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-gray-100 dark:border-gray-700">
                      <div>
                        <span className="text-sm font-bold font-mono tabular-nums text-gray-900 dark:text-white">
                          {order.id}
                        </span>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          {order.customerName} · {order.customerPhone} · Target Printer: {order.printerName}
                        </p>
                      </div>
                      <div className="text-left sm:text-right">
                        <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                          Cash Claimed: ₹{order.cashAmount || order.estimatedPrice}
                        </p>
                        <p className="text-[11px] text-gray-500">
                          Order Total: ₹{order.estimatedPrice} · {order.paperSize} ({order.copies}x)
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                      <div className="md:col-span-5 grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() => setLightboxImage({ url: order.imageDataUrl, title: `Print Design · ${order.id}` })}
                          className="rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-900 aspect-[3/4] relative cursor-pointer"
                        >
                          <img src={order.imageDataUrl} alt="Design" className="w-full h-full object-cover" />
                          <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] text-white">
                            Print Image
                          </span>
                        </button>

                        {order.cashBillPhoto ? (
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxImage({
                                url: order.cashBillPhoto!,
                                title: `Bill & Cash Photo · ${order.id}`,
                              })
                            }
                            className="rounded-xl overflow-hidden border border-amber-300 dark:border-amber-700 bg-gray-100 dark:bg-gray-900 aspect-[3/4] relative cursor-pointer"
                          >
                            <img src={order.cashBillPhoto} alt="Cash Proof" className="w-full h-full object-cover" />
                            <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-amber-600 text-[10px] text-white font-semibold">
                              Bill + Cash Proof
                            </span>
                          </button>
                        ) : (
                          <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/20 flex items-center justify-center p-3 text-[11px] text-red-600 text-center">
                            No Cash Photo Attached
                          </div>
                        )}
                      </div>

                      <div className="md:col-span-7 space-y-3">
                        {order.cashNote && (
                          <div className="p-3 rounded-xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-700 text-xs">
                            <span className="font-semibold text-gray-700 dark:text-gray-300">Customer Note: </span>
                            <span className="text-gray-600 dark:text-gray-400">{order.cashNote}</span>
                          </div>
                        )}

                        <div>
                          <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-400 uppercase mb-1">
                            Approval / Rejection Note (Optional)
                          </label>
                          <input
                            type="text"
                            value={approvalNotes[order.id] || ''}
                            onChange={(e) =>
                              setApprovalNotes((prev) => ({ ...prev, [order.id]: e.target.value }))
                            }
                            placeholder="e.g. Bill #104 & ₹50 cash verified / Photo blur hai dubara bhejein"
                            className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs"
                          />
                        </div>

                        <div className="flex flex-wrap gap-2.5 pt-1">
                          <button
                            type="button"
                            disabled={busyOrderId === order.id}
                            onClick={() => handleCashDecision(order.id, 'approved')}
                            className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            Approve Cash & Send to Printer App
                          </button>

                          <button
                            type="button"
                            disabled={busyOrderId === order.id}
                            onClick={() => handleCashDecision(order.id, 'rejected')}
                            className="py-2.5 px-4 rounded-xl border border-red-300 dark:border-red-700 bg-white dark:bg-gray-900 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-700 dark:text-red-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <XCircle className="w-4 h-4" />
                            Reject Photo
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {cashHistory.length > 0 && (
              <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-5 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  Verified / Processed Cash Orders
                </h3>
                <div className="divide-y divide-gray-100 dark:divide-gray-700">
                  {cashHistory.map((o) => (
                    <div key={o.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <span className="font-mono font-bold text-gray-900 dark:text-white">{o.id}</span>
                        <span className="text-gray-500 dark:text-gray-400">
                          {' '}
                          · {o.customerName} · {o.printerName}
                        </span>
                      </div>
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${getStatusPillClass(o.status)}`}>
                        {getStatusText(o.status)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: CONNECT PRINTER PARTNER APP */}
        {activeTab === 'partner' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Partner Webhook & API Key Settings */}
              <form
                onSubmit={(e) => handleSavePartnerConfig(e, false)}
                className="lg:col-span-6 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-5 space-y-4"
              >
                <div className="flex items-center gap-2.5 pb-3 border-b border-gray-100 dark:border-gray-700">
                  <Link2 className="w-4 h-4 text-indigo-600" />
                  <h2 className="text-sm font-bold text-gray-900 dark:text-white">
                    Second App (Printer App) Webhook & Auth
                  </h2>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-400 uppercase mb-1">
                    Partner App Name
                  </label>
                  <input
                    type="text"
                    value={partnerAppNameInput}
                    onChange={(e) => setPartnerAppNameInput(e.target.value)}
                    placeholder="Printer Partner App"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-400 uppercase mb-1">
                    Printer Partner App Webhook URL (Optional Push Endpoint)
                  </label>
                  <input
                    type="url"
                    value={webhookInput}
                    onChange={(e) => setWebhookInput(e.target.value)}
                    placeholder="https://your-printer-app-domain.com/api/incoming-print-orders"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-mono"
                  />
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
                    Order approve hote hi is URL par automatic POST bheja jayega. Agar aap polling use kar rahe hain to URL khali chhod sakte hain.
                  </p>
                </div>

                <label className="flex items-center gap-2.5 cursor-pointer text-xs text-gray-700 dark:text-gray-300">
                  <input
                    type="checkbox"
                    checked={autoForwardInput}
                    onChange={(e) => setAutoForwardInput(e.target.checked)}
                    className="w-4 h-4 rounded text-indigo-600"
                  />
                  <span>Auto-forward approved orders to connected Printer App webhook</span>
                </label>

                {/* Partner Key Display */}
                <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-gray-600 dark:text-gray-400 uppercase flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
                      Partner Bridge API Key (x-partner-key)
                    </span>
                    <button
                      type="button"
                      onClick={(e) => handleSavePartnerConfig(e, true)}
                      disabled={savingPartnerConfig}
                      className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Regenerate Key
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-xs font-mono bg-white dark:bg-gray-800 px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-700 truncate">
                      {partnerConfig?.partnerApiKey || 'Loading...'}
                    </code>
                    {partnerConfig?.partnerApiKey && (
                      <button
                        type="button"
                        onClick={() => handleCopy('apiKey', partnerConfig.partnerApiKey!)}
                        className="px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        {copiedField === 'apiKey' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedField === 'apiKey' ? 'Copied' : 'Copy'}
                      </button>
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingPartnerConfig}
                  className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  {savingPartnerConfig ? 'Saving...' : 'Save Partner App Connection'}
                </button>
              </form>

              {/* API Endpoints Documentation for User's Second Printer App */}
              <div className="lg:col-span-6 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-gray-700">
                  <h2 className="text-sm font-bold text-gray-900 dark:text-white">
                    API Endpoints for Your Printer App
                  </h2>
                  <button
                    type="button"
                    onClick={() => handleCopy('baseUrl', originUrl)}
                    className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === 'baseUrl' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    Copy Base URL
                  </button>
                </div>

                <div className="space-y-3 text-xs">
                  <div className="p-3 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 space-y-1">
                    <p className="font-bold text-gray-900 dark:text-white font-mono">
                      1. POST /api/partner/printers/register
                    </p>
                    <p className="text-gray-500 dark:text-gray-400">
                      Apni Printer App se nazdiki printer shop is app me register karein (Header: <code className="font-mono">x-partner-key</code>).
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 space-y-1">
                    <p className="font-bold text-gray-900 dark:text-white font-mono">
                      2. GET /api/partner/orders
                    </p>
                    <p className="text-gray-500 dark:text-gray-400">
                      Printer App yahan se sirf approved print orders fetch karegi (Unapproved cash orders hidden rahenge).
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 space-y-1">
                    <p className="font-bold text-gray-900 dark:text-white font-mono">
                      3. PATCH /api/partner/orders/:id/status
                    </p>
                    <p className="text-gray-500 dark:text-gray-400">
                      Printer wale ki app se status update bhejein:{' '}
                      <code className="font-mono">accepted_by_printer</code>, <code className="font-mono">printing</code>,{' '}
                      <code className="font-mono">ready_for_delivery</code>, <code className="font-mono">out_for_delivery</code>,{' '}
                      <code className="font-mono">delivered</code>.
                    </p>
                  </div>

                  <div className="text-[11px] text-gray-500 dark:text-gray-400 pt-1">
                    Base API Origin: <code className="font-mono text-gray-800 dark:text-gray-200">{originUrl}</code>
                  </div>
                </div>
              </div>
            </div>

            {/* Partner Status Sync Console (For Testing / Operating Live Status Flow) */}
            <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-gray-100 dark:border-gray-700">
                <div>
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                    Printer Partner Order Queue & Live Status Controls
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Sirf app-approved orders yahan dikhte hain. Aapki dusri Printer App ya neeche ke buttons se status update karne par customer tracker turant update hoga.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-gray-500">
                  {partnerActiveOrders.length} active orders
                </span>
              </div>

              {partnerActiveOrders.length === 0 ? (
                <p className="text-xs text-gray-500 py-4 text-center">
                  Printer app ke liye abhi koi approved order nahi hai.
                </p>
              ) : (
                <div className="space-y-3">
                  {partnerActiveOrders.map((order) => (
                    <div
                      key={order.id}
                      className="p-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-900/40 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold font-mono tabular-nums text-gray-900 dark:text-white">
                            {order.id}
                          </span>
                          <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${getStatusPillClass(order.status)}`}>
                            {getStatusText(order.status)}
                          </span>
                        </div>
                        <p className="text-xs text-gray-600 dark:text-gray-400">
                          {order.customerName} · {order.paperSize} ({order.copies}x) · {order.printerName}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={partnerTrackingCodes[order.id] ?? order.trackingCode ?? ''}
                          onChange={(e) =>
                            setPartnerTrackingCodes((prev) => ({ ...prev, [order.id]: e.target.value }))
                          }
                          placeholder="Tracking / Rider Code"
                          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-[11px] font-mono w-36"
                        />
                        {(
                          [
                            ['accepted_by_printer', 'Accept'],
                            ['printing', 'Printing'],
                            ['ready_for_delivery', 'Ready'],
                            ['out_for_delivery', 'Out for Delivery'],
                            ['delivered', 'Delivered'],
                          ] as [PrintOrderStatus, string][]
                        ).map(([st, label]) => (
                          <button
                            key={st}
                            type="button"
                            disabled={busyOrderId === order.id || order.status === st}
                            onClick={() => handlePartnerStatusPush(order.id, st)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-45 ${
                              order.status === st
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Lightbox Image Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl max-w-2xl w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
              <span className="text-xs font-bold text-gray-900 dark:text-white">{lightboxImage.title}</span>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-gray-100 dark:bg-gray-950 flex items-center justify-center max-h-[75vh]">
              <img src={lightboxImage.url} alt={lightboxImage.title} className="max-h-[70vh] object-contain rounded-lg" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
