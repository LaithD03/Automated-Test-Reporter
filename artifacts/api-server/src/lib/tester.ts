import * as cheerio from "cheerio";
import * as http from "node:http";
import * as https from "node:https";
import { db, findingsTable, sessionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";
import { isApiEndpoint, runApiTests } from "./apiTester";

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

interface FetchResult {
  statusCode: number;
  body: string;
  finalUrl: string;
  ms: number;
  headers: Record<string, string>;
}

interface PageTestResult {
  passed: number;
  failed: number;
  internalLinks: string[];
  externalDomains: string[];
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
  url: string, method: "GET" | "HEAD", timeoutMs: number,
  followRedirects = true, redirectCount = 0
): Promise<FetchResult> {
  return new Promise((resolve, reject) => {
    if (redirectCount > 8) return reject(new Error("Too many redirects"));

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
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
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
      let size = 0;
      res.on("data", (c: Buffer) => { size += c.length; if (size < 4 * 1024 * 1024) chunks.push(c); });
      res.on("end", () => resolve({ statusCode: status, body: Buffer.concat(chunks).toString("utf-8"), finalUrl: url, ms: Date.now() - startMs, headers: res.headers as Record<string, string> }));
      res.on("error", reject);
    });

    req.on("timeout", () => req.destroy(new Error("Request timed out")));
    req.on("error", reject);
    req.end();
  });
}

function resolveUrl(base: string, href: string): string | null {
  try {
    const u = new URL(href, base);
    if (!["http:", "https:"].includes(u.protocol)) return null;
    return u.href;
  } catch { return null; }
}

function isInternal(base: string, url: string): boolean {
  try { return new URL(base).origin === new URL(url).origin; } catch { return false; }
}

function getDomain(url: string): string {
  try { return new URL(url).hostname; } catch { return ""; }
}

const GENERIC_LINK_TEXTS = ["click here", "here", "read more", "more", "learn more", "this link", "link", "this", "click", "go"];

