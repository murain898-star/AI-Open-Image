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
  } else if (typeof req?.headers?.["x-real-ip"] === "string" && req.headers["x-real-ip"].trim()) {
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
  const licenseKey = cleanString(req.headers?.["x-license-key"], 128).toUpperCase();
  const deviceId = cleanString(req.headers?.["x-device-id"], 128);
  const deviceFingerprint = cleanString(req.headers?.["x-device-fingerprint"], 128);
  const headerExpiresAt = cleanString(req.headers?.["x-license-expires-at"], 128);
  const headerLicenseType = cleanString(req.headers?.["x-license-type"], 32).toLowerCase();

  if (!licenseKey || !isValidLicenseFormat(licenseKey)) {
    return {
      allowed: false,
      error: "Active single-computer license required. Please activate or purchase a license first.",
    };
  }
  if (!deviceId || deviceId.length < 6 || !deviceFingerprint || deviceFingerprint.length < 6) {
    return {
      allowed: false,
      error: "Computer identity verification failed. Please reload the page and try again.",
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
          error: "Aapka subscription cancel ho chuka hai aur app lock hai. Continue karne ke liye naya license activate karein.",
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
          error: `Ye license pehle se kisi aur computer par active hai (${existing.boundLabel || "Authorized PC"}). Ek license sirf ek hi computer aur IP address par chalega.`,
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

    const {
      prompt,
      userPrompt = "",
      parts = [],
      aspectRatio = "3:4",
      imageSize,
      quality,
      gender = "Female",
      garmentType = "Auto",
      pose = "Standing",
      background = "Studio",
      studioMode = "fashion",
      productCategory = "Auto",
      shotStyle = "Commercial Studio",
      lighting = "Softbox Daylight",
      customApiKey,
    } = body;

    const serverApiKey =
      typeof customApiKey === "string" && customApiKey.trim() !== "PROXY"
        ? customApiKey.trim()
        : "";

    if (!serverApiKey || serverApiKey.length < 15) {
      return res.status(401).json({
        error:
          "Gemini API key required. Please add your Gemini API key before generating images.",
        code: "API_KEY_REQUIRED",
      });
    }

    const rawSize = String(imageSize || quality || "4K").trim().toUpperCase();
    let requestedSize: "1K" | "2K" | "4K" | "8K" = "4K";
    if (rawSize === "8K" || rawSize.includes("GIGAPIXEL") || rawSize.includes("PRINT")) {
      requestedSize = "8K";
    } else if (rawSize === "4K" || rawSize === "ULTRA") {
      requestedSize = "4K";
    } else if (rawSize === "2K" || rawSize === "HD" || rawSize === "FHD") {
      requestedSize = "2K";
    } else if (rawSize === "1K" || rawSize === "STANDARD" || rawSize.includes("LOW")) {
      requestedSize = "1K";
    }

    const validRatios = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"];
    const supportedRatio = validRatios.includes(aspectRatio) ? aspectRatio : "3:4";
    const normalizedMode =
      studioMode === "product" || studioMode === "custom" ? studioMode : "fashion";
    const imageParts = (parts || []).filter(
      (p: any) => p && p.inlineData && p.inlineData.data
    );

    const aiBeta = new GoogleGenAI({
      apiKey: serverApiKey,
      apiVersion: "v1beta",
      httpOptions: {
        timeout: 300_000,
        headers: { "User-Agent": "aistudio-build" },
      },
    });

    const promptLines: string[] = [];
    if (imageParts.length > 0) {
      promptLines.push(
        normalizedMode === "fashion"
          ? `STRICT REFERENCE MATCHING: Recreate the exact garment/outfit shown in the uploaded photo(s) faithfully — preserve the EXACT color shade, fabric weave and texture, print/embroidery motifs, zari/work density, border width and design, neckline, sleeves, bottom wear, dupatta, and any uploaded model face or background scene. Do NOT substitute with a different outfit or color.`
          : `STRICT PRODUCT/SUBJECT MATCHING: Preserve the exact uploaded product/subject shape, proportions, colors, material finish, logo, label text, and details faithfully. Follow the uploaded background/secondary references cleanly.`
      );
    }
    if (String(prompt || "").trim()) {
      promptLines.push(String(prompt).trim());
    } else if (normalizedMode === "fashion") {
      const gLabel =
        garmentType && garmentType !== "Auto"
          ? garmentType
          : imageParts.length > 0
            ? "exact garment from uploaded photo"
            : "fashion outfit";
      promptLines.push(
        `Photorealistic ${String(gender).toLowerCase()} fashion model wearing ${gLabel}, pose: ${pose}, background: ${background}.`
      );
    } else {
      const cat =
        productCategory && productCategory !== "Auto" ? `${productCategory} ` : "";
      promptLines.push(
        `Photorealistic commercial ${cat}studio photograph. Style: ${shotStyle}. Lighting: ${lighting}.`
      );
    }
    if (String(userPrompt || "").trim() && !String(prompt || "").includes(String(userPrompt).trim())) {
      promptLines.push(`User Exact Requirements: ${String(userPrompt).trim()}`);
    }
    promptLines.push(
      `Render as an authentic high-resolution DSLR photograph with natural skin texture, crisp fabric/surface details, realistic lighting and shadows, and zero illustration, cartoon, or 3D render artifacts.`
    );
    const finalStudioPrompt = promptLines.join("\n");

    const interactionInput: any[] = [];
    for (const p of parts || []) {
      if (p?.inlineData?.data) {
        interactionInput.push({
          type: "image",
          mime_type: p.inlineData.mimeType || "image/jpeg",
          data: p.inlineData.data,
        });
      } else if (typeof p?.text === "string" && p.text.trim()) {
        interactionInput.push({ type: "text", text: p.text.trim() });
      }
    }
    interactionInput.push({ type: "text", text: finalStudioPrompt });

    const extractImageFromInteraction = (interaction: any): string => {
      if (interaction?.output_image?.data) {
        return `data:${interaction.output_image.mime_type || "image/png"};base64,${interaction.output_image.data}`;
      }
      for (const step of interaction?.steps ?? []) {
        if (step?.type === "model_output") {
          for (const block of step?.content ?? []) {
            if (block?.type === "image" && block?.data) {
              return `data:${block.mime_type || "image/png"};base64,${block.data}`;
            }
          }
        }
      }
      return "";
    };

    const isFatalKeyErr = (msg: string) =>
      msg.includes("API_KEY_INVALID") ||
      msg.includes("API key not valid") ||
      msg.includes("reported as leaked") ||
      msg.includes("PERMISSION_DENIED") ||
      msg.includes("BILLING_DISABLED") ||
      msg.includes("billed users");

    let generatedImageBase64 = "";
    let engineUsed = "";
    let geminiLastError: any = null;

    const interactionsModels =
      requestedSize === "8K"
        ? ["gemini-nano-banana-3"]
        : requestedSize === "1K"
          ? ["gemini-nano-banana-3", "gemini-3-pro-image", "gemini-3.1-flash-lite-image"]
          : ["gemini-nano-banana-3", "gemini-3-pro-image"];

    for (const m of interactionsModels) {
      try {
        const responseFormat: Record<string, any> = {
          type: "image",
          aspect_ratio: supportedRatio,
        };
        if (m !== "gemini-3.1-flash-lite-image") {
          responseFormat.image_size = requestedSize;
        }
        const payload: Record<string, any> = {
          model: m,
          input: interactionInput,
          response_format: responseFormat,
          store: false,
        };
        if (m === "gemini-nano-banana-3") {
          payload.generation_config = {
            thinking_level:
              requestedSize === "8K" || requestedSize === "4K" ? "high" : "medium",
          };
        }
        const interaction = await aiBeta.interactions.create(payload as any);
        const url = extractImageFromInteraction(interaction);
        if (url) {
          generatedImageBase64 = url;
          engineUsed = `${m} (Native ${requestedSize})`;
          break;
        }
      } catch (err: any) {
        geminiLastError = err;
        if (isFatalKeyErr(err?.message || "")) break;
      }
    }

    if (
      !generatedImageBase64 &&
      requestedSize !== "8K" &&
      !isFatalKeyErr(geminiLastError?.message || "")
    ) {
      const legacyModels =
        requestedSize === "1K"
          ? ["gemini-3-pro-image-preview", "gemini-3.1-flash-image-preview", "gemini-2.5-flash-image"]
          : ["gemini-3-pro-image-preview", "gemini-3.1-flash-image-preview"];
      const contentsParts =
        imageParts.length > 0
          ? [...parts.filter((p: any) => p && (p.inlineData?.data || p.text)), { text: finalStudioPrompt }]
          : [{ text: finalStudioPrompt }];
      const legacyRatio = ["1:1", "3:4", "4:3", "9:16", "16:9"].includes(supportedRatio)
        ? supportedRatio
        : "3:4";

      for (const imgModel of legacyModels) {
        try {
          const imageConfig: Record<string, any> = { aspectRatio: legacyRatio };
          if (imgModel !== "gemini-2.5-flash-image") {
            imageConfig.imageSize = requestedSize;
          }
          const imageGenRes: any = await aiBeta.models.generateContent({
            model: imgModel,
            contents: { parts: contentsParts },
            config: { imageConfig },
          });
          if (imageGenRes?.candidates?.[0]?.content?.parts) {
            for (const part of imageGenRes.candidates[0].content.parts) {
              if (part.inlineData?.data) {
                const mime = part.inlineData.mimeType || "image/png";
                generatedImageBase64 = `data:${mime};base64,${part.inlineData.data}`;
                engineUsed = `${imgModel} (Native ${imgModel === "gemini-2.5-flash-image" ? "1K" : requestedSize})`;
                break;
              }
            }
          }
          if (generatedImageBase64) break;
        } catch (genErr: any) {
          geminiLastError = genErr;
          if (isFatalKeyErr(genErr?.message || "")) break;
        }
      }
    }

    if (!generatedImageBase64) {
      const rawErrMsg = geminiLastError?.message || "Unknown error";
      let statusCode = 500;
      let userMessage = `Generation error: ${rawErrMsg}`;
      if (rawErrMsg.includes("reported as leaked")) {
        statusCode = 403;
        userMessage =
          "Ye Gemini API key Google ne block kar di hai kyunki ye key leak ho chuki thi. Kripya Google AI Studio se ek bilkul nayi API key banakar API Key Setup me save karein.";
      } else if (
        rawErrMsg.includes("quota") ||
        rawErrMsg.includes("429") ||
        rawErrMsg.includes("RESOURCE_EXHAUSTED") ||
        rawErrMsg.includes("limit: 0") ||
        rawErrMsg.includes("BILLING_DISABLED") ||
        rawErrMsg.includes("billed users")
      ) {
        statusCode = 429;
        userMessage = `Direct ${requestedSize} image generation ke liye aapke Google AI Studio project par Billing (Pay-as-you-go) enable hona zaroori hai.`;
      } else if (
        rawErrMsg.includes("API_KEY_INVALID") ||
        rawErrMsg.includes("API key not valid")
      ) {
        statusCode = 401;
        userMessage =
          "Aapki Gemini API key invalid ya expire ho chuki hai. Kripya API Key Setup me sahi key dalein.";
      } else if (rawErrMsg.includes("PERMISSION_DENIED")) {
        statusCode = 403;
        userMessage =
          "Is Gemini API key par permission denied hai. Kripya API key restrictions check karein ya nayi API key banayein.";
      } else if (requestedSize === "8K") {
        userMessage = `Direct 8K generation aapki current API key / model tier par available nahi hua (${rawErrMsg}). Billing enable check karein ya 4K try karein.`;
      }
      return res.status(statusCode).json({ error: userMessage });
    }

    return res.status(200).json({
      url: generatedImageBase64,
      engine: engineUsed || `gemini-nano-banana-3 (Native ${requestedSize})`,
      imageSize: requestedSize,
      aspectRatio: supportedRatio,
      analyzedPrompt: "",
    });
  } catch (err: any) {
    return res
      .status(500)
      .json({ error: err?.message || "Failed to generate studio image." });
  }
}
