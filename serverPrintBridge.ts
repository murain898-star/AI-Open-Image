import fs from "fs";
import path from "path";
import crypto from "crypto";
import type { Express, Request, Response } from "express";
import type {
  PrintOrder,
  PrintOrderStatus,
  PrinterShop,
  OrderTimelineEntry,
} from "./src/types/printOrders";

interface PrintStoreData {
  partnerApiKey: string;
  partnerAppName: string;
  partnerWebhookUrl: string;
  autoForwardApprovedOrders: boolean;
  printers: PrinterShop[];
  orders: PrintOrder[];
}

const DATA_DIR = path.resolve(process.cwd(), "data");
const STORE_PATH = path.resolve(DATA_DIR, "print_bridge_store.json");

const DEFAULT_PRINTERS: PrinterShop[] = [
  {
    id: "prt-surat-ringroad",
    name: "Shreeji Digital Color Lab & Print Studio",
    ownerName: "Rajesh Patel",
    city: "Surat",
    area: "Ring Road, Textile Market",
    pincode: "395002",
    address: "Shop 14, Ground Floor, Textile Tower, Ring Road, Surat",
    phone: "+91 98250 11420",
    lat: 21.1904,
    lng: 72.8387,
    services: ["Photo Print", "Catalog Print", "12x18 Poster", "Canvas", "Same-Day Delivery"],
    pricePerCopy: { "4x6 Photo": 25, "6x9 Catalog": 45, "A4": 50, "A3": 90, "12x18 Poster": 140, "24x36 Banner": 380 },
    etaText: "Same Day · 2-3 hrs",
    partnerConnected: true,
  },
  {
    id: "prt-ahmedabad-cg",
    name: "Navrang HD Print & Flex Hub",
    ownerName: "Krunal Shah",
    city: "Ahmedabad",
    area: "CG Road, Navrangpura",
    pincode: "380009",
    address: "102, Saffron Complex, CG Road, Ahmedabad",
    phone: "+91 98980 22310",
    lat: 23.0338,
    lng: 72.5594,
    services: ["Photo Print", "A4 / A3", "Poster & Banner", "Express Pickup"],
    pricePerCopy: { "4x6 Photo": 25, "6x9 Catalog": 40, "A4": 45, "A3": 85, "12x18 Poster": 130, "24x36 Banner": 350 },
    etaText: "Same Day · 3-4 hrs",
    partnerConnected: true,
  },
  {
    id: "prt-mumbai-dadar",
    name: "Metro Pro Photo & Commercial Press",
    ownerName: "Siddharth Kulkarni",
    city: "Mumbai",
    area: "Dadar West",
    pincode: "400028",
    address: "Near Kabutar Khana, Ranade Road, Dadar West, Mumbai",
    phone: "+91 98201 44509",
    lat: 19.0195,
    lng: 72.8424,
    services: ["Photo Print", "Catalog Print", "Canvas", "Instant Courier"],
    pricePerCopy: { "4x6 Photo": 30, "6x9 Catalog": 50, "A4": 55, "A3": 100, "12x18 Poster": 160, "24x36 Banner": 420 },
    etaText: "Express · 2 hrs",
    partnerConnected: true,
  },
  {
    id: "prt-delhi-cp",
    name: "Capital Color Press & Packaging",
    ownerName: "Vikram Malhotra",
    city: "New Delhi",
    area: "Connaught Place / Paharganj",
    pincode: "110055",
    address: "B-22, Chuna Mandi, Near Connaught Place, New Delhi",
    phone: "+91 98110 77812",
    lat: 28.6415,
    lng: 77.2134,
    services: ["Photo Print", "Catalog Print", "A3", "24x36 Banner"],
    pricePerCopy: { "4x6 Photo": 25, "6x9 Catalog": 45, "A4": 50, "A3": 95, "12x18 Poster": 145, "24x36 Banner": 360 },
    etaText: "Same Day · 3 hrs",
    partnerConnected: true,
  },
  {
    id: "prt-jaipur-mi",
    name: "Pink City Heritage Print House",
    ownerName: "Mahendra Singh",
    city: "Jaipur",
    area: "MI Road",
    pincode: "302001",
    address: "45, Panch Batti, MI Road, Jaipur",
    phone: "+91 98290 66104",
    lat: 26.9154,
    lng: 75.8058,
    services: ["Photo Print", "Saree Catalog Print", "A4 / A3", "Poster"],
    pricePerCopy: { "4x6 Photo": 22, "6x9 Catalog": 38, "A4": 45, "A3": 80, "12x18 Poster": 125, "24x36 Banner": 340 },
    etaText: "Same Day · 3-5 hrs",
    partnerConnected: true,
  },
];

