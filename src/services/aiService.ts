import { AppState, CatalogueModelGarments, ImageQuality, VideoResolution } from "../types";
import { getDeviceAuthHeaders, notifyLicenseLocked } from "../lib/deviceIdentity";

export type NativeImageSize = "1K" | "2K" | "4K" | "8K";
export type NativeVideoResolution = "360p" | "720p" | "1080p" | "4k";

export function resolveNativeImageSize(quality?: ImageQuality | string): NativeImageSize {
  const q = String(quality || "4K").trim().toUpperCase();
  if (q === "8K" || q.includes("GIGAPIXEL") || q.includes("PRINT (5792")) return "8K";
  if (q === "4K" || q === "ULTRA") return "4K";
  if (q === "2K" || q === "FHD" || q === "HD") return "2K";
  if (q === "1K" || q === "STANDARD" || q.includes("LOW RES")) return "1K";
  return "4K";
}

export function resolveNativeVideoResolution(res?: VideoResolution | string): NativeVideoResolution {
  const r = String(res || "1080p").trim().toLowerCase();
  if (r.includes("4k")) return "4k";
  if (r.includes("1080")) return "1080p";
  if (r.includes("360")) return "360p";
  return "720p";
}

function resolveVideoAspectRatio(state: AppState): "9:16" | "16:9" {
  if (state.aspectRatio === "16:9" || state.aspectRatio === "4:3") return "16:9";
  if (state.aspectRatio === "Custom") {
    return (state.customWidth || 9) > (state.customHeight || 16) ? "16:9" : "9:16";
  }
  return "9:16";
}

function resolveImageAspectRatio(state: AppState): string {
  const allowed = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"];
  if (state.aspectRatio && state.aspectRatio !== "Custom" && allowed.includes(state.aspectRatio)) {
    return state.aspectRatio;
  }
  if (state.aspectRatio === "Custom" && state.customWidth && state.customHeight) {
    const ratio = state.customWidth / state.customHeight;
    if (ratio >= 2.0) return "21:9";
    if (ratio >= 1.55) return "16:9";
    if (ratio >= 1.38) return "3:2";
    if (ratio >= 1.18) return "4:3";
    if (ratio >= 0.9) return "1:1";
    if (ratio >= 0.78) return "4:5";
    if (ratio >= 0.68) return "3:4";
    if (ratio >= 0.6) return "2:3";
    return "9:16";
  }
  return "3:4";
}

// Keep high sharpness for single/primary product & garment photos so fine embroidery, zari, logos, and text stay accurate.
async function resizeImageBase64(base64Str: string, maxWidth = 1536, maxHeight = 1536): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let width = img.width;
      let height = img.height;

      if (width <= maxWidth && height <= maxHeight) {
        resolve(base64Str);
        return;
      }

      if (width / height > maxWidth / maxHeight) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      } else {
        width = Math.round((width * maxHeight) / height);
        height = maxHeight;
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const isPng = base64Str.startsWith("data:image/png");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        if (!isPng) {
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL(isPng ? "image/png" : "image/jpeg", 0.92));
      } else {
        resolve(base64Str);
      }
    };
    img.onerror = () => resolve(base64Str);
    img.src = base64Str;
  });
}

function getApiKey(_model: string, overrideKey?: string | null): string {
  if (overrideKey && overrideKey.trim().length >= 15 && overrideKey.trim() !== "PROXY") {
    return overrideKey.trim();
  }
  try {
    const userSavedKey =
      localStorage.getItem("fashion_ai_gemini_key") ||
      localStorage.getItem("USER_GEMINI_API_KEY");
    if (userSavedKey && userSavedKey.trim().length >= 15 && userSavedKey.trim() !== "PROXY") {
      return userSavedKey.trim();
    }
  } catch (e) {}

  return "";
}

