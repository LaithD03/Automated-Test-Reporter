import * as cheerio from "cheerio";
import * as http from "node:http";
import * as https from "node:https";
import { db, findingsTable, sessionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";

interface FindingData {
  findingKey: string;
  type:
    | "broken_link"
    | "broken_button"
    | "form_error"
    | "navigation_error"
    | "console_error"
    | "missing_element"
    | "slow_response"
    | "http_error"
    | "redirect_loop"
    | "passed";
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

interface FetchResult {
  statusCode: number;
  body: string;
  finalUrl: string;
  ms: number;
  headers: Record<string, string>;
}

interface SiteTestResult {
  passed: number;
  failed: number;
  total: number;
  externalDomains: string[];
}

async function updateSession(
  sessionId: number,
  data: {
    status?: "pending" | "running" | "completed" | "failed";
    currentStep?: string;
    currentUrl?: string;
    progress?: number;
    totalTests?: number;
    passedTests?: number;
    failedTests?: number;
    crawledUrls?: string;
    completedAt?: Date;
  }
) {
  await db
    .update(sessionsTable)
    .set(data as any)
    .where(eq(sessionsTable.id, sessionId));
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

// Uses Node's native http/https to avoid Replit's TLS proxy issues with fetch
function nodeRequest(
  url: string,
  method: "GET" | "HEAD",
  timeoutMs: number,
  followRedirects = true,
  redirectCount = 0
): Promise<FetchResult> {
  return new Promise((resolve, reject) => {
    if (redirectCount > 8) return reject(new Error("Too many redirects"));

    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return reject(new Error(`Invalid URL: ${url}`));
    }

    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;

    const options: https.RequestOptions = {
      hostname: parsed.hostname,
      port: parsed.port || (isHttps ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
        Connection: "close",
      },
      rejectUnauthorized: false,
      timeout: timeoutMs,
    };

    const startMs = Date.now();

    const req = lib.request(options, (res) => {
      const status = res.statusCode ?? 0;
      const location = res.headers.location;

      if (followRedirects && [301, 302, 303, 307, 308].includes(status) && location) {
        req.destroy();
        const nextUrl = location.startsWith("http") ? location : new URL(location, url).href;
        resolve(nodeRequest(nextUrl, method, timeoutMs, true, redirectCount + 1));
        return;
      }

      if (method === "HEAD") {
        req.destroy();
        resolve({ statusCode: status, body: "", finalUrl: url, ms: Date.now() - startMs, headers: res.headers as Record<string, string> });
        return;
      }

      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        resolve({ statusCode: status, body: Buffer.concat(chunks).toString("utf-8"), finalUrl: url, ms: Date.now() - startMs, headers: res.headers as Record<string, string> });
      });
      res.on("error", reject);
    });

    req.on("timeout", () => req.destroy(new Error("Request timed out")));
    req.on("error", reject);
    req.end();
  });
}

function resolveUrl(base: string, href: string): string | null {
  try {
    return new URL(href, base).href;
  } catch {
    return null;
  }
}

function isInternalUrl(base: string, url: string): boolean {
  try {
    return new URL(base).origin === new URL(url).origin;
  } catch {
    return false;
  }
}