const STATUS_LABELS: Record<PrintOrderStatus, string> = {
  pending_cash_approval: "Waiting for App Approval (Cash & Bill Verification)",
  cash_rejected: "Cash/Bill Proof Rejected - Re-upload Required",
  sent_to_printer: "Approved & Sent to Nearby Printer App",
  accepted_by_printer: "Accepted by Printer Shop",
  printing: "Printing in Progress",
  ready_for_delivery: "Print Complete & Quality Checked",
  out_for_delivery: "Out for Delivery / Ready for Pickup",
  delivered: "Delivered to Customer",
  cancelled: "Order Cancelled",
};

function ensureSafeStorePath(): string {
  if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Invalid store path configuration.");
  }
  return STORE_PATH;
}

function loadStore(): PrintStoreData {
  const safePath = ensureSafeStorePath();
  const envKey = process.env.PRINTER_PARTNER_API_KEY?.trim();

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (fs.existsSync(safePath)) {
    try {
      const raw = fs.readFileSync(safePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<PrintStoreData>;
      const partnerKey = envKey || parsed.partnerApiKey || crypto.randomBytes(20).toString("hex");
      return {
        partnerApiKey: partnerKey,
        partnerAppName: parsed.partnerAppName || "Printer Partner App",
        partnerWebhookUrl: parsed.partnerWebhookUrl || "",
        autoForwardApprovedOrders: parsed.autoForwardApprovedOrders ?? true,
        printers: Array.isArray(parsed.printers) && parsed.printers.length > 0 ? parsed.printers : DEFAULT_PRINTERS,
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      };
    } catch (err) {
      console.warn("[PrintBridge] Failed to parse existing store, re-initializing:", err);
    }
  }

  const initial: PrintStoreData = {
    partnerApiKey: envKey || crypto.randomBytes(20).toString("hex"),
    partnerAppName: "Printer Partner App",
    partnerWebhookUrl: "",
    autoForwardApprovedOrders: true,
    printers: DEFAULT_PRINTERS,
    orders: [],
  };
  saveStore(initial);
  return initial;
}

function saveStore(data: PrintStoreData): void {
  const safePath = ensureSafeStorePath();
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(safePath, JSON.stringify(data, null, 2), "utf8");
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

function validateSafeWebhookUrl(rawUrl: string): { valid: boolean; reason?: string } {
  if (!rawUrl.trim()) return { valid: true };
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { valid: false, reason: "Webhook URL must start with https:// or http://" };
    }
    const host = parsed.hostname.toLowerCase();
    const blockedHosts = ["localhost", "127.0.0.1", "0.0.0.0", "::1", "169.254.169.254"];
    if (
      blockedHosts.includes(host) ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.startsWith("169.254.")
    ) {
      return { valid: false, reason: "Private or local network addresses are not allowed for webhook URLs." };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: "Invalid webhook URL format." };
  }
}

function isValidImageDataUrl(val: unknown): boolean {
  if (typeof val !== "string") return false;
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(val.trim()) && val.length < 15_000_000;
}

function safeCompareSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function verifyPartnerAuth(req: Request, store: PrintStoreData): boolean {
  const headerKey =
    (req.headers["x-partner-key"] as string) ||
    ((req.headers.authorization || "").startsWith("Bearer ")
      ? (req.headers.authorization || "").slice(7)
      : "");
  if (!headerKey) return false;
  return safeCompareSecret(headerKey.trim(), store.partnerApiKey);
}

