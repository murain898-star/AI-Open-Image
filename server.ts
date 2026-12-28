import express from "express";
import path from "path";
import fs from "fs";
import dotenv from "dotenv";
import Razorpay from "razorpay";
import crypto from "crypto";
import { GoogleGenAI } from "@google/genai";
import { registerPrintBridgeRoutes } from "./serverPrintBridge";
import {
  registerLicensePaymentRoutes,
  timingSafeHexEquals,
  verifyGenerationRequestLicense,
} from "./serverLicensePayments";

dotenv.config();

let razorpayClient: Razorpay | null = null;

function getRazorpayKeys() {
  const key_id = process.env.RAZORPAY_KEY_ID;
  const key_secret = process.env.RAZORPAY_KEY_SECRET;
  
  return { key_id, key_secret };
}

function getRazorpay(): Razorpay {
  const { key_id, key_secret } = getRazorpayKeys();
  
  if (!key_id || !key_secret) {
    throw new Error("Razorpay API keys are missing.");
  }
  
  return new Razorpay({
    key_id,
    key_secret,
  });
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Middleware to parse JSON bodies with large limit for images
  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ limit: '100mb', extended: true }));

  // Health check endpoints for Cloud Run startup and liveness probes
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });
  app.get("/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // Register Print Order & External Printer Partner App Bridge APIs
  registerPrintBridgeRoutes(app);

  // Register Razorpay License Purchase & Verification APIs
  registerLicensePaymentRoutes(app);

  // API POST create-order
  app.all("/api/gemini/*", async (req, res) => {
    try {
      const clientHeaderKey = (req.headers['x-goog-api-key'] as string) || (req.query?.key as string);
      const serverKey = clientHeaderKey && clientHeaderKey.trim() !== 'PROXY' ? clientHeaderKey.trim() : '';

      if (!serverKey || serverKey.length < 15) {
        return res.status(401).json({
          error: "Gemini API key required. Please add your own Gemini API key before using AI features.",
          code: "API_KEY_REQUIRED"
        });
      }

      const targetPath = req.originalUrl.replace('/api/gemini', '');
      const originalUrlString = `https://generativelanguage.googleapis.com${targetPath}`;
      const parsedUrl = new URL(originalUrlString);
      parsedUrl.searchParams.set('key', serverKey);
      const targetUrl = parsedUrl.toString();

      const headers: any = {};
      if (req.headers['content-type']) {
        headers['content-type'] = req.headers['content-type'];
      }
      headers['x-goog-api-key'] = serverKey;

      const options: any = {
        method: req.method,
        headers,
      };

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        // req.body is already parsed as object by express.json(), so we need to stringify it back
        options.body = JSON.stringify(req.body);
      }

      const googleRes = await fetch(targetUrl, options);
      const data = await googleRes.text();

      res.status(googleRes.status);
      googleRes.headers.forEach((value, key) => {
        // Exclude content-encoding to avoid double-compression issues
        if (key.toLowerCase() !== 'content-encoding') {
          res.setHeader(key, value);
        }
      });
      
      res.send(data);
    } catch (err: any) {
      console.error("Proxy error:", err);
      res.status(500).json({ error: "Failed to proxy request to Google Gen AI." });
    }
  });

  app.get("/api/hf-key", (req, res) => {
    res.json({ hfApiKey: process.env.HF_API_KEY || "" });
  });

  function sanitizePromptForDiffusion(raw: string): string {
    if (!raw) return "";
    let cleaned = raw;
    cleaned = cleaned.replace(/```[a-z]*\n?/gi, "").replace(/```/g, "");
    cleaned = cleaned.replace(/\[[^\]]*\]/g, "");
    cleaned = cleaned.replace(/\([^)]*\)/g, "");
    
    // Remove noisy technical mandate phrases that confuse diffusion models
    const bannedPhrases = [
      /composition mandate/gi,
      /extreme wide-angle/gi,
      /long shot/gi,
      /camera is positioned/gi,
      /zoom out the camera/gi,
      /critical composition directives/gi,
      /critical re-enforcement/gi,
      /strict negative directive/gi,
      /override reference crop/gi,
      /mandatory for commercial/gi,
      /do not crop/gi,
      /do not show/gi,
      /do not generate/gi,
      /head and feet space/gi,
      /footwear detail/gi,
      /re-enforcement/gi,
      /catalog instructions/gi,
      /technical jargon/gi
    ];
    for (const bp of bannedPhrases) {
      cleaned = cleaned.replace(bp, "");
    }
    cleaned = cleaned.replace(/\s+/g, " ").trim();
    return cleaned;
  }

  // Helper to extract dominant color and characteristics from uploaded image buffer
  function analyzeGarmentBuffer(base64Data: string): { dominantColor: string, isLight: boolean } {
    try {
      const buffer = Buffer.from(base64Data, 'base64');
      // Simple sampling of RGB bytes from JPEG / PNG
      let totalR = 0, totalG = 0, totalB = 0, count = 0;
      
      // Sample bytes across the buffer
      const step = Math.max(1, Math.floor(buffer.length / 5000));
      for (let i = 100; i < buffer.length - 100; i += step) {
        const r = buffer[i];
        const g = buffer[i + 1] || 0;
        const b = buffer[i + 2] || 0;
        totalR += r;
        totalG += g;
        totalB += b;
        count++;
      }
      
      if (count === 0) return { dominantColor: 'designer', isLight: true };
      
      const avgR = totalR / count;
      const avgG = totalG / count;
      const avgB = totalB / count;
      const brightness = (avgR * 299 + avgG * 587 + avgB * 114) / 1000;
      
      let color = 'designer';
      if (avgR > 180 && avgG > 180 && avgB > 180) color = 'ivory white';
      else if (avgR < 50 && avgG < 50 && avgB < 50) color = 'midnight black';
      else if (avgR > avgG + 30 && avgR > avgB + 30) {
        if (avgG > 100) color = 'crimson and golden';
        else if (avgB > 100) color = 'magenta pink';
        else color = 'deep red';
      } else if (avgG > avgR + 20 && avgG > avgB + 20) {
        if (avgB > 100) color = 'peacock teal green';
        else color = 'emerald green';
      } else if (avgB > avgR + 20 && avgB > avgG + 20) {
        if (avgR > 100) color = 'royal purple';
        else color = 'royal blue';
      } else if (avgR > 140 && avgG > 120 && avgB < 80) {
        color = 'golden mustard yellow';
      } else if (avgR > 150 && avgG > 100 && avgB > 80) {
        color = 'coral peach';
      }
      
      return { dominantColor: color, isLight: brightness > 128 };
    } catch (e) {
      return { dominantColor: 'designer', isLight: true };
    }
  }

  function buildFashionPrompt(options: {
    analyzedDetails?: string;
    garmentType?: string;
    gender?: string;
    pose?: string;
    background?: string;
    detectedColor?: string;
  }): string {
    const gender = options.gender || 'Female';
    const garmentType = options.garmentType || 'Saree';
    const pose = options.pose || 'Standing';
    const rawBg = options.background || 'Outdoor';
    const colorDesc = options.detectedColor && options.detectedColor !== 'designer' ? `${options.detectedColor} ` : '';

    const modelSubject = gender === 'Male'
      ? 'A real, handsome 26-year-old Indian male fashion model with natural warm skin texture, visible fine pores, groomed dark hair, sharp symmetrical facial features, and a pleasant confident smile'
      : 'A real, stunningly beautiful 24-year-old Indian female fashion model with natural warm glowing skin tone, visible fine skin pores, expressive dark brown eyes, genuine radiant smile, delicate maang tikka on her hairline, and styled dark wavy hair flowing down her shoulders';

    let outfitDetails = '';
    if (options.analyzedDetails && options.analyzedDetails.length > 25) {
      outfitDetails = options.analyzedDetails;
    } else if (garmentType === 'Saree') {
      outfitDetails = `wearing an authentic luxury ${colorDesc}designer saree with elegant floral prints or fine embroidery, delicate woven border, perfectly draped pallu over the shoulder with graceful pleats, and a matching tailored blouse`;
    } else if (garmentType === 'Lehenga') {
      outfitDetails = `wearing an opulent ${colorDesc}royal Indian designer lehenga choli with rich golden zari embroidery, delicate floral motifs, and a matching embroidered dupatta`;
    } else if (garmentType === 'Kurti' || garmentType === 'Suit') {
      outfitDetails = `wearing a designer ${colorDesc}traditional Indian ${garmentType.toLowerCase()} with intricate fine golden embroidery, matching dupatta, and tailored fit`;
    } else if (garmentType === 'Dress' || garmentType === 'Gown') {
      outfitDetails = `wearing an elegant designer ${colorDesc}fashion ${garmentType.toLowerCase()} with premium fabric tailoring, fine textured weave, and flattering drape`;
    } else {
      outfitDetails = `wearing a luxurious designer ${colorDesc}${garmentType.toLowerCase()} with fine fabric weave texture, rich colors, and exquisite craftsmanship`;
    }

    const jewelry = gender === 'Male'
      ? 'styled with a luxury gold watch'
      : 'adorned with exquisite traditional Indian jewelry: a layered pearl and green beaded Kundan necklace, matching statement jhumka earrings, a delicate maang tikka, and fine gold bangles on her wrists';

    let sceneBg = '';
    const lowerBg = rawBg.toLowerCase();
    if (lowerBg.includes('studio') || lowerBg.includes('minimalist')) {
      sceneBg = 'in a clean high-end fashion photography studio with soft neutral backdrop and bright diffused daylight lighting';
    } else if (lowerBg.includes('palace') || lowerBg.includes('heritage')) {
      sceneBg = 'in a majestic Indian heritage palace courtyard with sandstone arches and bright natural daylight';
    } else if (lowerBg.includes('beach') || lowerBg.includes('resort') || lowerBg.includes('outdoor')) {
      sceneBg = 'standing on a tiled stone path next to a luxury resort swimming pool with sparkling turquoise water, tropical palm trees, modern architecture, and warm bright sunny daylight';
    } else {
      sceneBg = 'in a luxury resort garden courtyard with stone walkway, lush green plants, and bright soft natural daylight';
    }

    const poseStr = pose === 'Walking'
      ? 'full-length shot captured gracefully in mid-stride walking forward'
      : pose === 'Sitting'
        ? 'full-length portrait seated gracefully in a regal poised posture'
        : 'full-length standing portrait with hands held gracefully together in front';

    return `A genuine commercial fashion magazine catalog photograph of ${modelSubject}, ${outfitDetails}. ${jewelry}. ${poseStr}, ${sceneBg}. Shot on Canon EOS R5 with 85mm f/1.4 portrait lens, natural daylight, authentic human skin pores, crisp cloth fabric textures, true-to-life lighting, sharp focus, 4k photograph.`;
  }

  // API POST generate-fashion-model (Unified Studio & Fashion Multimodal Image Engine)
  app.post("/api/generate-fashion-model", async (req, res) => {
    try {
      const licenseGuard = verifyGenerationRequestLicense(req);
      if (!licenseGuard.allowed) {
        return res.status(licenseGuard.statusCode || 403).json({
          error: licenseGuard.error,
          code: "LICENSE_DEVICE_LOCKED",
          expired: Boolean(licenseGuard.expired),
          cancelled: Boolean(licenseGuard.cancelled),
        });
      }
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
        customApiKey
      } = req.body;

      const serverApiKey = typeof customApiKey === 'string' && customApiKey.trim() !== 'PROXY'
        ? customApiKey.trim()
        : '';

      const isLikelyValidGeminiKey = Boolean(serverApiKey && serverApiKey.length >= 15);
      if (!isLikelyValidGeminiKey) {
        return res.status(401).json({
          error: "Gemini API key required. Please add your Gemini API key before generating images.",
          code: "API_KEY_REQUIRED"
        });
      }

      // Calculate proper aspect ratio dimensions for fallback precision synthesis
      let genWidth = 864;
      let genHeight = 1152;
      if (aspectRatio === "9:16") {
        genWidth = 720;
        genHeight = 1280;
      } else if (aspectRatio === "1:1") {
        genWidth = 1024;
        genHeight = 1024;
      } else if (aspectRatio === "4:3") {
        genWidth = 1152;
        genHeight = 864;
      } else if (aspectRatio === "16:9") {
        genWidth = 1280;
        genHeight = 720;
      } else {
        genWidth = 864;
        genHeight = 1152;
      }

      const normalizedMode = studioMode === 'product' || studioMode === 'custom' ? studioMode : 'fashion';
      console.log(`[Studio Gen] Mode="${normalizedMode}", Category="${productCategory}", Garment="${garmentType}", AspectRatio="${aspectRatio}" (${genWidth}x${genHeight}), PartsCount=${parts.length}`);

      let analyzedPrompt = "";
      let analyzedGarmentDetails = "";
      let analyzedModelDetails = "";
      let analyzedBgDetails = "";
      let analyzedSubjectDetails = "";
      let generatedImageBase64 = "";
      let engineUsed = "";
      let geminiLastError: any = null;

      const imageParts = (parts || []).filter((p: any) => p && p.inlineData && p.inlineData.data);

      const ai = new GoogleGenAI({
        apiKey: serverApiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      });

      const visionModels = [
        'gemini-2.5-flash',
        'gemini-4-hydrogen',
        'gemini-3.6-flash',
        'gemini-flash-latest'
      ];

      // Multimodal Vision Inspection of uploaded photos
      if (imageParts.length > 0) {
        for (const vModel of visionModels) {
          try {
            console.log(`[Studio Gen] Inspecting ${imageParts.length} images with ${vModel} (${normalizedMode} mode)...`);
            const visionInstruction = normalizedMode === 'fashion'
              ? `You are an expert haute-couture fashion catalog director. Analyze the provided photos:
1. Examine the garment photo: What is the exact attire (e.g. traditional Indian Saree, Lehenga, Kurti)? Capture the EXACT base color, fabric texture (silk, cotton, georgette), specific motifs (floral, geometric, plain), gold/silver zari embroidery, border width and design, and blouse color.
2. Examine the model reference face (if provided): Ethnicity, facial structure, smile, hair, jewelry.
3. Examine the background reference (if provided): Setting and lighting.

Respond concisely with:
GARMENT: <ultra-specific garment details including precise color, motifs, borders, fabric, and blouse>
MODEL: <model face features, smile, hair, jewelry>
BACKGROUND: <exact background setting>`
              : `You are an expert commercial photography and visual director. Analyze every uploaded reference photo carefully:
1. Identify the main product, object, person, or primary subject in the photo(s): Capture exact shape, material, surface texture, colors, logo/label text if any, proportions, and distinctive details so an image generator can preserve the exact subject faithfully.
2. If a secondary person/hand/style reference is shown, describe it accurately.
3. If a background/environment reference is shown, describe its setting, surfaces, lighting, and atmosphere.

Respond concisely with:
SUBJECT: <ultra-specific description of the primary uploaded product/object/subject including colors, materials, branding/text, and form>
MODEL: <any secondary person, hand, or styling detail if shown, otherwise "none">
BACKGROUND: <exact background environment if shown, otherwise "none">`;

            const visionRes = await ai.models.generateContent({
              model: vModel,
              contents: {
                parts: [
                  ...imageParts,
                  { text: visionInstruction }
                ]
              }
            });

            const visionText = visionRes.text || "";
            console.log(`[Studio Gen] Vision Analysis complete (${vModel}):`, visionText.slice(0, 180));

            const sMatch = visionText.match(/SUBJECT:\s*([^\n\r]+)/i);
            if (sMatch) analyzedSubjectDetails = sMatch[1].trim();

            const gMatch = visionText.match(/GARMENT:\s*([^\n\r]+)/i);
            if (gMatch) analyzedGarmentDetails = gMatch[1].trim();

            const mMatch = visionText.match(/MODEL:\s*([^\n\r]+)/i);
            if (mMatch && mMatch[1].trim().toLowerCase() !== 'none') analyzedModelDetails = mMatch[1].trim();

            const bMatch = visionText.match(/BACKGROUND:\s*([^\n\r]+)/i);
            if (bMatch && bMatch[1].trim().toLowerCase() !== 'none') analyzedBgDetails = bMatch[1].trim();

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
            console.warn(`[Studio Gen] Vision ${vModel} fallback note:`, vMsg.slice(0, 120) || visionErr);
          }
        }
      }

      if (geminiLastError) {
        const rawErrMsg = geminiLastError?.message || "";
        if (rawErrMsg.includes("reported as leaked")) {
          return res.status(403).json({ error: "Ye Gemini API key Google ne block kar di hai kyunki ye key leak ho chuki thi. Kripya Google AI Studio se nayi API key banakar save karein." });
        }
        if (rawErrMsg.includes("API_KEY_INVALID") || rawErrMsg.includes("API key not valid")) {
          return res.status(401).json({ error: "Aapki Gemini API key invalid ya expire ho chuki hai. Kripya API Key Setup me sahi key dalein." });
        }
        if (rawErrMsg.includes("PERMISSION_DENIED")) {
          return res.status(403).json({ error: "Is Gemini API key par permission denied hai. Kripya Google AI Studio se ek fresh key banakar save karein." });
        }
      }

      const supportedRatio = ["1:1", "3:4", "4:3", "9:16", "16:9"].includes(aspectRatio) ? aspectRatio : "3:4";

      let finalStudioPrompt = "";
      if (normalizedMode === 'fashion') {
        const garmentDescription = analyzedGarmentDetails || (garmentType && garmentType !== 'Auto' ? `${garmentType} outfit` : `traditional Indian designer saree with intricate motifs, woven borders, and tailored matching blouse`);
        const modelDescription = analyzedModelDetails || `${gender === 'Male' ? 'handsome Indian man with groomed hair and warm confident smile' : 'stunning Indian woman, center-parted wavy dark hair, warm radiant smile, wearing traditional kundan jewelry'}`;
        const backgroundDescription = analyzedBgDetails || (background === 'Uploaded Reference' || background.toLowerCase().includes('pool') 
          ? `luxury resort swimming pool with clear turquoise water, stone poolside deck, lush outdoor palm trees in the background, beautiful golden hour sunlight`
          : `${background} luxury setting with warm natural lighting`);

        finalStudioPrompt = `RAW photo, ultra-realistic, highly detailed DSLR portrait. 
Model: ${modelDescription}, standing in a natural ${pose.toLowerCase()} pose.
Garment: Wearing an authentic ${garmentDescription}. 
Setting: Located at ${backgroundDescription}.
Photography: Shot on Fujifilm XT4, 85mm lens, f/1.8 for shallow depth of field, soft glowing background bokeh, authentic human skin pores, photorealistic 8k, crisp fabric details, highly cinematic and natural. Absolutely no painting, no illustration, no 3D render, no animated look, no plastic skin. ${prompt ? `Directives: ${prompt}` : ''}`;
      } else {
        const cleanUserPrompt = (prompt || "").trim();
        const subjectPart = analyzedSubjectDetails
          ? `Primary Uploaded Subject (preserve exact shape, material, colors, labels, and details): ${analyzedSubjectDetails}. `
          : "";
        const secondaryPart = analyzedModelDetails
          ? `Secondary Subject / Human Interaction Reference: ${analyzedModelDetails}. `
          : "";
        const bgPart = analyzedBgDetails
          ? `Reference Environment & Backdrop: ${analyzedBgDetails}. `
          : "";
        const categoryNote = productCategory && productCategory !== 'Auto' ? `Category: ${productCategory}. ` : "";
        const styleNote = shotStyle ? `Shot Style: ${shotStyle}. ` : "";
        const lightingNote = lighting ? `Lighting: ${lighting}. ` : "";

        finalStudioPrompt = `${subjectPart}${secondaryPart}${bgPart}${categoryNote}${styleNote}${lightingNote}${cleanUserPrompt || 'Create a clean, ultra-photorealistic commercial studio photograph.'}
Strict quality guidelines: Photorealistic commercial studio photograph, crisp true-to-life textures, natural reflections and shadows, sharp focus, authentic lighting, 8k high-definition finish.`;
      }

      // Candidate Gemini native image models (live developer API + Studio aliases)
      const candidateImageModels = [
        'gemini-2.5-flash-image',
        'gemini-3.1-flash-image-preview',
        'gemini-3.1-flash-lite-image',
        'gemini-3.1-flash-image',
        'gemini-3-pro-image-preview',
        'gemini-3-pro-image',
        'gemini-nano-banana-3'
      ];

      // Build multimodal parts cleanly using user's actual text instructions + uploaded images
      const contentsParts = imageParts.length > 0
        ? [
            ...parts.filter((p: any) => p && (p.inlineData?.data || p.text)),
            { text: finalStudioPrompt }
          ]
        : [{ text: finalStudioPrompt }];

      for (const imgModel of candidateImageModels) {
        try {
          console.log(`[Studio Gen] Generating with Gemini model ${imgModel}... (Parts: ${contentsParts.length}, Ratio: ${supportedRatio})`);
          
          const imageConfig: Record<string, any> = {
            aspectRatio: supportedRatio
          };
          if (imgModel !== 'gemini-3.1-flash-lite-image' && imgModel !== 'gemini-2.5-flash-image') {
            imageConfig.imageSize = '1K';
          }

          let imageGenRes: any;
          try {
            imageGenRes = await ai.models.generateContent({
              model: imgModel,
              contents: { parts: contentsParts },
              config: { imageConfig }
            });
          } catch (argErr: any) {
            const argMsg = argErr?.message || "";
            if (argMsg.includes("INVALID_ARGUMENT") || argMsg.includes("imageSize")) {
              imageGenRes = await ai.models.generateContent({
                model: imgModel,
                contents: { parts: contentsParts },
                config: { imageConfig: { aspectRatio: supportedRatio } }
              });
            } else {
              throw argErr;
            }
          }

          if (imageGenRes && imageGenRes.candidates && imageGenRes.candidates[0]?.content?.parts) {
            for (const part of imageGenRes.candidates[0].content.parts) {
              if (part.inlineData && part.inlineData.data) {
                const mime = part.inlineData.mimeType || 'image/png';
                generatedImageBase64 = `data:${mime};base64,${part.inlineData.data}`;
                engineUsed = `Google Gemini AI Model (${imgModel})`;
                console.log(`[Studio Gen] Image generated successfully using ${imgModel}!`);
                break;
              }
            }
          }

          if (generatedImageBase64) break;
        } catch (genErr: any) {
          geminiLastError = genErr;
          const errText = genErr?.message || "";
          console.log(`[Studio Gen] ${imgModel} note:`, errText.slice(0, 140) || "unavailable");

          if (
            errText.includes("API_KEY_INVALID") ||
            errText.includes("API key not valid") ||
            errText.includes("reported as leaked") ||
            errText.includes("PERMISSION_DENIED")
          ) {
            break;
          }
        }
      }

      // If no reference image was uploaded and all generateContent image models were unavailable, try official Imagen API
      if (!generatedImageBase64 && imageParts.length === 0) {
        const lastMsg = geminiLastError?.message || "";
        const isAuthFail =
          lastMsg.includes("API_KEY_INVALID") ||
          lastMsg.includes("API key not valid") ||
          lastMsg.includes("reported as leaked") ||
          lastMsg.includes("PERMISSION_DENIED");
        if (!isAuthFail) {
          for (const imagenModel of ['imagen-4.0-generate-001', 'imagen-3.0-generate-002']) {
            try {
              const imgRes: any = await ai.models.generateImages({
                model: imagenModel,
                prompt: finalStudioPrompt.slice(0, 1800),
                config: {
                  numberOfImages: 1,
                  outputMimeType: 'image/jpeg',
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
              if (im.includes("API_KEY_INVALID") || im.includes("reported as leaked") || im.includes("PERMISSION_DENIED")) {
                break;
              }
            }
          }
        }
      }

      if (!generatedImageBase64) {
        const rawErrMsg = geminiLastError?.message || "Unknown error";
        let statusCode = 500;
        let userMessage = "Could not generate image. Please verify your connection or Gemini API key.";

        if (rawErrMsg.includes("reported as leaked")) {
          statusCode = 403;
          userMessage = "Ye Gemini API key Google ne block kar di hai kyunki ye key leak ho chuki thi. Kripya Google AI Studio se ek bilkul nayi API key banakar API Key Setup me save karein.";
        } else if (rawErrMsg.includes("quota") || rawErrMsg.includes("429") || rawErrMsg.includes("RESOURCE_EXHAUSTED") || rawErrMsg.includes("limit: 0") || rawErrMsg.includes("BILLING_DISABLED") || rawErrMsg.includes("billed users")) {
          statusCode = 429;
          userMessage = "Image generation ke liye aapke Google AI Studio project par Billing (Pay-as-you-go) enable hona zaroori hai. Kripya 'Open My API Key Billing' par click karke billing link karein.";
        } else if (rawErrMsg.includes("API_KEY_INVALID") || rawErrMsg.includes("API key not valid")) {
          statusCode = 401;
          userMessage = "Aapki Gemini API key invalid ya expire ho chuki hai. Kripya API Key Setup me sahi key dalein.";
        } else if (rawErrMsg.includes("PERMISSION_DENIED")) {
          statusCode = 403;
          userMessage = "Is Gemini API key par permission denied hai. Kripya API key restrictions check karein ya nayi API key banayein.";
        } else {
          userMessage = `Generation error: ${rawErrMsg}`;
        }

        return res.status(statusCode).json({ error: userMessage });
      }

      res.json({
        url: generatedImageBase64,
        engine: engineUsed || "Google Gemini AI Model",
        analyzedPrompt: analyzedPrompt || ""
      });
    } catch (err: any) {
      console.error("[Studio Gen] Error:", err);
      res.status(500).json({ error: err.message || "Failed to generate studio image." });
    }
  });

  // Helper function to call Hugging Face Inference API for text-to-image
  async function generateWithHuggingFace(prompt: string, apiKey: string, modelName = "black-forest-labs/FLUX.1-schnell"): Promise<Buffer> {
    if (!apiKey || !apiKey.startsWith("hf_")) {
      throw new Error("Invalid or missing Hugging Face API key format (must start with hf_)");
    }

    const modelsToTry = [
      modelName,
      "black-forest-labs/FLUX.1-schnell",
      "stabilityai/stable-diffusion-xl-base-1.0",
      "ByteDance/SDXL-Lightning"
    ];

    // Remove duplicates while keeping order
    const uniqueModels = Array.from(new Set(modelsToTry));

    for (const model of uniqueModels) {
      const isFlux = model.toLowerCase().includes("flux");
      // Use modern router endpoint
      const candidateUrls = [
        `https://router.huggingface.co/hf-inference/models/${model}`
      ];

      for (const hfUrl of candidateUrls) {
        let attempts = 0;
        const maxAttempts = 1;

        while (attempts < maxAttempts) {
          attempts++;
          try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 15000);

            const requestBody = isFlux
              ? { inputs: prompt }
              : {
                  inputs: prompt,
                  parameters: {
                    guidance_scale: 7.0,
                    num_inference_steps: 25
                  }
                };

            const response = await fetch(hfUrl, {
              method: "POST",
              signal: controller.signal,
              headers: {
                "Authorization": `Bearer ${apiKey}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify(requestBody)
            });

            clearTimeout(timeoutId);

            if (response.ok) {
              const arrayBuffer = await response.arrayBuffer();
              const buffer = Buffer.from(arrayBuffer);
              if (buffer.length > 2000) {
                console.log(`Successfully generated image using Hugging Face model: ${model} (Size: ${buffer.length} bytes)`);
                return buffer;
              }
            }

            const errText = await response.text();

            // If token lacks inference permissions or is invalid, immediately terminate Hugging Face attempt
            if (response.status === 401 || response.status === 403 || errText.includes("permissions") || errText.includes("authentication")) {
              console.log(`[Hugging Face] Token lacks inference permissions (${response.status}). Switching to high-fidelity fallback.`);
              throw new Error("HF_PERMISSION_DENIED");
            }

            let isModelLoading = false;
            let waitTime = 3000;

            try {
              const errJson = JSON.parse(errText);
              if (errJson.error && errJson.error.toLowerCase().includes("loading")) {
                isModelLoading = true;
                if (errJson.estimated_time && typeof errJson.estimated_time === "number") {
                  waitTime = Math.min(Math.max(Math.round(errJson.estimated_time * 1000), 2000), 5000);
                }
              }
            } catch {
              if (errText.toLowerCase().includes("loading")) {
                isModelLoading = true;
              }
            }

            if ((response.status === 503 || isModelLoading) && attempts < maxAttempts) {
              console.log(`Hugging Face model ${model} is loading. Waiting ${waitTime / 1000}s...`);
              await new Promise((resolve) => setTimeout(resolve, waitTime));
              continue;
            }

            break; // Try next model
          } catch (fetchErr: any) {
            if (fetchErr?.message === "HF_PERMISSION_DENIED") {
              throw fetchErr;
            }
            break;
          }
        }
      }
    }

    throw new Error("All Hugging Face direct endpoints returned errors or timed out.");
  }

  // API POST hf-generate-image (Now powered exclusively by Google Gemini AI Models)
  app.post("/api/hf-generate-image", async (req, res) => {
    try {
      const licenseGuard = verifyGenerationRequestLicense(req);
      if (!licenseGuard.allowed) {
        return res.status(licenseGuard.statusCode || 403).json({
          error: licenseGuard.error,
          code: "LICENSE_DEVICE_LOCKED",
          expired: Boolean(licenseGuard.expired),
          cancelled: Boolean(licenseGuard.cancelled),
        });
      }
      const { prompt } = req.body;
      if (!prompt) {
        return res.status(400).json({ error: "prompt is required" });
      }

      const serverApiKey = typeof req.body.customApiKey === 'string' && req.body.customApiKey.trim() !== 'PROXY'
        ? req.body.customApiKey.trim()
        : '';
      if (!serverApiKey || serverApiKey.length < 15) {
        return res.status(401).json({ error: "Gemini API key required. Please add your Gemini API key first.", code: "API_KEY_REQUIRED" });
      }

      const ai = new GoogleGenAI({
        apiKey: serverApiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      });

      const candidateModels = ['gemini-3.1-flash-image', 'gemini-3.1-flash-lite-image', 'gemini-3-pro-image'];
      let base64Url = "";
      let usedEngine = "";
      let lastErr: any = null;

      for (const m of candidateModels) {
        try {
          console.log(`[Gemini Image Gen] Generating image with ${m}...`);
          const genRes = await ai.models.generateContent({
            model: m,
            contents: prompt,
            config: {
              imageConfig: {
                aspectRatio: "1:1",
                imageSize: "1K"
              }
            }
          });

          if (genRes?.candidates?.[0]?.content?.parts) {
            for (const part of genRes.candidates[0].content.parts) {
              if (part.inlineData?.data) {
                const mime = part.inlineData.mimeType || 'image/png';
                base64Url = `data:${mime};base64,${part.inlineData.data}`;
                usedEngine = `Google Gemini AI Model (${m})`;
                break;
              }
            }
          }
          if (base64Url) break;
        } catch (err: any) {
          lastErr = err;
          console.warn(`[Gemini Image Gen] ${m} error:`, err?.message || err);
        }
      }

      if (!base64Url) {
        throw new Error(lastErr?.message || "Failed to generate image via Google Gemini AI models.");
      }

      res.json({ url: base64Url, engine: usedEngine });
    } catch (err: any) {
      console.error("Gemini image generation error:", err);
      res.status(500).json({ error: err.message || "Failed to generate image via Gemini AI model." });
    }
  });

  // API POST generate-base-image (Legacy/Compatibility alias to Gemini image generator)
  app.post("/api/generate-base-image", async (req, res) => {
    try {
      const licenseGuard = verifyGenerationRequestLicense(req);
      if (!licenseGuard.allowed) {
        return res.status(licenseGuard.statusCode || 403).json({
          error: licenseGuard.error,
          code: "LICENSE_DEVICE_LOCKED",
          expired: Boolean(licenseGuard.expired),
          cancelled: Boolean(licenseGuard.cancelled),
        });
      }
      const { prompt } = req.body;
      if (!prompt) {
        return res.status(400).json({ error: "prompt is required" });
      }

      const serverApiKey = typeof req.body.customApiKey === 'string' && req.body.customApiKey.trim() !== 'PROXY'
        ? req.body.customApiKey.trim()
        : '';
      if (!serverApiKey || serverApiKey.length < 15) {
        return res.status(401).json({ error: "Gemini API key required. Please add your Gemini API key first.", code: "API_KEY_REQUIRED" });
      }

      const ai = new GoogleGenAI({
        apiKey: serverApiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      });

      const candidateModels = ['gemini-3.1-flash-image', 'gemini-3.1-flash-lite-image'];
      let base64Url = "";

      for (const m of candidateModels) {
        try {
          const genRes = await ai.models.generateContent({
            model: m,
            contents: prompt,
            config: {
              imageConfig: {
                aspectRatio: "1:1",
                imageSize: "1K"
              }
            }
          });

          if (genRes?.candidates?.[0]?.content?.parts) {
            for (const part of genRes.candidates[0].content.parts) {
              if (part.inlineData?.data) {
                const mime = part.inlineData.mimeType || 'image/png';
                base64Url = `data:${mime};base64,${part.inlineData.data}`;
                break;
              }
            }
          }
          if (base64Url) break;
        } catch (err: any) {
          console.warn(`[Gemini Base Image Gen] ${m} error:`, err?.message || err);
        }
      }

      if (!base64Url) {
        throw new Error("Failed to generate base image using Google Gemini AI models.");
      }

      res.json({ url: base64Url });
    } catch (err: any) {
      console.error("Base image generation error:", err);
      res.status(500).json({ error: err.message || "Failed to generate base image." });
    }
  });

  // API POST hf-upscale
  app.post("/api/hf-upscale", async (req, res) => {
    try {
      const { image_url } = req.body;
      if (!image_url) {
        return res.status(400).json({ error: "image_url is required" });
      }

      const hfApiKey = process.env.HF_API_KEY;
      if (!hfApiKey) {
        return res.status(400).json({ 
          error: "Hugging Face API key is missing. Please add HF_API_KEY to your environment variables (Settings)." 
        });
      }

      // Read image data to Buffer
      let inputBuffer: Buffer;
      if (image_url.startsWith("data:")) {
        const parts = image_url.split(",");
        const base64Data = parts[1];
        inputBuffer = Buffer.from(base64Data, "base64");
      } else {
        const fetchRes = await fetch(image_url);
        if (!fetchRes.ok) {
          throw new Error(`Failed to fetch image from URL: ${image_url}`);
        }
        const arrayBuffer = await fetchRes.arrayBuffer();
        inputBuffer = Buffer.from(arrayBuffer);
      }

      // Call Hugging Face Serverless Inference API with Intel/esrgan-x4
      const hfModel = "Intel/esrgan-x4";
      const hfUrl = `https://api-inference.huggingface.co/models/${hfModel}`;

      let response: Response | null = null;
      let attempts = 0;
      const maxAttempts = 5;

      while (attempts < maxAttempts) {
        attempts++;
        response = await fetch(hfUrl, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${hfApiKey}`,
            "Content-Type": "image/jpeg"
          },
          body: inputBuffer
        });

        if (response.ok) {
          break;
        }

        const errText = await response.text();
        let isModelLoading = false;
        let waitTime = 5000; // default 5 seconds

        try {
          const errJson = JSON.parse(errText);
          if (errJson.error && errJson.error.toLowerCase().includes("loading")) {
            isModelLoading = true;
            if (errJson.estimated_time && typeof errJson.estimated_time === "number") {
              // Wait up to the estimated time, clamped between 3s and 12s to avoid keeping connection open too long per retry
              waitTime = Math.min(Math.max(Math.round(errJson.estimated_time * 1000), 3000), 12000);
            }
          }
        } catch {
          if (errText.toLowerCase().includes("loading")) {
            isModelLoading = true;
          }
        }

        if (response.status === 503 || isModelLoading) {
          if (attempts < maxAttempts) {
            console.log(`Hugging Face model is loading. Attempt ${attempts}/${maxAttempts}. Waiting ${waitTime / 1000}s...`);
            await new Promise((resolve) => setTimeout(resolve, waitTime));
            continue;
          }
        }

        throw new Error(`Hugging Face upscaler returned error (status ${response.status}): ${errText}`);
      }

      if (!response || !response.ok) {
        throw new Error("Failed to get a successful response from Hugging Face.");
      }

      const arrayBuffer = await response.arrayBuffer();
      const outputBuffer = Buffer.from(arrayBuffer);
      const base64Image = outputBuffer.toString("base64");
      const dataUrl = `data:image/jpeg;base64,${base64Image}`;

      res.json({ url: dataUrl });
    } catch (err: any) {
      console.error("Hugging Face upscale error:", err);
      res.status(500).json({ error: err.message || "Failed to upscale image via Hugging Face." });
    }
  });

  // API POST create-order
  app.post("/api/create-order", async (req, res) => {
    try {
      const { amount, currency = "INR", receipt = "receipt#1" } = req.body;

      if (!amount || amount < 100) {
        return res.status(400).json({ error: "Invalid amount. Minimum amount is 100 paise." });
      }

      const { key_id, key_secret } = getRazorpayKeys();

      const razorpay = getRazorpay();
      const options = {
        amount, // amount in smallest currency unit (paise)
        currency,
        receipt,
      };

      const order = await razorpay.orders.create(options);
      res.json({
        order_id: order.id,
        amount: order.amount,
        currency: order.currency,
        key_id: key_id,
        isMock: false
      });
    } catch (err: any) {
      // Intentionally not using console.error here to prevent AI Studio error loop 
      // if the user provides invalid test keys.
      let statusCode = 500;
      let errorMessage = "Failed to create Razorpay order: " + (err.error?.description || err.message || "Unknown error");
      if (err.statusCode === 401) {
        statusCode = 401;
        errorMessage = "Razorpay API Keys failed authentication. Is your RAZORPAY_KEY_ID or SECRET correct? Try regenerating your API keys from your Razorpay Dashboard and add them to the Environment Variables (Settings).";
      } else if (err.message === "Razorpay API keys are missing.") {
      	statusCode = 400;
        errorMessage = "Ensure RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are set in Environment Variables (Settings).";
      }
      res.status(statusCode).json({ error: errorMessage, details: err ? String(err) : "Unknown error" });
    }
  });

  // API POST verify-payment
  app.post("/api/verify-payment", (req, res) => {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ error: "Missing required Razorpay payment details" });
    }

    const { key_secret } = getRazorpayKeys();
    const secret = key_secret;
    if (!secret) {
      return res.status(500).json({ error: "Razorpay secret not configured on server" });
    }

    const generated_signature = crypto
      .createHmac("sha256", secret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    if (timingSafeHexEquals(generated_signature, String(razorpay_signature))) {
      // Payment is successful and signature is valid
      res.json({ status: "success", message: "Payment verified successfully" });
    } else {
      // Signature mismatch
      res.status(400).json({ status: "failure", error: "Payment signature mismatch" });
    }
  });

  // API POST verify-gemini-key: Tests whether a given Gemini API key is valid and working
  app.post("/api/verify-gemini-key", async (req, res) => {
    try {
      const { apiKey, checkBilling } = req.body;
      if (!apiKey || typeof apiKey !== 'string' || apiKey.trim().length < 15) {
        return res.status(400).json({ valid: false, error: "Please provide a valid Gemini API key string." });
      }

      const cleanKey = apiKey.trim();
      const ai = new GoogleGenAI({
        apiKey: cleanKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      });

      const verifyModels = [
        'gemini-2.5-flash',
        'gemini-4-hydrogen',
        'gemini-3.6-flash',
        'gemini-flash-latest'
      ];

      let keyVerified = false;
      let lastKeyErr: any = null;

      for (const vm of verifyModels) {
        try {
          await ai.models.generateContent({
            model: vm,
            contents: 'Ping',
            config: { maxOutputTokens: 2 }
          });
          keyVerified = true;
          break;
        } catch (mErr: any) {
          lastKeyErr = mErr;
          const mMsg = mErr?.message || "";
          if (
            mMsg.includes("reported as leaked") ||
            mMsg.includes("API_KEY_INVALID") ||
            mMsg.includes("not valid") ||
            mMsg.includes("PERMISSION_DENIED")
          ) {
            throw mErr;
          }
          // Continue to fallback model if 404/unsupported
        }
      }

      if (!keyVerified) {
        // Direct REST models list check as authoritative key validation fallback
        const modelsRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1`, {
          headers: { 'x-goog-api-key': cleanKey }
        });
        if (!modelsRes.ok) {
          const errBody = await modelsRes.text().catch(() => "");
          throw new Error(errBody || lastKeyErr?.message || "Invalid or unauthorized API key");
        }
        keyVerified = true;
      }

      let billingActive = false;
      let billingMessage = "";

      if (checkBilling) {
        const billingCheckModels = [
          'gemini-2.5-flash-image',
          'gemini-3.1-flash-lite-image',
          'gemini-3.1-flash-image'
        ];
        for (const bm of billingCheckModels) {
          try {
            await ai.models.generateContent({
              model: bm,
              contents: 'A single white dot on clean background',
              config: { imageConfig: { aspectRatio: '1:1' } }
            });
            billingActive = true;
            billingMessage = "Billing is fully active! Gemini AI image & video generation is enabled.";
            break;
          } catch (imgErr: any) {
            const m = imgErr?.message || "";
            if (m.includes("quota") || m.includes("RESOURCE_EXHAUSTED") || m.includes("billing") || m.includes("BILLING_DISABLED") || m.includes("limit: 0") || m.includes("billed users")) {
              billingActive = false;
              billingMessage = "Billing abhi link nahi hui hai. 'Open My API Key Billing' link par click karke apni key par billing setup karein.";
              break;
            }
            billingMessage = m;
          }
        }
      }

      return res.json({ 
        valid: true, 
        message: "Gemini API Key is active and verified!",
        billingActive,
        billingMessage
      });
    } catch (err: any) {
      const errMsg = err?.message || "Invalid or unauthorized API key";
      let friendlyMsg = errMsg;
      if (errMsg.includes("reported as leaked")) {
        friendlyMsg = "Ye API key Google ne block kar di hai kyunki ye key online leak ho chuki thi. Kripya Google AI Studio se ek bilkul nayi API key banakar yahan paste karein.";
      } else if (errMsg.includes("API_KEY_INVALID") || errMsg.includes("not valid")) {
        friendlyMsg = "The API key is invalid or not recognized by Google.";
      } else if (errMsg.includes("PERMISSION_DENIED")) {
        friendlyMsg = "Permission denied for this API key. Please create a fresh Gemini API key in Google AI Studio.";
      } else if (errMsg.includes("quota") || errMsg.includes("RESOURCE_EXHAUSTED")) {
        friendlyMsg = "API key is valid, but current quota is exhausted (Billing required for image models).";
      }
      return res.status(400).json({ valid: false, error: friendlyMsg });
    }
  });

  // API POST gemini-task: Unified Server-Side Gemini Engine for Prompt Enhance, Fashion Analysis, Video Understanding & Veo Video
  app.post("/api/gemini-task", async (req, res) => {
    try {
      const licenseGuard = verifyGenerationRequestLicense(req);
      if (!licenseGuard.allowed) {
        return res.status(licenseGuard.statusCode || 403).json({
          error: licenseGuard.error,
          code: "LICENSE_DEVICE_LOCKED",
          expired: Boolean(licenseGuard.expired),
          cancelled: Boolean(licenseGuard.cancelled),
        });
      }

      const { task, customApiKey } = req.body || {};
      const serverApiKey =
        typeof customApiKey === 'string' && customApiKey.trim() !== 'PROXY'
          ? customApiKey.trim()
          : '';

      if (!serverApiKey || serverApiKey.length < 15) {
        return res.status(401).json({
          error: "Gemini API key required. Please add your Gemini API key first.",
          code: "API_KEY_REQUIRED"
        });
      }

      const ai = new GoogleGenAI({
        apiKey: serverApiKey,
        apiVersion: 'v1beta',
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      });

      const mapGeminiError = (err: any) => {
        const raw = err?.message || "Gemini AI request failed.";
        if (raw.includes("reported as leaked")) {
          return { status: 403, error: "Ye Gemini API key Google ne block kar di hai kyunki ye key leak ho chuki thi. Kripya Google AI Studio se nayi key banakar save karein." };
        }
        if (raw.includes("API_KEY_INVALID") || raw.includes("API key not valid")) {
          return { status: 401, error: "Aapki Gemini API key invalid ya expire ho chuki hai. Kripya sahi Gemini API key save karein." };
        }
        if (raw.includes("PERMISSION_DENIED")) {
          return { status: 403, error: "Is Gemini API key par permission denied hai. Kripya Google AI Studio se nayi key banayein." };
        }
        if (raw.includes("quota") || raw.includes("429") || raw.includes("RESOURCE_EXHAUSTED") || raw.includes("billed users")) {
          return { status: 429, error: "Is AI feature ke liye aapke Google AI Studio project par Billing enable ya active quota hona zaroori hai." };
        }
        return { status: 500, error: raw };
      };

      if (task === 'enhance-prompt') {
        const promptIdea = String(req.body?.prompt || '').trim();
        if (!promptIdea) {
          return res.status(400).json({ error: "Prompt text is required." });
        }
        const models = ['gemini-2.5-flash', 'gemini-4-hydrogen', 'gemini-3.1-pro-preview', 'gemini-flash-latest'];
        let lastErr: any = null;
        for (const m of models) {
          try {
            const r = await ai.models.generateContent({
              model: m,
              contents: `User idea: ${promptIdea}`,
              config: {
                systemInstruction: "You are the AI Fashion Architect for a high-end fashion app. Turn the user idea into a 'Cinematic Masterpiece Prompt' optimized for fashion image generation. Describe lighting, camera angle, fabric texture, and model pose under 100 words. Output only the final refined prompt."
              }
            });
            if (r.text) {
              return res.json({ text: r.text.trim() });
            }
          } catch (e: any) {
            lastErr = e;
            const msg = e?.message || "";
            if (msg.includes("reported as leaked") || msg.includes("API_KEY_INVALID") || msg.includes("PERMISSION_DENIED")) {
              break;
            }
          }
        }
        const mapped = mapGeminiError(lastErr);
        return res.status(mapped.status).json({ error: mapped.error });
      }

      if (task === 'fashion-prompt') {
        const instructionText = String(req.body?.instructionText || '');
        const parts = Array.isArray(req.body?.parts) ? req.body.parts : [];
        if (!instructionText) {
          return res.status(400).json({ error: "instructionText is required." });
        }
        const models = ['gemini-2.5-flash', 'gemini-4-hydrogen', 'gemini-3.7-flash', 'gemini-3.5-flash', 'gemini-flash-latest'];
        let lastErr: any = null;
        for (const m of models) {
          try {
            const r = await ai.models.generateContent({
              model: m,
              contents: { parts: [{ text: instructionText }, ...parts] }
            });
            if (r.text) {
              return res.json({ text: r.text.trim(), modelUsed: m });
            }
          } catch (e: any) {
            lastErr = e;
            const msg = e?.message || "";
            if (msg.includes("reported as leaked") || msg.includes("API_KEY_INVALID") || msg.includes("PERMISSION_DENIED")) {
              break;
            }
          }
        }
        const mapped = mapGeminiError(lastErr);
        return res.status(mapped.status).json({ error: mapped.error });
      }

      if (task === 'analyze-video') {
        const videoDataUrl = String(req.body?.videoDataUrl || '');
        const question = String(req.body?.question || '').trim();
        const matches = videoDataUrl.match(/^data:([A-Za-z0-9-+\/]+);base64,(.+)$/);
        if (!matches || !question) {
          return res.status(400).json({ error: "Valid video file and question are required." });
        }
        const models = ['gemini-2.5-flash', 'gemini-4-hydrogen', 'gemini-3.1-pro-preview', 'gemini-flash-latest'];
        let lastErr: any = null;
        for (const m of models) {
          try {
            const r = await ai.models.generateContent({
              model: m,
              contents: {
                parts: [
                  { inlineData: { mimeType: matches[1], data: matches[2] } },
                  { text: question }
                ]
              }
            });
            if (r.text) {
              return res.json({ text: r.text.trim() });
            }
          } catch (e: any) {
            lastErr = e;
            const msg = e?.message || "";
            if (msg.includes("reported as leaked") || msg.includes("API_KEY_INVALID") || msg.includes("PERMISSION_DENIED")) {
              break;
            }
          }
        }
        const mapped = mapGeminiError(lastErr);
        return res.status(mapped.status).json({ error: mapped.error });
      }

      if (task === 'upscale-image') {
        const imageDataUrl = String(req.body?.imageDataUrl || '');
        const rawTarget = String(req.body?.targetSize || '4K').trim().toUpperCase();
        const targetSize: '2K' | '4K' | '8K' = rawTarget === '8K' ? '8K' : rawTarget === '2K' ? '2K' : '4K';
        const matches = imageDataUrl.match(/^data:([A-Za-z0-9-+\/]+);base64,(.+)$/);
        if (!matches) {
          return res.status(400).json({ error: "Valid image data is required for AI upscaling." });
        }

        const imageBetaAi = new GoogleGenAI({
          apiKey: serverApiKey,
          apiVersion: 'v1beta',
          httpOptions: { timeout: 300_000, headers: { 'User-Agent': 'aistudio-build' } }
        });

        try {
          const interaction: any = await imageBetaAi.interactions.create({
            model: 'gemini-nano-banana-3',
            input: [{ type: 'image', mime_type: matches[1], data: matches[2] }],
            generation_config: { image_config: { task: 'upscale' } },
            response_format: { type: 'image', image_size: targetSize },
            store: false
          } as any);

          let outUrl = '';
          if (interaction?.output_image?.data) {
            outUrl = `data:${interaction.output_image.mime_type || 'image/png'};base64,${interaction.output_image.data}`;
          } else {
            for (const step of interaction?.steps ?? []) {
              if (step?.type === 'model_output') {
                for (const block of step?.content ?? []) {
                  if (block?.type === 'image' && block?.data) {
                    outUrl = `data:${block.mime_type || 'image/png'};base64,${block.data}`;
                    break;
                  }
                }
              }
              if (outUrl) break;
            }
          }

          if (!outUrl) {
            return res.status(500).json({ error: `AI upscale completed but returned no ${targetSize} image.` });
          }

          return res.json({
            url: outUrl,
            engine: `gemini-nano-banana-3 (AI Upscale ${targetSize})`,
            imageSize: targetSize
          });
        } catch (err: any) {
          const mapped = mapGeminiError(err);
          return res.status(mapped.status).json({ error: mapped.error });
        }
      }

      if (task === 'generate-video') {
        const prompt = String(req.body?.prompt || '').trim();
        const image = req.body?.image;
        const rawRes = String(req.body?.resolution || '1080p').trim().toLowerCase();
        const resolution: '360p' | '720p' | '1080p' | '4k' =
          rawRes.includes('4k') ? '4k' : rawRes.includes('1080') ? '1080p' : rawRes.includes('360') ? '360p' : '720p';
        const durNum = Math.max(3, Math.min(15, Math.round(Number(req.body?.duration) || 5)));
        const aspectRatio: '9:16' | '16:9' = req.body?.aspectRatio === '16:9' ? '16:9' : '9:16';

        // 1) Primary Video Engine: gemini-omni-1.2-flash (v1beta interactions.create)
        const mediaBetaAi = new GoogleGenAI({
          apiKey: serverApiKey,
          apiVersion: 'v1beta',
          httpOptions: { timeout: 300_000, headers: { 'User-Agent': 'aistudio-build' } }
        });

        let lastErr: any = null;
        try {
          const videoInput: any = image?.data
            ? [
                { type: 'image', mime_type: image.mimeType || 'image/jpeg', data: image.data },
                { type: 'text', text: prompt || 'Animate this exact image smoothly with realistic natural motion.' }
              ]
            : prompt;

          const interaction: any = await mediaBetaAi.interactions.create(
            {
              model: 'gemini-omni-1.2-flash',
              input: videoInput,
              background: false,
              store: false,
              stream: false,
              response_format: {
                type: 'video',
                aspect_ratio: aspectRatio,
                duration: `${durNum}s`,
                resolution,
              }
            } as any,
            { timeout: 300_000 }
          );

          const videoPart = interaction?.output_video;
          if (videoPart?.data) {
            return res.json({
              done: true,
              videoDataUrl: `data:${videoPart.mime_type || 'video/mp4'};base64,${videoPart.data}`,
              modelUsed: 'gemini-omni-1.2-flash',
              resolution,
              duration: durNum,
              aspectRatio
            });
          } else if (videoPart?.uri) {
            const parsedUri = new URL(videoPart.uri);
            if (parsedUri.protocol !== 'https:' || parsedUri.hostname !== 'generativelanguage.googleapis.com') {
              throw new Error(`Unexpected video output host: ${parsedUri.origin}`);
            }
            const upstream = await fetch(parsedUri, {
              headers: { 'x-goog-api-key': serverApiKey }
            });
            if (!upstream.ok) {
              throw new Error(`Video download failed: HTTP ${upstream.status}`);
            }
            const buf = Buffer.from(await upstream.arrayBuffer());
            const mime = upstream.headers.get('content-type') || 'video/mp4';
            return res.json({
              done: true,
              videoDataUrl: `data:${mime};base64,${buf.toString('base64')}`,
              modelUsed: 'gemini-omni-1.2-flash',
              resolution,
              duration: durNum,
              aspectRatio
            });
          }
        } catch (omniErr: any) {
          lastErr = omniErr;
          const msg = omniErr?.message || '';
          console.warn('[Video Gen] gemini-omni-1.2-flash error:', msg.slice(0, 180));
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

        // 2) Fallback: Veo models with requested resolution (720p or 1080p) and aspectRatio
        const veoResolution = resolution === '360p' ? '720p' : resolution === '4k' ? '1080p' : resolution;
        const videoModels = ['veo-3.1-generate-preview', 'veo-3.1-lite-generate-preview', 'veo-2.0-generate-001'];
        for (const vm of videoModels) {
          try {
            const op = await ai.models.generateVideos({
              model: vm,
              prompt,
              image: image?.data ? { imageBytes: image.data, mimeType: image.mimeType || 'image/jpeg' } : undefined,
              config: { numberOfVideos: 1, resolution: veoResolution, aspectRatio }
            });
            return res.json({ operation: op, modelUsed: vm, resolution: veoResolution, aspectRatio });
          } catch (e: any) {
            lastErr = e;
            const msg = e?.message || "";
            if (msg.includes("reported as leaked") || msg.includes("API_KEY_INVALID") || msg.includes("PERMISSION_DENIED")) {
              break;
            }
          }
        }
        const mapped = mapGeminiError(lastErr);
        return res.status(mapped.status).json({ error: mapped.error });
      }

      if (task === 'poll-video') {
        const operation = req.body?.operation;
        if (!operation) {
          return res.status(400).json({ error: "Video operation is required." });
        }
        const updatedOp = await ai.operations.getVideosOperation({ operation });
        if (!updatedOp.done) {
          return res.json({ done: false, operation: updatedOp });
        }
        const downloadLink = updatedOp.response?.generatedVideos?.[0]?.video?.uri;
        if (!downloadLink) {
          return res.status(500).json({ error: "Video generation completed but no video file URL was returned." });
        }
        const parsedUri = new URL(downloadLink);
        if (parsedUri.protocol !== 'https:' || parsedUri.hostname !== 'generativelanguage.googleapis.com') {
          return res.status(500).json({ error: `Unexpected video host: ${parsedUri.origin}` });
        }
        const vidRes = await fetch(parsedUri, {
          headers: { 'x-goog-api-key': serverApiKey }
        });
        if (!vidRes.ok) {
          return res.status(vidRes.status).json({ error: `Failed to download generated video (HTTP ${vidRes.status}).` });
        }
        const buf = Buffer.from(await vidRes.arrayBuffer());
        const mime = vidRes.headers.get('content-type') || 'video/mp4';
        return res.json({
          done: true,
          videoDataUrl: `data:${mime};base64,${buf.toString('base64')}`
        });
      }

      return res.status(400).json({ error: "Unknown gemini-task action." });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to execute Gemini AI task." });
    }
  });

  // API POST provision-gemini-key: Automated In-App Gemini API Key generation via Google OAuth
  app.post("/api/provision-gemini-key", async (req, res) => {
    try {
      const authHeader = req.headers.authorization || "";
      const userAccessToken = authHeader.startsWith("Bearer ")
        ? authHeader.split(" ")[1]
        : (req.body.accessToken || "");

      if (!userAccessToken) {
        return res.status(401).json({
          error: "Missing Google OAuth access token. Please sign in with Google to authorize key generation."
        });
      }

      const gcpHeaders = {
        Authorization: `Bearer ${userAccessToken}`,
        "Content-Type": "application/json"
      };

      // 1. Verify user profile with Google OAuth
      console.log("[Auto-Provision] Verifying Google OAuth Access Token...");
      const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${userAccessToken}` }
      });

      if (!userRes.ok) {
        return res.status(401).json({
          error: "Google OAuth access token is expired or unauthorized. Please re-sign in."
        });
      }

      const userProfile: any = await userRes.json();
      const userEmail = userProfile.email || "Unknown";
      console.log(`[Auto-Provision] User verified: ${userEmail} (${userProfile.sub})`);

      // 2. Locate or create GCP project
      let projectId = "";
      console.log("[Auto-Provision] Checking user's Google Cloud projects...");
      const projectsRes = await fetch("https://cloudresourcemanager.googleapis.com/v1/projects?filter=lifecycleState:ACTIVE", {
        headers: gcpHeaders
      });

      if (projectsRes.ok) {
        const projData: any = await projectsRes.json();
        if (projData.projects && projData.projects.length > 0) {
          // Prefer project matching gen-lang or first active
          const genLangProj = projData.projects.find((p: any) => p.projectId?.includes("gen-lang") || p.projectId?.includes("gemini"));
          projectId = genLangProj ? genLangProj.projectId : projData.projects[0].projectId;
          console.log(`[Auto-Provision] Found existing active GCP project: ${projectId}`);
        }
      }

      if (!projectId) {
        // Attempt to create a dedicated lightweight project
        const newProjId = `gemini-app-${Date.now().toString(36)}`;
        console.log(`[Auto-Provision] Creating new GCP project: ${newProjId}...`);
        const createRes = await fetch("https://cloudresourcemanager.googleapis.com/v1/projects", {
          method: "POST",
          headers: gcpHeaders,
          body: JSON.stringify({
            projectId: newProjId,
            name: "AI Open Image Client"
          })
        });

        if (createRes.ok) {
          projectId = newProjId;
          // Allow 2.5s for GCP Resource Manager propagation
          await new Promise((r) => setTimeout(r, 2500));
        } else {
          const createErrText = await createRes.text().catch(() => "");
          console.warn("[Auto-Provision] Project creation response:", createRes.status, createErrText);
          throw new Error("Could not create Google Cloud Project automatically. Google Cloud account permissions or billing setup may be required.");
        }
      }

      // 3. Enable Generative Language API (generativelanguage.googleapis.com)
      console.log(`[Auto-Provision] Ensuring Generative Language API is enabled for ${projectId}...`);
      const enableUrl = `https://serviceusage.googleapis.com/v1/projects/${projectId}/services/generativelanguage.googleapis.com:enable`;
      await fetch(enableUrl, {
        method: "POST",
        headers: gcpHeaders
      }).catch((e) => console.warn("[Auto-Provision] Enable service notice:", e));

      // 4. Create Restricted Gemini API Key via Cloud API Keys API v2
      console.log(`[Auto-Provision] Generating restricted Gemini API key in ${projectId}...`);
      const createKeyUrl = `https://apikeys.googleapis.com/v2/projects/${projectId}/locations/global/keys`;
      const keyPayload = {
        displayName: `AI Open Image Key (${new Date().toISOString().split("T")[0]})`,
        restrictions: {
          apiTargets: [
            {
              service: "generativelanguage.googleapis.com"
            }
          ]
        }
      };

      const keyCreateRes = await fetch(createKeyUrl, {
        method: "POST",
        headers: gcpHeaders,
        body: JSON.stringify(keyPayload)
      });

      if (!keyCreateRes.ok) {
        const keyErrText = await keyCreateRes.text().catch(() => "");
        console.warn("[Auto-Provision] API Key creation returned:", keyCreateRes.status, keyErrText);
        throw new Error(`Google Cloud API Keys service returned status ${keyCreateRes.status}. Please check GCP API permissions.`);
      }

      const keyOp: any = await keyCreateRes.json();
      let keyResourceName = keyOp.response?.name;

      // If operation is asynchronous, poll operation
      if (!keyResourceName && keyOp.name) {
        console.log(`[Auto-Provision] Polling operation ${keyOp.name}...`);
        for (let i = 0; i < 8; i++) {
          await new Promise((r) => setTimeout(r, 1200));
          const opRes = await fetch(`https://apikeys.googleapis.com/v2/${keyOp.name}`, {
            headers: gcpHeaders
          });
          if (opRes.ok) {
            const opData: any = await opRes.json();
            if (opData.done) {
              keyResourceName = opData.response?.name;
              break;
            }
          }
        }
      }

      if (!keyResourceName) {
        throw new Error("API Key creation timed out or resource name not received.");
      }

      // 5. Fetch plaintext API key string
      console.log(`[Auto-Provision] Fetching key string for ${keyResourceName}...`);
      const keyStringRes = await fetch(`https://apikeys.googleapis.com/v2/${keyResourceName}/keyString`, {
        headers: gcpHeaders
      });

      if (!keyStringRes.ok) {
        throw new Error("Failed to retrieve generated API key string from Google Cloud.");
      }

      const keyStringData: any = await keyStringRes.json();
      const rawApiKey = keyStringData.keyString;

      if (!rawApiKey || !rawApiKey.startsWith("AIza")) {
        throw new Error("Received unexpected API key format from Google Cloud.");
      }

      console.log(`[Auto-Provision] SUCCESS! Gemini API key generated for ${userEmail}: ${rawApiKey.slice(0, 8)}...`);

      return res.json({
        success: true,
        apiKey: rawApiKey,
        projectId,
        email: userEmail,
        message: "Gemini API key generated and connected successfully!"
      });
    } catch (err: any) {
      console.error("[Auto-Provision Error]:", err);
      let status = 500;
      let msg = err.message || "Failed to provision Gemini API key.";

      if (msg.includes("Unexpected token") || msg.includes("is not valid JSON") || msg.includes("<html>")) {
        msg = "Google Cloud automated project setup returned an unexpected response. Kripya niche diye gaye link (Google AI Studio) se direct 100% muft Gemini API key banakar yahan paste karein.";
      } else if (msg.includes("billing") || msg.includes("402")) {
        status = 402;
        msg = "Google Cloud billing account required for automated project creation. Kripya direct Google AI Studio se free API key copy karke paste karein.";
      } else if (msg.includes("403") || msg.includes("permission")) {
        status = 403;
        msg = "Insufficient Google Cloud permissions. Kripya direct Google AI Studio se free API key copy karke paste karein.";
      }

      return res.status(status).json({
        success: false,
        error: msg
      });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // In production, detect dist directory accurately
    const possibleDistPaths = [
      path.join(process.cwd(), "dist"),
      path.join(__dirname),
      path.join(__dirname, "..", "dist"),
    ];
    const distPath = possibleDistPaths.find((p) => fs.existsSync(path.join(p, "index.html"))) || path.join(process.cwd(), "dist");

    app.use(express.static(distPath));
    // SPA fallback with dynamic OpenGraph / WhatsApp preview replacement
    app.get("*", (req, res) => {
      const htmlPath = path.join(distPath, "index.html");
      try {
        if (fs.existsSync(htmlPath)) {
          let html = fs.readFileSync(htmlPath, "utf8");
          const protocol = req.headers["x-forwarded-proto"] || req.protocol || "https";
          const host = req.get("host");
          const currentUrl = `${protocol}://${host}`;
          
          // Replace all occurrences of the hardcoded vercel domain with current deployment domain
          html = html.replace(/https:\/\/ai-openimage\.com/g, currentUrl);
          
          res.send(html);
        } else {
          res.sendFile(htmlPath);
        }
      } catch (err) {
        console.error("Error reading index.html for dynamic OG injection:", err);
        res.sendFile(htmlPath);
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
