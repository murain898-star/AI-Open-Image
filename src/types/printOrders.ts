export type PrintOrderStatus =
  | 'pending_cash_approval'
  | 'cash_rejected'
  | 'sent_to_printer'
  | 'accepted_by_printer'
  | 'printing'
  | 'ready_for_delivery'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type PaymentMethod = 'cash' | 'upi';

export interface PrinterShop {
  id: string;
  name: string;
  ownerName: string;
  city: string;
  area: string;
  pincode: string;
  address: string;
  phone: string;
  lat: number;
  lng: number;
  services: string[];
  pricePerCopy: Record<string, number>;
  etaText: string;
  partnerConnected: boolean;
  webhookUrl?: string;
  distanceKm?: number;
}

export interface OrderTimelineEntry {
  status: PrintOrderStatus;
  label: string;
  note: string;
  timestamp: string;
  actor: 'customer' | 'app_approval' | 'printer_partner' | 'system';
}

export interface PrintOrder {
  id: string;
  userId: string;
  userEmail: string;
  customerName: string;
  customerPhone: string;
  deliveryType: 'delivery' | 'pickup';
  deliveryAddress: string;
  pincode: string;
  printerId: string;
  printerName: string;
  printerCity: string;
  printerArea: string;
  printerPhone: string;
  paperSize: string;
  paperFinish: string;
  copies: number;
  estimatedPrice: number;
  imageDataUrl: string;
  paymentMethod: PaymentMethod;
  cashAmount?: number;
  cashBillPhoto?: string;
  cashNote?: string;
  cashConfirmedByUser: boolean;
  upiTransactionRef?: string;
  approvalStatus: 'pending' | 'approved' | 'rejected' | 'not_required';
  approvalNote?: string;
  approvedAt?: string;
  approvedBy?: string;
  status: PrintOrderStatus;
  webhookDelivered: boolean;
  webhookLastError?: string;
  trackingCode?: string;
  timeline: OrderTimelineEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface PartnerBridgeConfig {
  partnerWebhookUrl: string;
  partnerAppName: string;
  partnerKeyPreview: string;
  partnerApiKey?: string;
  autoForwardApprovedOrders: boolean;
}