function extractBase64Data(dataUrl: string) {
  const matches = dataUrl.match(/^data:([A-Za-z0-9-+\/]+);base64,(.+)$/);
  if (!matches || matches.length !== 3) {
    throw new Error("Invalid base64 image data.");
  }
  return { mimeType: matches[1], data: matches[2] };
}

async function addModelGarmentsToParts(
  model: CatalogueModelGarments,
  label: string,
  parts: any[],
  maxDim: number,
  baseImageForVideoRef: { current: { mimeType: string; data: string } | null }
) {
  const gType = model.garmentType;
  const pushRef = async (imgUrl: string | null | undefined, desc: string, isPrimary = false) => {
    if (!imgUrl) return;
    try {
      const resized = await resizeImageBase64(imgUrl, maxDim, maxDim);
      const { mimeType, data } = extractBase64Data(resized);
      parts.push({ inlineData: { mimeType, data } });
      parts.push({ text: desc });
      if (isPrimary && !baseImageForVideoRef.current) {
        baseImageForVideoRef.current = { mimeType, data };
      }
    } catch (err) {
      console.error(`Failed to process reference image for ${label}:`, err);
    }
  };

  if (gType === "Dress") {
    await pushRef(model.dressTopImage, `[PRIMARY GARMENT REFERENCE - ${label} Top/Kurti]: Reproduce this exact top/kurti color, fabric, embroidery, print, neckline, and sleeves.`, true);
    await pushRef(model.dressBottomImage, `[GARMENT REFERENCE - ${label} Bottom/Salwar/Palazzo/Pants]: Reproduce this exact bottom wear color, cut, fabric, border, and embroidery.`);
    await pushRef(model.dressDupattaImage, `[GARMENT REFERENCE - ${label} Dupatta/Scarf]: Reproduce this exact dupatta color, fabric sheen, print/motifs, and border.`);
  } else if (gType === "Saree") {
    await pushRef(model.sareeImage, `[PRIMARY GARMENT REFERENCE - ${label} Saree]: Reproduce this exact saree color, fabric, weaving, motifs, pallu, and border design.`, true);
    await pushRef(model.blouseImage, `[GARMENT REFERENCE - ${label} Blouse]: Reproduce this exact blouse color, fabric, neckline, sleeves, and work.`);
  } else {
    const labelName = gType && gType !== "Auto" ? gType : "Outfit/Product";
    await pushRef(
      model.outfitImage,
      `[PRIMARY UPLOADED REFERENCE - ${label} ${labelName}]: Reproduce this exact ${labelName.toLowerCase()} with identical color shade, shape, pattern, embroidery/motifs, borders, fabric texture, and any visible branding or text.`,
      true
    );
  }
}

function buildBackgroundDescription(state: AppState): string {
  switch (state.background) {
    case "Solid Color":
      return state.customBackground?.trim()
        ? `clean solid minimalist studio background in exact color ${state.customBackground.trim()} with soft natural ground shadow`
        : `clean solid minimalist light neutral studio background with soft natural ground shadow`;
    case "Outdoor":
      return state.customBackground?.trim()
        ? `natural outdoor setting: ${state.customBackground.trim()} with authentic daylight and soft depth of field`
        : `tasteful natural outdoor courtyard/garden setting with soft daylight, authentic depth of field, and natural shadows`;
    case "Studio":
      return `professional commercial photography studio with soft diffused softbox lighting, clean seamless backdrop, and natural contact shadows`;
    case "Minimalist Studio":
      return `modern minimalist studio with warm neutral architectural tones, subtle clean arches, and soft diffused natural lighting`;
    case "Vintage Mansion":
      return `luxurious vintage heritage mansion interior with classical marble pillars, arched windows, and warm natural ambient light`;
    case "Cyberpunk City":
      return `futuristic night city street with neon lights, wet reflective pavement, and cinematic depth of field`;
    case "Neon Lights":
      return `modern creative studio illuminated with controlled artistic neon rim lighting and clean dark backdrop`;
    case "Beach Resort":
      return `luxury beach resort poolside terrace with turquoise water, stone deck, palm trees, and warm golden sunlight`;
    case "Luxury Hotel":
      return `grand luxury hotel lobby with marble floors, warm architectural lighting, and refined upscale decor`;
    case "Urban Street":
      return `clean modern upscale city street with glass boutique facades and natural afternoon daylight`;
    case "Custom":
      return state.customBackground?.trim()
        ? `exact background scene requested by user: ${state.customBackground.trim()}`
        : `clean professional studio background`;
    case "Uploaded":
      return `the exact uploaded background reference image environment with matched lighting, perspective, and contact shadows`;
    case "AI Generated":
      return state.aiBackgroundStyle?.trim()
        ? `exact background style requested by user: ${state.aiBackgroundStyle.trim()}`
        : `clean realistic editorial photography backdrop`;
    default:
      return `clean realistic photography background with soft natural lighting`;
  }
}

