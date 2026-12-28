import fs from "fs";
import os from "os";
import path from "path";
import { GoogleGenAI } from "@google/genai";

function cleanString(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

function getClientIp(req: any): string {
  const forwarded = req?.headers?.["x-forwarded-for"];
  let rawIp = "";
  if (typeof forwarded === "string" && forwarded.trim()) {
    rawIp = forwarded.split(",")[0].trim();
  } else if (Array.isArray(forwarded) && forwarded.length > 0) {
    rawIp = String(forwarded[0]).split(",")[0].trim();
  } else if (
    typeof req?.headers?.["x-real-ip"] === "string" &&
    req.headers["x-real-ip"].trim()
  ) {
    rawIp = req.headers["x-real-ip"].trim();
  } else {
    rawIp = req?.ip || req?.socket?.remoteAddress || "unknown";
  }
  rawIp = rawIp.replace(/^::ffff:/i, "");
  if (rawIp === "::1") rawIp = "127.0.0.1";
  return rawIp.slice(0, 64) || "unknown";
}

function isValidLicenseFormat(key: string): boolean {
  const known = new Set([
    "OPENIMAGE-PRO-2026-LIFE",
    "OPENIMAGE-VIP-MURA-2026",
    "OPENIMAGE-ANNUAL-ULTRA",
    "OPENIMAGE-MONTHLY-PASS",
    "TRIAL-5DAYS-OPENIMAGE",
    "TRIAL-7DAYS-OPENIMAGE",
  ]);
  if (known.has(key)) return true;
  return /^OI-(PRO|ANNUAL|LIFETIME|STUDIO|TRIAL)-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(key);
}

function checkServerlessComputerLock(req: any): {
  allowed: boolean;
  expired?: boolean;
  cancelled?: boolean;
  error?: string;
} {
  const licenseKey = cleanString(
    req.headers?.["x-license-key"],
    128
  ).toUpperCase();
  const deviceId = cleanString(req.headers?.["x-device-id"], 128);
  const deviceFingerprint = cleanString(
    req.headers?.["x-device-fingerprint"],
    128
  );
  const headerExpiresAt = cleanString(req.headers?.["x-license-expires-at"], 128);
  const headerLicenseType = cleanString(req.headers?.["x-license-type"], 32).toLowerCase();

  if (!licenseKey || !isValidLicenseFormat(licenseKey)) {
    return {
      allowed: false,
      error:
        "Active single-computer license required. Please activate or purchase a license first.",
    };
  }
  if (
    !deviceId ||
    deviceId.length < 6 ||
    !deviceFingerprint ||
    deviceFingerprint.length < 6
  ) {
    return {
      allowed: false,
      error:
        "Computer identity verification failed. Please reload the page and try again.",
    };
  }

  const isTrialKey = licenseKey.startsWith("OI-TRIAL-") || licenseKey.startsWith("TRIAL-") || headerLicenseType === "trial";

  if (headerExpiresAt && headerExpiresAt !== "never") {
    const hdrExpMs = Date.parse(headerExpiresAt);
    if (!Number.isNaN(hdrExpMs) && hdrExpMs <= Date.now()) {
      return {
        allowed: false,
        expired: true,
        error: isTrialKey
          ? "Aapka 5-Day Free Trial khatam ho chuka hai aur app automatically lock ho gaya hai. Continue karne ke liye license plan kharidein."
          : "Aapka license expire ho chuka hai aur app lock ho gaya hai. Kripya renew karein.",
      };
    }
  }

  try {
    const dataDir = path.resolve(os.tmpdir(), "ai-openimage-data");
    const storePath = path.resolve(dataDir, "license_orders.json");
    if (storePath.startsWith(dataDir + path.sep) && fs.existsSync(storePath)) {
      const parsed = JSON.parse(fs.readFileSync(storePath, "utf8"));
      const existing = parsed?.bindings?.[licenseKey];
      if (parsed?.cancelledKeys?.[licenseKey] || existing?.cancelledAt) {
        return {
          allowed: false,
          cancelled: true,
          error:
            "Aapka subscription cancel ho chuka hai aur app lock hai. Continue karne ke liye naya license activate karein.",
        };
      }
      if (existing?.expiresAt && existing.expiresAt !== "never") {
        const expMs = Date.parse(existing.expiresAt);
        if (!Number.isNaN(expMs) && expMs <= Date.now()) {
          return {
            allowed: false,
            expired: true,
            error:
              existing.licenseType === "trial"
                ? "Aapka 5-Day Free Trial khatam ho chuka hai aur app automatically lock ho gaya hai. Continue karne ke liye license plan kharidein."
                : "Aapka license expire ho chuka hai aur app lock ho gaya hai. Kripya renew karein.",
          };
        }
      }
      const clientIp = getClientIp(req);
      if (
        existing &&
        (existing.boundIp !== clientIp ||
          existing.boundDeviceId !== deviceId ||
          existing.boundFingerprint !== deviceFingerprint)
      ) {
        return {
          allowed: false,
          error: `Ye license pehle se kisi aur computer par active hai (${
            existing.boundLabel || "Authorized PC"
          }). Ek license sirf ek hi computer aur IP address par chalega.`,
        };
      }
    }
  } catch {}

  return { allowed: true };
}

export default async function handler(req: any, res: any) {
  if (String(req.method || "").toUpperCase() !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const guard = checkServerlessComputerLock(req);
    if (!guard.allowed) {
      return res.status(403).json({
        error: guard.error,
        code: "LICENSE_DEVICE_LOCKED",
        expired: Boolean(guard.expired),
        cancelled: Boolean(guard.cancelled),
      });
    }

    const body =
      typeof req.body === "string"
        ? JSON.parse(req.body || "{}")
        : req.body || {};

    const { task, customApiKey } = body;
    const serverApiKey =
      typeof customApiKey === "string" && customApiKey.trim() !== "PROXY"
        ? customApiKey.trim()
        : "";

    if (!serverApiKey || serverApiKey.length < 15) {
      return res.status(401).json({
        error: "Gemini API key required. Please add your Gemini API key first.",
        code: "API_KEY_REQUIRED",
      });
    }

    const ai = new GoogleGenAI({
      apiKey: serverApiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });

    const mapGeminiError = (err: any) => {
      const raw = err?.message || "Gemini AI request failed.";
      if (raw.includes("reported as leaked")) {
        return {
          status: 403,
          error:
            "Ye Gemini API key Google ne block kar di hai kyunki ye key leak ho chuki thi. Kripya Google AI Studio se nayi key banakar save karein.",
        };
      }
      if (
        raw.includes("API_KEY_INVALID") ||
        raw.includes("API key not valid")
      ) {
        return {
          status: 401,
          error:
            "Aapki Gemini API key invalid ya expire ho chuki hai. Kripya sahi Gemini API key save karein.",
        };
      }
      if (raw.includes("PERMISSION_DENIED")) {
        return {
          status: 403,
          error:
            "Is Gemini API key par permission denied hai. Kripya Google AI Studio se nayi key banayein.",
        };
      }
      if (
        raw.includes("quota") ||
        raw.includes("429") ||
        raw.includes("RESOURCE_EXHAUSTED") ||
        raw.includes("billed users")
      ) {
        return {
          status: 429,
          error:
            "Is AI feature ke liye aapke Google AI Studio project par Billing enable ya active quota hona zaroori hai.",
        };
      }
      return { status: 500, error: raw };
    };

    if (task === "enhance-prompt") {
      const promptIdea = String(body?.prompt || "").trim();
      if (!promptIdea) {
        return res.status(400).json({ error: "Prompt text is required." });
      }
      const models = [
        "gemini-2.5-flash",
        "gemini-4-hydrogen",
        "gemini-3.1-pro-preview",
        "gemini-flash-latest",
      ];
      let lastErr: any = null;
      for (const m of models) {
        try {
          const r = await ai.models.generateContent({
            model: m,
            contents: `User idea: ${promptIdea}`,
            config: {
              systemInstruction:
                "You are the AI Fashion Architect for a high-end fashion app. Turn the user idea into a 'Cinematic Masterpiece Prompt' optimized for fashion image generation. Describe lighting, camera angle, fabric texture, and model pose under 100 words. Output only the final refined prompt.",
            },
          });
          if (r.text) {
            return res.json({ text: r.text.trim() });
          }
        } catch (e: any) {
          lastErr = e;
          const msg = e?.message || "";
          if (
            msg.includes("reported as leaked") ||
            msg.includes("API_KEY_INVALID") ||
            msg.includes("PERMISSION_DENIED")
          ) {
            break;
          }
        }
      }
      const mapped = mapGeminiError(lastErr);
      return res.status(mapped.status).json({ error: mapped.error });
    }

    if (task === "fashion-prompt") {
      const instructionText = String(body?.instructionText || "");
      const parts = Array.isArray(body?.parts) ? body.parts : [];
      if (!instructionText) {
        return res
          .status(400)
          .json({ error: "instructionText is required." });
      }
      const models = [
        "gemini-2.5-flash",
        "gemini-4-hydrogen",
        "gemini-3.7-flash",
        "gemini-3.5-flash",
        "gemini-flash-latest",
      ];
      let lastErr: any = null;
      for (const m of models) {
        try {
          const r = await ai.models.generateContent({
            model: m,
            contents: { parts: [{ text: instructionText }, ...parts] },
          });
          if (r.text) {
            return res.json({ text: r.text.trim(), modelUsed: m });
          }
        } catch (e: any) {
          lastErr = e;
          const msg = e?.message || "";
          if (
            msg.includes("reported as leaked") ||
            msg.includes("API_KEY_INVALID") ||
            msg.includes("PERMISSION_DENIED")
          ) {
            break;
          }
        }
      }
      const mapped = mapGeminiError(lastErr);
      return res.status(mapped.status).json({ error: mapped.error });
    }

    if (task === "analyze-video") {
      const videoDataUrl = String(body?.videoDataUrl || "");
      const question = String(body?.question || "").trim();
      const matches = videoDataUrl.match(
        /^data:([A-Za-z0-9-+\/]+);base64,(.+)$/
      );
      if (!matches || !question) {
        return res
          .status(400)
          .json({ error: "Valid video file and question are required." });
      }
      const models = [
        "gemini-2.5-flash",
        "gemini-4-hydrogen",
        "gemini-3.1-pro-preview",
        "gemini-flash-latest",
      ];
      let lastErr: any = null;
      for (const m of models) {
        try {
          const r = await ai.models.generateContent({
            model: m,
            contents: {
              parts: [
                { inlineData: { mimeType: matches[1], data: matches[2] } },
                { text: question },
              ],
            },
          });
          if (r.text) {
            return res.json({ text: r.text.trim() });
          }
        } catch (e: any) {
          lastErr = e;
          const msg = e?.message || "";
          if (
            msg.includes("reported as leaked") ||
            msg.includes("API_KEY_INVALID") ||
            msg.includes("PERMISSION_DENIED")
          ) {
            break;
          }
        }
      }
      const mapped = mapGeminiError(lastErr);
      return res.status(mapped.status).json({ error: mapped.error });
    }

    if (task === "generate-video") {
      const prompt = String(body?.prompt || "").trim();
      const image = body?.image;
      const videoModels = [
        "veo-3.1-lite-generate-preview",
        "veo-3.1-generate-preview",
        "veo-2.0-generate-001",
      ];
      let lastErr: any = null;
      for (const vm of videoModels) {
        try {
          const op = await ai.models.generateVideos({
            model: vm,
            prompt,
            image: image?.data
              ? {
                  imageBytes: image.data,
                  mimeType: image.mimeType || "image/jpeg",
                }
              : undefined,
            config: {
              numberOfVideos: 1,
              resolution: "720p",
              aspectRatio: "9:16",
            },
          });
          return res.json({ operation: op, modelUsed: vm });
        } catch (e: any) {
          lastErr = e;
          const msg = e?.message || "";
          if (
            msg.includes("reported as leaked") ||
            msg.includes("API_KEY_INVALID") ||
            msg.includes("PERMISSION_DENIED")
          ) {
            break;
          }
        }
      }
      const mapped = mapGeminiError(lastErr);
      return res.status(mapped.status).json({ error: mapped.error });
    }

    if (task === "poll-video") {
      const operation = body?.operation;
      if (!operation) {
        return res.status(400).json({ error: "Video operation is required." });
      }
      const updatedOp = await ai.operations.getVideosOperation({ operation });
      if (!updatedOp.done) {
        return res.json({ done: false, operation: updatedOp });
      }
      const downloadLink =
        updatedOp.response?.generatedVideos?.[0]?.video?.uri;
      if (!downloadLink) {
        return res.status(500).json({
          error:
            "Video generation completed but no video file URL was returned.",
        });
      }
      const vidRes = await fetch(downloadLink, {
        headers: { "x-goog-api-key": serverApiKey },
      });
      if (!vidRes.ok) {
        return res.status(vidRes.status).json({
          error: `Failed to download generated video (HTTP ${vidRes.status}).`,
        });
      }
      const buf = Buffer.from(await vidRes.arrayBuffer());
      const mime = vidRes.headers.get("content-type") || "video/mp4";
      return res.json({
        done: true,
        videoDataUrl: `data:${mime};base64,${buf.toString("base64")}`,
      });
    }

    return res.status(400).json({ error: "Unknown gemini-task action." });
  } catch (err: any) {
    return res.status(500).json({
      error: err?.message || "Failed to execute Gemini AI task.",
    });
  }
}
