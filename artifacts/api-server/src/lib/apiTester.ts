import * as http from "node:http";
import * as https from "node:https";
import { db, findingsTable, sessionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";

interface FindingData {
  findingKey: string;
  type:
    | "broken_link" | "broken_button" | "form_error" | "navigation_error"
    | "console_error" | "missing_element" | "slow_response" | "http_error"
    | "redirect_loop" | "passed";
  severity: "critical" | "high" | "medium" | "low" | "info";
  title: string;
  description: string;
  element?: string;
  location?: string;
  expected?: string;
  actual?: string;
  steps?: string[];
  sourceUrl?: string;
}

async function updateSession(sessionId: number, data: Record<string, unknown>) {
  await db.update(sessionsTable).set(data as any).where(eq(sessionsTable.id, sessionId));
}

async function saveFinding(sessionId: number, finding: FindingData) {
  await db.insert(findingsTable).values({
    sessionId,
    findingKey: finding.findingKey,
    type: finding.type,
    severity: finding.severity,
    title: finding.title,
    description: finding.description,
    element: finding.element ?? null,
    location: finding.location ?? null,
    expected: finding.expected ?? null,
    actual: finding.actual ?? null,
    steps: finding.steps ? JSON.stringify(finding.steps) : null,
    sourceUrl: finding.sourceUrl ?? null,
  });
}

function nodeRequest(
  url: string,
  method: "GET" | "HEAD" | "OPTIONS" | "POST",
  timeoutMs: number,
  body?: string,
  extraHeaders?: Record<string, string>,
): Promise<{ statusCode: number; body: string; ms: number; headers: Record<string, string>; finalUrl: string }> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try { parsed = new URL(url); } catch { return reject(new Error(`Invalid URL: ${url}`)); }

    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;

    const options: https.RequestOptions = {
      hostname: parsed.hostname,
      port: parsed.port || (isHttps ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method,
      headers: {
        "User-Agent": "QA-Tester/1.0 (automated endpoint validator)",
        Accept: "application/json, */*",
        "Content-Type": "application/json",
        Connection: "close",
        ...extraHeaders,
      },
      rejectUnauthorized: false,
      timeout: timeoutMs,
    };

    const startMs = Date.now();
    const req = lib.request(options, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => { if (chunks.reduce((s, b) => s + b.length, 0) < 1_000_000) chunks.push(c); });
      res.on("end", () => {
        resolve({
          statusCode: res.statusCode ?? 0,
          body: Buffer.concat(chunks).toString("utf-8"),
          ms: Date.now() - startMs,
          headers: res.headers as Record<string, string>,
          finalUrl: url,
        });
      });
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("Request timed out")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

export function isApiEndpoint(url: string, contentType: string): boolean {
  const ct = (contentType || "").toLowerCase();
  if (ct.includes("application/json") || ct.includes("text/json") || ct.includes("application/ld+json")) return true;
  const urlLower = url.toLowerCase();
  return /\/(api|v\d+|graphql|rest|endpoint|swagger|openapi)(\/|$|\?)/i.test(urlLower)
    || urlLower.endsWith(".json")
    || urlLower.includes("/json");
}

export async function runApiTests(sessionId: number, url: string): Promise<void> {
  let totalPassed = 0;
  let totalFailed = 0;

  const save = async (finding: FindingData) => {
    await saveFinding(sessionId, { ...finding, sourceUrl: url });
    if (finding.type === "passed") totalPassed++;
    else totalFailed++;
  };

  const setProgress = async (pct: number, step: string) => {
    await updateSession(sessionId, {
      progress: pct,
      currentStep: step,
      currentUrl: url,
      totalTests: totalPassed + totalFailed,
      passedTests: totalPassed,
      failedTests: totalFailed,
    });
  };

  try {
    await updateSession(sessionId, { status: "running", progress: 2, currentUrl: url, currentStep: "API endpoint detected — starting validation..." });

    // ── 1. Primary GET request ────────────────────────────────────────────────
    await setProgress(10, `Sending GET request to ${url}...`);
    let response: Awaited<ReturnType<typeof nodeRequest>>;
    try {
      response = await nodeRequest(url, "GET", 20000, undefined, { Origin: "https://qa-tester.example.com" });
    } catch (err: any) {
      await save({ findingKey: "api-unreachable", type: "http_error", severity: "critical", title: "API endpoint unreachable", description: `Could not connect: ${err.message}`, location: url, expected: "HTTP response", actual: err.message });
      await updateSession(sessionId, { status: "failed", progress: 100, completedAt: new Date(), totalTests: totalPassed + totalFailed, passedTests: totalPassed, failedTests: totalFailed });
      return;
    }

    const { statusCode, body, ms, headers } = response;

    // ── 2. Status code ───────────────────────────────────────────────────────
    await setProgress(18, "Checking response status code...");
    if (statusCode === 200) {
      await save({ findingKey: "api-status-ok", type: "passed", severity: "info", title: `HTTP 200 OK ✓`, description: `Endpoint responds with 200 OK in ${ms}ms.`, location: url });
    } else if (statusCode === 401) {
      await save({ findingKey: "api-auth-required", type: "http_error", severity: "medium", title: `HTTP 401 — Authentication required`, description: "Endpoint requires authentication. Test with a valid token to get further coverage.", location: url, expected: "HTTP 200 or documented error code", actual: "HTTP 401 Unauthorized", steps: ["Add Authorization header with valid token", "Retry the request"] });
    } else if (statusCode === 403) {
      await save({ findingKey: "api-forbidden", type: "http_error", severity: "high", title: `HTTP 403 — Forbidden`, description: "Endpoint responds 403. The credentials may lack permission, or access control is misconfigured.", location: url, expected: "HTTP 200 OK", actual: "HTTP 403 Forbidden", steps: ["Check if endpoint is restricted by IP or role", "Verify RBAC configuration"] });
    } else if (statusCode === 404) {
      await save({ findingKey: "api-not-found", type: "http_error", severity: "high", title: `HTTP 404 — Endpoint not found`, description: "This URL returns 404. The route may be deleted, renamed, or never existed.", location: url, expected: "HTTP 200 OK", actual: "HTTP 404 Not Found" });
    } else if (statusCode >= 500) {
      await save({ findingKey: "api-server-error", type: "http_error", severity: "critical", title: `HTTP ${statusCode} — Server error`, description: `Endpoint returned a server-side error. The API is currently broken or crashing.`, location: url, expected: "HTTP 200 OK", actual: `HTTP ${statusCode}`, steps: ["Check server logs for exceptions", "Check if a recent deployment caused the regression"] });
    } else if (statusCode >= 300 && statusCode < 400) {
      await save({ findingKey: "api-redirect", type: "navigation_error", severity: "low", title: `HTTP ${statusCode} — Redirect on API endpoint`, description: `API endpoints should not redirect. Got ${statusCode} → ${headers.location || "unknown"}. Clients must follow the redirect manually.`, location: url, expected: "No redirect on API endpoint", actual: `HTTP ${statusCode} → ${headers.location}` });
    } else {
      await save({ findingKey: "api-status-other", type: "http_error", severity: "medium", title: `HTTP ${statusCode} — Unexpected status`, description: `Endpoint returned HTTP ${statusCode} which is not a standard success or error code.`, location: url, expected: "HTTP 200", actual: `HTTP ${statusCode}` });
    }

    // ── 3. Response time ─────────────────────────────────────────────────────
    await setProgress(25, "Measuring response time...");
    if (ms <= 300) {
      await save({ findingKey: "api-fast", type: "passed", severity: "info", title: `Fast response: ${ms}ms ✓`, description: `Excellent! Responded in ${ms}ms (target: under 500ms).`, location: url });
    } else if (ms <= 1000) {
      await save({ findingKey: "api-ok-speed", type: "passed", severity: "info", title: `Acceptable response time: ${ms}ms`, description: `Responded in ${ms}ms. Acceptable, but aim for under 300ms for best UX.`, location: url });
    } else if (ms <= 3000) {
      await save({ findingKey: "api-slow", type: "slow_response", severity: "medium", title: `Slow response: ${(ms / 1000).toFixed(1)}s`, description: `${ms}ms is slow for an API. Users will notice delays above 1s. Investigate database queries, N+1 issues, or missing indexes.`, location: url, expected: "Under 500ms", actual: `${ms}ms` });
    } else {
      await save({ findingKey: "api-very-slow", type: "slow_response", severity: "high", title: `Very slow response: ${(ms / 1000).toFixed(1)}s`, description: `${ms}ms is unacceptably slow. This will cause timeouts and poor user experience. Possible causes: missing DB indexes, synchronous external calls, memory pressure.`, location: url, expected: "Under 1 second", actual: `${(ms / 1000).toFixed(1)}s`, steps: ["Profile database queries (check EXPLAIN ANALYZE)", "Look for blocking external HTTP calls", "Check server resource utilization"] });
    }

    // ── 4. HTTPS ─────────────────────────────────────────────────────────────
    await setProgress(30, "Checking transport security...");
    if (url.startsWith("https://")) {
      await save({ findingKey: "api-https", type: "passed", severity: "info", title: "HTTPS enabled ✓", description: "API is served over encrypted HTTPS.", location: url });
    } else {
      await save({ findingKey: "api-no-https", type: "http_error", severity: "critical", title: "API served over HTTP — no encryption", description: "API data is transmitted in plain text. Any credentials, tokens, or user data are exposed to interception. HTTPS is mandatory for any API.", location: url, expected: "HTTPS", actual: "HTTP", steps: ["Configure TLS certificate on your server", "Redirect all HTTP → HTTPS", "Set HSTS header"] });
    }

    // ── 5. Content-Type ──────────────────────────────────────────────────────
    await setProgress(35, "Validating Content-Type header...");
    const contentType = (headers["content-type"] || "").toLowerCase();
    if (contentType.includes("application/json")) {
      await save({ findingKey: "api-content-type-ok", type: "passed", severity: "info", title: `Content-Type: application/json ✓`, description: "API correctly declares Content-Type as application/json.", location: url });
    } else if (contentType.includes("text/html")) {
      await save({ findingKey: "api-returns-html", type: "http_error", severity: "high", title: "API returns HTML instead of JSON", description: "Response Content-Type is text/html. This typically means the request hit an error page or login redirect rather than the actual API response.", location: url, expected: "Content-Type: application/json", actual: `Content-Type: ${contentType}`, steps: ["Open the URL in a browser to see what's returned", "Check if authentication or a redirect is interfering"] });
    } else if (contentType) {
      await save({ findingKey: "api-content-type-other", type: "missing_element", severity: "low", title: `Non-JSON Content-Type: ${contentType}`, description: `API returns '${contentType}' instead of application/json. If this is intentional (e.g., file download, XML), this is expected. Otherwise, update the Content-Type header.`, location: url, expected: "Content-Type: application/json", actual: `Content-Type: ${contentType}` });
    } else {
      await save({ findingKey: "api-no-content-type", type: "missing_element", severity: "medium", title: "Missing Content-Type header", description: "Response has no Content-Type header. Clients must guess the format. Always declare Content-Type explicitly.", location: url, expected: "Content-Type: application/json", actual: "Header absent" });
    }

    // ── 6. JSON body validation ──────────────────────────────────────────────
    await setProgress(42, "Parsing and validating JSON body...");
    let parsedJson: unknown = null;
    if (body.trim()) {
      try {
        parsedJson = JSON.parse(body);
        const sizeKb = Math.round(body.length / 1024);
        const preview = body.trim().slice(0, 120).replace(/\n/g, " ");

        if (sizeKb > 500) {
          await save({ findingKey: "api-json-large", type: "slow_response", severity: "medium", title: `Response too large: ${sizeKb}KB`, description: `Response body is ${sizeKb}KB. Large responses increase bandwidth costs and slow mobile clients. Add pagination (limit/offset) or GraphQL field selection.`, location: url, expected: "Under 100KB for list responses", actual: `${sizeKb}KB` });
        } else {
          await save({ findingKey: "api-json-ok", type: "passed", severity: "info", title: `Valid JSON response (${sizeKb}KB) ✓`, description: `Response parses as valid JSON. Preview: ${preview}${body.length > 120 ? "…" : ""}`, location: url });
        }

        // Check response shape
        if (typeof parsedJson === "object" && parsedJson !== null && !Array.isArray(parsedJson)) {
          const keys = Object.keys(parsedJson as Record<string, unknown>);
          const hasError = keys.some(k => ["error", "errors", "message", "msg"].includes(k.toLowerCase()));
          const hasData = keys.some(k => ["data", "result", "results", "items", "payload"].includes(k.toLowerCase()));

          if (hasError && statusCode === 200) {
            await save({ findingKey: "api-error-in-200", type: "http_error", severity: "medium", title: "Error payload returned with HTTP 200", description: "Response body contains an 'error' or 'errors' field, but the status code is 200. APIs should use appropriate HTTP error codes (4xx/5xx) instead of hiding errors inside 200 responses.", location: url, expected: "Error responses use 4xx/5xx status codes", actual: "Error in body with HTTP 200" });
          }

          if (hasData) {
            await save({ findingKey: "api-has-data-field", type: "passed", severity: "info", title: "Response uses 'data' wrapper field ✓", description: "Response body uses a data/result/items wrapper field — good API design pattern.", location: url });
          }
        }

        // Array response without pagination headers
        if (Array.isArray(parsedJson) && parsedJson.length > 50) {
          await save({ findingKey: "api-array-no-pagination", type: "missing_element", severity: "medium", title: `Array response with ${parsedJson.length} items — missing pagination`, description: `Response returns ${parsedJson.length} items in a single request with no pagination headers. This will grow over time and crash clients. Add limit/offset or cursor pagination.`, location: url, expected: "Paginated response with Link or X-Total-Count headers", actual: `${parsedJson.length} items in one response` });
        }
      } catch {
        await save({ findingKey: "api-invalid-json", type: "http_error", severity: "critical", title: "Response body is not valid JSON", description: `The response claims to be JSON but fails to parse. This will crash all API clients. Body preview: ${body.slice(0, 100)}`, location: url, expected: "Valid JSON body", actual: "JSON parse error", steps: ["Open URL in browser or Postman to see raw response", "Look for HTML error pages, PHP warnings, or truncated responses"] });
      }
    } else {
      if (statusCode !== 204) {
        await save({ findingKey: "api-empty-body", type: "missing_element", severity: "low", title: "Empty response body", description: "API returned no body. If this is intentional, use HTTP 204 No Content. Otherwise, check if the response is being truncated.", location: url, expected: "JSON body or 204 No Content", actual: "Empty body with non-204 status" });
      } else {
        await save({ findingKey: "api-204-ok", type: "passed", severity: "info", title: "HTTP 204 No Content ✓", description: "Empty body correctly paired with 204 No Content status.", location: url });
      }
    }

    // ── 7. CORS headers ──────────────────────────────────────────────────────
    await setProgress(55, "Testing CORS configuration...");
    const corsOrigin = headers["access-control-allow-origin"];
    if (!corsOrigin) {
      await save({ findingKey: "api-no-cors", type: "missing_element", severity: "medium", title: "No CORS headers — browser clients blocked", description: "Missing Access-Control-Allow-Origin header. Browser-based clients (web apps) cannot call this API due to the Same-Origin Policy. Add CORS headers if this API is meant to be called from a browser.", location: url, expected: "Access-Control-Allow-Origin: *  (or specific origins)", actual: "Header absent" });
    } else if (corsOrigin === "*") {
      await save({ findingKey: "api-cors-open", type: "missing_element", severity: "low", title: "CORS allows all origins (*)", description: "Access-Control-Allow-Origin: * allows any website to call this API. Acceptable for public APIs but a security risk for APIs that handle user data or authentication.", location: url, expected: "Specific allowed origins for authenticated APIs", actual: "Access-Control-Allow-Origin: *" });
    } else {
      await save({ findingKey: "api-cors-specific", type: "passed", severity: "info", title: `CORS configured for: ${corsOrigin} ✓`, description: "CORS is correctly restricted to specific origins.", location: url });
    }

    // Check CORS preflight
    try {
      await setProgress(60, "Testing OPTIONS preflight...");
      const optRes = await nodeRequest(url, "OPTIONS", 5000, undefined, { Origin: "https://test.example.com", "Access-Control-Request-Method": "GET" });
      if (optRes.statusCode === 405 || optRes.statusCode === 404) {
        await save({ findingKey: "api-options-fail", type: "missing_element", severity: "medium", title: "OPTIONS preflight not handled", description: "Browsers send an OPTIONS preflight request before cross-origin requests. This endpoint returns " + optRes.statusCode + " for OPTIONS, which will block browser clients.", location: url, expected: "OPTIONS returns 200 or 204 with CORS headers", actual: `OPTIONS returns ${optRes.statusCode}` });
      } else {
        await save({ findingKey: "api-options-ok", type: "passed", severity: "info", title: `OPTIONS preflight handled (${optRes.statusCode}) ✓`, description: "Endpoint correctly handles preflight OPTIONS requests.", location: url });
      }
    } catch { }

    // ── 8. Security headers ──────────────────────────────────────────────────
    await setProgress(68, "Checking security headers...");
    const hsts = headers["strict-transport-security"];
    if (url.startsWith("https://") && !hsts) {
      await save({ findingKey: "api-no-hsts", type: "missing_element", severity: "medium", title: "Missing HSTS header", description: "No Strict-Transport-Security header. Add it to prevent downgrade attacks and ensure all clients use HTTPS.", location: url, expected: "Strict-Transport-Security: max-age=31536000; includeSubDomains", actual: "Header absent" });
    } else if (hsts) {
      await save({ findingKey: "api-hsts-ok", type: "passed", severity: "info", title: `HSTS configured ✓`, description: `Strict-Transport-Security: ${hsts}`, location: url });
    }

    const xContentType = headers["x-content-type-options"];
    if (!xContentType) {
      await save({ findingKey: "api-no-xcto", type: "missing_element", severity: "low", title: "Missing X-Content-Type-Options header", description: "Add X-Content-Type-Options: nosniff to prevent MIME-type sniffing attacks.", location: url, expected: "X-Content-Type-Options: nosniff", actual: "Header absent" });
    } else {
      await save({ findingKey: "api-xcto-ok", type: "passed", severity: "info", title: `X-Content-Type-Options: ${xContentType} ✓`, description: "MIME type sniffing protection is enabled.", location: url });
    }

    // ── 9. Rate limiting headers ─────────────────────────────────────────────
    await setProgress(78, "Checking rate limit headers...");
    const rateLimit = headers["x-ratelimit-limit"] || headers["ratelimit-limit"] || headers["x-rate-limit-limit"];
    const rateLimitRemaining = headers["x-ratelimit-remaining"] || headers["ratelimit-remaining"];
    if (rateLimit) {
      const remaining = rateLimitRemaining ? parseInt(rateLimitRemaining) : null;
      if (remaining !== null && remaining < 5) {
        await save({ findingKey: "api-rate-limit-low", type: "slow_response", severity: "high", title: `Rate limit nearly exhausted: ${remaining} requests left`, description: `Only ${remaining} requests remain before the rate limit is hit. Limit: ${rateLimit}. This will cause 429 errors in tests or for users.`, location: url, expected: "Sufficient remaining requests", actual: `${remaining} remaining of ${rateLimit}` });
      } else {
        await save({ findingKey: "api-rate-limit-ok", type: "passed", severity: "info", title: `Rate limiting configured ✓ (limit: ${rateLimit}${remaining !== null ? `, ${remaining} remaining` : ""})`, description: "API has rate limiting in place — protects against abuse.", location: url });
      }
    } else {
      await save({ findingKey: "api-no-rate-limit", type: "missing_element", severity: "medium", title: "No rate limiting headers", description: "No X-RateLimit-* headers found. Without rate limiting, the API is vulnerable to brute force attacks and denial of service. Consider adding rate limiting (e.g., 100 req/min per IP).", location: url, expected: "X-RateLimit-Limit and X-RateLimit-Remaining headers", actual: "Headers absent" });
    }

    // ── 10. Caching ──────────────────────────────────────────────────────────
    await setProgress(85, "Checking caching configuration...");
    const cacheControl = headers["cache-control"];
    const etag = headers["etag"];
    const lastModified = headers["last-modified"];

    if (!cacheControl && !etag && !lastModified) {
      await save({ findingKey: "api-no-cache", type: "missing_element", severity: "low", title: "No caching headers", description: "No Cache-Control, ETag, or Last-Modified headers. For GET endpoints, add caching to reduce server load. For sensitive data, explicitly set Cache-Control: no-store.", location: url, expected: "Cache-Control or ETag header", actual: "No caching headers" });
    } else if (cacheControl?.includes("no-store") || cacheControl?.includes("no-cache")) {
      await save({ findingKey: "api-no-cache-intentional", type: "passed", severity: "info", title: `Caching explicitly disabled ✓ (${cacheControl})`, description: "Cache-Control is set to prevent caching — appropriate for user-specific or sensitive data.", location: url });
    } else {
      await save({ findingKey: "api-cache-ok", type: "passed", severity: "info", title: `Caching configured ✓${cacheControl ? `: ${cacheControl}` : ""}${etag ? ` / ETag: ${etag}` : ""}`, description: "Caching headers are present.", location: url });
    }

    // ── 11. Server info disclosure ───────────────────────────────────────────
    await setProgress(90, "Checking information disclosure...");
    const server = headers["server"];
    const xPoweredBy = headers["x-powered-by"];
    if (server && /apache|nginx|iis|microsoft|php|tomcat|jetty/i.test(server)) {
      await save({ findingKey: "api-server-disclosure", type: "missing_element", severity: "low", title: `Server version disclosed: "${server}"`, description: `The Server header reveals your web server software and potentially its version. Attackers use this to target known vulnerabilities. Remove or generalize the Server header.`, location: url, expected: "No Server header or generic value", actual: `Server: ${server}` });
    }
    if (xPoweredBy) {
      await save({ findingKey: "api-powered-by", type: "missing_element", severity: "low", title: `Technology disclosed: X-Powered-By: "${xPoweredBy}"`, description: `X-Powered-By reveals your backend technology (${xPoweredBy}). Remove this header to reduce the attack surface.`, element: `X-Powered-By: ${xPoweredBy}`, location: url, expected: "No X-Powered-By header", actual: `X-Powered-By: ${xPoweredBy}` });
    }
    if ((!server || !/apache|nginx|iis|microsoft|php|tomcat/i.test(server)) && !xPoweredBy) {
      await save({ findingKey: "api-no-info-disclosure", type: "passed", severity: "info", title: "No server technology disclosure ✓", description: "Server and X-Powered-By headers don't reveal sensitive information.", location: url });
    }

    // ── Done ─────────────────────────────────────────────────────────────────
    await updateSession(sessionId, {
      status: "completed",
      progress: 100,
      currentStep: `API test complete — ${totalPassed + totalFailed} checks`,
      currentUrl: url,
      completedAt: new Date(),
      totalTests: totalPassed + totalFailed,
      passedTests: totalPassed,
      failedTests: totalFailed,
    });
  } catch (err) {
    logger.error({ err, sessionId }, "API test crashed");
    await updateSession(sessionId, {
      status: "failed",
      progress: 100,
      currentStep: `Failed: ${(err as Error).message}`,
      completedAt: new Date(),
      totalTests: totalPassed + totalFailed,
      passedTests: totalPassed,
      failedTests: totalFailed,
    });
  }
}
