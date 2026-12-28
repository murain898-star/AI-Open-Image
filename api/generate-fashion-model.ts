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
      parts = [],
      aspectRatio = "3:4",
      gender = "Female",
      garmentType = "Saree",
      pose = "Standing",
      background = "Outdoor",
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

    const normalizedMode =
      studioMode === "product" || studioMode === "custom" ? studioMode : "fashion";

    let analyzedPrompt = "";
    let analyzedGarmentDetails = "";
    let analyzedModelDetails = "";
    let analyzedBgDetails = "";
    let analyzedSubjectDetails = "";
    let generatedImageBase64 = "";
    let engineUsed = "";
    let geminiLastError: any = null;

    const imageParts = (parts || []).filter(
      (p: any) => p && p.inlineData && p.inlineData.data
    );

    const ai = new GoogleGenAI({
      apiKey: serverApiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });

    const visionModels = [
      "gemini-2.5-flash",
      "gemini-4-hydrogen",
      "gemini-3.6-flash",
      "gemini-flash-latest",
    ];

    if (imageParts.length > 0) {
      for (const vModel of visionModels) {
        try {
          const visionInstruction =
            normalizedMode === "fashion"
              ? `You are an expert haute-couture fashion catalog director. Analyze the provided photos:
1. Examine the garment photo: Capture exact base color, fabric texture, motifs, border width/design, and blouse color.
2. Examine the model reference face (if provided): Ethnicity, facial structure, smile, hair, jewelry.
3. Examine the background reference (if provided): Setting and lighting.
Respond concisely with:
GARMENT: <details>
MODEL: <details>
BACKGROUND: <details>`
              : `You are an expert commercial photography director. Analyze every uploaded reference photo carefully:
1. Identify the main product, object, person, or primary subject: exact shape, material, texture, colors, branding text, and proportions.
2. Secondary person/hand/style reference if shown.
3. Background/environment reference if shown.
Respond concisely with:
SUBJECT: <details>
MODEL: <details or "none">
BACKGROUND: <details or "none">`;

          const visionRes = await ai.models.generateContent({
            model: vModel,
            contents: {
              parts: [...imageParts, { text: visionInstruction }],
            },
          });

          const visionText = visionRes.text || "";
          const sMatch = visionText.match(/SUBJECT:\s*([^\n\r]+)/i);
          if (sMatch) analyzedSubjectDetails = sMatch[1].trim();
          const gMatch = visionText.match(/GARMENT:\s*([^\n\r]+)/i);
          if (gMatch) analyzedGarmentDetails = gMatch[1].trim();
          const mMatch = visionText.match(/MODEL:\s*([^\n\r]+)/i);
          if (mMatch && mMatch[1].trim().toLowerCase() !== "none")
            analyzedModelDetails = mMatch[1].trim();
          const bMatch = visionText.match(/BACKGROUND:\s*([^\n\r]+)/i);
          if (bMatch && bMatch[1].trim().toLowerCase() !== "none")
            analyzedBgDetails = bMatch[1].trim();
          analyzedPrompt = visionText;
          break;
        } catch (visionErr: any) {
          const vMsg = visionErr?.message || "";
          if (
            vMsg.includes("API_KEY_INVALID") ||
            vMsg.includes("API key not valid") ||
            vMsg.includes("reported as leaked") ||
            vMsg.includes("PERMISSION_DENIED")
          ) {
            geminiLastError = visionErr;
            break;
          }
        }
      }
    }

    if (geminiLastError) {
      const rawErrMsg = geminiLastError?.message || "";
      if (rawErrMsg.includes("reported as leaked")) {
        return res.status(403).json({
          error:
            "Ye Gemini API key Google ne block kar di hai kyunki ye key leak ho chuki thi. Kripya Google AI Studio se nayi API key banakar save karein.",
        });
      }
      if (
        rawErrMsg.includes("API_KEY_INVALID") ||
        rawErrMsg.includes("API key not valid")
      ) {
        return res.status(401).json({
          error:
            "Aapki Gemini API key invalid ya expire ho chuki hai. Kripya API Key Setup me sahi key dalein.",
        });
      }
      if (rawErrMsg.includes("PERMISSION_DENIED")) {
        return res.status(403).json({
          error:
            "Is Gemini API key par permission denied hai. Kripya Google AI Studio se ek fresh key banakar save karein.",
        });
      }
    }

    const supportedRatio = ["1:1", "3:4", "4:3", "9:16", "16:9"].includes(
      aspectRatio
    )
      ? aspectRatio
      : "3:4";

    let finalStudioPrompt = "";
    if (normalizedMode === "fashion") {
      const garmentDescription =
        analyzedGarmentDetails ||
        (garmentType && garmentType !== "Auto"
          ? `${garmentType} outfit`
          : "traditional Indian designer outfit with intricate motifs");
      const modelDescription =
        analyzedModelDetails ||
        (gender === "Male"
          ? "handsome Indian man with groomed hair and warm confident smile"
          : "stunning Indian woman, wavy dark hair, warm radiant smile, wearing traditional kundan jewelry");
      const backgroundDescription =
        analyzedBgDetails ||
        `${background} luxury setting with warm natural lighting`;

      finalStudioPrompt = `RAW photo, ultra-realistic, highly detailed DSLR portrait.
Model: ${modelDescription}, standing in a natural ${String(pose).toLowerCase()} pose.
Garment: Wearing an authentic ${garmentDescription}.
Setting: Located at ${backgroundDescription}.
Photography: Photorealistic 8k, natural skin pores, crisp fabric textures, no illustration, no 3D render. ${
        prompt ? `Directives: ${prompt}` : ""
      }`;
    } else {
      const cleanUserPrompt = String(prompt || "").trim();
      const subjectPart = analyzedSubjectDetails
        ? `Primary Uploaded Subject (preserve exact shape, material, colors, labels, and details): ${analyzedSubjectDetails}. `
        : "";
      const secondaryPart = analyzedModelDetails
        ? `Secondary Subject Reference: ${analyzedModelDetails}. `
        : "";
      const bgPart = analyzedBgDetails
        ? `Reference Environment & Backdrop: ${analyzedBgDetails}. `
        : "";
      const categoryNote =
        productCategory && productCategory !== "Auto"
          ? `Category: ${productCategory}. `
          : "";
      const styleNote = shotStyle ? `Shot Style: ${shotStyle}. ` : "";
      const lightingNote = lighting ? `Lighting: ${lighting}. ` : "";

      finalStudioPrompt = `${subjectPart}${secondaryPart}${bgPart}${categoryNote}${styleNote}${lightingNote}${
        cleanUserPrompt ||
        "Create a clean, ultra-photorealistic commercial studio photograph."
      }
Strict quality guidelines: Photorealistic commercial studio photograph, crisp true-to-life textures, natural reflections and shadows, sharp focus, 8k finish.`;
    }

    const candidateImageModels = [
      "gemini-2.5-flash-image",
      "gemini-3.1-flash-image-preview",
      "gemini-3.1-flash-lite-image",
      "gemini-3.1-flash-image",
      "gemini-3-pro-image-preview",
      "gemini-3-pro-image",
      "gemini-nano-banana-3",
    ];

    const contentsParts =
      imageParts.length > 0
        ? [
            ...parts.filter((p: any) => p && (p.inlineData?.data || p.text)),
            { text: finalStudioPrompt },
          ]
        : [{ text: finalStudioPrompt }];

    for (const imgModel of candidateImageModels) {
      try {
        const imageConfig: Record<string, any> = {
          aspectRatio: supportedRatio,
        };
        if (
          imgModel !== "gemini-3.1-flash-lite-image" &&
          imgModel !== "gemini-2.5-flash-image"
        ) {
          imageConfig.imageSize = "1K";
        }
        let imageGenRes: any;
        try {
          imageGenRes = await ai.models.generateContent({
            model: imgModel,
            contents: { parts: contentsParts },
            config: { imageConfig },
          });
        } catch (argErr: any) {
          const argMsg = argErr?.message || "";
          if (
            argMsg.includes("INVALID_ARGUMENT") ||
            argMsg.includes("imageSize")
          ) {
            imageGenRes = await ai.models.generateContent({
              model: imgModel,
              contents: { parts: contentsParts },
              config: { imageConfig: { aspectRatio: supportedRatio } },
            });
          } else {
            throw argErr;
          }
        }
        if (imageGenRes?.candidates?.[0]?.content?.parts) {
          for (const part of imageGenRes.candidates[0].content.parts) {
            if (part.inlineData?.data) {
              const mime = part.inlineData.mimeType || "image/png";
              generatedImageBase64 = `data:${mime};base64,${part.inlineData.data}`;
              engineUsed = `Google Gemini AI Model (${imgModel})`;
              break;
            }
          }
        }
        if (generatedImageBase64) break;
      } catch (genErr: any) {
        geminiLastError = genErr;
        if (
          genErr?.message?.includes("API_KEY_INVALID") ||
          genErr?.message?.includes("API key not valid") ||
          genErr?.message?.includes("reported as leaked") ||
          genErr?.message?.includes("PERMISSION_DENIED")
        ) {
          break;
        }
      }
    }

    if (!generatedImageBase64 && imageParts.length === 0) {
      const lastMsg = geminiLastError?.message || "";
      const isAuthFail =
        lastMsg.includes("API_KEY_INVALID") ||
        lastMsg.includes("API key not valid") ||
        lastMsg.includes("reported as leaked") ||
        lastMsg.includes("PERMISSION_DENIED");
      if (!isAuthFail) {
        for (const imagenModel of [
          "imagen-4.0-generate-001",
          "imagen-3.0-generate-002",
        ]) {
          try {
            const imgRes: any = await ai.models.generateImages({
              model: imagenModel,
              prompt: finalStudioPrompt.slice(0, 1800),
              config: {
                numberOfImages: 1,
                outputMimeType: "image/jpeg",
                aspectRatio: supportedRatio,
              },
            });
            const bytes = imgRes?.generatedImages?.[0]?.image?.imageBytes;
            if (bytes) {
              generatedImageBase64 = `data:image/jpeg;base64,${bytes}`;
              engineUsed = `Google Imagen (${imagenModel})`;
              break;
            }
          } catch (imagenErr: any) {
            geminiLastError = imagenErr;
            const im = imagenErr?.message || "";
            if (
              im.includes("API_KEY_INVALID") ||
              im.includes("reported as leaked") ||
              im.includes("PERMISSION_DENIED")
            ) {
              break;
            }
          }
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
        userMessage =
          "Image generation ke liye aapke Google AI Studio project par Billing (Pay-as-you-go) enable hona zaroori hai. Kripya 'Open My API Key Billing' par click karke billing link karein.";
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
      }
      return res.status(statusCode).json({ error: userMessage });
    }

    return res.status(200).json({
      url: generatedImageBase64,
      engine: engineUsed || "Google Gemini AI Model",
      analyzedPrompt: analyzedPrompt || "",
    });
  } catch (err: any) {
    return res
      .status(500)
      .json({ error: err?.message || "Failed to generate studio image." });
  }
}
