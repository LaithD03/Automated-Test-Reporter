import { Router, type IRouter } from "express";
import * as http from "node:http";
import * as https from "node:https";

const router: IRouter = Router();

function fetchHtml(url: string, timeoutMs = 12000): Promise<{ html: string; finalUrl: string; status: number }> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return reject(new Error("Invalid URL"));
    }

    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;

    const options: https.RequestOptions = {
      hostname: parsed.hostname,
      port: parsed.port || (isHttps ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
        Connection: "close",
      },
      rejectUnauthorized: false,
      timeout: timeoutMs,
    };

    const req = lib.request(options, (res) => {
      const status = res.statusCode ?? 0;
      const location = res.headers.location;

      if ([301, 302, 303, 307, 308].includes(status) && location) {
        req.destroy();
        const nextUrl = location.startsWith("http") ? location : new URL(location, url).href;
        resolve(fetchHtml(nextUrl, timeoutMs));
        return;
      }

      const chunks: Buffer[] = [];
      let totalSize = 0;
      const MAX_SIZE = 3 * 1024 * 1024; // 3MB max

      res.on("data", (chunk: Buffer) => {
        totalSize += chunk.length;
        if (totalSize <= MAX_SIZE) chunks.push(chunk);
      });

      res.on("end", () => {
        resolve({ html: Buffer.concat(chunks).toString("utf-8"), finalUrl: url, status });
      });
      res.on("error", reject);
    });

    req.on("timeout", () => req.destroy(new Error("Request timed out")));
    req.on("error", reject);
    req.end();
  });
}

router.get("/proxy", async (req, res) => {
  const url = req.query["url"] as string;

  if (!url) {
    res.status(400).send("Missing url parameter");
    return;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      res.status(400).send("Only http and https URLs are supported");
      return;
    }
  } catch {
    res.status(400).send("Invalid URL");
    return;
  }

  try {
    const { html, finalUrl } = await fetchHtml(url);

    // Inject base tag + preview banner
    const baseTag = `<base href="${finalUrl}" target="_blank">`;
    const bannerStyle = `
      <style>
        body { margin-top: 0 !important; }
        * { pointer-events: none !important; cursor: default !important; }
        a, button, input, select, textarea { cursor: default !important; }
      </style>
    `;

    let injected = html;

    if (/<head(\s[^>]*)?>/i.test(injected)) {
      injected = injected.replace(/(<head(\s[^>]*)?>)/i, `$1${baseTag}${bannerStyle}`);
    } else if (/<html(\s[^>]*)?>/i.test(injected)) {
      injected = injected.replace(/(<html(\s[^>]*)?>)/i, `$1<head>${baseTag}${bannerStyle}</head>`);
    } else {
      injected = `<head>${baseTag}${bannerStyle}</head>${injected}`;
    }

    res
      .setHeader("Content-Type", "text/html; charset=utf-8")
      .setHeader("X-Frame-Options", "SAMEORIGIN")
      .setHeader("Cache-Control", "public, max-age=60")
      .send(injected);
  } catch (err: any) {
    res
      .status(502)
      .setHeader("Content-Type", "text/html; charset=utf-8")
      .send(`
        <html>
          <body style="background:#0a0a0a;color:#666;font-family:monospace;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;flex-direction:column;gap:12px;">
            <svg width="48" height="48" fill="none" viewBox="0 0 24 24" stroke="#444"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            <p style="margin:0;font-size:14px;">Preview unavailable</p>
            <p style="margin:0;font-size:11px;color:#444">${err.message}</p>
          </body>
        </html>
      `);
  }
});

export default router;
