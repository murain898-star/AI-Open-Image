import React, { useState, useEffect, useRef } from 'react';
import {
  Printer,
  MapPin,
  Navigation,
  Search,
  Camera,
  Upload,
  CheckCircle2,
  AlertCircle,
  X,
  Truck,
  Store,
  Banknote,
  QrCode,
  ShieldCheck,
  Loader2,
  Trash2,
} from 'lucide-react';
import type { PrinterShop, PrintOrder, PaymentMethod } from '../types/printOrders';

interface PrintOrderModalProps {
  imageUrl: string;
  userId: string;
  userEmail: string;
  defaultName?: string;
  onClose: () => void;
  onOrderPlaced: (order: PrintOrder) => void;
}

const PAPER_SIZES = ['4x6 Photo', '6x9 Catalog', 'A4', 'A3', '12x18 Poster', '24x36 Banner'];
const PAPER_FINISHES = ['Glossy Photo', 'Matte Silk', 'Luster HD', 'Heavy Art Card 300gsm', 'Canvas'];

function compressPhotoFile(file: File, maxDim = 1200, quality = 0.85): Promise<string> {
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

async function ensureJpegDataUrl(src: string): Promise<string> {
  if (src.startsWith('data:image/')) return src;
  const res = await fetch(src);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Failed to convert print image.'));
    reader.readAsDataURL(blob);
  });
}

