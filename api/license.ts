import {
  handleActivateLicense,
  handleCreateLicenseOrder,
  handleGetDeviceInfo,
  handleGetLicensePlans,
  handleVerifyLicensePayment,
  handleVerifyLicenseSession,
} from "../serverLicensePayments";

function normalizeBody(req: any): void {
  if (typeof req.body === "string") {
    try {
      req.body = req.body.trim() ? JSON.parse(req.body) : {};
    } catch {
      req.body = {};
    }
  } else if (!req.body) {
    req.body = {};
  }
}

function resolveAction(req: any): string {
  const queryAction = req?.query?.action;
  if (typeof queryAction === "string" && queryAction.trim()) {
    return queryAction.trim().replace(/^\/+|\/+$/g, "").toLowerCase();
  }
  if (Array.isArray(queryAction) && queryAction.length > 0) {
    return String(queryAction[0]).trim().replace(/^\/+|\/+$/g, "").toLowerCase();
  }

  const rawUrl = String(req?.url || "");
  const pathname = rawUrl.split("?")[0] || "";
  const match = pathname.match(/\/api\/license\/([^/?#]+)/i);
  if (match && match[1]) {
    return match[1].trim().toLowerCase();
  }
  return "";
}

export default async function handler(req: any, res: any) {
  normalizeBody(req);
  const method = String(req.method || "GET").toUpperCase();
  const action = resolveAction(req);

  if (action === "plans") {
    if (method !== "GET") {
      return res.status(405).json({ error: "Method not allowed" });
    }
    return handleGetLicensePlans(req, res);
  }

  if (action === "device-info") {
    if (method !== "GET") {
      return res.status(405).json({ error: "Method not allowed" });
    }
    return handleGetDeviceInfo(req, res);
  }

  if (action === "activate") {
    if (method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }
    return handleActivateLicense(req, res);
  }

  if (action === "verify-session") {
    if (method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }
    return handleVerifyLicenseSession(req, res);
  }

  if (action === "create-order") {
    if (method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }
    return await handleCreateLicenseOrder(req, res);
  }

  if (action === "verify-payment") {
    if (method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }
    return await handleVerifyLicensePayment(req, res);
  }

  return res.status(404).json({ error: "License endpoint not found." });
}
