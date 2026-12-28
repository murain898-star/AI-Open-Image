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
      apiVersion: "v1beta",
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

    if (task === "upscale-image") {
      const imageDataUrl = String(body?.imageDataUrl || "");
      const rawTarget = String(body?.targetSize || "4K").trim().toUpperCase();
      const targetSize: "2K" | "4K" | "8K" =
        rawTarget === "8K" ? "8K" : rawTarget === "2K" ? "2K" : "4K";
      const matches = imageDataUrl.match(
        /^data:([A-Za-z0-9-+\/]+);base64,(.+)$/
      );
      if (!matches) {
        return res
          .status(400)
          .json({ error: "Valid image data is required for AI upscaling." });
      }
      const imageBetaAi = new GoogleGenAI({
        apiKey: serverApiKey,
        apiVersion: "v1beta",
        httpOptions: {
          timeout: 300_000,
          headers: { "User-Agent": "aistudio-build" },
        },
      });
      try {
        const interaction: any = await imageBetaAi.interactions.create({
          model: "gemini-nano-banana-3",
          input: [{ type: "image", mime_type: matches[1], data: matches[2] }],
          generation_config: { image_config: { task: "upscale" } },
          response_format: { type: "image", image_size: targetSize },
          store: false,
        } as any);
        let outUrl = "";
        if (interaction?.output_image?.data) {
          outUrl = `data:${interaction.output_image.mime_type || "image/png"};base64,${interaction.output_image.data}`;
        } else {
          for (const step of interaction?.steps ?? []) {
            if (step?.type === "model_output") {
              for (const block of step?.content ?? []) {
                if (block?.type === "image" && block?.data) {
                  outUrl = `data:${block.mime_type || "image/png"};base64,${block.data}`;
                  break;
                }
              }
            }
            if (outUrl) break;
          }
        }
        if (!outUrl) {
          return res.status(500).json({
            error: `AI upscale completed but returned no ${targetSize} image.`,
          });
        }
        return res.json({
          url: outUrl,
          engine: `gemini-nano-banana-3 (AI Upscale ${targetSize})`,
          imageSize: targetSize,
        });
      } catch (err: any) {
        const mapped = mapGeminiError(err);
        return res.status(mapped.status).json({ error: mapped.error });
      }
    }

    if (task === "generate-video") {
      const prompt = String(body?.prompt || "").trim();
      const image = body?.image;
      const rawRes = String(body?.resolution || "1080p").trim().toLowerCase();
      const resolution: "360p" | "720p" | "1080p" | "4k" =
        rawRes.includes("4k")
          ? "4k"
          : rawRes.includes("1080")
            ? "1080p"
            : rawRes.includes("360")
              ? "360p"
              : "720p";
      const durNum = Math.max(
        3,
        Math.min(15, Math.round(Number(body?.duration) || 5))
      );
      const aspectRatio: "9:16" | "16:9" =
        body?.aspectRatio === "16:9" ? "16:9" : "9:16";

      const mediaBetaAi = new GoogleGenAI({
        apiKey: serverApiKey,
        apiVersion: "v1beta",
        httpOptions: {
          timeout: 300_000,
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      let lastErr: any = null;
      try {
        const videoInput: any = image?.data
          ? [
              {
                type: "image",
                mime_type: image.mimeType || "image/jpeg",
                data: image.data,
              },
              {
                type: "text",
                text:
                  prompt ||
                  "Animate this exact image smoothly with realistic natural motion.",
              },
            ]
          : prompt;

        const interaction: any = await mediaBetaAi.interactions.create(
          {
            model: "gemini-omni-1.2-flash",
            input: videoInput,
            background: false,
            store: false,
            stream: false,
            response_format: {
              type: "video",
              aspect_ratio: aspectRatio,
              duration: `${durNum}s`,
              resolution,
            },
          } as any,
          { timeout: 300_000 }
        );

        const videoPart = interaction?.output_video;
        if (videoPart?.data) {
          return res.json({
            done: true,
            videoDataUrl: `data:${videoPart.mime_type || "video/mp4"};base64,${videoPart.data}`,
            modelUsed: "gemini-omni-1.2-flash",
            resolution,
            duration: durNum,
            aspectRatio,
          });
        } else if (videoPart?.uri) {
          const parsedUri = new URL(videoPart.uri);
          if (
            parsedUri.protocol !== "https:" ||
            parsedUri.hostname !== "generativelanguage.googleapis.com"
          ) {
            throw new Error(`Unexpected video output host: ${parsedUri.origin}`);
          }
          const upstream = await fetch(parsedUri, {
            headers: { "x-goog-api-key": serverApiKey },
          });
          if (!upstream.ok) {
            throw new Error(`Video download failed: HTTP ${upstream.status}`);
          }
          const buf = Buffer.from(await upstream.arrayBuffer());
          const mime = upstream.headers.get("content-type") || "video/mp4";
          return res.json({
            done: true,
            videoDataUrl: `data:${mime};base64,${buf.toString("base64")}`,
            modelUsed: "gemini-omni-1.2-flash",
            resolution,
            duration: durNum,
            aspectRatio,
          });
        }
      } catch (omniErr: any) {
        lastErr = omniErr;
        const msg = omniErr?.message || "";
        if (
          msg.includes("reported as leaked") ||
          msg.includes("API_KEY_INVALID") ||
          msg.includes("PERMISSION_DENIED") ||
          msg.includes("BILLING_DISABLED") ||
          msg.includes("billed users")
        ) {
          const mapped = mapGeminiError(omniErr);
          return res.status(mapped.status).json({ error: mapped.error });
        }
      }

      const veoResolution =
        resolution === "360p" ? "720p" : resolution === "4k" ? "1080p" : resolution;
      const videoModels = [
        "veo-3.1-generate-preview",
        "veo-3.1-lite-generate-preview",
        "veo-2.0-generate-001",
      ];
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
              resolution: veoResolution,
              aspectRatio,
            },
          });
          return res.json({
            operation: op,
            modelUsed: vm,
            resolution: veoResolution,
            aspectRatio,
          });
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
      const parsedUri = new URL(downloadLink);
      if (
        parsedUri.protocol !== "https:" ||
        parsedUri.hostname !== "generativelanguage.googleapis.com"
      ) {
        return res
          .status(500)
          .json({ error: `Unexpected video host: ${parsedUri.origin}` });
      }
      const vidRes = await fetch(parsedUri, {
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
