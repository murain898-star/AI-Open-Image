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
    if (!apiKey || typeof apiKey !== "string" || apiKey.trim().length < 15) {
      return res.status(400).json({
        valid: false,
        error: "Please provide a valid Gemini API key string.",
      });
    }

    const cleanKey = apiKey.trim();
    const ai = new GoogleGenAI({
      apiKey: cleanKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });

    const verifyModels = [
      "gemini-2.5-flash",
      "gemini-4-hydrogen",
      "gemini-3.6-flash",
      "gemini-flash-latest",
    ];

    let keyVerified = false;
    let lastKeyErr: any = null;

    for (const vm of verifyModels) {
      try {
        await ai.models.generateContent({
          model: vm,
          contents: "Ping",
          config: { maxOutputTokens: 2 },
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
      }
    }

    if (!keyVerified) {
      const modelsRes = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
        { headers: { "x-goog-api-key": cleanKey } }
      );
      if (!modelsRes.ok) {
        const errBody = await modelsRes.text().catch(() => "");
        throw new Error(
          errBody || lastKeyErr?.message || "Invalid or unauthorized API key"
        );
      }
      keyVerified = true;
    }

    let billingActive = false;
    let billingMessage = "";

    if (checkBilling) {
      const billingCheckModels = [
        "gemini-2.5-flash-image",
        "gemini-3.1-flash-lite-image",
        "gemini-3.1-flash-image",
      ];
      for (const bm of billingCheckModels) {
        try {
          await ai.models.generateContent({
            model: bm,
            contents: "A single white dot on clean background",
            config: { imageConfig: { aspectRatio: "1:1" } },
          });
          billingActive = true;
          billingMessage =
            "Billing is fully active! Gemini AI image & video generation is enabled.";
          break;
        } catch (imgErr: any) {
          const m = imgErr?.message || "";
          if (
            m.includes("quota") ||
            m.includes("RESOURCE_EXHAUSTED") ||
            m.includes("billing") ||
            m.includes("BILLING_DISABLED") ||
            m.includes("limit: 0") ||
            m.includes("billed users")
          ) {
            billingActive = false;
            billingMessage =
              "Billing abhi link nahi hui hai. 'Open My API Key Billing' link par click karke apni key par billing setup karein.";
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
      billingMessage,
    });
  } catch (err: any) {
    const errMsg = err?.message || "Invalid or unauthorized API key";
    let friendlyMsg = errMsg;
    if (errMsg.includes("reported as leaked")) {
      friendlyMsg =
        "Ye API key Google ne block kar di hai kyunki ye key online leak ho chuki thi. Kripya Google AI Studio se ek bilkul nayi API key banakar yahan paste karein.";
    } else if (errMsg.includes("API_KEY_INVALID") || errMsg.includes("not valid")) {
      friendlyMsg = "The API key is invalid or not recognized by Google.";
    } else if (errMsg.includes("PERMISSION_DENIED")) {
      friendlyMsg =
        "Permission denied for this API key. Please create a fresh Gemini API key in Google AI Studio.";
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
