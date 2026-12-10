import { GoogleGenAI } from "@google/genai";

export default async function handler(req: any, res: any) {
  if (String(req.method || "").toUpperCase() !== "POST") {
    return res.status(405).json({ valid: false, error: "Method not allowed" });
  }

  try {
    const body =
      typeof req.body === "string"
        ? JSON.parse(req.body || "{}")
        : req.body || {};

    const { apiKey, checkBilling } = body;
    if (!apiKey || typeof apiKey !== "string" || apiKey.trim().length < 10) {
      return res.status(400).json({
        valid: false,
        error: "Please provide a valid Gemini API key string.",
      });
    }

    const ai = new GoogleGenAI({
      apiKey: apiKey.trim(),
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });

    await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: "Ping",
      config: { maxOutputTokens: 2 },
    });

    let billingActive = false;
    let billingMessage = "";

    if (checkBilling) {
      try {
        await ai.models.generateImages({
          model: "imagen-3.0-generate-002",
          prompt: "dot",
          config: {
            numberOfImages: 1,
            outputMimeType: "image/jpeg",
            aspectRatio: "1:1",
          },
        });
        billingActive = true;
        billingMessage =
          "Billing is fully active! Imagen 3 image generation is enabled.";
      } catch (imgErr: any) {
        const m = imgErr?.message || "";
        if (
          m.includes("quota") ||
          m.includes("RESOURCE_EXHAUSTED") ||
          m.includes("billing") ||
          m.includes("BILLING_DISABLED")
        ) {
          billingActive = false;
          billingMessage =
            "Card / Billing not linked yet. Please scan the QR code or click Link Billing.";
        } else {
          billingActive = false;
          billingMessage = m;
        }
      }
    }

    return res.json({
      valid: true,
      message: "Gemini API Key is active and verified!",
      billingActive,
      billingMessage,
    });
  } catch (err: any) {
    const errMsg = err?.message || "Invalid or unauthorized API key";
    let friendlyMsg = errMsg;
    if (errMsg.includes("API_KEY_INVALID") || errMsg.includes("not valid")) {
      friendlyMsg = "The API key is invalid or not recognized by Google.";
    } else if (
      errMsg.includes("quota") ||
      errMsg.includes("RESOURCE_EXHAUSTED")
    ) {
      friendlyMsg =
        "API key is valid, but current quota is exhausted (Billing required for image models).";
    }
    return res.status(400).json({ valid: false, error: friendlyMsg });
  }
}