function getDomain(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

// ─── Core test suite for a single URL ────────────────────────────────────────
async function testSingleSite(
  sessionId: number,
  url: string,
  keyPrefix: string,
  progressStart: number,
  progressEnd: number,
  onProgress: (pct: number, step: string) => Promise<void>
): Promise<SiteTestResult> {
  let passed = 0;
  let failed = 0;
  const externalDomains: string[] = [];

  const p = (ratio: number) =>
    Math.round(progressStart + ratio * (progressEnd - progressStart));

  const add = (f: FindingData) => {
    if (f.type === "passed") passed++;
    else failed++;
  };

  const save = async (f: FindingData) => {
    await saveFinding(sessionId, { ...f, sourceUrl: url });
    add(f);
  };

  // ── Fetch the page ────────────────────────────────────────────────────────
  let html = "";
  let finalUrl = url;
  let loadMs = 0;
  let statusCode = 0;

  await onProgress(p(0), `Fetching ${url.slice(0, 60)}...`);

  try {
    const result = await nodeRequest(url, "GET", 20000);
    loadMs = result.ms;
    statusCode = result.statusCode;
    finalUrl = result.finalUrl;
    html = result.body;

    if (statusCode >= 400) {
      await save({
        findingKey: `${keyPrefix}-page-http-error`,
        type: "http_error",
        severity: statusCode >= 500 ? "critical" : "high",
        title: `Page returned HTTP ${statusCode}`,
        description: `The page at ${url} responded with HTTP ${statusCode}. Users will see an error page.`,
        location: url,
        expected: "HTTP 200 OK",
        actual: `HTTP ${statusCode}`,
        steps: ["Open browser", `Navigate to ${url}`],
      });
      return { passed, failed, total: passed + failed, externalDomains };
    }
  } catch (err: any) {
    const isTimeout = err.message?.includes("timed out");
    await save({
      findingKey: `${keyPrefix}-page-load-fail`,
      type: "http_error",
      severity: "critical",
      title: isTimeout ? "Page timed out (20s)" : "Page failed to load",
      description: isTimeout
        ? `The page did not respond within 20 seconds.`
        : `Could not connect to ${url}: ${err.message}`,
      location: url,
      expected: "Page loads successfully",
      actual: isTimeout ? "Connection timed out" : `Error: ${err.message}`,
      steps: ["Open browser", `Navigate to ${url}`],
    });
    return { passed, failed, total: passed + failed, externalDomains };
  }

  const $ = cheerio.load(html);
  const pageTitle = $("title").first().text().trim();

  // ── Load time ─────────────────────────────────────────────────────────────
  if (loadMs > 5000) {
    await save({
      findingKey: `${keyPrefix}-slow-load`,
      type: "slow_response",
      severity: loadMs > 10000 ? "high" : "medium",
      title: `Slow page load: ${(loadMs / 1000).toFixed(1)}s`,
      description: `Page took ${(loadMs / 1000).toFixed(1)}s to load. Recommended under 3s.`,
      location: finalUrl,
      expected: "Page loads in under 3 seconds",
      actual: `Page loaded in ${(loadMs / 1000).toFixed(1)} seconds`,
    });
  } else {
    await save({
      findingKey: `${keyPrefix}-load-time-ok`,
      type: "passed",
      severity: "info",
      title: `Page loaded in ${(loadMs / 1000).toFixed(1)}s`,
      description: `HTTP ${statusCode} • Loaded within acceptable time.`,
      location: finalUrl,
    });
  }

  await onProgress(p(0.1), "Analyzing page structure...");

  // ── Page structure ────────────────────────────────────────────────────────
  if (!pageTitle) {
    await save({ findingKey: `${keyPrefix}-missing-title`, type: "missing_element", severity: "medium", title: "Missing page <title> tag", description: "No <title> tag. Hurts SEO and accessibility.", location: finalUrl, expected: "Descriptive <title> tag", actual: "Title tag missing or empty" });
  } else {
    await save({ findingKey: `${keyPrefix}-title-ok`, type: "passed", severity: "info", title: `Title: "${pageTitle.slice(0, 60)}"`, description: "Valid title tag present.", location: finalUrl });
  }

  const h1s = $("h1");
  if (h1s.length === 0) {
    await save({ findingKey: `${keyPrefix}-missing-h1`, type: "missing_element", severity: "low", title: "No H1 heading found", description: "Missing <h1> element. Important for SEO and screen readers.", location: finalUrl, expected: "At least one <h1>", actual: "No H1 found" });
  } else if (h1s.length > 1) {
    await save({ findingKey: `${keyPrefix}-multiple-h1`, type: "missing_element", severity: "low", title: `Multiple H1 headings (${h1s.length})`, description: "More than one <h1> per page. Best practice is one H1.", location: finalUrl, expected: "One <h1>", actual: `${h1s.length} H1 headings` });
  } else {
    await save({ findingKey: `${keyPrefix}-h1-ok`, type: "passed", severity: "info", title: `H1: "${h1s.first().text().trim().slice(0, 60)}"`, description: "Exactly one H1 heading.", location: finalUrl });
  }

  const metaDesc = $('meta[name="description"]').attr("content");
  if (!metaDesc) {
    await save({ findingKey: `${keyPrefix}-missing-meta-desc`, type: "missing_element", severity: "low", title: "Missing meta description", description: "No <meta name='description'>. Reduces click-through rates from search results.", location: finalUrl, expected: "<meta name='description'>", actual: "Missing" });
  } else {
    await save({ findingKey: `${keyPrefix}-meta-desc-ok`, type: "passed", severity: "info", title: "Meta description present", description: `"${metaDesc.slice(0, 80)}"`, location: finalUrl });
  }

  if ($('meta[name="viewport"]').length === 0) {
    await save({ findingKey: `${keyPrefix}-missing-viewport`, type: "missing_element", severity: "medium", title: "Missing viewport meta (not mobile-friendly)", description: "No viewport meta tag. Mobile users will see a zoomed-out broken layout.", location: finalUrl, expected: "<meta name='viewport' content='width=device-width, initial-scale=1'>", actual: "Missing" });
  } else {
    await save({ findingKey: `${keyPrefix}-viewport-ok`, type: "passed", severity: "info", title: "Viewport meta tag present", description: "Page is configured for mobile rendering.", location: finalUrl });
  }

  if (url.startsWith("http://")) {
    await save({ findingKey: `${keyPrefix}-no-https`, type: "http_error", severity: "high", title: "Served over HTTP (not HTTPS)", description: "HTTP exposes users to security risks and triggers 'Not Secure' warnings.", location: url, expected: "HTTPS", actual: "Plain HTTP" });
  } else {
    await save({ findingKey: `${keyPrefix}-https-ok`, type: "passed", severity: "info", title: "HTTPS (secure)", description: "Connection is encrypted.", location: finalUrl });
  }

  const lang = $("html").attr("lang");
  if (!lang) {
    await save({ findingKey: `${keyPrefix}-missing-lang`, type: "missing_element", severity: "medium", title: "Missing lang attribute on <html>", description: "Screen readers use lang to determine pronunciation. Required for WCAG compliance.", location: finalUrl, expected: "<html lang='en'>", actual: "No lang attribute" });
  } else {
    await save({ findingKey: `${keyPrefix}-lang-ok`, type: "passed", severity: "info", title: `Language: lang="${lang}"`, description: "Page declares its language.", location: finalUrl });
  }

  await onProgress(p(0.22), "Checking images and accessibility...");

  // ── Images ────────────────────────────────────────────────────────────────
  const imgs = $("img");
  const imgsMissingAlt: string[] = [];
  const imgsEmptyAlt: string[] = [];
  imgs.each((_, el) => {
    const alt = $(el).attr("alt");
    const src = $(el).attr("src") ?? "";
    if (alt === undefined) imgsMissingAlt.push(src);
    else if (alt.trim() === "") imgsEmptyAlt.push(src);
  });

  if (imgsMissingAlt.length > 0) {
    await save({ findingKey: `${keyPrefix}-imgs-missing-alt`, type: "missing_element", severity: "medium", title: `${imgsMissingAlt.length} image(s) missing alt attribute`, description: `${imgsMissingAlt.length} <img> elements without alt. Fails WCAG 2.1 accessibility.`, element: "img (no alt)", location: finalUrl, expected: "All images have alt attribute", actual: `${imgsMissingAlt.length} missing alt` });
  }
  if (imgsEmptyAlt.length > 0) {
    await save({ findingKey: `${keyPrefix}-imgs-empty-alt`, type: "missing_element", severity: "low", title: `${imgsEmptyAlt.length} image(s) have empty alt=""`, description: `alt="" is only valid for purely decorative images.`, element: "img[alt='']", location: finalUrl, expected: "Meaningful images need descriptive alt text", actual: `${imgsEmptyAlt.length} empty alt` });
  }
  if (imgsMissingAlt.length === 0 && imgsEmptyAlt.length === 0 && imgs.length > 0) {
    await save({ findingKey: `${keyPrefix}-imgs-alt-ok`, type: "passed", severity: "info", title: `All ${imgs.length} images have alt attributes`, description: "Every image includes an alt attribute.", location: finalUrl });
  }

  // Favicon
  if ($('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]').length === 0) {
    await save({ findingKey: `${keyPrefix}-missing-favicon`, type: "missing_element", severity: "low", title: "No favicon declared", description: "No favicon link tag. Browsers show a default icon in tabs.", location: finalUrl, expected: "<link rel='icon'>", actual: "Missing" });
  } else {
    await save({ findingKey: `${keyPrefix}-favicon-ok`, type: "passed", severity: "info", title: "Favicon declared", description: "Page has a favicon.", location: finalUrl });
  }

  // OG tags
  const ogTitle = $('meta[property="og:title"]').attr("content");
  if (!ogTitle) {
    await save({ findingKey: `${keyPrefix}-missing-og`, type: "missing_element", severity: "low", title: "Missing Open Graph tags", description: "No og:title found. Social media platforms won't generate proper link previews.", location: finalUrl, expected: "<meta property='og:title'>", actual: "Missing" });
  } else {
    await save({ findingKey: `${keyPrefix}-og-ok`, type: "passed", severity: "info", title: `Open Graph: "${ogTitle.slice(0, 60)}"`, description: "Social sharing tags present.", location: finalUrl });
  }

  await onProgress(p(0.30), "Checking navigation...");

  // ── Navigation ────────────────────────────────────────────────────────────
  const nav = $("nav, [role='navigation']");
  if (nav.length === 0) {
    await save({ findingKey: `${keyPrefix}-missing-nav`, type: "missing_element", severity: "low", title: "No navigation element", description: "No <nav> or role='navigation'. Screen readers can't jump to the menu.", location: finalUrl, expected: "<nav> landmark", actual: "None found" });
  } else {
    await save({ findingKey: `${keyPrefix}-nav-ok`, type: "passed", severity: "info", title: `Navigation found (${nav.length} area(s))`, description: "Proper navigation landmarks present.", location: finalUrl });
  }

  // ── Links ─────────────────────────────────────────────────────────────────
  const allLinks: { href: string; text: string }[] = [];
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href") ?? "";
    const text = $(el).text().trim().slice(0, 80);
    const resolved = resolveUrl(finalUrl, href);
    if (resolved && !resolved.startsWith("mailto:") && !resolved.startsWith("tel:") && !resolved.startsWith("javascript:") && !resolved.startsWith("#")) {
      allLinks.push({ href: resolved, text });
    }
  });

  const uniqueLinks = [...new Map(allLinks.map(l => [l.href, l])).values()];
  const internalLinks = uniqueLinks.filter(l => isInternalUrl(finalUrl, l.href));
  const externalLinks = uniqueLinks.filter(l => !isInternalUrl(finalUrl, l.href));

  // Collect unique external domains for deep crawl
  const uniqueExternalDomains = [...new Set(externalLinks.map(l => getDomain(l.href)))].filter(Boolean);
  externalDomains.push(...uniqueExternalDomains);

  const linksToCheck = [...internalLinks.slice(0, 10), ...externalLinks.slice(0, 5)];
  const linkProgressStart = p(0.30);
  const linkProgressEnd = p(0.70);
  const linkStep = linksToCheck.length > 0 ? (linkProgressEnd - linkProgressStart) / linksToCheck.length : 0;
  const checkedHrefs = new Set<string>();

  for (let i = 0; i < linksToCheck.length; i++) {
    const link = linksToCheck[i];
    if (checkedHrefs.has(link.href)) continue;
    checkedHrefs.add(link.href);

    const currentProgress = Math.round(linkProgressStart + i * linkStep);
    await onProgress(currentProgress, `Checking link ${i + 1}/${linksToCheck.length}: ${link.href.slice(0, 55)}...`);

    try {
      const result = await nodeRequest(link.href, "HEAD", 8000);
      const status = result.statusCode;
      const linkMs = result.ms;

      if (status >= 400) {
        await save({
          findingKey: `${keyPrefix}-link-${status}-${i}`,
          type: "broken_link",
          severity: status >= 500 ? "high" : "medium",
          title: `Broken link (HTTP ${status}): "${link.text || link.href.slice(0, 50)}"`,
          description: `Link returns HTTP ${status}. Clicking it shows an error page.`,
          element: `a[href="${link.href}"]`,
          location: finalUrl,
          expected: "HTTP 200 OK",
          actual: `HTTP ${status}`,
          steps: [`Find link: "${link.text || link.href}"`, `Click the link`, `Observe HTTP ${status} error`],
        });
      } else if (linkMs > 4000) {
        await save({
          findingKey: `${keyPrefix}-link-slow-${i}`,
          type: "slow_response",
          severity: "low",
          title: `Slow link (${(linkMs / 1000).toFixed(1)}s): "${link.text || link.href.slice(0, 40)}"`,
          description: `Link took ${(linkMs / 1000).toFixed(1)}s to respond.`,
          element: `a[href="${link.href}"]`,
          location: finalUrl,
          expected: "Under 2 seconds",
          actual: `${(linkMs / 1000).toFixed(1)} seconds`,
        });
      } else {
        await save({
          findingKey: `${keyPrefix}-link-ok-${i}`,
          type: "passed",
          severity: "info",
          title: `Link OK (${status}): "${link.text || link.href.slice(0, 50)}"`,
          description: `Responds HTTP ${status} in ${linkMs}ms.`,
          element: `a[href="${link.href}"]`,
          location: finalUrl,
        });
      }
    } catch (err: any) {
      const isTimeout = err.message?.includes("timed out");
      await save({
        findingKey: `${keyPrefix}-link-err-${i}`,
        type: "broken_link",
        severity: "medium",
        title: `${isTimeout ? "Link timeout" : "Link unreachable"}: "${link.text || link.href.slice(0, 40)}"`,
        description: isTimeout ? `Timed out after 8s.` : `Error: ${err.message}`,
        element: `a[href="${link.href}"]`,
        location: finalUrl,
        expected: "Link reachable",
        actual: isTimeout ? "Timeout" : `Error: ${err.message}`,
        steps: [`Find link: "${link.text || link.href}"`, `Click the link`, `Observe error`],
      });
    }
  }

  if (uniqueLinks.length > 0) {
    const unchecked = uniqueLinks.length - linksToCheck.length;
    await save({
      findingKey: `${keyPrefix}-links-summary`,
      type: "passed",
      severity: "info",
      title: `Links: ${uniqueLinks.length} total (${internalLinks.length} internal, ${externalLinks.length} external)${unchecked > 0 ? `, ${unchecked} not sampled` : ""}`,
      description: `Checked ${linksToCheck.length} of ${uniqueLinks.length} links.`,
      location: finalUrl,
    });
  } else {
    await save({ findingKey: `${keyPrefix}-no-links`, type: "passed", severity: "info", title: "No links on page", description: "Page has no anchor links.", location: finalUrl });
  }

  await onProgress(p(0.72), "Checking forms...");

  // ── Forms ─────────────────────────────────────────────────────────────────
  const forms = $("form");
  if (forms.length === 0) {
    await save({ findingKey: `${keyPrefix}-no-forms`, type: "passed", severity: "info", title: "No forms on page", description: "No HTML form elements.", location: finalUrl });
  } else {
    forms.each((i, formEl) => {
      const form = $(formEl);
      const action = form.attr("action") ?? "";
      const method = (form.attr("method") ?? "get").toUpperCase();
      const inputs = form.find("input:not([type='hidden']), textarea, select");
      const hasSubmit = form.find("button[type='submit'], button:not([type='button']):not([type='reset']), input[type='submit']").length > 0;
      const hasLabels = form.find("label").length >= Math.ceil(inputs.length / 2);

      if (inputs.length === 0) {
        saveFinding(sessionId, { sessionId, findingKey: `${keyPrefix}-form-empty-${i}`, type: "missing_element", severity: "low", title: `Form #${i + 1} has no visible inputs`, description: "Form has no visible input fields. May be broken.", element: `form:nth-of-type(${i + 1})`, location: finalUrl, expected: "Form should have inputs", actual: "0 visible inputs", sourceUrl: url } as any);
        failed++;
        return;
      }

      if (!hasSubmit) {
        saveFinding(sessionId, { sessionId, findingKey: `${keyPrefix}-form-no-submit-${i}`, type: "form_error", severity: "high", title: `Form #${i + 1} has no submit button`, description: `${inputs.length} input(s) but no submit button. Users cannot submit.`, element: `form:nth-of-type(${i + 1})`, location: finalUrl, expected: "Submit button", actual: "None found", steps: [`Find form #${i + 1}`, `Try to submit — no button`], sourceUrl: url } as any);
        failed++;
      }

      if (!hasLabels && inputs.length > 1) {
        saveFinding(sessionId, { sessionId, findingKey: `${keyPrefix}-form-labels-${i}`, type: "missing_element", severity: "medium", title: `Form #${i + 1} — inputs may be missing labels`, description: `${inputs.length} inputs but fewer than half have <label>. Fails accessibility.`, element: `form:nth-of-type(${i + 1})`, location: finalUrl, expected: "Labels for all inputs", actual: "Fewer than half have labels", sourceUrl: url } as any);
        failed++;
      }

      if (hasSubmit && inputs.length > 0) {
        saveFinding(sessionId, { sessionId, findingKey: `${keyPrefix}-form-ok-${i}`, type: "passed", severity: "info", title: `Form #${i + 1} OK (${method} ${action || "self"}, ${inputs.length} input(s))`, description: `Form has ${inputs.length} input(s) and a submit button.`, element: `form:nth-of-type(${i + 1})`, location: finalUrl, sourceUrl: url } as any);
        passed++;
      }
    });
  }

  await onProgress(p(0.82), "Checking buttons...");

  // ── Buttons ───────────────────────────────────────────────────────────────
  const buttons = $("button, input[type='button'], input[type='submit'], [role='button']");
  const buttonsWithNoText: number[] = [];
  let enabledButtonCount = 0;
  let disabledButtonCount = 0;

  buttons.each((i, el) => {
    const btn = $(el);
    const text = btn.text().trim() || btn.attr("value") || btn.attr("aria-label") || btn.attr("title") || "";
    const isDisabled = btn.attr("disabled") !== undefined || btn.attr("aria-disabled") === "true";
    if (isDisabled) { disabledButtonCount++; return; }
    enabledButtonCount++;
    if (!text) buttonsWithNoText.push(i);
  });

  if (buttonsWithNoText.length > 0) {
    await save({ findingKey: `${keyPrefix}-buttons-no-text`, type: "broken_button", severity: "medium", title: `${buttonsWithNoText.length} button(s) have no accessible label`, description: `${buttonsWithNoText.length} buttons with no text/aria-label. Screen reader users can't identify them.`, element: "button (no label)", location: finalUrl, expected: "All buttons have labels", actual: `${buttonsWithNoText.length} unlabeled` });
  }

  if (buttons.length > 0) {
    await save({ findingKey: `${keyPrefix}-buttons-summary`, type: "passed", severity: "info", title: `${enabledButtonCount} active button(s)${disabledButtonCount > 0 ? `, ${disabledButtonCount} disabled` : ""}`, description: `${buttons.length} total buttons: ${enabledButtonCount} enabled, ${disabledButtonCount} disabled.`, location: finalUrl });
  }

  await onProgress(p(0.88), "Security checks...");

  // ── Security ──────────────────────────────────────────────────────────────
  if (finalUrl.startsWith("https://")) {
    const mixedResources: string[] = [];
    $("img[src], script[src], link[href], iframe[src]").each((_, el) => {
      const src = $(el).attr("src") || $(el).attr("href") || "";
      if (src.startsWith("http://")) mixedResources.push(src);
    });
    if (mixedResources.length > 0) {
      await save({ findingKey: `${keyPrefix}-mixed-content`, type: "http_error", severity: "high", title: `Mixed content: ${mixedResources.length} HTTP resource(s) on HTTPS page`, description: `${mixedResources.length} resources use HTTP on an HTTPS page. Browsers block these.`, location: finalUrl, expected: "All resources over HTTPS", actual: `${mixedResources.length} use HTTP` });
    } else {
      await save({ findingKey: `${keyPrefix}-no-mixed-content`, type: "passed", severity: "info", title: "No mixed content", description: "All resources use HTTPS.", location: finalUrl });
    }
  }

  const externalScripts: string[] = [];
  $("script[src]").each((_, el) => {
    const src = $(el).attr("src") ?? "";
    const resolved = resolveUrl(finalUrl, src);
    if (resolved && !isInternalUrl(finalUrl, resolved)) externalScripts.push(resolved);
  });
  if (externalScripts.length > 5) {
    await save({ findingKey: `${keyPrefix}-many-external-scripts`, type: "slow_response", severity: "low", title: `${externalScripts.length} external scripts loaded`, description: `${externalScripts.length} JS files from external domains. Performance and security risk.`, location: finalUrl, expected: "Minimize external scripts", actual: `${externalScripts.length} external scripts` });
  }

  const inlineStyles = $("[style]").length;
  if (inlineStyles > 20) {
    await save({ findingKey: `${keyPrefix}-inline-styles`, type: "missing_element", severity: "low", title: `${inlineStyles} inline style attributes`, description: "Excessive inline styles. Use CSS classes for maintainability.", location: finalUrl, expected: "Use CSS classes", actual: `${inlineStyles} inline styles` });
  }

  return { passed, failed, total: passed + failed, externalDomains };
}