export function PrintOrderModal({
  imageUrl,
  userId,
  userEmail,
  defaultName = '',
  onClose,
  onOrderPlaced,
}: PrintOrderModalProps) {
  const [printers, setPrinters] = useState<PrinterShop[]>([]);
  const [loadingPrinters, setLoadingPrinters] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [geoCoords, setGeoCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [isLocating, setIsLocating] = useState(false);

  const [selectedPrinterId, setSelectedPrinterId] = useState<string>('');
  const [paperSize, setPaperSize] = useState<string>('A4');
  const [paperFinish, setPaperFinish] = useState<string>('Glossy Photo');
  const [copies, setCopies] = useState<number>(1);
  const [deliveryType, setDeliveryType] = useState<'delivery' | 'pickup'>('delivery');
  const [customerName, setCustomerName] = useState(defaultName);
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [pincode, setPincode] = useState('');

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashBillPhoto, setCashBillPhoto] = useState<string | null>(null);
  const [cashAmount, setCashAmount] = useState<string>('');
  const [cashNote, setCashNote] = useState<string>('');
  const [cashConfirmed, setCashConfirmed] = useState<boolean>(false);
  const [upiRef, setUpiRef] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const fetchPrinters = async (query = searchQuery, coords = geoCoords) => {
    setLoadingPrinters(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (coords) {
        params.set('lat', String(coords.lat));
        params.set('lng', String(coords.lng));
      }
      const res = await fetch(`/api/printers?${params.toString()}`);
      const data = await res.json();
      if (res.ok && Array.isArray(data.printers)) {
        setPrinters(data.printers);
        if (!selectedPrinterId && data.printers.length > 0) {
          setSelectedPrinterId(data.printers[0].id);
        }
      }
    } catch (err) {
      console.error('Failed to fetch nearby printers:', err);
    } finally {
      setLoadingPrinters(false);
    }
  };

  useEffect(() => {
    fetchPrinters('', null);
  }, []);

  const handleFindNearest = () => {
    if (!navigator.geolocation) {
      setError('Location service browser me available nahi hai. Kripya apna city ya pincode search karein.');
      return;
    }
    setIsLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setGeoCoords(coords);
        setIsLocating(false);
        fetchPrinters(searchQuery, coords);
      },
      () => {
        setIsLocating(false);
        setError('GPS permission nahi mili. Aap apni city ya pincode likh kar nazdiki printer dhoondh sakte hain.');
      },
      { timeout: 8000 }
    );
  };

  const selectedPrinter = printers.find((p) => p.id === selectedPrinterId) || printers[0];
  const unitPrice = selectedPrinter?.pricePerCopy?.[paperSize] || 50;
  const estimatedTotal = unitPrice * Math.max(1, copies);

  const handleCashPhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressPhotoFile(file, 1200, 0.85);
      setCashBillPhoto(compressed);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to read photo.');
    }
    e.target.value = '';
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedPrinter) {
      setError('Kripya pehle ek nazdiki printer select karein.');
      return;
    }
    if (!customerName.trim() || !customerPhone.trim()) {
      setError('Customer ka naam aur mobile number dalna zaroori hai.');
      return;
    }
    if (deliveryType === 'delivery' && !deliveryAddress.trim()) {
      setError('Home delivery ke liye apna pura address darj karein.');
      return;
    }
    if (paymentMethod === 'cash') {
      if (!cashBillPhoto) {
        setError('Cash payment confirm karne ke liye bill aur cash ka photo click/upload karna zaroori hai.');
        return;
      }
      if (!cashConfirmed) {
        setError('Kripya confirmation checkbox tick karein taaki order approval ke liye bheja ja sake.');
        return;
      }
    } else if (!upiRef.trim()) {
      setError('UPI / Online payment reference number dalna zaroori hai.');
      return;
    }

    setIsSubmitting(true);
    try {
      const cleanImageDataUrl = await ensureJpegDataUrl(imageUrl);
      const res = await fetch('/api/print-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          userEmail,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          deliveryType,
          deliveryAddress: deliveryType === 'pickup' ? `Counter Pickup: ${selectedPrinter.address}` : deliveryAddress.trim(),
          pincode: pincode.trim() || selectedPrinter.pincode,
          printerId: selectedPrinter.id,
          paperSize,
          paperFinish,
          copies,
          imageDataUrl: cleanImageDataUrl,
          paymentMethod,
          cashAmount: paymentMethod === 'cash' ? Number(cashAmount) || estimatedTotal : undefined,
          cashBillPhoto: paymentMethod === 'cash' ? cashBillPhoto : undefined,
          cashNote: paymentMethod === 'cash' ? cashNote.trim() : undefined,
          cashConfirmedByUser: paymentMethod === 'cash' ? cashConfirmed : true,
          upiTransactionRef: paymentMethod === 'upi' ? upiRef.trim() : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.order) {
        throw new Error(data.error || 'Print order submit nahi ho paya.');
      }

      onOrderPlaced(data.order);
    } catch (err: any) {
      setError(err.message || 'Print order submit karne me error aaya.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-gray-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-3xl max-w-4xl w-full shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between shrink-0 bg-white dark:bg-gray-900">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-gray-900 dark:text-white leading-tight">
                  Order Print from Nearby Printer
                </h2>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                  Coming Soon
                </span>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Nazdiki printer chunein, payment confirm karein, aur live print delivery status track karein
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmitOrder} className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span className="font-medium">{error}</span>
            </div>
          )}

          {/* Top Preview + Specs Grid */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            <div className="md:col-span-4 bg-gray-50 dark:bg-gray-800/60 border border-gray-200 dark:border-gray-700 rounded-2xl p-3 flex flex-col items-center">
              <div className="w-full aspect-[3/4] rounded-xl overflow-hidden bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700">
                <img
                  src={imageUrl}
                  alt="Design to Print"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="w-full mt-3 pt-2.5 border-t border-gray-200 dark:border-gray-700 flex items-center justify-between text-xs">
                <span className="text-gray-500 dark:text-gray-400">Estimated Price</span>
                <span className="font-bold text-gray-900 dark:text-white font-mono tabular-nums">
                  ₹{estimatedTotal} ({copies}x)
                </span>
              </div>
            </div>

            <div className="md:col-span-8 space-y-5">
              {/* 1. Nearby Printer Selector */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                    1. Select Nearby Printer Shop
                  </label>
                  <button
                    type="button"
                    onClick={handleFindNearest}
                    disabled={isLocating}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    {isLocating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Navigation className="w-3.5 h-3.5" />}
                    <span>Use My GPS Location</span>
                  </button>
                </div>

                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          fetchPrinters(searchQuery, geoCoords);
                        }
                      }}
                      placeholder="City, Area ya Pincode se search karein (e.g. Surat, Mumbai, 395002)"
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => fetchPrinters(searchQuery, geoCoords)}
                    className="px-4 py-2 rounded-xl bg-gray-900 dark:bg-gray-700 text-white text-xs font-semibold hover:bg-gray-800 cursor-pointer"
                  >
                    Search
                  </button>
                </div>

                {loadingPrinters ? (
                  <div className="p-4 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Loading nearby printers...
                  </div>
                ) : printers.length === 0 ? (
                  <div className="p-4 rounded-xl border border-gray-200 dark:border-gray-700 text-xs text-gray-500 text-center">
                    No printer found matching "{searchQuery}". Clear search to see all connected printers.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto pr-1">
                    {printers.map((shop) => {
                      const active = shop.id === selectedPrinter?.id;
                      return (
                        <button
                          key={shop.id}
                          type="button"
                          onClick={() => setSelectedPrinterId(shop.id)}
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-start justify-between gap-3 ${
                            active
                              ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/30'
                              : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 bg-white dark:bg-gray-800/50'
                          }`}
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-bold text-gray-900 dark:text-white truncate">{shop.name}</span>
                              {shop.partnerConnected && (
                                <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                  · Printer App Connected
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                              {shop.area}, {shop.city} - {shop.pincode} · {shop.etaText}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400 font-mono tabular-nums">
                              ₹{shop.pricePerCopy?.[paperSize] || 50}/copy
                            </p>
                            {shop.distanceKm !== undefined && (
                              <p className="text-[10px] text-gray-500 font-mono tabular-nums">{shop.distanceKm} km away</p>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 2. Print Specs & Delivery Info */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-400 uppercase mb-1">Print Size</label>
                  <select
                    value={paperSize}
                    onChange={(e) => setPaperSize(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-semibold"
                  >
                    {PAPER_SIZES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-400 uppercase mb-1">Paper / Finish</label>
                  <select
                    value={paperFinish}
                    onChange={(e) => setPaperFinish(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-semibold"
                  >
                    {PAPER_FINISHES.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-400 uppercase mb-1">Copies</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={copies}
                    onChange={(e) => setCopies(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-bold font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setDeliveryType('delivery')}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer ${
                    deliveryType === 'delivery'
                      ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300'
                      : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400'
                  }`}
                >
                  <Truck className="w-4 h-4" /> Home Delivery
                </button>
                <button
                  type="button"
                  onClick={() => setDeliveryType('pickup')}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer ${
                    deliveryType === 'pickup'
                      ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300'
                      : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400'
                  }`}
                >
                  <Store className="w-4 h-4" /> Shop Pickup
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Your Full Name *"
                  className="px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs"
                />
                <input
                  type="tel"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Mobile / WhatsApp Number *"
                  className="px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs"
                />
              </div>

              {deliveryType === 'delivery' && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <input
                    type="text"
                    required
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="Full Delivery Address (House/Shop No, Street, Landmark) *"
                    className="sm:col-span-3 px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs"
                  />
                  <input
                    type="text"
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value)}
                    placeholder="Pincode"
                    className="px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-mono"
                  />
                </div>
              )}
            </div>
          </div>

          {/* 3. Payment & Cash/Bill Photo Approval Gate */}
          <div className="border-t border-gray-200 dark:border-gray-800 pt-5 space-y-4">
            <label className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 block">
              2. Payment Method & Verification
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                  paymentMethod === 'cash'
                    ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/30'
                    : 'border-gray-200 dark:border-gray-700'
                }`}
              >
                <Banknote className="w-5 h-5 text-emerald-600 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-gray-900 dark:text-white">Cash Payment (Bill + Cash Photo)</p>
                  <p className="text-[11px] text-gray-500">App approval ke baad printer ko order jayega</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('upi')}
                className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                  paymentMethod === 'upi'
                    ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/30'
                    : 'border-gray-200 dark:border-gray-700'
                }`}
              >
                <QrCode className="w-5 h-5 text-indigo-600 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-gray-900 dark:text-white">UPI / Online Reference</p>
                  <p className="text-[11px] text-gray-500">Direct instant printer dispatch</p>
                </div>
              </button>
            </div>

            {paymentMethod === 'cash' ? (
              <div className="p-4 rounded-2xl bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 space-y-4">
                <div className="flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200">
                  <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Cash Payment Confirmation (App Approval Mandatory)</p>
                    <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">
                      Cash payment hone par confirm karne ke liye apne <strong>Bill aur Cash ka saaf photo click karke upload karein</strong>. App se approval milne ke baad hi aapka print order printer wale ki app par bheja jayega.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                  <div>
                    {cashBillPhoto ? (
                      <div className="relative rounded-xl overflow-hidden border border-amber-300 dark:border-amber-700 bg-white dark:bg-gray-900 aspect-video">
                        <img src={cashBillPhoto} alt="Cash and Bill Proof" className="w-full h-full object-contain" />
                        <button
                          type="button"
                          onClick={() => setCashBillPhoto(null)}
                          className="absolute top-2 right-2 p-1.5 rounded-lg bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                          title="Remove photo"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col sm:flex-row gap-2">
                        <button
                          type="button"
                          onClick={() => cameraInputRef.current?.click()}
                          className="flex-1 py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Camera className="w-4 h-4" /> Click Bill & Cash Photo
                        </button>
                        <button
                          type="button"
                          onClick={() => galleryInputRef.current?.click()}
                          className="flex-1 py-3 px-4 rounded-xl bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Upload className="w-4 h-4" /> Upload Photo
                        </button>
                      </div>
                    )}
                    <input
                      ref={cameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={handleCashPhotoSelected}
                    />
                    <input
                      ref={galleryInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleCashPhotoSelected}
                    />
                  </div>

                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 mb-1">
                        Cash Amount (₹)
                      </label>
                      <input
                        type="number"
                        value={cashAmount || estimatedTotal}
                        onChange={(e) => setCashAmount(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-bold font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 mb-1">
                        Bill / Receipt Note (Optional)
                      </label>
                      <input
                        type="text"
                        value={cashNote}
                        onChange={(e) => setCashNote(e.target.value)}
                        placeholder="e.g. Paid cash at counter / Bill #104"
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs"
                      />
                    </div>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={cashConfirmed}
                    onChange={(e) => setCashConfirmed(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded text-indigo-600"
                  />
                  <span className="text-xs font-medium text-gray-800 dark:text-gray-200">
                    Main confirm karta hoon ki maine bill aur cash ka real photo upload kiya hai. App se approval hone ke baad hi printer order process hoga.
                  </span>
                </label>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 space-y-2">
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300">
                  UPI / Online Transaction Reference ID *
                </label>
                <input
                  type="text"
                  value={upiRef}
                  onChange={(e) => setUpiRef(e.target.value)}
                  placeholder="Enter 12-digit UPI Ref / UTR Number"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-mono"
                />
              </div>
            )}
          </div>

          {/* Submit Footer */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-gray-200 dark:border-gray-800">
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              {paymentMethod === 'cash'
                ? 'Order submit hone ke baad Cash/Bill App Approval ke liye jayega, uske turant baad Printer App par send hoga.'
                : 'Order submit hote hi direct selected nearby Printer App par bhej diya jayega.'}
            </p>
            <div className="flex items-center gap-3 w-full sm:w-auto">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 sm:flex-initial px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Submitting Order...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    {paymentMethod === 'cash' ? 'Submit Cash Proof for Approval' : 'Confirm & Send to Printer'}
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