function buildPoseDescription(state: AppState): string {
  const pose = state.pose || "Standing";
  switch (pose) {
    case "Close-up":
      return "medium close-up portrait framing clearly showing head, shoulders, face, upper garment, and fine texture details (do not crop the top of the head)";
    case "Walking":
      return "full-length head-to-toe shot captured mid-stride walking naturally forward, showing the entire outfit and footwear clearly with space above head and below feet";
    case "Sitting":
      return "full-length naturally seated pose on an elegant minimal chair/bench with the full outfit and footwear cleanly visible";
    case "Dynamic":
      return "full-length dynamic high-fashion editorial pose clearly displaying garment drape, flow, and full silhouette from head to toe";
    case "Fancy Pose":
      return "full-length refined editorial 3/4 pose showcasing the complete garment silhouette, embroidery/details, and natural graceful drape from head to toe";
    case "Standing":
    default:
      return "full-length upright front-facing standing pose showing the complete outfit cleanly from head to toe with visible headroom and ground space beneath footwear";
  }
}

function buildColorAndStylingDirectives(state: AppState): string {
  const lines: string[] = [];

  if (state.enableOutfitColor && state.outfitColor?.trim()) {
    lines.push(`Overall garment color override requested by user: change the primary garment base color to exactly ${state.outfitColor.trim()} while preserving all prints, embroidery, weave, and borders.`);
  }

  if (Array.isArray(state.colorModifications) && state.colorModifications.length > 0) {
    const validMods = state.colorModifications.filter((m) => m.element?.trim() && m.color?.trim());
    if (validMods.length > 0) {
      const modText = validMods.map((m) => `${m.element.trim()} -> ${m.color.trim()}`).join(", ");
      lines.push(`Specific color modifications requested by user: ${modText}.`);
    }
  }

  if (state.enableJewellery) {
    if (state.jewelleryDescription?.trim()) {
      lines.push(`Jewellery directive requested by user: ${state.jewelleryDescription.trim()}.`);
    } else if (state.jewelleryImage) {
      lines.push(`Jewellery directive: accurately wear the exact jewellery shown in the uploaded jewellery reference image.`);
    }
  } else if (state.garmentType !== "Jewelry") {
    lines.push(`Jewellery: keep accessories minimal and natural so they never distract from or alter the uploaded garment/product.`);
  }

  if (state.styleExtra && state.styleExtra !== "None") {
    lines.push(`Style / Prop selected by user: ${state.styleExtra}.`);
  }

  if (state.customPrompt?.trim()) {
    lines.push(`CRITICAL USER PROMPT (follow exactly): ${state.customPrompt.trim()}.`);
  }

  return lines.join("\n");
}

function hasUploadedFashionGarment(state: AppState): boolean {
  return Boolean(
    state.sareeImage ||
      state.blouseImage ||
      state.outfitImage ||
      state.dressTopImage ||
      state.dressBottomImage ||
      state.dressDupattaImage ||
      state.animateReferenceImage ||
      (state.creationType === "Catalogue" && state.catalogueModels.some((m) => m.outfitImage || m.dressTopImage || m.sareeImage)) ||
      (state.creationType === "Poster" && state.posterModels.some((m) => m.outfitImage || m.dressTopImage || m.sareeImage))
  );
}