// ─── Full page test suite ──────────────────────────────────────────────────────
async function testPage(
  sessionId: number,
  pageUrl: string,
  keyPrefix: string,
  options: { checkLinks: boolean; isDeepPage: boolean } = { checkLinks: true, isDeepPage: false }
): Promise<PageTestResult> {
  let passed = 0;
  let failed = 0;
  const internalLinks: string[] = [];
  const externalDomains: string[] = [];

  const save = async (f: FindingData) => {
    await saveFinding(sessionId, { ...f, sourceUrl: pageUrl });
    if (f.type === "passed") passed++;
    else failed++;
  };

  // Fetch
  let html = "";
  let finalUrl = pageUrl;
  let loadMs = 0;
  let statusCode = 0;

  try {
    const r = await nodeRequest(pageUrl, "GET", 20000);
    loadMs = r.ms;
    statusCode = r.statusCode;
    finalUrl = r.finalUrl;
    html = r.body;

    if (statusCode >= 400) {
      await save({ findingKey: `${keyPrefix}-page-error`, type: "http_error", severity: statusCode >= 500 ? "critical" : "high", title: `Page returned HTTP ${statusCode}`, description: `The page responded with HTTP ${statusCode}.`, location: pageUrl, expected: "HTTP 200 OK", actual: `HTTP ${statusCode}` });
      return { passed, failed, internalLinks, externalDomains };
    }
  } catch (err: any) {
    const timeout = err.message?.includes("timed out");
    await save({ findingKey: `${keyPrefix}-page-fail`, type: "http_error", severity: "critical", title: timeout ? "Page timed out (20s)" : "Page failed to load", description: timeout ? "No response within 20 seconds." : `Error: ${err.message}`, location: pageUrl, expected: "Page loads", actual: timeout ? "Timed out" : err.message });
    return { passed, failed, internalLinks, externalDomains };
  }

  const $ = cheerio.load(html);

  // ── Performance ──────────────────────────────────────────────────────────
  if (loadMs > 5000) {
    await save({ findingKey: `${keyPrefix}-slow-load`, type: "slow_response", severity: loadMs > 10000 ? "high" : "medium", title: `Slow load: ${(loadMs / 1000).toFixed(1)}s`, description: `Page loaded in ${(loadMs / 1000).toFixed(1)}s. Target is under 3s for good user experience.`, location: finalUrl, expected: "Under 3 seconds", actual: `${(loadMs / 1000).toFixed(1)} seconds` });
  } else {
    await save({ findingKey: `${keyPrefix}-load-ok`, type: "passed", severity: "info", title: `Load time: ${(loadMs / 1000).toFixed(1)}s ✓`, description: `HTTP ${statusCode} in ${loadMs}ms.`, location: finalUrl });
  }

  // ── Structure ─────────────────────────────────────────────────────────────
  const pageTitle = $("title").first().text().trim();
  if (!pageTitle) {
    await save({ findingKey: `${keyPrefix}-no-title`, type: "missing_element", severity: "medium", title: "Missing <title> tag", description: "No title tag. Required for SEO rankings and browser tab display.", location: finalUrl, expected: "Descriptive <title>", actual: "Missing" });
  } else if (pageTitle.length < 10) {
    await save({ findingKey: `${keyPrefix}-title-short`, type: "missing_element", severity: "low", title: `Title too short: "${pageTitle}"`, description: `Page title is only ${pageTitle.length} characters. Ideal is 50–60 characters for SEO.`, location: finalUrl, expected: "50–60 character title", actual: `${pageTitle.length} characters` });
  } else {
    await save({ findingKey: `${keyPrefix}-title-ok`, type: "passed", severity: "info", title: `Title: "${pageTitle.slice(0, 55)}${pageTitle.length > 55 ? "…" : ""}"`, description: "Valid, descriptive title tag.", location: finalUrl });
  }

  const h1s = $("h1");
  if (h1s.length === 0) {
    await save({ findingKey: `${keyPrefix}-no-h1`, type: "missing_element", severity: "low", title: "No H1 heading", description: "Missing <h1>. Main heading is crucial for SEO and screen readers.", location: finalUrl, expected: "One <h1>", actual: "None" });
  } else if (h1s.length > 1) {
    await save({ findingKey: `${keyPrefix}-multi-h1`, type: "missing_element", severity: "low", title: `Multiple H1 headings (${h1s.length})`, description: `${h1s.length} H1 elements found. Only one H1 per page is best practice.`, location: finalUrl, expected: "One H1", actual: `${h1s.length} H1s` });
  } else {
    await save({ findingKey: `${keyPrefix}-h1-ok`, type: "passed", severity: "info", title: `H1: "${h1s.first().text().trim().slice(0, 55)}"`, description: "Exactly one H1 heading present.", location: finalUrl });
  }

  // Heading hierarchy check
  const headings: { level: number; text: string }[] = [];
  $("h1,h2,h3,h4,h5,h6").each((_, el) => {
    headings.push({ level: parseInt($(el).prop("tagName")!.slice(1)), text: $(el).text().trim() });
  });
  if (headings.length >= 2) {
    let hierarchyBroken = false;
    for (let i = 1; i < headings.length; i++) {
      if (headings[i].level > headings[i - 1].level + 1) { hierarchyBroken = true; break; }
    }
    if (hierarchyBroken) {
      await save({ findingKey: `${keyPrefix}-heading-hierarchy`, type: "missing_element", severity: "low", title: "Heading hierarchy skips levels", description: "Headings jump levels (e.g., H1 → H3 skipping H2). This confuses screen readers and fails WCAG 2.1 1.3.1.", location: finalUrl, expected: "H1 → H2 → H3 in order", actual: "Heading levels skip" });
    } else {
      await save({ findingKey: `${keyPrefix}-heading-hierarchy-ok`, type: "passed", severity: "info", title: `Heading structure valid (${headings.length} headings)`, description: "Heading levels follow correct order.", location: finalUrl });
    }
  }

  const metaDesc = $('meta[name="description"]').attr("content") ?? "";
  if (!metaDesc) {
    await save({ findingKey: `${keyPrefix}-no-meta-desc`, type: "missing_element", severity: "low", title: "Missing meta description", description: "No meta description. This tag is used by search engines and social media for link previews.", location: finalUrl, expected: "<meta name='description'>", actual: "Missing" });
  } else if (metaDesc.length < 50 || metaDesc.length > 160) {
    await save({ findingKey: `${keyPrefix}-meta-desc-length`, type: "missing_element", severity: "low", title: `Meta description length off: ${metaDesc.length} chars`, description: `Meta description is ${metaDesc.length} chars. Google shows 50–160 characters.`, location: finalUrl, expected: "50–160 characters", actual: `${metaDesc.length} characters` });
  } else {
    await save({ findingKey: `${keyPrefix}-meta-desc-ok`, type: "passed", severity: "info", title: `Meta description: "${metaDesc.slice(0, 55)}…"`, description: "Meta description is present and correct length.", location: finalUrl });
  }

  if ($('meta[name="viewport"]').length === 0) {
    await save({ findingKey: `${keyPrefix}-no-viewport`, type: "missing_element", severity: "medium", title: "Missing viewport meta (mobile broken)", description: "Without viewport meta, mobile browsers render the desktop layout at a tiny scale.", location: finalUrl, expected: "<meta name='viewport' content='width=device-width, initial-scale=1'>", actual: "Missing" });
  } else {
    await save({ findingKey: `${keyPrefix}-viewport-ok`, type: "passed", severity: "info", title: "Viewport meta present (mobile-ready)", description: "Page is configured for mobile rendering.", location: finalUrl });
  }

  // Duplicate IDs
  const idCounts: Record<string, number> = {};
  $("[id]").each((_, el) => { const id = $(el).attr("id") ?? ""; if (id) idCounts[id] = (idCounts[id] ?? 0) + 1; });
  const duplicateIds = Object.entries(idCounts).filter(([, count]) => count > 1);
  if (duplicateIds.length > 0) {
    await save({ findingKey: `${keyPrefix}-dup-ids`, type: "missing_element", severity: "medium", title: `${duplicateIds.length} duplicate ID attribute(s)`, description: `Found ${duplicateIds.length} IDs used more than once: ${duplicateIds.slice(0, 3).map(([id]) => `#${id}`).join(", ")}. Duplicate IDs break CSS, JavaScript, and assistive tech.`, element: duplicateIds.slice(0, 3).map(([id]) => `#${id}`).join(", "), location: finalUrl, expected: "All IDs must be unique on a page", actual: `${duplicateIds.length} duplicate IDs found` });
  } else if (Object.keys(idCounts).length > 0) {
    await save({ findingKey: `${keyPrefix}-ids-ok`, type: "passed", severity: "info", title: `All ${Object.keys(idCounts).length} IDs are unique`, description: "No duplicate ID attributes found.", location: finalUrl });
  }

  // ── Security & Meta ───────────────────────────────────────────────────────
  const lang = $("html").attr("lang");
  if (!lang) {
    await save({ findingKey: `${keyPrefix}-no-lang`, type: "missing_element", severity: "medium", title: "Missing lang attribute on <html>", description: "Without lang attribute, screen readers can't determine pronunciation language. Required by WCAG 3.1.1.", location: finalUrl, expected: `<html lang="en">`, actual: "No lang attribute" });
  } else {
    await save({ findingKey: `${keyPrefix}-lang-ok`, type: "passed", severity: "info", title: `Language declared: lang="${lang}"`, description: "Page language is correctly declared.", location: finalUrl });
  }

  if (pageUrl.startsWith("http://")) {
    await save({ findingKey: `${keyPrefix}-no-https`, type: "http_error", severity: "high", title: "Served over HTTP (not HTTPS)", description: "Plain HTTP exposes all data to interception. Browsers mark it 'Not Secure'. Google penalizes it in search rankings.", location: pageUrl, expected: "HTTPS", actual: "HTTP" });
  } else {
    await save({ findingKey: `${keyPrefix}-https-ok`, type: "passed", severity: "info", title: "HTTPS enabled ✓", description: "Page uses encrypted HTTPS.", location: finalUrl });
  }

  if (finalUrl.startsWith("https://")) {
    const mixedSrcs: string[] = [];
    $("img[src], script[src], link[href], iframe[src], video[src], audio[src]").each((_, el) => {
      const src = $(el).attr("src") || $(el).attr("href") || "";
      if (src.startsWith("http://")) mixedSrcs.push(src.slice(0, 80));
    });
    if (mixedSrcs.length > 0) {
      await save({ findingKey: `${keyPrefix}-mixed-content`, type: "http_error", severity: "high", title: `Mixed content: ${mixedSrcs.length} HTTP resource(s) on HTTPS page`, description: `${mixedSrcs.length} resource(s) loaded over HTTP on an HTTPS page. Modern browsers block these, causing broken images and non-functional scripts.`, location: finalUrl, expected: "All resources on HTTPS use HTTPS URLs", actual: `${mixedSrcs.length} HTTP resources`, steps: ["Open browser DevTools → Console", "Look for 'Mixed Content' errors"] });
    } else {
      await save({ findingKey: `${keyPrefix}-no-mixed`, type: "passed", severity: "info", title: "No mixed content ✓", description: "All resources use HTTPS.", location: finalUrl });
    }
  }

  // Noindex check
  const robots = $('meta[name="robots"]').attr("content") ?? "";
  if (robots.includes("noindex")) {
    await save({ findingKey: `${keyPrefix}-noindex`, type: "missing_element", severity: "medium", title: "Page has noindex meta tag", description: "This page is blocked from search engine indexing. Verify this is intentional.", element: 'meta[name="robots"]', location: finalUrl, expected: "Page should be indexable (unless it's admin/private)", actual: `robots="${robots}"` });
  }

  // ── Accessibility ─────────────────────────────────────────────────────────
  const imgs = $("img");
  let missingAlt = 0;
  let emptyAlt = 0;
  imgs.each((_, el) => {
    const alt = $(el).attr("alt");
    if (alt === undefined) missingAlt++;
    else if (alt.trim() === "") emptyAlt++;
  });

  if (missingAlt > 0) {
    await save({ findingKey: `${keyPrefix}-imgs-no-alt`, type: "missing_element", severity: "medium", title: `${missingAlt} image(s) missing alt attribute`, description: `${missingAlt} <img> element(s) have no alt attribute. This fails WCAG 2.1 Success Criterion 1.1.1. Screen readers cannot describe these images.`, element: "img (without alt)", location: finalUrl, expected: "Every img has an alt attribute", actual: `${missingAlt} missing`, steps: ["Open DevTools → Elements", "Search for <img> tags without alt"] });
  }
  if (emptyAlt > 0) {
    await save({ findingKey: `${keyPrefix}-imgs-empty-alt`, type: "missing_element", severity: "low", title: `${emptyAlt} image(s) have empty alt=""`, description: `alt="" is correct only for decorative images. If any of these ${emptyAlt} images convey information, they need descriptive alt text.`, element: "img[alt='']", location: finalUrl });
  }
  if (missingAlt === 0 && imgs.length > 0) {
    await save({ findingKey: `${keyPrefix}-imgs-ok`, type: "passed", severity: "info", title: `All ${imgs.length} images have alt attributes ✓`, description: "Every image has an alt attribute.", location: finalUrl });
  }

  // Nav landmark
  const nav = $("nav, [role='navigation']");
  if (nav.length === 0) {
    await save({ findingKey: `${keyPrefix}-no-nav`, type: "missing_element", severity: "low", title: "No navigation landmark", description: "No <nav> or role='navigation'. Screen reader users rely on landmarks to jump to the navigation.", location: finalUrl, expected: "<nav> or role='navigation'", actual: "None found" });
  } else {
    await save({ findingKey: `${keyPrefix}-nav-ok`, type: "passed", severity: "info", title: `Navigation landmark(s): ${nav.length} found ✓`, description: "Page has proper navigation landmark elements.", location: finalUrl });
  }

  // Skip link
  const skipLink = $('a[href="#main"], a[href="#content"], a[href="#main-content"]');
  if (skipLink.length === 0) {
    await save({ findingKey: `${keyPrefix}-no-skip`, type: "missing_element", severity: "low", title: "No skip navigation link", description: "No skip-to-content link found. Keyboard-only users must tab through the entire navigation on every page without it.", location: finalUrl, expected: 'Link to #main or #content', actual: "Missing" });
  }

  // ARIA roles
  const ariaHidden = $('[aria-hidden="true"]');
  const focusableAriaHidden = ariaHidden.filter((_, el) => {
    const tag = $(el).prop("tagName")?.toLowerCase();
    return ["a", "button", "input", "select", "textarea"].includes(tag ?? "");
  });
  if (focusableAriaHidden.length > 0) {
    await save({ findingKey: `${keyPrefix}-aria-hidden-focusable`, type: "missing_element", severity: "medium", title: `${focusableAriaHidden.length} focusable element(s) incorrectly hidden with aria-hidden`, description: `${focusableAriaHidden.length} interactive elements (buttons/links) have aria-hidden="true". This makes them invisible to screen readers but still reachable by keyboard — a WCAG 2.1 failure.`, element: "button/a with aria-hidden='true'", location: finalUrl, expected: "No focusable elements should have aria-hidden", actual: `${focusableAriaHidden.length} found` });
  }

  // Generic link text
  const genericLinks: string[] = [];
  $("a").each((_, el) => {
    const text = $(el).text().trim().toLowerCase();
    if (GENERIC_LINK_TEXTS.includes(text)) genericLinks.push(text);
  });
  if (genericLinks.length > 0) {
    await save({ findingKey: `${keyPrefix}-generic-links`, type: "missing_element", severity: "low", title: `${genericLinks.length} link(s) with generic text ("click here", "read more", etc.)`, description: `${genericLinks.length} links use non-descriptive text. Screen reader users often navigate by listing links — they need meaningful text to understand where each link goes.`, element: 'a with generic text', location: finalUrl, expected: "Links should describe their destination", actual: `"${[...new Set(genericLinks)].slice(0, 3).join('", "')}"` });
  }

  // Favicon
  if ($('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]').length === 0) {
    await save({ findingKey: `${keyPrefix}-no-favicon`, type: "missing_element", severity: "low", title: "No favicon declared", description: "No favicon link tag in <head>. Browsers and bookmarks show a default icon.", location: finalUrl, expected: "<link rel='icon'>", actual: "Missing" });
  } else {
    await save({ findingKey: `${keyPrefix}-favicon-ok`, type: "passed", severity: "info", title: "Favicon present ✓", description: "Page has a favicon.", location: finalUrl });
  }

  // OG tags
  const ogTitle = $('meta[property="og:title"]').attr("content");
  const ogDesc = $('meta[property="og:description"]').attr("content");
  const ogImage = $('meta[property="og:image"]').attr("content");
  if (!ogTitle || !ogDesc || !ogImage) {
    const missing = [!ogTitle && "og:title", !ogDesc && "og:description", !ogImage && "og:image"].filter(Boolean).join(", ");
    await save({ findingKey: `${keyPrefix}-og-incomplete`, type: "missing_element", severity: "low", title: `Incomplete Open Graph tags (missing: ${missing})`, description: `Social media won't generate proper previews without complete OG tags. Missing: ${missing}`, location: finalUrl, expected: "og:title, og:description, og:image", actual: `Missing: ${missing}` });
  } else {
    await save({ findingKey: `${keyPrefix}-og-ok`, type: "passed", severity: "info", title: `Open Graph tags complete ✓`, description: `og:title, og:description, and og:image are all present.`, location: finalUrl });
  }

  // ── Links check ───────────────────────────────────────────────────────────
  const allLinks: { href: string; text: string }[] = [];
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href") ?? "";
    const text = $(el).text().trim().slice(0, 80);
    const resolved = resolveUrl(finalUrl, href);
    if (resolved) allLinks.push({ href: resolved, text });
  });

  const unique = [...new Map(allLinks.map(l => [l.href, l])).values()];
  const internal = unique.filter(l => isInternal(finalUrl, l.href));
  const external = unique.filter(l => !isInternal(finalUrl, l.href));

  // Collect internal page URLs for crawling
  internalLinks.push(...internal.map(l => l.href).filter(href => {
    try { const u = new URL(href); return u.pathname !== "/" && !u.pathname.includes("#"); }
    catch { return false; }
  }));

  // Collect external domains
  externalDomains.push(...[...new Set(external.map(l => getDomain(l.href)))].filter(Boolean));

  if (options.checkLinks) {
    const toCheck = [...internal.slice(0, 8), ...external.slice(0, 5)];
    for (let i = 0; i < toCheck.length; i++) {
      const link = toCheck[i];
      try {
        const r = await nodeRequest(link.href, "HEAD", 8000);
        if (r.statusCode >= 400) {
          await save({ findingKey: `${keyPrefix}-link-broken-${i}`, type: "broken_link", severity: r.statusCode >= 500 ? "high" : "medium", title: `Broken link (${r.statusCode}): "${link.text || link.href.slice(0, 50)}"`, description: `Link returns HTTP ${r.statusCode}. Clicking it shows an error page to users.`, element: `a[href="${link.href}"]`, location: finalUrl, expected: "HTTP 200 OK", actual: `HTTP ${r.statusCode}`, steps: [`Find link: "${link.text}"`, `Click the link`, `Observe HTTP ${r.statusCode}`] });
        } else if (r.ms > 4000) {
          await save({ findingKey: `${keyPrefix}-link-slow-${i}`, type: "slow_response", severity: "low", title: `Slow link (${(r.ms / 1000).toFixed(1)}s): "${link.text || link.href.slice(0, 40)}"`, description: `This link took ${(r.ms / 1000).toFixed(1)}s to respond.`, element: `a[href="${link.href}"]`, location: finalUrl, expected: "Under 2 seconds", actual: `${(r.ms / 1000).toFixed(1)}s` });
        } else {
          await save({ findingKey: `${keyPrefix}-link-ok-${i}`, type: "passed", severity: "info", title: `Link OK (${r.statusCode}): "${link.text || link.href.slice(0, 50)}"`, description: `Responds HTTP ${r.statusCode} in ${r.ms}ms.`, element: `a[href="${link.href}"]`, location: finalUrl });
        }
      } catch (err: any) {
        const timeout = err.message?.includes("timed out");
        await save({ findingKey: `${keyPrefix}-link-err-${i}`, type: "broken_link", severity: "medium", title: `${timeout ? "Link timeout" : "Unreachable link"}: "${link.text || link.href.slice(0, 40)}"`, description: timeout ? "Link timed out after 8s." : `Error: ${err.message}`, element: `a[href="${link.href}"]`, location: finalUrl, expected: "Reachable", actual: timeout ? "Timeout" : err.message, steps: [`Click: "${link.text || link.href}"`, "Observe error"] });
      }
    }

    if (unique.length > 0) {
      const unchecked = unique.length - toCheck.length;
      await save({ findingKey: `${keyPrefix}-links-summary`, type: "passed", severity: "info", title: `Links: ${unique.length} total, ${toCheck.length} checked (${internal.length} internal, ${external.length} external${unchecked > 0 ? `, ${unchecked} sampled` : ""})`, description: `Page has ${internal.length} internal and ${external.length} external links.`, location: finalUrl });
    }
  }

  // ── Forms ─────────────────────────────────────────────────────────────────
  const forms = $("form");
  if (forms.length === 0) {
    await save({ findingKey: `${keyPrefix}-no-forms`, type: "passed", severity: "info", title: "No forms on this page", description: "No HTML form elements found.", location: finalUrl });
  } else {
    let formIssues = 0;
    forms.each((i, formEl) => {
      const form = $(formEl);
      const inputs = form.find("input:not([type='hidden']), textarea, select");
      const hasSubmit = form.find("button[type='submit'], button:not([type='button']):not([type='reset']), input[type='submit']").length > 0;
      const labelCount = form.find("label").length;
      const hasLabels = labelCount >= Math.ceil(inputs.length / 2);
      const passwordInputs = form.find("input[type='password']");
      const autocompleteOff = form.find("input[autocomplete='off']").length;

      if (inputs.length === 0) return;

      if (!hasSubmit) {
        formIssues++;
        saveFinding(sessionId, { sessionId, findingKey: `${keyPrefix}-form-no-submit-${i}`, type: "form_error", severity: "high", title: `Form #${i + 1} has no submit button`, description: `Form with ${inputs.length} input(s) but no way to submit it. Users are stuck.`, element: `form:nth-of-type(${i + 1})`, location: finalUrl, expected: "Submit button", actual: "None found", steps: [`Find form #${i + 1}`, "Attempt to submit"], sourceUrl: pageUrl } as any);
      }

      if (!hasLabels && inputs.length > 0) {
        formIssues++;
        saveFinding(sessionId, { sessionId, findingKey: `${keyPrefix}-form-no-labels-${i}`, type: "missing_element", severity: "medium", title: `Form #${i + 1} inputs missing labels`, description: `${inputs.length} inputs found but fewer than half have <label> associations. Fails WCAG 1.3.1.`, element: `form:nth-of-type(${i + 1})`, location: finalUrl, expected: "Each input has a <label>", actual: `${labelCount} labels for ${inputs.length} inputs`, sourceUrl: pageUrl } as any);
      }

      // Password autocomplete
      if (passwordInputs.length > 0 && autocompleteOff > 0) {
        formIssues++;
        saveFinding(sessionId, { sessionId, findingKey: `${keyPrefix}-password-autocomplete-${i}`, type: "form_error", severity: "low", title: `Form #${i + 1} disables password autocomplete`, description: `autocomplete="off" on password fields prevents password managers from working. This frustrates users and reduces security (they use weaker passwords).`, element: "input[type='password']", location: finalUrl, expected: "Allow autocomplete on password fields", actual: "autocomplete='off' set", sourceUrl: pageUrl } as any);
      }

      if (hasSubmit && inputs.length > 0 && formIssues === 0) {
        saveFinding(sessionId, { sessionId, findingKey: `${keyPrefix}-form-ok-${i}`, type: "passed", severity: "info", title: `Form #${i + 1} structure OK (${inputs.length} input(s))`, description: `Form has ${inputs.length} inputs and a submit button.`, element: `form:nth-of-type(${i + 1})`, location: finalUrl, sourceUrl: pageUrl } as any);
        passed++;
      }
    });
  }

  // ── Buttons ───────────────────────────────────────────────────────────────
  const buttons = $("button, input[type='button'], input[type='submit'], [role='button']");
  let unlabeled = 0, enabled = 0, disabled = 0;

  buttons.each((_, el) => {
    const btn = $(el);
    const text = btn.text().trim() || btn.attr("value") || btn.attr("aria-label") || btn.attr("title") || "";
    if (btn.attr("disabled") !== undefined || btn.attr("aria-disabled") === "true") { disabled++; return; }
    enabled++;
    if (!text) unlabeled++;
  });

  if (unlabeled > 0) {
    await save({ findingKey: `${keyPrefix}-buttons-unlabeled`, type: "broken_button", severity: "medium", title: `${unlabeled} button(s) with no accessible label`, description: `${unlabeled} button(s) have no text, aria-label, or title. Screen reader users will hear "button" with no context about what it does.`, element: "button (no label)", location: finalUrl, expected: "Descriptive text or aria-label on all buttons", actual: `${unlabeled} unlabeled buttons` });
  }

  if (buttons.length > 0) {
    await save({ findingKey: `${keyPrefix}-buttons-summary`, type: "passed", severity: "info", title: `Buttons: ${enabled} active${disabled > 0 ? `, ${disabled} disabled` : ""} ✓`, description: `Page has ${buttons.length} total buttons (${enabled} enabled, ${disabled} disabled).`, location: finalUrl });
  }

  // ── External scripts ──────────────────────────────────────────────────────
  const extScripts: string[] = [];
  $("script[src]").each((_, el) => {
    const src = resolveUrl(finalUrl, $(el).attr("src") ?? "");
    if (src && !isInternal(finalUrl, src)) extScripts.push(src);
  });
  if (extScripts.length > 5) {
    await save({ findingKey: `${keyPrefix}-ext-scripts`, type: "slow_response", severity: "low", title: `${extScripts.length} external scripts loaded`, description: `Loading ${extScripts.length} JS files from external CDNs. Each is a separate HTTP request that can slow page load and is a potential security dependency.`, location: finalUrl, expected: "Minimize external script dependencies", actual: `${extScripts.length} external scripts` });
  }

  return { passed, failed, internalLinks, externalDomains };
}