// ─── Main entry point ─────────────────────────────────────────────────────────
export async function runTests(sessionId: number, url: string): Promise<void> {
  let totalPassed = 0;
  let totalFailed = 0;
  const allCrawledUrls: string[] = [url];

  try {
    await updateSession(sessionId, {
      status: "running",
      progress: 2,
      currentUrl: url,
      currentStep: "Connecting to website...",
    });

    // ── Phase 1: Test main site (0–55%) ───────────────────────────────────
    const mainResult = await testSingleSite(
      sessionId,
      url,
      "main",
      5,
      55,
      async (pct, step) => {
        await updateSession(sessionId, {
          progress: pct,
          currentStep: step,
          currentUrl: url,
          totalTests: totalPassed + totalFailed,
          passedTests: totalPassed,
          failedTests: totalFailed,
        });
      }
    );

    totalPassed += mainResult.passed;
    totalFailed += mainResult.failed;

    // ── Phase 2: Deep crawl — pick up to 3 unique external domains ─────────
    const externalDomains = [...new Set(mainResult.externalDomains)].slice(0, 3);

    // For each external domain, pick the first external link we found
    const deepSites: string[] = [];
    for (const domain of externalDomains) {
      if (deepSites.length >= 3) break;
      try {
        const candidate = `https://${domain}`;
        deepSites.push(candidate);
      } catch {
        // skip
      }
    }

    const deepStart = 55;
    const deepEnd = 95;
    const deepSlice = deepSites.length > 0 ? (deepEnd - deepStart) / deepSites.length : 0;

    for (let i = 0; i < deepSites.length; i++) {
      const siteUrl = deepSites[i];
      allCrawledUrls.push(siteUrl);

      await updateSession(sessionId, {
        currentUrl: siteUrl,
        progress: Math.round(deepStart + i * deepSlice),
        currentStep: `Deep crawl ${i + 1}/${deepSites.length}: testing ${siteUrl}...`,
        crawledUrls: JSON.stringify(allCrawledUrls),
        totalTests: totalPassed + totalFailed,
        passedTests: totalPassed,
        failedTests: totalFailed,
      });

      const siteResult = await testSingleSite(
        sessionId,
        siteUrl,
        `deep${i}`,
        Math.round(deepStart + i * deepSlice),
        Math.round(deepStart + (i + 1) * deepSlice),
        async (pct, step) => {
          await updateSession(sessionId, {
            progress: pct,
            currentStep: step,
            currentUrl: siteUrl,
            crawledUrls: JSON.stringify(allCrawledUrls),
            totalTests: totalPassed + totalFailed,
            passedTests: totalPassed,
            failedTests: totalFailed,
          });
        }
      );

      totalPassed += siteResult.passed;
      totalFailed += siteResult.failed;
    }

    // ── Done ──────────────────────────────────────────────────────────────
    const totalTests = totalPassed + totalFailed;
    await updateSession(sessionId, {
      status: "completed",
      progress: 100,
      currentStep: `Testing complete — ${totalTests} checks across ${allCrawledUrls.length} site(s)`,
      currentUrl: url,
      crawledUrls: JSON.stringify(allCrawledUrls),
      completedAt: new Date(),
      totalTests,
      passedTests: totalPassed,
      failedTests: totalFailed,
    });
  } catch (err) {
    logger.error({ err, sessionId }, "Test run crashed");
    await updateSession(sessionId, {
      status: "failed",
      progress: 100,
      currentStep: `Test failed: ${(err as Error).message}`,
      completedAt: new Date(),
      totalTests: totalPassed + totalFailed,
      passedTests: totalPassed,
      failedTests: totalFailed,
    });
  }
}
