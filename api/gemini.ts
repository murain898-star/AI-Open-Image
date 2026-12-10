export default async function handler(req: any, res: any) {
  try {
    const path = req.query.path || "";
    const targetPath = "/" + path;

    const targetUrl = `https://generativelanguage.googleapis.com${targetPath}`;
    const clientHeaderKey =
      (req.headers?.["x-goog-api-key"] as string) ||
      (req.query?.key as string) ||
      "";
    const serverKey =
      clientHeaderKey && clientHeaderKey.trim() !== "PROXY"
        ? clientHeaderKey.trim()
        : process.env.GEMINI_API_KEY ||
          process.env.VITE_GEMINI_API_KEY ||
          process.env.API_KEY ||
          "";

    if (!serverKey || serverKey.length < 15) {
      return res
        .status(401)
        .json({ error: "Gemini API key required.", code: "API_KEY_REQUIRED" });
    }

    const headers = new Headers();
    if (req.headers["content-type"]) {
      headers.set("content-type", req.headers["content-type"]);
    }
    headers.set("x-goog-api-key", serverKey);

    const options: any = {
      method: req.method,
      headers,
      body:
        req.method !== "GET" && req.method !== "HEAD"
          ? typeof req.body === "string"
            ? req.body
            : JSON.stringify(req.body)
          : undefined,
    };

    const googleRes = await fetch(targetUrl, options);
    const data = await googleRes.text();

    res.status(googleRes.status);
    googleRes.headers.forEach((value, key) => {
      if (key.toLowerCase() !== "content-encoding") {
        res.setHeader(key, value);
      }
    });

    res.send(data);
  } catch (err) {
    console.error("Proxy error:", err);
    res
      .status(500)
      .json({ error: "Failed to proxy request to Google Gen AI." });
  }
}