// ─── Main test runner ─────────────────────────────────────────────────────────
export async function runTests(sessionId: number, url: string): Promise<void> {
  // ── Auto-detect API vs Website ─────────────────────────────────────────────
  try {
    await updateSession(sessionId, { status: "running", progress: 1, currentUrl: url, currentStep: "Detecting endpoint type..." });
    const probe = await nodeRequest(url, "HEAD", 10000, false).catch(() => null);
    const ct = (probe?.headers?.["content-type"] as string) ?? "";
    if (isApiEndpoint(url, ct)) {
      logger.info({ url }, "Detected API endpoint, routing to API tester");
      return await runApiTests(sessionId, url);
    }
  } catch { }
  logger.info({ url }, "Detected website, routing to website tester");

  let totalPassed = 0;
  let totalFailed = 0;
  const allCrawledUrls: string[] = [url];

  const updateProgress = async (pct: number, step: string, currentUrl: string) => {
    await updateSession(sessionId, {
      progress: pct,
      currentStep: step,
      currentUrl,
      crawledUrls: JSON.stringify(allCrawledUrls),
      totalTests: totalPassed + totalFailed,
      passedTests: totalPassed,
      failedTests: totalFailed,
    });
  };

  try {
    await updateSession(sessionId, { status: "running", progress: 2, currentUrl: url, currentStep: "Starting test engine..." });

    // ── Phase 1: Main page (0–30%) ────────────────────────────────────────
    await updateProgress(5, `Testing main page: ${url}`, url);

    const mainResult = await testPage(sessionId, url, "main", { checkLinks: true, isDeepPage: false });
    totalPassed += mainResult.passed;
    totalFailed += mainResult.failed;

    await updateProgress(30, "Main page done. Discovering internal pages...", url);

    // ── Phase 2: Internal pages (30–65%) ─────────────────────────────────
    const seenUrls = new Set([url]);
    const internalToTest = [...new Set(mainResult.internalLinks)]
      .filter(href => { try { const u = new URL(href); return u.origin === new URL(url).origin; } catch { return false; } })
      .filter(href => !seenUrls.has(href))
      .slice(0, 4);

    const internalSlice = internalToTest.length > 0 ? 35 / internalToTest.length : 0;

    for (let i = 0; i < internalToTest.length; i++) {
      const pageUrl = internalToTest[i];
      seenUrls.add(pageUrl);
      allCrawledUrls.push(pageUrl);

      const pct = Math.round(30 + i * internalSlice);
      await updateProgress(pct, `Testing page ${i + 2}/${internalToTest.length + 1}: ${pageUrl.slice(0, 55)}...`, pageUrl);

      const result = await testPage(sessionId, pageUrl, `page${i}`, { checkLinks: true, isDeepPage: true });
      totalPassed += result.passed;
      totalFailed += result.failed;
      mainResult.externalDomains.push(...result.externalDomains);
    }

    await updateProgress(65, "Internal pages done. Starting external deep crawl...", url);

    // ── Phase 3: External sites (65–95%) ─────────────────────────────────
    const externalDomains = [...new Set(mainResult.externalDomains)].slice(0, 2);
    const externalSlice = externalDomains.length > 0 ? 30 / externalDomains.length : 0;

    for (let i = 0; i < externalDomains.length; i++) {
      const extUrl = `https://${externalDomains[i]}`;
      if (seenUrls.has(extUrl)) continue;
      seenUrls.add(extUrl);
      allCrawledUrls.push(extUrl);

      const pct = Math.round(65 + i * externalSlice);
      await updateProgress(pct, `Deep crawl ${i + 1}/${externalDomains.length}: ${extUrl}`, extUrl);

      const result = await testPage(sessionId, extUrl, `ext${i}`, { checkLinks: true, isDeepPage: false });
      totalPassed += result.passed;
      totalFailed += result.failed;
    }

    // ── Done ──────────────────────────────────────────────────────────────
    const total = totalPassed + totalFailed;
    await updateSession(sessionId, {
      status: "completed",
      progress: 100,
      currentStep: `Complete — ${total} checks across ${allCrawledUrls.length} page(s)`,
      currentUrl: url,
      crawledUrls: JSON.stringify(allCrawledUrls),
      completedAt: new Date(),
      totalTests: total,
      passedTests: totalPassed,
      failedTests: totalFailed,
    });
  } catch (err) {
    logger.error({ err, sessionId }, "Test run crashed");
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
