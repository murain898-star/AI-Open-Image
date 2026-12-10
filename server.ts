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

      // Multimodal Vision Inspection of uploaded photos using gemini-3.6-flash
      if (imageParts.length > 0) {
        try {
          console.log(`[Studio Gen] Inspecting ${imageParts.length} images with Gemini 3.6 Flash Multimodal Vision (${normalizedMode} mode)...`);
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
            model: 'gemini-3.6-flash',
            contents: {
              parts: [
                ...imageParts,
                { text: visionInstruction }
              ]
            }
          });

          const visionText = visionRes.text || "";
          console.log(`[Studio Gen] Vision Analysis complete:`, visionText.slice(0, 180));

          const sMatch = visionText.match(/SUBJECT:\s*([^\n\r]+)/i);
          if (sMatch) analyzedSubjectDetails = sMatch[1].trim();

          const gMatch = visionText.match(/GARMENT:\s*([^\n\r]+)/i);
          if (gMatch) analyzedGarmentDetails = gMatch[1].trim();

          const mMatch = visionText.match(/MODEL:\s*([^\n\r]+)/i);
          if (mMatch && mMatch[1].trim().toLowerCase() !== 'none') analyzedModelDetails = mMatch[1].trim();

          const bMatch = visionText.match(/BACKGROUND:\s*([^\n\r]+)/i);
          if (bMatch && bMatch[1].trim().toLowerCase() !== 'none') analyzedBgDetails = bMatch[1].trim();

          analyzedPrompt = visionText;
        } catch (visionErr: any) {
          console.warn(`[Studio Gen] Gemini 3.6 Flash vision analysis note:`, visionErr?.message?.slice(0, 120) || visionErr);
        }
      }

      const supportedRatio = ["1:1", "3:4", "4:3", "9:16", "16:9"].includes(aspectRatio) ? aspectRatio : "3:4";

      let finalStudioPrompt = "";
      if (normalizedMode === 'fashion') {
        const garmentDescription = analyzedGarmentDetails || (garmentType && garmentType !== 'Auto' ? `${garmentType} outfit` : `traditional Indian pinkish-red silk saree with intricate golden leaf and floral motifs, gold zari borders, draped elegantly over the shoulder`);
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
Strict quality guidelines: Photorealistic commercial studio photograph, crisp true-to-life textures, natural reflections and contact shadows, sharp focus, authentic lighting, 8k high-definition finish.`;
      }

      // Candidate Gemini native image models
      const candidateImageModels = [
        'gemini-3.1-flash-image',
        'gemini-3.1-flash-lite-image',
        'gemini-3-pro-image'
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
          if (imgModel !== 'gemini-3.1-flash-lite-image') {
            imageConfig.imageSize = '1K';
          }

          const imageGenRes = await ai.models.generateContent({
            model: imgModel,
            contents: {
              parts: contentsParts
            },
            config: {
              imageConfig
            }
          });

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
          const isQuota = genErr?.message?.includes("quota") || genErr?.message?.includes("429") || genErr?.message?.includes("RESOURCE_EXHAUSTED") || genErr?.message?.includes("limit: 0");
          
          if (isQuota) {
            console.log(`[Studio Gen] Gemini ${imgModel} free-tier quota reached. Switching seamlessly to Precision Synthesis Engine.`);
            break;
          } else {
            console.log(`[Studio Gen] ${imgModel} note:`, genErr?.message?.slice(0, 100) || "unavailable");
          }

          if (genErr?.message?.includes("API_KEY_INVALID") || genErr?.message?.includes("API key not valid")) {
            break;
          }
        }
      }

      if (!generatedImageBase64) {
        console.log(`[Studio Gen] Generating with High-Fidelity Precision Synthesis Engine (${normalizedMode} mode)...`);
        try {
          let synthesisPrompt = "";
          if (normalizedMode === 'fashion') {
            const cleanGarment = analyzedGarmentDetails 
              ? analyzedGarmentDetails.replace(/blouse/gi, 'matching blouse')
              : (prompt ? sanitizePromptForDiffusion(prompt) : 'traditional Indian designer outfit with intricate motifs and fine fabric drape');
            const cleanModel = analyzedModelDetails || `${gender === 'Male' ? 'handsome Indian male fashion model' : 'gorgeous Indian female fashion model'} with natural warm skin tone`;
            const cleanBg = analyzedBgDetails || (background && background !== 'Uploaded Reference' ? background : 'luxury fashion studio with natural daylight');
            synthesisPrompt = `Award-winning RAW photo, ultra-photorealistic DSLR portrait of ${cleanModel}, wearing ${cleanGarment}. Setting: ${cleanBg}. ${prompt ? sanitizePromptForDiffusion(prompt) : ''} 8k resolution, sharp focus, authentic skin pores, crisp fabric texture, no illustration, no 3d render.`.slice(0, 1500);
          } else {
            const subjectDesc = analyzedSubjectDetails ? `${analyzedSubjectDetails}. ` : '';
            const bgDesc = analyzedBgDetails ? `Environment: ${analyzedBgDetails}. ` : '';
            const cleanDirectives = sanitizePromptForDiffusion(prompt || '');
            const styleExtras = [productCategory !== 'Auto' ? productCategory : '', shotStyle, lighting].filter(Boolean).join(', ');
            synthesisPrompt = `Ultra-photorealistic commercial studio photograph, ${styleExtras}. ${subjectDesc}${bgDesc}${cleanDirectives}. Sharp focus, realistic lighting, crisp textures, authentic shadows, 8k DSLR quality.`.slice(0, 1500);
          }

          const payload: any = {
            prompt: synthesisPrompt,
            model: "flux-realism",
            nologo: true,
            width: genWidth,
            height: genHeight,
            seed: Math.floor(Math.random() * 999999)
          };

          if (imageParts.length > 0 && imageParts[0].inlineData) {
            const mime = imageParts[0].inlineData.mimeType || 'image/jpeg';
            const b64 = imageParts[0].inlineData.data;
            payload.image = `data:${mime};base64,${b64}`;
          }

          const fluxRes = await fetch('https://image.pollinations.ai/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          
          if (fluxRes.ok) {
            const buffer = await fluxRes.arrayBuffer();
            if (buffer && buffer.byteLength > 5000) {
              generatedImageBase64 = `data:image/jpeg;base64,${Buffer.from(buffer).toString('base64')}`;
              engineUsed = "High-Definition Studio AI (FLUX Precision Engine)";
              console.log(`[Studio Gen] Image generated successfully! (${buffer.byteLength} bytes)`);
            }
          } else {
             console.log(`[Studio Gen] Synthesis fallback failed with status: ${fluxRes.status}`);
          }
        } catch (fluxErr: any) {
          console.log(`[Studio Gen] Synthesis fallback note:`, fluxErr?.message || fluxErr);
        }
      }

      if (!generatedImageBase64) {
        const rawErrMsg = geminiLastError?.message || "Unknown error";
        let userMessage = "Could not generate image. Please verify your connection or Gemini API key.";

        if (rawErrMsg.includes("quota") || rawErrMsg.includes("429") || rawErrMsg.includes("RESOURCE_EXHAUSTED") || rawErrMsg.includes("limit: 0")) {
          userMessage = "Google Gemini AI image models require an active Gemini API key with billing enabled (Paid tier). Please connect your billing account in Google AI Studio.";
        } else if (rawErrMsg.includes("API_KEY_INVALID") || rawErrMsg.includes("API key not valid")) {
          userMessage = "The provided Gemini API key is invalid or expired. Please check your Gemini API key in Settings.";
        } else {
          userMessage = `Generation error: ${rawErrMsg}`;
        }

        throw new Error(userMessage);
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
      if (!apiKey || typeof apiKey !== 'string' || apiKey.trim().length < 10) {
        return res.status(400).json({ valid: false, error: "Please provide a valid Gemini API key string." });
      }

      const ai = new GoogleGenAI({
        apiKey: apiKey.trim(),
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      });

      // Quick test call to verify permissions using current supported Gemini flash model
      await ai.models.generateContent({
        model: 'gemini-3.6-flash',
        contents: 'Ping',
        config: { maxOutputTokens: 2 }
      });

      let billingActive = false;
      let billingMessage = "";

      if (checkBilling) {
        try {
          // Attempt lightweight Imagen ping to verify billing tier
          await ai.models.generateImages({
            model: 'imagen-3.0-generate-002',
            prompt: 'dot',
            config: { numberOfImages: 1, outputMimeType: 'image/jpeg', aspectRatio: '1:1' }
          });
          billingActive = true;
          billingMessage = "Billing is fully active! Imagen 3 image generation is enabled.";
        } catch (imgErr: any) {
          const m = imgErr?.message || "";
          if (m.includes("quota") || m.includes("RESOURCE_EXHAUSTED") || m.includes("billing") || m.includes("BILLING_DISABLED")) {
            billingActive = false;
            billingMessage = "Card / Billing not linked yet. Please scan the QR code or click Link Billing.";
          } else {
            // Some other condition or rate limit
            billingActive = false;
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
      console.warn("[Verify Key Error]:", err?.message || err);
      const errMsg = err?.message || "Invalid or unauthorized API key";
      let friendlyMsg = errMsg;
      if (errMsg.includes("API_KEY_INVALID") || errMsg.includes("not valid")) {
        friendlyMsg = "The API key is invalid or not recognized by Google.";
      } else if (errMsg.includes("quota") || errMsg.includes("RESOURCE_EXHAUSTED")) {
        friendlyMsg = "API key is valid, but current quota is exhausted (Billing required for image models).";
      }
      return res.status(400).json({ valid: false, error: friendlyMsg });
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