async function dispatchOrderToPartnerWebhook(
  order: PrintOrder,
  printer: PrinterShop | undefined,
  store: PrintStoreData
): Promise<{ delivered: boolean; error?: string }> {
  const targetUrl = (printer?.webhookUrl || store.partnerWebhookUrl || "").trim();
  if (!targetUrl) {
    // No external webhook configured yet; order remains queued for partner polling at GET /api/partner/orders
    return { delivered: false };
  }

  const check = validateSafeWebhookUrl(targetUrl);
  if (!check.valid) {
    return { delivered: false, error: check.reason };
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(targetUrl, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "X-Partner-Key": store.partnerApiKey,
        "X-Webhook-Event": "print_order.approved",
      },
      body: JSON.stringify({
        event: "print_order.approved",
        orderId: order.id,
        printerId: order.printerId,
        printerName: order.printerName,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        deliveryType: order.deliveryType,
        deliveryAddress: order.deliveryAddress,
        pincode: order.pincode,
        paperSize: order.paperSize,
        paperFinish: order.paperFinish,
        copies: order.copies,
        estimatedPrice: order.estimatedPrice,
        paymentMethod: order.paymentMethod,
        approvalStatus: order.approvalStatus,
        imageDataUrl: order.imageDataUrl,
        statusCallbackUrl: "/api/partner/orders/" + order.id + "/status",
        createdAt: order.createdAt,
      }),
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      return { delivered: false, error: `Partner app webhook responded with HTTP ${res.status}` };
    }
    return { delivered: true };
  } catch (err: any) {
    return { delivered: false, error: err?.message || "Failed to reach printer partner webhook" };
  }
}

