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
}

interface FetchResult {
  statusCode: number;
  body: string;
  finalUrl: string;
  ms: number;
  headers: Record<string, string>;
}

async function updateSession(
  sessionId: number,
  data: {
    status?: "pending" | "running" | "completed" | "failed";
    currentStep?: string;
    progress?: number;
    totalTests?: number;
    passedTests?: number;
    failedTests?: number;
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
  });
}

// Use Node's http/https modules to bypass Replit's TLS proxy issues
function nodeRequest(
  url: string,
  method: "GET" | "HEAD",
  timeoutMs: number,
  followRedirects = true,
  redirectCount = 0
): Promise<FetchResult> {
  return new Promise((resolve, reject) => {
    if (redirectCount > 8) {
      return reject(new Error("Too many redirects"));
    }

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
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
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

      if (
        followRedirects &&
        [301, 302, 303, 307, 308].includes(status) &&
        location
      ) {
        req.destroy();
        const nextUrl = location.startsWith("http")
          ? location
          : new URL(location, url).href;
        resolve(
          nodeRequest(nextUrl, method, timeoutMs, true, redirectCount + 1)
        );
        return;
      }

      if (method === "HEAD") {
        req.destroy();
        resolve({
          statusCode: status,
          body: "",
          finalUrl: url,
          ms: Date.now() - startMs,
          headers: res.headers as Record<string, string>,
        });
        return;
      }

      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        resolve({
          statusCode: status,
          body: Buffer.concat(chunks).toString("utf-8"),
          finalUrl: url,
          ms: Date.now() - startMs,
          headers: res.headers as Record<string, string>,
        });
      });
      res.on("error", reject);
    });

    req.on("timeout", () => {
      req.destroy(new Error("Request timed out"));
    });

    req.on("error", (e) => {
      reject(e);
    });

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
    const baseOrigin = new URL(base).origin;
    const target = new URL(url).origin;
    return baseOrigin === target;
  } catch {
    return false;
  }
}