export async function generateFashionMedia(
  state: AppState,
  onProgress?: (msg: string) => void
): Promise<{ url: string; type: "image" | "video" }> {
  const apiKey = getApiKey("gemini-nano-banana-3");
  if (!apiKey || apiKey.length < 15) {
    throw new Error("Gemini API Key required. Please add your Gemini API key before generating.");
  }

  const parts: any[] = [];
  const baseImageForVideoRef: { current: { mimeType: string; data: string } | null } = { current: null };

  const isMultiModelBatch =
    state.creationType === "Catalogue" ||
    (state.creationType === "Poster" && state.posterPages === 2) ||
    state.modelCount > 2;

  // High-fidelity reference sizing so embroidery, zari, borders, and labels transfer accurately
  const maxDim =
    state.quality === "Low Res (Free)"
      ? 768
      : isMultiModelBatch
        ? 768
        : 1536;

  if (state.animateReferenceImage) {
    const resized = await resizeImageBase64(state.animateReferenceImage, 1536, 1536);
    const { mimeType, data } = extractBase64Data(resized);
    parts.push({ inlineData: { mimeType, data } });
    parts.push({ text: "[STARTING FRAME REFERENCE]: Animate this exact uploaded image faithfully without changing the person, outfit, colors, logo, or product design." });
    baseImageForVideoRef.current = { mimeType, data };
  } else {
    if (state.modelReferenceImage) {
      try {
        const resizedModel = await resizeImageBase64(state.modelReferenceImage, maxDim, maxDim);
        const { mimeType, data } = extractBase64Data(resizedModel);
        parts.push({ inlineData: { mimeType, data } });
        parts.push({ text: "[MODEL FACE & IDENTITY REFERENCE]: Preserve this exact person's face, features, skin tone, and hair faithfully." });
      } catch (err) {
        console.error("Failed to process model reference image:", err);
      }
    }

    if (state.background === "Uploaded" && state.backgroundImage) {
      try {
        const resizedBg = await resizeImageBase64(state.backgroundImage, maxDim, maxDim);
        const { mimeType, data } = extractBase64Data(resizedBg);
        parts.push({ inlineData: { mimeType, data } });
        parts.push({ text: "[BACKGROUND ENVIRONMENT REFERENCE]: Place the subject cleanly inside this exact uploaded background with matched perspective, light, and ground shadow." });
      } catch (err) {
        console.error("Failed to process background image:", err);
      }
    }

    if (state.enableJewellery && state.jewelleryImage) {
      try {
        const resizedJewel = await resizeImageBase64(state.jewelleryImage, 1024, 1024);
        const { mimeType, data } = extractBase64Data(resizedJewel);
        parts.push({ inlineData: { mimeType, data } });
        parts.push({ text: "[JEWELLERY REFERENCE]: Match this exact uploaded jewellery design accurately." });
      } catch (err) {
        console.error("Failed to process jewellery image:", err);
      }
    }

    if (state.creationType === "Catalogue") {
      const activePages = state.cataloguePages || 12;
      const models = state.catalogueModels.slice(0, activePages);
      for (let i = 0; i < models.length; i++) {
        const label = i === 0 ? "Model 1 (Cover Page)" : `Model ${i + 1} (Page ${i + 1})`;
        await addModelGarmentsToParts(models[i], label, parts, maxDim, baseImageForVideoRef);
      }
    } else if (state.creationType === "Poster") {
      if (state.posterPages === 1) {
        if (state.posterModels && state.posterModels[0]) {
          await addModelGarmentsToParts(state.posterModels[0], "Poster Model 1", parts, maxDim, baseImageForVideoRef);
        }
      } else {
        const coverModel = state.posterModels && state.posterModels[0];
        if (coverModel) {
          await addModelGarmentsToParts(coverModel, "Poster Cover Page Model", parts, maxDim, baseImageForVideoRef);
        }
        const activeModels = state.posterModels.slice(1, 1 + (state.posterMainPageModels || 6));
        for (let i = 0; i < activeModels.length; i++) {
          await addModelGarmentsToParts(activeModels[i], `Poster Main Page Model ${i + 1}`, parts, maxDim, baseImageForVideoRef);
        }
      }
    } else if (state.creationType === "Photo" && state.modelCount > 1) {
      const activeModels = state.catalogueModels.slice(0, state.modelCount);
      for (let i = 0; i < activeModels.length; i++) {
        await addModelGarmentsToParts(activeModels[i], `Photo Model ${i + 1}`, parts, maxDim, baseImageForVideoRef);
      }
    } else {
      const singleModel: CatalogueModelGarments = {
        id: 1,
        garmentType: state.mode === "saree" ? "Saree" : state.garmentType,
        outfitImage: state.outfitImage,
        dressTopImage: state.dressTopImage,
        dressBottomImage: state.dressBottomImage,
        dressDupattaImage: state.dressDupattaImage,
        sareeImage: state.sareeImage,
        blouseImage: state.blouseImage,
      };
      await addModelGarmentsToParts(singleModel, "Primary Subject", parts, maxDim, baseImageForVideoRef);
    }
  }

  const baseImageForVideo = baseImageForVideoRef.current;
  const hasRefPhotos = parts.some((p) => p?.inlineData?.data);
  const bgDesc = buildBackgroundDescription(state);
  const poseDesc = buildPoseDescription(state);
  const stylingDirectives = buildColorAndStylingDirectives(state);
  const isCoverCloseup =
    (state.creationType === "Catalogue" || (state.creationType === "Poster" && state.posterPages === 2)) &&
    state.coverCloseup !== false;

  const subjectLine = state.modelReferenceImage
    ? `Use the exact person shown in the uploaded model reference photo.`
    : state.gender === "Male"
      ? `Natural photorealistic Indian male model with realistic skin texture and neat grooming.`
      : state.gender === "Non-binary"
        ? `Natural photorealistic fashion model with realistic skin texture and refined grooming.`
        : `Natural photorealistic Indian female fashion model with realistic skin texture, warm natural expression, and well-styled dark hair.`;

  const garmentLabel =
    state.mode === "saree"
      ? "Saree"
      : state.garmentType && state.garmentType !== "Auto"
        ? state.garmentType
        : hasUploadedFashionGarment(state)
          ? "exact outfit/product shown in the uploaded reference image"
          : "outfit described by the user prompt";

  const promptSections: string[] = [];
  if (hasRefPhotos) {
    promptSections.push(
      `STRICT FAITHFULNESS MANDATE: Every uploaded photo is the ground truth. Preserve the EXACT garment/product design, exact color shade, exact embroidery/motifs/print layout, exact border width and pattern, exact fabric texture, exact logo/label text, and exact silhouette from the uploaded images. Do NOT invent a different outfit, different color, or unrelated item.`
    );
  }
  promptSections.push(
    `Subject: ${subjectLine}`,
    `Garment / Product: ${garmentLabel}.`,
    `Composition & Pose: ${isCoverCloseup ? "clean chest-up/waist-up editorial cover portrait clearly showing face, shoulders, and upper garment details without cropping the head" : poseDesc}.`,
    `Environment & Background: ${bgDesc}.`
  );
  if (stylingDirectives) {
    promptSections.push(stylingDirectives);
  }
  promptSections.push(
    `Photography Quality: Authentic high-resolution commercial DSLR photograph, natural skin pores, tack-sharp fabric weave and embroidery detail, realistic natural lighting and contact shadows, zero illustration/3D/plastic artifacts.`
  );

  const finalPrompt = promptSections.join("\n");

  // ======================= VIDEO GENERATION =======================
  if (state.outputFormat === "video") {
    const requestedVideoRes = resolveNativeVideoResolution(state.videoResolution);
    const requestedDuration = Math.max(3, Math.min(15, Math.round(Number(state.videoDuration) || 5)));
    const requestedVideoRatio = resolveVideoAspectRatio(state);

    const videoPromptParts: string[] = [];
    if (baseImageForVideo) {
      videoPromptParts.push(
        `Animate the exact uploaded reference image faithfully. Preserve the exact person, face, outfit/product design, colors, embroidery, logos, and background details without altering them.`
      );
    }
    videoPromptParts.push(
      state.customPrompt?.trim()
        ? `User Video Direction: ${state.customPrompt.trim()}`
        : `Smooth natural cinematic fashion showcase motion: gentle camera push-in, subtle natural breathing and fabric movement showing the ${garmentLabel} clearly in ${bgDesc}.`,
      `Pose / Motion: ${poseDesc}.`,
      `Quality: photorealistic commercial video, natural lighting, crisp fabric detail, steady cinematic motion.`
    );

    if (onProgress) {
      onProgress(`Generating ${requestedVideoRes.toUpperCase()} (${requestedDuration}s, ${requestedVideoRatio}) video with Google AI...`);
    }

    const startRes = await fetch("/api/gemini-task", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getDeviceAuthHeaders(),
      },
      body: JSON.stringify({
        task: "generate-video",
        prompt: videoPromptParts.join("\n"),
        image: baseImageForVideo || undefined,
        resolution: requestedVideoRes,
        duration: requestedDuration,
        aspectRatio: requestedVideoRatio,
        customApiKey: apiKey,
      }),
    });

    const startData = await startRes.json().catch(() => ({}));
    if (!startRes.ok) {
      if (
        startRes.status === 403 &&
        (startData?.expired || startData?.cancelled || startData?.code === "LICENSE_DEVICE_LOCKED")
      ) {
        notifyLicenseLocked({
          reason: startData?.error,
          expired: Boolean(startData?.expired),
          cancelled: Boolean(startData?.cancelled),
        });
      }
      throw new Error(startData?.error || "Failed to start video generation.");
    }

    // Immediate synchronous completion (gemini-omni-1.2-flash)
    if (startData?.done && startData?.videoDataUrl) {
      return { url: startData.videoDataUrl, type: "video" };
    }

    // Fallback async operation polling (Veo)
    if (!startData?.operation) {
      throw new Error(startData?.error || "Video generation did not return a video or job handle.");
    }

    let operation = startData.operation;
    for (let pollAttempt = 0; pollAttempt < 42; pollAttempt++) {
      if (onProgress) {
        onProgress(`Rendering ${requestedVideoRes.toUpperCase()} fashion video (${(pollAttempt + 1) * 5}s)...`);
      }
      await new Promise((resolve) => setTimeout(resolve, 5000));
      const pollRes = await fetch("/api/gemini-task", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getDeviceAuthHeaders(),
        },
        body: JSON.stringify({
          task: "poll-video",
          operation,
          customApiKey: apiKey,
        }),
      });
      const pollData = await pollRes.json().catch(() => ({}));
      if (!pollRes.ok) {
        if (
          pollRes.status === 403 &&
          (pollData?.expired || pollData?.cancelled || pollData?.code === "LICENSE_DEVICE_LOCKED")
        ) {
          notifyLicenseLocked({
            reason: pollData?.error,
            expired: Boolean(pollData?.expired),
            cancelled: Boolean(pollData?.cancelled),
          });
        }
        throw new Error(pollData?.error || "Failed while polling video status.");
      }
      if (pollData.done && pollData.videoDataUrl) {
        return { url: pollData.videoDataUrl, type: "video" };
      }
      if (pollData.operation) {
        operation = pollData.operation;
      }
    }
    throw new Error("Video generation timed out. Please try again.");
  }

  // ======================= DIRECT NATIVE IMAGE GENERATION (1K / 2K / 4K / 8K — NO UPSCALING) =======================
  const requestedSize = resolveNativeImageSize(state.quality);
  const chosenRatio = resolveImageAspectRatio(state);

  if (onProgress) {
    onProgress(`Generating native ${requestedSize} image directly via Google Gemini AI (no upscaling)...`);
  }

  const modelGenRes = await fetch("/api/generate-fashion-model", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getDeviceAuthHeaders(),
    },
    body: JSON.stringify({
      prompt: finalPrompt,
      userPrompt: state.customPrompt || "",
      parts,
      aspectRatio: chosenRatio,
      imageSize: requestedSize,
      quality: requestedSize,
      studioMode: hasRefPhotos && state.garmentType === "Auto" && state.mode !== "saree" ? "fashion" : "fashion",
      gender: state.gender || "Female",
      garmentType: state.mode === "saree" ? "Saree" : state.garmentType || "Auto",
      pose: state.pose || "Standing",
      background: bgDesc,
      strictFidelity: true,
      customApiKey: apiKey,
    }),
  });

  if (!modelGenRes.ok) {
    const errData = await modelGenRes.json().catch(() => ({}));
    if (
      modelGenRes.status === 403 &&
      (errData?.expired || errData?.cancelled || errData?.code === "LICENSE_DEVICE_LOCKED")
    ) {
      notifyLicenseLocked({
        reason: errData?.error,
        expired: Boolean(errData?.expired),
        cancelled: Boolean(errData?.cancelled),
      });
    }
    throw new Error(errData?.error || `Failed to generate ${requestedSize} image with Google Gemini AI.`);
  }

  const modelData = await modelGenRes.json();
  if (!modelData || !modelData.url) {
    throw new Error("Image generation completed but no image was returned.");
  }

  if (onProgress) {
    onProgress(`Done! Native ${modelData.imageSize || requestedSize} image generated via ${modelData.engine || "Google Gemini AI"}.`);
  }

  // Return exact native AI output directly — upscaling belongs strictly in the Upscale Studio tool.
  return { url: modelData.url, type: "image" };
}