export function registerPrintBridgeRoutes(app: Express): void {
  // List nearby printers (supports lat/lng distance sorting, city/pincode search)
  app.get("/api/printers", (req: Request, res: Response) => {
    const store = loadStore();
    const q = String(req.query.q || "").trim().toLowerCase();
    const lat = req.query.lat ? Number(req.query.lat) : NaN;
    const lng = req.query.lng ? Number(req.query.lng) : NaN;

    let list = store.printers.map((p) => {
      const distanceKm =
        !Number.isNaN(lat) && !Number.isNaN(lng) ? haversineKm(lat, lng, p.lat, p.lng) : undefined;
      return { ...p, distanceKm };
    });

    if (q) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.city.toLowerCase().includes(q) ||
          p.area.toLowerCase().includes(q) ||
          p.pincode.toLowerCase().includes(q)
      );
    }

    if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
      list.sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));
    }

    res.json({ printers: list });
  });

  // Create a new print order
  app.post("/api/print-orders", async (req: Request, res: Response) => {
    try {
      const store = loadStore();
      const {
        userId = "guest",
        userEmail = "",
        customerName,
        customerPhone,
        deliveryType = "delivery",
        deliveryAddress = "",
        pincode = "",
        printerId,
        paperSize = "A4",
        paperFinish = "Glossy Photo",
        copies = 1,
        imageDataUrl,
        paymentMethod = "cash",
        cashAmount,
        cashBillPhoto,
        cashNote = "",
        cashConfirmedByUser = false,
        upiTransactionRef = "",
      } = req.body || {};

      if (!customerName || typeof customerName !== "string" || customerName.trim().length < 2) {
        return res.status(400).json({ error: "Customer name is required." });
      }
      if (!customerPhone || typeof customerPhone !== "string" || customerPhone.trim().length < 7) {
        return res.status(400).json({ error: "Valid phone number is required." });
      }
      if (deliveryType === "delivery" && (!deliveryAddress || String(deliveryAddress).trim().length < 5)) {
        return res.status(400).json({ error: "Delivery address is required for home delivery." });
      }
      if (!isValidImageDataUrl(imageDataUrl)) {
        return res.status(400).json({ error: "Valid generated print image is required." });
      }

      const printer = store.printers.find((p) => p.id === printerId);
      if (!printer) {
        return res.status(404).json({ error: "Selected nearby printer was not found." });
      }

      const safeCopies = Math.max(1, Math.min(500, Number(copies) || 1));
      const unitPrice = printer.pricePerCopy[paperSize] || 50;
      const estimatedPrice = unitPrice * safeCopies;

      const isCash = paymentMethod === "cash";
      if (isCash) {
        if (!isValidImageDataUrl(cashBillPhoto)) {
          return res.status(400).json({
            error: "Cash payment confirm karne ke liye bill aur cash ka photo upload/click karna zaroori hai.",
          });
        }
        if (!cashConfirmedByUser) {
          return res.status(400).json({
            error: "Please check the confirmation box verifying your cash/bill photo.",
          });
        }
      } else {
        if (!upiTransactionRef || String(upiTransactionRef).trim().length < 4) {
          return res.status(400).json({ error: "UPI / Online reference ID is required." });
        }
      }

      const now = new Date().toISOString();
      const orderId = `PRT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

      const initialStatus: PrintOrderStatus = isCash ? "pending_cash_approval" : "sent_to_printer";
      const timeline: OrderTimelineEntry[] = [
        {
          status: initialStatus,
          label: STATUS_LABELS[initialStatus],
          note: isCash
            ? "Cash & bill photo uploaded. Waiting for app approval before sending order to printer."
            : `UPI Ref (${String(upiTransactionRef).trim()}) verified and dispatched to ${printer.name}.`,
          timestamp: now,
          actor: "customer",
        },
      ];

      const newOrder: PrintOrder = {
        id: orderId,
        userId: String(userId).slice(0, 128),
        userEmail: String(userEmail).slice(0, 160),
        customerName: customerName.trim().slice(0, 100),
        customerPhone: customerPhone.trim().slice(0, 30),
        deliveryType: deliveryType === "pickup" ? "pickup" : "delivery",
        deliveryAddress: String(deliveryAddress).trim().slice(0, 400),
        pincode: String(pincode).trim().slice(0, 12),
        printerId: printer.id,
        printerName: printer.name,
        printerCity: printer.city,
        printerArea: printer.area,
        printerPhone: printer.phone,
        paperSize: String(paperSize).slice(0, 40),
        paperFinish: String(paperFinish).slice(0, 50),
        copies: safeCopies,
        estimatedPrice,
        imageDataUrl,
        paymentMethod: isCash ? "cash" : "upi",
        cashAmount: isCash ? Number(cashAmount) || estimatedPrice : undefined,
        cashBillPhoto: isCash ? cashBillPhoto : undefined,
        cashNote: isCash ? String(cashNote).trim().slice(0, 300) : undefined,
        cashConfirmedByUser: Boolean(cashConfirmedByUser),
        upiTransactionRef: !isCash ? String(upiTransactionRef).trim().slice(0, 80) : undefined,
        approvalStatus: isCash ? "pending" : "not_required",
        status: initialStatus,
        webhookDelivered: false,
        timeline,
        createdAt: now,
        updatedAt: now,
      };

      // Only dispatch immediately if NOT pending cash approval
      if (!isCash && store.autoForwardApprovedOrders) {
        const dispatch = await dispatchOrderToPartnerWebhook(newOrder, printer, store);
        newOrder.webhookDelivered = dispatch.delivered;
        newOrder.webhookLastError = dispatch.error;
      }

      store.orders.unshift(newOrder);
      saveStore(store);

      res.status(201).json({ order: newOrder });
    } catch (err: any) {
      console.error("[PrintBridge] Order creation error:", err);
      res.status(500).json({ error: err.message || "Failed to place print order." });
    }
  });

  // List print orders (filterable by userId / email or all for admin)
  app.get("/api/print-orders", (req: Request, res: Response) => {
    const store = loadStore();
    const userId = String(req.query.userId || "").trim();
    const includeAll = req.query.scope === "all";

    let orders = store.orders;
    if (!includeAll && userId) {
      orders = orders.filter((o) => o.userId === userId);
    }
    res.json({ orders });
  });

  // Re-upload Cash & Bill Photo Proof when order is pending or rejected
  app.post("/api/print-orders/:id/cash-proof", (req: Request, res: Response) => {
    const store = loadStore();
    const order = store.orders.find((o) => o.id === req.params.id);
    if (!order) return res.status(404).json({ error: "Print order not found." });

    if (order.status !== "pending_cash_approval" && order.status !== "cash_rejected") {
      return res.status(400).json({ error: "Cash proof can only be updated before app approval." });
    }

    const { cashBillPhoto, cashAmount, cashNote = "" } = req.body || {};
    if (!isValidImageDataUrl(cashBillPhoto)) {
      return res.status(400).json({ error: "Valid bill and cash photo is required." });
    }

    const now = new Date().toISOString();
    order.cashBillPhoto = cashBillPhoto;
    if (cashAmount) order.cashAmount = Number(cashAmount) || order.estimatedPrice;
    order.cashNote = String(cashNote).trim().slice(0, 300);
    order.cashConfirmedByUser = true;
    order.approvalStatus = "pending";
    order.status = "pending_cash_approval";
    order.updatedAt = now;
    order.timeline.push({
      status: "pending_cash_approval",
      label: STATUS_LABELS.pending_cash_approval,
      note: "Updated cash & bill photo submitted for app approval.",
      timestamp: now,
      actor: "customer",
    });

    saveStore(store);
    res.json({ order });
  });

  // App Approval Gate: Approve or Reject Cash & Bill Proof BEFORE dispatching to Printer Partner App
  app.post("/api/print-orders/:id/approve-cash", async (req: Request, res: Response) => {
    try {
      const store = loadStore();
      const order = store.orders.find((o) => o.id === req.params.id);
      if (!order) return res.status(404).json({ error: "Print order not found." });

      const { decision, note = "", reviewerEmail = "App Verifier" } = req.body || {};
      if (decision !== "approved" && decision !== "rejected") {
        return res.status(400).json({ error: "Decision must be 'approved' or 'rejected'." });
      }

      if (order.paymentMethod !== "cash") {
        return res.status(400).json({ error: "Only cash payment orders require cash/bill approval." });
      }

      const now = new Date().toISOString();
      order.approvedAt = now;
      order.approvedBy = String(reviewerEmail).slice(0, 120);
      order.approvalNote = String(note).trim().slice(0, 300);
      order.updatedAt = now;

      if (decision === "rejected") {
        order.approvalStatus = "rejected";
        order.status = "cash_rejected";
        order.timeline.push({
          status: "cash_rejected",
          label: STATUS_LABELS.cash_rejected,
          note: order.approvalNote || "Bill or cash photo unclear. Please re-click and submit again.",
          timestamp: now,
          actor: "app_approval",
        });
        saveStore(store);
        return res.json({ order });
      }

      // Approved -> Release order to Printer Partner App
      order.approvalStatus = "approved";
      order.status = "sent_to_printer";
      order.timeline.push({
        status: "sent_to_printer",
        label: STATUS_LABELS.sent_to_printer,
        note: `Cash & bill verified (${order.approvedBy}). Order released and sent to ${order.printerName}.`,
        timestamp: now,
        actor: "app_approval",
      });

      const printer = store.printers.find((p) => p.id === order.printerId);
      if (store.autoForwardApprovedOrders) {
        const dispatch = await dispatchOrderToPartnerWebhook(order, printer, store);
        order.webhookDelivered = dispatch.delivered;
        order.webhookLastError = dispatch.error;
      }

      saveStore(store);
      res.json({ order });
    } catch (err: any) {
      res.status(500).json({ error: err.message || "Approval update failed." });
    }
  });

  // Partner App Configuration & Integration Docs (used by owner to connect their second Printer App)
  app.get("/api/partner/config", (_req: Request, res: Response) => {
    const store = loadStore();
    const k = store.partnerApiKey;
    const masked = k.length > 10 ? `${k.slice(0, 6)}••••••${k.slice(-4)}` : "••••";
    res.json({
      partnerAppName: store.partnerAppName,
      partnerWebhookUrl: store.partnerWebhookUrl,
      autoForwardApprovedOrders: store.autoForwardApprovedOrders,
      partnerKeyPreview: masked,
      partnerApiKey: k,
    });
  });

  app.post("/api/partner/config", (req: Request, res: Response) => {
    const store = loadStore();
    const { partnerWebhookUrl, partnerAppName, autoForwardApprovedOrders, regenerateKey } = req.body || {};

    if (typeof partnerWebhookUrl === "string") {
      const check = validateSafeWebhookUrl(partnerWebhookUrl);
      if (!check.valid) {
        return res.status(400).json({ error: check.reason });
      }
      store.partnerWebhookUrl = partnerWebhookUrl.trim();
    }
    if (typeof partnerAppName === "string" && partnerAppName.trim()) {
      store.partnerAppName = partnerAppName.trim().slice(0, 80);
    }
    if (typeof autoForwardApprovedOrders === "boolean") {
      store.autoForwardApprovedOrders = autoForwardApprovedOrders;
    }
    if (regenerateKey === true && !process.env.PRINTER_PARTNER_API_KEY) {
      store.partnerApiKey = crypto.randomBytes(20).toString("hex");
    }

    saveStore(store);
    const k = store.partnerApiKey;
    res.json({
      partnerAppName: store.partnerAppName,
      partnerWebhookUrl: store.partnerWebhookUrl,
      autoForwardApprovedOrders: store.autoForwardApprovedOrders,
      partnerKeyPreview: `${k.slice(0, 6)}••••••${k.slice(-4)}`,
      partnerApiKey: k,
    });
  });

  // === EXTERNAL PRINTER PARTNER APP APIs (For User's Second App) ===

  // Register/Connect a Printer Shop from the external Printer App
  app.post("/api/partner/printers/register", (req: Request, res: Response) => {
    const store = loadStore();
    if (!verifyPartnerAuth(req, store)) {
      return res.status(401).json({ error: "Unauthorized: Invalid x-partner-key header." });
    }

    const { id, name, ownerName, city, area, pincode, address, phone, lat, lng, services, webhookUrl, etaText } =
      req.body || {};

    if (!name || !city || !phone) {
      return res.status(400).json({ error: "Printer name, city, and phone are required." });
    }
    if (webhookUrl) {
      const check = validateSafeWebhookUrl(String(webhookUrl));
      if (!check.valid) return res.status(400).json({ error: check.reason });
    }

    const printerId = id ? String(id).slice(0, 64) : `prt-partner-${Date.now()}`;
    const shop: PrinterShop = {
      id: printerId,
      name: String(name).trim().slice(0, 120),
      ownerName: String(ownerName || "Partner Shop").trim().slice(0, 80),
      city: String(city).trim().slice(0, 60),
      area: String(area || city).trim().slice(0, 80),
      pincode: String(pincode || "").trim().slice(0, 12),
      address: String(address || `${area || ""}, ${city}`).trim().slice(0, 200),
      phone: String(phone).trim().slice(0, 30),
      lat: Number(lat) || 21.1702,
      lng: Number(lng) || 72.8311,
      services: Array.isArray(services) && services.length > 0 ? services.slice(0, 10) : ["Photo Print", "A4 / A3", "Poster"],
      pricePerCopy: { "4x6 Photo": 25, "6x9 Catalog": 45, "A4": 50, "A3": 90, "12x18 Poster": 140, "24x36 Banner": 380 },
      etaText: String(etaText || "Same Day · 2-3 hrs").slice(0, 40),
      partnerConnected: true,
      webhookUrl: webhookUrl ? String(webhookUrl).trim() : undefined,
    };

    const existingIdx = store.printers.findIndex((p) => p.id === printerId);
    if (existingIdx >= 0) {
      store.printers[existingIdx] = shop;
    } else {
      store.printers.unshift(shop);
    }

    saveStore(store);
    res.status(201).json({ printer: shop });
  });

  // External Printer App polls ONLY approved & released orders
  app.get("/api/partner/orders", (req: Request, res: Response) => {
    const store = loadStore();
    if (!verifyPartnerAuth(req, store)) {
      return res.status(401).json({ error: "Unauthorized: Invalid x-partner-key header." });
    }

    const printerId = String(req.query.printerId || "").trim();
    let released = store.orders.filter(
      (o) => o.status !== "pending_cash_approval" && o.status !== "cash_rejected"
    );
    if (printerId) {
      released = released.filter((o) => o.printerId === printerId);
    }

    res.json({ orders: released });
  });

  // External Printer App (or Partner Status Sync) updates order lifecycle status
  const handleStatusUpdate = (req: Request, res: Response) => {
    const store = loadStore();
    const isPartnerKeyValid = verifyPartnerAuth(req, store);
    const { status, note = "", trackingCode = "" } = req.body || {};

    if (!isPartnerKeyValid) {
      return res.status(401).json({ error: "Unauthorized: Invalid x-partner-key header." });
    }

    const order = store.orders.find((o) => o.id === req.params.id);
    if (!order) return res.status(404).json({ error: "Order not found." });

    if (order.status === "pending_cash_approval" || order.status === "cash_rejected") {
      return res.status(403).json({
        error: "Order is locked awaiting Cash/Bill App Approval. Printer cannot start until approved.",
      });
    }

    const allowedStatuses: PrintOrderStatus[] = [
      "accepted_by_printer",
      "printing",
      "ready_for_delivery",
      "out_for_delivery",
      "delivered",
      "cancelled",
    ];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ error: "Invalid print order status." });
    }

    const now = new Date().toISOString();
    order.status = status;
    if (trackingCode) order.trackingCode = String(trackingCode).trim().slice(0, 80);
    order.updatedAt = now;
    order.timeline.push({
      status,
      label: STATUS_LABELS[status],
      note: String(note).trim().slice(0, 300) || `Status updated to ${STATUS_LABELS[status]} by printer partner.`,
      timestamp: now,
      actor: "printer_partner",
    });

    saveStore(store);
    res.json({ order });
  };

  app.patch("/api/partner/orders/:id/status", handleStatusUpdate);
  app.post("/api/partner/orders/:id/status", handleStatusUpdate);
}