export async function runTests(sessionId: number, url: string): Promise<void> {
  let passed = 0;
  let failed = 0;
  let total = 0;

  const add = (f: FindingData) => {
    if (f.type === "passed") passed++;
    else failed++;
    total++;
  };

  try {
    await updateSession(sessionId, {
      status: "running",
      progress: 2,
      currentStep: "Connecting to website...",
    });

    // ── STEP 1: Fetch the page ──────────────────────────────────────────────
    let html = "";
    let finalUrl = url;
    let loadMs = 0;
    let statusCode = 0;

    try {
      const result = await nodeRequest(url, "GET", 20000);
      loadMs = result.ms;
      statusCode = result.statusCode;
      finalUrl = result.finalUrl;
      html = result.body;

      if (statusCode >= 400) {
        const f: FindingData = {
          findingKey: "page-http-error",
          type: "http_error",
          severity: statusCode >= 500 ? "critical" : "high",
          title: `Page returned HTTP ${statusCode}`,
          description: `The page at ${url} responded with HTTP ${statusCode}. Users will see an error page.`,
          location: url,
          expected: "HTTP 200 OK",
          actual: `HTTP ${statusCode}`,
          steps: [`Open browser`, `Navigate to ${url}`],
        };
        await saveFinding(sessionId, f);
        add(f);

        await updateSession(sessionId, {
          status: "completed",
          progress: 100,
          currentStep: "Done",
          completedAt: new Date(),
          totalTests: total,
          passedTests: passed,
          failedTests: failed,
        });
        return;
      }
    } catch (err: any) {
      const isTimeout = err.message?.includes("timed out");
      const f: FindingData = {
        findingKey: "page-load-fail",
        type: "http_error",
        severity: "critical",
        title: isTimeout
          ? "Page timed out (20s)"
          : "Page failed to load",
        description: isTimeout
          ? `The page did not respond within 20 seconds. This is a critical performance issue.`
          : `Could not connect to ${url}: ${err.message}`,
        location: url,
        expected: "Page loads successfully",
        actual: isTimeout ? "Connection timed out" : `Error: ${err.message}`,
        steps: [`Open browser`, `Navigate to ${url}`],
      };
      await saveFinding(sessionId, f);
      add(f);

      await updateSession(sessionId, {
        status: "completed",
        progress: 100,
        currentStep: "Done",
        completedAt: new Date(),
        totalTests: total,
        passedTests: passed,
        failedTests: failed,
      });
      return;
    }

    const $ = cheerio.load(html);
    const pageTitle = $("title").first().text().trim();

    // Page load timing
    if (loadMs > 5000) {
      const f: FindingData = {
        findingKey: "slow-load",
        type: "slow_response",
        severity: loadMs > 10000 ? "high" : "medium",
        title: `Slow page load: ${(loadMs / 1000).toFixed(1)}s`,
        description: `Page took ${(loadMs / 1000).toFixed(1)} seconds to load. Recommended threshold is under 3 seconds.`,
        location: finalUrl,
        expected: "Page loads in under 3 seconds",
        actual: `Page loaded in ${(loadMs / 1000).toFixed(1)} seconds`,
      };
      await saveFinding(sessionId, f);
      add(f);
    } else {
      const f: FindingData = {
        findingKey: "load-time-ok",
        type: "passed",
        severity: "info",
        title: `Page loaded in ${(loadMs / 1000).toFixed(1)}s`,
        description: `HTTP ${statusCode} • Page loaded within acceptable time.`,
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    await updateSession(sessionId, {
      progress: 10,
      currentStep: "Analyzing page structure...",
      totalTests: total,
      passedTests: passed,
      failedTests: failed,
    });

    // ── STEP 2: Page Structure ──────────────────────────────────────────────
    if (!pageTitle) {
      const f: FindingData = {
        findingKey: "missing-title",
        type: "missing_element",
        severity: "medium",
        title: "Missing page <title> tag",
        description:
          "The page has no <title> tag. This hurts SEO and accessibility — screen readers and browser tabs rely on it.",
        location: finalUrl,
        expected: "Page should have a descriptive <title> tag",
        actual: "Title tag is missing or empty",
      };
      await saveFinding(sessionId, f);
      add(f);
    } else {
      const f: FindingData = {
        findingKey: "title-ok",
        type: "passed",
        severity: "info",
        title: `Page title: "${pageTitle.slice(0, 60)}"`,
        description: "Page has a valid title tag.",
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    const h1s = $("h1");
    if (h1s.length === 0) {
      const f: FindingData = {
        findingKey: "missing-h1",
        type: "missing_element",
        severity: "low",
        title: "No H1 heading found on page",
        description:
          "The page has no <h1> element. A main heading is important for SEO and screen-reader navigation.",
        location: finalUrl,
        expected: "At least one <h1> heading",
        actual: "No H1 found",
      };
      await saveFinding(sessionId, f);
      add(f);
    } else if (h1s.length > 1) {
      const f: FindingData = {
        findingKey: "multiple-h1",
        type: "missing_element",
        severity: "low",
        title: `Multiple H1 headings found (${h1s.length})`,
        description:
          "The page has more than one <h1> element. Best practice is one H1 per page.",
        location: finalUrl,
        expected: "One <h1> heading per page",
        actual: `${h1s.length} H1 headings found`,
      };
      await saveFinding(sessionId, f);
      add(f);
    } else {
      const f: FindingData = {
        findingKey: "h1-ok",
        type: "passed",
        severity: "info",
        title: `H1: "${h1s.first().text().trim().slice(0, 60)}"`,
        description: "Page has exactly one H1 heading.",
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    const metaDesc = $('meta[name="description"]').attr("content");
    if (!metaDesc) {
      const f: FindingData = {
        findingKey: "missing-meta-desc",
        type: "missing_element",
        severity: "low",
        title: "Missing meta description",
        description:
          "No <meta name='description'> found. This reduces click-through rates from search results.",
        location: finalUrl,
        expected: "<meta name='description' content='...'> tag",
        actual: "Tag is missing",
      };
      await saveFinding(sessionId, f);
      add(f);
    } else {
      const f: FindingData = {
        findingKey: "meta-desc-ok",
        type: "passed",
        severity: "info",
        title: "Meta description present",
        description: `"${metaDesc.slice(0, 80)}"`,
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    const viewportMeta = $('meta[name="viewport"]');
    if (viewportMeta.length === 0) {
      const f: FindingData = {
        findingKey: "missing-viewport",
        type: "missing_element",
        severity: "medium",
        title: "Missing viewport meta tag (mobile unfriendly)",
        description:
          "No viewport meta tag found. Without it, mobile devices render the page zoomed out and unusable.",
        location: finalUrl,
        expected:
          "<meta name='viewport' content='width=device-width, initial-scale=1'>",
        actual: "Viewport meta tag is missing",
      };
      await saveFinding(sessionId, f);
      add(f);
    } else {
      const f: FindingData = {
        findingKey: "viewport-ok",
        type: "passed",
        severity: "info",
        title: "Viewport meta tag present (mobile-friendly)",
        description:
          "Page includes a viewport meta tag for proper mobile rendering.",
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    if (url.startsWith("http://")) {
      const f: FindingData = {
        findingKey: "no-https",
        type: "http_error",
        severity: "high",
        title: "Page is served over HTTP (not HTTPS)",
        description:
          "The page uses HTTP instead of HTTPS. This exposes users to security risks and causes 'Not Secure' warnings.",
        location: url,
        expected: "Page served over HTTPS",
        actual: "Page served over plain HTTP",
      };
      await saveFinding(sessionId, f);
      add(f);
    } else {
      const f: FindingData = {
        findingKey: "https-ok",
        type: "passed",
        severity: "info",
        title: "Page served over HTTPS (secure)",
        description: "Connection is encrypted using HTTPS.",
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    const lang = $("html").attr("lang");
    if (!lang) {
      const f: FindingData = {
        findingKey: "missing-lang",
        type: "missing_element",
        severity: "medium",
        title: "Missing lang attribute on <html>",
        description:
          "The <html> element has no lang attribute. Screen readers use it to determine pronunciation.",
        location: finalUrl,
        expected: "<html lang='en'> or appropriate language code",
        actual: "<html> without lang attribute",
      };
      await saveFinding(sessionId, f);
      add(f);
    } else {
      const f: FindingData = {
        findingKey: "lang-ok",
        type: "passed",
        severity: "info",
        title: `Language declared: lang="${lang}"`,
        description: "Page correctly declares its language.",
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    await updateSession(sessionId, {
      progress: 22,
      currentStep: "Checking images and accessibility...",
      totalTests: total,
      passedTests: passed,
      failedTests: failed,
    });

    // ── STEP 3: Images ──────────────────────────────────────────────────────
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
      const f: FindingData = {
        findingKey: "imgs-missing-alt",
        type: "missing_element",
        severity: "medium",
        title: `${imgsMissingAlt.length} image(s) missing alt attribute`,
        description: `Found ${imgsMissingAlt.length} <img> element(s) without any alt attribute. Fails WCAG 2.1 accessibility standards.`,
        element: "img (without alt)",
        location: finalUrl,
        expected: "All images should have an alt attribute",
        actual: `${imgsMissingAlt.length} images have no alt attribute`,
        steps: [
          "Inspect page images in DevTools",
          "Find <img> tags without alt attributes",
        ],
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    if (imgsEmptyAlt.length > 0) {
      const f: FindingData = {
        findingKey: "imgs-empty-alt",
        type: "missing_element",
        severity: "low",
        title: `${imgsEmptyAlt.length} image(s) have empty alt text`,
        description: `${imgsEmptyAlt.length} image(s) have alt="" which is only valid for purely decorative images.`,
        element: "img[alt='']",
        location: finalUrl,
        expected: "Meaningful images should have descriptive alt text",
        actual: `${imgsEmptyAlt.length} images have empty alt=""`,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    if (
      imgsMissingAlt.length === 0 &&
      imgsEmptyAlt.length === 0 &&
      imgs.length > 0
    ) {
      const f: FindingData = {
        findingKey: "imgs-alt-ok",
        type: "passed",
        severity: "info",
        title: `All ${imgs.length} images have alt attributes`,
        description: "Every image on the page includes an alt attribute.",
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    // Favicon
    const favicon =
      $(
        'link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]'
      ).length > 0;
    if (!favicon) {
      const f: FindingData = {
        findingKey: "missing-favicon",
        type: "missing_element",
        severity: "low",
        title: "No favicon declared in HTML",
        description:
          "No favicon link tag found. Without a favicon, browsers show a default icon in tabs and bookmarks.",
        location: finalUrl,
        expected: "<link rel='icon' href='...'> tag",
        actual: "No favicon link found in <head>",
      };
      await saveFinding(sessionId, f);
      add(f);
    } else {
      const f: FindingData = {
        findingKey: "favicon-ok",
        type: "passed",
        severity: "info",
        title: "Favicon declared",
        description: "Page has a favicon link tag.",
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    // Open Graph
    const ogTitle = $('meta[property="og:title"]').attr("content");
    if (!ogTitle) {
      const f: FindingData = {
        findingKey: "missing-og",
        type: "missing_element",
        severity: "low",
        title: "Missing Open Graph tags",
        description:
          "No Open Graph (og:title) meta tag found. Social media platforms use these to generate link previews.",
        location: finalUrl,
        expected: "<meta property='og:title' content='...'>",
        actual: "No Open Graph tags found",
      };
      await saveFinding(sessionId, f);
      add(f);
    } else {
      const f: FindingData = {
        findingKey: "og-ok",
        type: "passed",
        severity: "info",
        title: `Open Graph tags present: "${ogTitle.slice(0, 60)}"`,
        description: "Page has Open Graph meta tags for social sharing.",
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    await updateSession(sessionId, {
      progress: 30,
      currentStep: "Checking navigation and links...",
      totalTests: total,
      passedTests: passed,
      failedTests: failed,
    });

    // ── STEP 4: Navigation ──────────────────────────────────────────────────
    const nav = $("nav, [role='navigation']");
    if (nav.length === 0) {
      const f: FindingData = {
        findingKey: "missing-nav",
        type: "missing_element",
        severity: "low",
        title: "No navigation element found",
        description:
          "No <nav> or role='navigation' element found. Navigation landmarks help screen reader users.",
        location: finalUrl,
        expected: "<nav> element or role='navigation'",
        actual: "No navigation landmark found",
      };
      await saveFinding(sessionId, f);
      add(f);
    } else {
      const f: FindingData = {
        findingKey: "nav-ok",
        type: "passed",
        severity: "info",
        title: `Navigation element found (${nav.length} nav area(s))`,
        description: "Page has proper navigation landmark element(s).",
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    // ── STEP 5: Check Links ─────────────────────────────────────────────────
    const allLinks: { href: string; text: string }[] = [];
    $("a[href]").each((_, el) => {
      const href = $(el).attr("href") ?? "";
      const text = $(el).text().trim().slice(0, 80);
      const resolved = resolveUrl(finalUrl, href);
      if (
        resolved &&
        !resolved.startsWith("mailto:") &&
        !resolved.startsWith("tel:") &&
        !resolved.startsWith("javascript:")
      ) {
        allLinks.push({ href: resolved, text });
      }
    });

    const uniqueLinks = [
      ...new Map(allLinks.map((l) => [l.href, l])).values(),
    ];
    const internalLinks = uniqueLinks.filter((l) =>
      isInternalUrl(finalUrl, l.href)
    );
    const externalLinks = uniqueLinks.filter(
      (l) => !isInternalUrl(finalUrl, l.href)
    );

    const linksToCheck = [
      ...internalLinks.slice(0, 10),
      ...externalLinks.slice(0, 5),
    ];

    const linkProgressStart = 30;
    const linkProgressEnd = 70;
    const linkStep =
      linksToCheck.length > 0
        ? (linkProgressEnd - linkProgressStart) / linksToCheck.length
        : 0;

    const checkedHrefs = new Set<string>();

    for (let i = 0; i < linksToCheck.length; i++) {
      const link = linksToCheck[i];
      if (checkedHrefs.has(link.href)) continue;
      checkedHrefs.add(link.href);

      const currentProgress = Math.round(linkProgressStart + i * linkStep);
      await updateSession(sessionId, {
        progress: currentProgress,
        currentStep: `Checking link ${i + 1}/${linksToCheck.length}: ${link.href.slice(0, 50)}...`,
        totalTests: total,
        passedTests: passed,
        failedTests: failed,
      });

      try {
        const result = await nodeRequest(link.href, "HEAD", 8000);
        const status = result.statusCode;
        const linkMs = result.ms;

        if (status >= 400) {
          const f: FindingData = {
            findingKey: `link-${status}-${i}`,
            type: "broken_link",
            severity: status >= 500 ? "high" : "medium",
            title: `Broken link (HTTP ${status}): "${link.text || link.href.slice(0, 50)}"`,
            description: `The link returns HTTP ${status}. Clicking it will show an error page.`,
            element: `a[href="${link.href}"]`,
            location: finalUrl,
            expected: "Link should return HTTP 200 OK",
            actual: `HTTP ${status} ${status === 404 ? "Not Found" : status === 403 ? "Forbidden" : "Error"}`,
            steps: [
              `Find the link with text "${link.text || link.href}"`,
              `Click the link`,
              `Observe HTTP ${status} error`,
            ],
          };
          await saveFinding(sessionId, f);
          add(f);
        } else if (linkMs > 4000) {
          const f: FindingData = {
            findingKey: `link-slow-${i}`,
            type: "slow_response",
            severity: "low",
            title: `Slow link (${(linkMs / 1000).toFixed(1)}s): "${link.text || link.href.slice(0, 40)}"`,
            description: `This link took ${(linkMs / 1000).toFixed(1)}s to respond.`,
            element: `a[href="${link.href}"]`,
            location: finalUrl,
            expected: "Links should respond in under 2 seconds",
            actual: `Responded in ${(linkMs / 1000).toFixed(1)} seconds`,
          };
          await saveFinding(sessionId, f);
          add(f);
        } else {
          const f: FindingData = {
            findingKey: `link-ok-${i}`,
            type: "passed",
            severity: "info",
            title: `Link OK (${status}): "${link.text || link.href.slice(0, 50)}"`,
            description: `Link responds with HTTP ${status} in ${linkMs}ms.`,
            element: `a[href="${link.href}"]`,
            location: finalUrl,
          };
          await saveFinding(sessionId, f);
          add(f);
        }
      } catch (err: any) {
        const isTimeout = err.message?.includes("timed out");
        const f: FindingData = {
          findingKey: `link-err-${i}`,
          type: "broken_link",
          severity: "medium",
          title: `${isTimeout ? "Link timeout" : "Link unreachable"}: "${link.text || link.href.slice(0, 40)}"`,
          description: isTimeout
            ? `This link timed out after 8 seconds. The server may be down or very slow.`
            : `Could not reach: ${err.message}`,
          element: `a[href="${link.href}"]`,
          location: finalUrl,
          expected: "Link should be reachable",
          actual: isTimeout ? "Request timed out" : `Error: ${err.message}`,
          steps: [
            `Find the link: "${link.text || link.href}"`,
            `Click the link`,
            `Observe connection error`,
          ],
        };
        await saveFinding(sessionId, f);
        add(f);
      }
    }

    if (uniqueLinks.length > 0) {
      const unchecked = uniqueLinks.length - linksToCheck.length;
      const f: FindingData = {
        findingKey: "links-summary",
        type: "passed",
        severity: "info",
        title: `Links: ${uniqueLinks.length} total (${internalLinks.length} internal, ${externalLinks.length} external)${unchecked > 0 ? `, ${unchecked} not sampled` : ""}`,
        description: `Checked ${linksToCheck.length} of ${uniqueLinks.length} links found on the page.`,
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    } else {
      const f: FindingData = {
        findingKey: "no-links",
        type: "passed",
        severity: "info",
        title: "No links found on the page",
        description: "The page does not contain any anchor links.",
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    await updateSession(sessionId, {
      progress: 72,
      currentStep: "Checking forms...",
      totalTests: total,
      passedTests: passed,
      failedTests: failed,
    });

    // ── STEP 6: Forms ────────────────────────────────────────────────────────
    const forms = $("form");

    if (forms.length === 0) {
      const f: FindingData = {
        findingKey: "no-forms",
        type: "passed",
        severity: "info",
        title: "No forms found on the page",
        description: "The page does not contain any HTML form elements.",
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    } else {
      forms.each((i, formEl) => {
        const form = $(formEl);
        const action = form.attr("action") ?? "";
        const method = (form.attr("method") ?? "get").toUpperCase();
        const inputs = form.find(
          "input:not([type='hidden']), textarea, select"
        );
        const hasSubmit =
          form.find(
            "button[type='submit'], button:not([type='button']):not([type='reset']), input[type='submit']"
          ).length > 0;
        const hasLabels =
          form.find("label").length >= Math.ceil(inputs.length / 2);

        if (inputs.length === 0) {
          const f: FindingData = {
            findingKey: `form-empty-${i}`,
            type: "missing_element",
            severity: "low",
            title: `Form #${i + 1} has no visible input fields`,
            description: `A <form> element was found with no visible inputs. It may be broken.`,
            element: `form:nth-of-type(${i + 1})`,
            location: finalUrl,
            expected: "Form should have visible input fields",
            actual: "Form has 0 visible inputs",
          };
          saveFinding(sessionId, f);
          add(f);
          return;
        }

        if (!hasSubmit) {
          const f: FindingData = {
            findingKey: `form-no-submit-${i}`,
            type: "form_error",
            severity: "high",
            title: `Form #${i + 1} has no submit button`,
            description: `A form with ${inputs.length} input field(s) was found but has no submit button. Users cannot submit this form.`,
            element: `form:nth-of-type(${i + 1})`,
            location: finalUrl,
            expected:
              "Form should have a <button type='submit'> or <input type='submit'>",
            actual: "No submit button found in the form",
            steps: [
              `Find form #${i + 1} on the page`,
              `Try to submit — no submit button exists`,
            ],
          };
          saveFinding(sessionId, f);
          add(f);
        }

        if (!hasLabels && inputs.length > 1) {
          const f: FindingData = {
            findingKey: `form-labels-${i}`,
            type: "missing_element",
            severity: "medium",
            title: `Form #${i + 1} — inputs may be missing <label> elements`,
            description: `Form #${i + 1} has ${inputs.length} inputs but fewer than half have associated <label> elements. Fails accessibility standards.`,
            element: `form:nth-of-type(${i + 1})`,
            location: finalUrl,
            expected: "Each input should have an associated <label>",
            actual: "Fewer than half of inputs have labels",
          };
          saveFinding(sessionId, f);
          add(f);
        }

        if (hasSubmit && inputs.length > 0) {
          const f: FindingData = {
            findingKey: `form-ok-${i}`,
            type: "passed",
            severity: "info",
            title: `Form #${i + 1} structure OK (${method} ${action || "self"}, ${inputs.length} input(s))`,
            description: `Form has ${inputs.length} input(s), a submit button, and uses ${method} method.`,
            element: `form:nth-of-type(${i + 1})`,
            location: finalUrl,
          };
          saveFinding(sessionId, f);
          add(f);
        }
      });
    }

    await updateSession(sessionId, {
      progress: 82,
      currentStep: "Checking buttons...",
      totalTests: total,
      passedTests: passed,
      failedTests: failed,
    });

    // ── STEP 7: Buttons ──────────────────────────────────────────────────────
    const buttons = $(
      "button, input[type='button'], input[type='submit'], [role='button']"
    );
    const buttonsWithNoText: number[] = [];
    let enabledButtonCount = 0;
    let disabledButtonCount = 0;

    buttons.each((i, el) => {
      const btn = $(el);
      const text =
        btn.text().trim() ||
        btn.attr("value") ||
        btn.attr("aria-label") ||
        btn.attr("title") ||
        "";
      const isDisabled =
        btn.attr("disabled") !== undefined ||
        btn.attr("aria-disabled") === "true";

      if (isDisabled) {
        disabledButtonCount++;
        return;
      }

      enabledButtonCount++;
      if (!text) buttonsWithNoText.push(i);
    });

    if (buttonsWithNoText.length > 0) {
      const f: FindingData = {
        findingKey: "buttons-no-text",
        type: "broken_button",
        severity: "medium",
        title: `${buttonsWithNoText.length} button(s) have no accessible label`,
        description: `Found ${buttonsWithNoText.length} button(s) with no text, aria-label, or title. Screen reader and keyboard users cannot identify them.`,
        element: "button (without text/label)",
        location: finalUrl,
        expected: "All buttons should have visible text or aria-label",
        actual: `${buttonsWithNoText.length} buttons have no label`,
        steps: [
          "Inspect unlabeled buttons in DevTools",
          "Try using a screen reader",
        ],
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    if (buttons.length > 0) {
      const f: FindingData = {
        findingKey: "buttons-summary",
        type: "passed",
        severity: "info",
        title: `${enabledButtonCount} active button(s)${disabledButtonCount > 0 ? `, ${disabledButtonCount} disabled` : ""}`,
        description: `Page has ${buttons.length} total button(s): ${enabledButtonCount} enabled, ${disabledButtonCount} disabled.`,
        location: finalUrl,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    await updateSession(sessionId, {
      progress: 88,
      currentStep: "Running security checks...",
      totalTests: total,
      passedTests: passed,
      failedTests: failed,
    });

    // ── STEP 8: Security ─────────────────────────────────────────────────────
    if (finalUrl.startsWith("https://")) {
      const mixedResources: string[] = [];
      $("img[src], script[src], link[href], iframe[src]").each((_, el) => {
        const src = $(el).attr("src") || $(el).attr("href") || "";
        if (src.startsWith("http://")) mixedResources.push(src);
      });

      if (mixedResources.length > 0) {
        const f: FindingData = {
          findingKey: "mixed-content",
          type: "http_error",
          severity: "high",
          title: `Mixed content: ${mixedResources.length} insecure resource(s) on HTTPS page`,
          description: `Found ${mixedResources.length} resource(s) loaded over HTTP on a HTTPS page. Browsers block these, causing broken images/scripts.`,
          location: finalUrl,
          expected: "All resources on an HTTPS page should also use HTTPS",
          actual: `${mixedResources.length} resources use HTTP`,
        };
        await saveFinding(sessionId, f);
        add(f);
      } else {
        const f: FindingData = {
          findingKey: "no-mixed-content",
          type: "passed",
          severity: "info",
          title: "No mixed content issues",
          description: "All resources are loaded over HTTPS.",
          location: finalUrl,
        };
        await saveFinding(sessionId, f);
        add(f);
      }
    }

    const externalScripts: string[] = [];
    $("script[src]").each((_, el) => {
      const src = $(el).attr("src") ?? "";
      const resolved = resolveUrl(finalUrl, src);
      if (resolved && !isInternalUrl(finalUrl, resolved)) {
        externalScripts.push(resolved);
      }
    });

    if (externalScripts.length > 5) {
      const f: FindingData = {
        findingKey: "many-external-scripts",
        type: "slow_response",
        severity: "low",
        title: `${externalScripts.length} external scripts loaded`,
        description: `The page loads ${externalScripts.length} JavaScript files from external domains. Each adds a network request — a performance and security risk.`,
        location: finalUrl,
        expected: "Minimize external script dependencies",
        actual: `${externalScripts.length} external scripts`,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    const inlineStyles = $("[style]").length;
    if (inlineStyles > 20) {
      const f: FindingData = {
        findingKey: "many-inline-styles",
        type: "missing_element",
        severity: "low",
        title: `${inlineStyles} elements use inline styles`,
        description: `Inline styles are hard to maintain and hurt performance. Use CSS classes instead.`,
        location: finalUrl,
        expected: "Use CSS classes instead of inline styles",
        actual: `${inlineStyles} inline style attributes`,
      };
      await saveFinding(sessionId, f);
      add(f);
    }

    await updateSession(sessionId, {
      progress: 95,
      currentStep: "Finalizing report...",
      totalTests: total,
      passedTests: passed,
      failedTests: failed,
    });

    // ── DONE ────────────────────────────────────────────────────────────────
    await updateSession(sessionId, {
      status: "completed",
      progress: 100,
      currentStep: `Testing complete — ${total} checks performed`,
      completedAt: new Date(),
      totalTests: total,
      passedTests: passed,
      failedTests: failed,
    });
  } catch (err) {
    logger.error({ err, sessionId }, "Test run crashed");
    await updateSession(sessionId, {
      status: "failed",
      progress: 100,
      currentStep: `Test failed: ${(err as Error).message}`,
      completedAt: new Date(),
      totalTests: total,
      passedTests: passed,
      failedTests: failed,
    });
  }
}