export async function upscaleImageWithAI(
  imageDataUrl: string,
  targetSize: "2K" | "4K" | "8K",
  overrideKey?: string | null
): Promise<{ url: string; engine: string; imageSize: string }> {
  const apiKey = getApiKey("gemini-nano-banana-3", overrideKey);
  if (!apiKey || apiKey.length < 15) {
    throw new Error("Gemini API Key Required: Upscale karne se pehle apni Google Gemini API key add karein.");
  }

  const res = await fetch("/api/gemini-task", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getDeviceAuthHeaders(),
    },
    body: JSON.stringify({
      task: "upscale-image",
      imageDataUrl,
      targetSize,
      customApiKey: apiKey,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.url) {
    if (
      res.status === 403 &&
      (data?.expired || data?.cancelled || data?.code === "LICENSE_DEVICE_LOCKED")
    ) {
      notifyLicenseLocked({
        reason: data?.error,
        expired: Boolean(data?.expired),
        cancelled: Boolean(data?.cancelled),
      });
    }
    throw new Error(data?.error || `AI ${targetSize} upscaling failed.`);
  }

  return {
    url: data.url,
    engine: data.engine || "Google Gemini AI (gemini-nano-banana-3)",
    imageSize: data.imageSize || targetSize,
  };
}

export async function analyzeVideo(videoBase64: string, question: string, overrideKey?: string | null): Promise<string> {
  const apiKey = getApiKey("gemini-2.5-flash", overrideKey);
  if (!apiKey || apiKey.length < 15) {
    throw new Error("Gemini API Key required. Please add your Gemini API key first.");
  }

  const res = await fetch("/api/gemini-task", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getDeviceAuthHeaders(),
    },
    body: JSON.stringify({
      task: "analyze-video",
      videoDataUrl: videoBase64,
      question,
      customApiKey: apiKey,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.text) {
    throw new Error(data?.error || "Failed to analyze video.");
  }
  return data.text;
}