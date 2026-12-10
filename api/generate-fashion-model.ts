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
    "TRIAL-7DAYS-OPENIMAGE",
  ]);
  if (known.has(key)) return true;
  return /^OI-(PRO|ANNUAL|LIFETIME|STUDIO)-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(key);
}

function checkServerlessComputerLock(req: any): { allowed: boolean; error?: string } {
  const licenseKey = cleanString(req.headers?.["x-license-key"], 128).toUpperCase();
  const deviceId = cleanString(req.headers?.["x-device-id"], 128);
  const deviceFingerprint = cleanString(req.headers?.["x-device-fingerprint"], 128);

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

  try {
    const dataDir = path.resolve(os.tmpdir(), "ai-openimage-data");
    const storePath = path.resolve(dataDir, "license_orders.json");
    if (storePath.startsWith(dataDir + path.sep) && fs.existsSync(storePath)) {
      const parsed = JSON.parse(fs.readFileSync(storePath, "utf8"));
      const existing = parsed?.bindings?.[licenseKey];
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

    if (imageParts.length > 0) {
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
          model: "gemini-3.6-flash",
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
      } catch {}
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
      "gemini-3.1-flash-image",
      "gemini-3.1-flash-lite-image",
      "gemini-3-pro-image",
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
        if (imgModel !== "gemini-3.1-flash-lite-image") {
          imageConfig.imageSize = "1K";
        }
        const imageGenRes = await ai.models.generateContent({
          model: imgModel,
          contents: { parts: contentsParts },
          config: { imageConfig },
        });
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
          genErr?.message?.includes("API key not valid")
        ) {
          break;
        }
      }
    }

    if (!generatedImageBase64) {
      const rawErrMsg = geminiLastError?.message || "Unknown error";
      let userMessage = `Generation error: ${rawErrMsg}`;
      if (
        rawErrMsg.includes("quota") ||
        rawErrMsg.includes("429") ||
        rawErrMsg.includes("RESOURCE_EXHAUSTED") ||
        rawErrMsg.includes("limit: 0")
      ) {
        userMessage =
          "Google Gemini AI image models require an active Gemini API key with billing enabled (Paid tier). Please connect your billing account in Google AI Studio.";
      } else if (
        rawErrMsg.includes("API_KEY_INVALID") ||
        rawErrMsg.includes("API key not valid")
      ) {
        userMessage =
          "The provided Gemini API key is invalid or expired. Please check your Gemini API key in Settings.";
      }
      throw new Error(userMessage);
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
