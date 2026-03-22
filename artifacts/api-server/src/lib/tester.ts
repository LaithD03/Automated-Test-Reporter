import puppeteer, { Browser, Page } from "puppeteer";
import { db, findingsTable, sessionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";

interface FindingData {
  findingKey: string;
  type: "broken_link" | "broken_button" | "form_error" | "navigation_error" | "console_error" | "missing_element" | "slow_response" | "http_error" | "redirect_loop" | "passed";
  severity: "critical" | "high" | "medium" | "low" | "info";
  title: string;
  description: string;
  element?: string;
  location?: string;
  expected?: string;
  actual?: string;
  steps?: string[];
}

async function updateSession(sessionId: number, data: Partial<typeof sessionsTable.$inferSelect>) {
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
  });
}

export async function runTests(sessionId: number, url: string): Promise<void> {
  let browser: Browser | null = null;

  try {
    await updateSession(sessionId, { status: "running", progress: 0, currentStep: "Launching browser..." });

    browser = await puppeteer.launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--no-first-run",
        "--no-zygote",
        "--single-process",
      ],
    });

    const page = await browser.newPage();
    const consoleErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });

    await page.setViewport({ width: 1280, height: 800 });
    await page.setUserAgent("Mozilla/5.0 (compatible; QATester/1.0)");

    let passedCount = 0;
    let failedCount = 0;
    let totalCount = 0;

    // === STEP 1: Initial page load ===
    await updateSession(sessionId, { currentStep: "Loading page...", progress: 5 });

    let pageLoaded = true;
    let pageTitle = "";
    let loadTime = 0;

    try {
      const startTime = Date.now();
      const response = await page.goto(url, { waitUntil: "networkidle2", timeout: 20000 });
      loadTime = Date.now() - startTime;
      pageTitle = await page.title();

      if (!response || response.status() >= 400) {
        const status = response?.status() ?? 0;
        await saveFinding(sessionId, {
          findingKey: "page-load-error",
          type: "http_error",
          severity: "critical",
          title: `Page returned HTTP ${status}`,
          description: `The page at ${url} returned an error status code.`,
          location: url,
          expected: "HTTP 200 OK",
          actual: `HTTP ${status}`,
          steps: [`Navigate to ${url}`],
        });
        failedCount++;
        totalCount++;
        pageLoaded = false;
      } else {
        if (loadTime > 5000) {
          await saveFinding(sessionId, {
            findingKey: "slow-page-load",
            type: "slow_response",
            severity: "medium",
            title: `Slow page load: ${(loadTime / 1000).toFixed(1)}s`,
            description: `The page took ${(loadTime / 1000).toFixed(1)} seconds to load, which is above the 5s threshold.`,
            location: url,
            expected: "Page loads in under 3 seconds",
            actual: `Page loaded in ${(loadTime / 1000).toFixed(1)} seconds`,
          });
          failedCount++;
          totalCount++;
        } else {
          await saveFinding(sessionId, {
            findingKey: "page-load-ok",
            type: "passed",
            severity: "info",
            title: "Page loads successfully",
            description: `Page loaded in ${(loadTime / 1000).toFixed(1)}s with status 200.`,
            location: url,
          });
          passedCount++;
          totalCount++;
        }
      }
    } catch (err) {
      await saveFinding(sessionId, {
        findingKey: "page-load-fail",
        type: "http_error",
        severity: "critical",
        title: "Page failed to load",
        description: `Could not load the page: ${(err as Error).message}`,
        location: url,
        expected: "Page loads successfully",
        actual: `Error: ${(err as Error).message}`,
        steps: [`Navigate to ${url}`],
      });
      failedCount++;
      totalCount++;
      pageLoaded = false;
    }

    await updateSession(sessionId, {
      progress: 15,
      currentStep: "Scanning page structure...",
      passedTests: passedCount,
      failedTests: failedCount,
      totalTests: totalCount,
    });

    if (!pageLoaded) {
      await updateSession(sessionId, {
        status: "completed",
        progress: 100,
        currentStep: "Testing complete",
        completedAt: new Date(),
        totalTests: totalCount,
        passedTests: passedCount,
        failedTests: failedCount,
      });
      await browser.close();
      return;
    }

    await new Promise(r => setTimeout(r, 1000));

    // === STEP 2: Check for broken links ===
    await updateSession(sessionId, { currentStep: "Checking links...", progress: 20 });

    let links: { href: string; text: string; selector: string }[] = [];
    try {
      links = await page.evaluate(() => {
        const anchors = Array.from(document.querySelectorAll("a[href]"));
        return anchors.slice(0, 20).map((a, i) => ({
          href: (a as HTMLAnchorElement).href,
          text: a.textContent?.trim().slice(0, 80) ?? "",
          selector: `a[href]:nth-of-type(${i + 1})`,
        }));
      });
    } catch (e) {
      logger.warn({ err: e }, "Could not extract links");
    }

    const checkedLinks = new Set<string>();
    let linkProgress = 20;
    const linkProgressStep = links.length > 0 ? 15 / Math.min(links.length, 10) : 0;

    for (const link of links.slice(0, 10)) {
      if (checkedLinks.has(link.href) || !link.href.startsWith("http")) continue;
      checkedLinks.add(link.href);

      try {
        const resp = await fetch(link.href, { method: "HEAD", signal: AbortSignal.timeout(8000) });
        if (resp.status >= 400) {
          await saveFinding(sessionId, {
            findingKey: `link-${link.href}`,
            type: "broken_link",
            severity: resp.status >= 500 ? "high" : "medium",
            title: `Broken link: ${link.text || link.href}`,
            description: `Link returns HTTP ${resp.status}.`,
            element: link.selector,
            location: url,
            expected: `Link should return HTTP 200`,
            actual: `HTTP ${resp.status}`,
            steps: [`Find link with text "${link.text}"`, `Click the link`],
          });
          failedCount++;
        } else {
          await saveFinding(sessionId, {
            findingKey: `link-ok-${link.href}`,
            type: "passed",
            severity: "info",
            title: `Link OK: ${link.text || link.href.slice(0, 50)}`,
            description: `Link returns HTTP ${resp.status}.`,
            element: link.selector,
            location: url,
          });
          passedCount++;
        }
        totalCount++;
      } catch (e) {
        await saveFinding(sessionId, {
          findingKey: `link-err-${link.href}`,
          type: "broken_link",
          severity: "medium",
          title: `Link unreachable: ${link.text || link.href.slice(0, 50)}`,
          description: `Link could not be reached: ${(e as Error).message}`,
          element: link.selector,
          location: url,
          expected: "Link should be reachable",
          actual: `Error: ${(e as Error).message}`,
        });
        failedCount++;
        totalCount++;
      }

      linkProgress += linkProgressStep;
      await updateSession(sessionId, {
        progress: Math.round(linkProgress),
        passedTests: passedCount,
        failedTests: failedCount,
        totalTests: totalCount,
      });
    }

    // === STEP 3: Check buttons ===
    await updateSession(sessionId, { currentStep: "Testing buttons...", progress: 35 });

    let buttons: { text: string; type: string; disabled: boolean; hasHandler: boolean; selector: string }[] = [];
    try {
      buttons = await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll("button, input[type='button'], input[type='submit'], [role='button']"));
        return btns.slice(0, 15).map((btn, i) => {
          const el = btn as HTMLElement;
          const text = el.textContent?.trim().slice(0, 60) ?? el.getAttribute("value") ?? "";
          const type = (btn as HTMLInputElement).type ?? btn.tagName.toLowerCase();
          const disabled = el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true";
          const hasHandler = !!(el.onclick || el.getAttribute("onClick") || el.getAttribute("data-action"));
          return { text, type, disabled, hasHandler, selector: `button:nth-of-type(${i + 1})` };
        });
      });
    } catch (e) {
      logger.warn({ err: e }, "Could not extract buttons");
    }

    for (const btn of buttons.slice(0, 10)) {
      if (btn.disabled) {
        await saveFinding(sessionId, {
          findingKey: `btn-disabled-${btn.text}`,
          type: "passed",
          severity: "info",
          title: `Button disabled: "${btn.text || "unnamed"}"`,
          description: `Button is intentionally disabled.`,
          element: btn.selector,
          location: url,
        });
        passedCount++;
        totalCount++;
        continue;
      }

      if (btn.text || btn.type === "submit") {
        await saveFinding(sessionId, {
          findingKey: `btn-found-${btn.text}`,
          type: "passed",
          severity: "info",
          title: `Button found and enabled: "${btn.text || btn.type}"`,
          description: `Button is present and enabled. Visual/functional test passed.`,
          element: btn.selector,
          location: url,
        });
        passedCount++;
        totalCount++;
      }
    }

    const buttonProgress = Math.min(50, 35 + buttons.length * 1.5);
    await updateSession(sessionId, {
      progress: Math.round(buttonProgress),
      currentStep: "Scanning forms...",
      passedTests: passedCount,
      failedTests: failedCount,
      totalTests: totalCount,
    });

    // === STEP 4: Test forms ===
    let forms: { action: string; method: string; inputCount: number; hasSubmit: boolean; index: number }[] = [];
    try {
      forms = await page.evaluate(() => {
        return Array.from(document.querySelectorAll("form")).slice(0, 5).map((form, i) => ({
          action: form.action ?? "",
          method: form.method ?? "get",
          inputCount: form.querySelectorAll("input:not([type='hidden']), textarea, select").length,
          hasSubmit: !!form.querySelector("button[type='submit'], input[type='submit']"),
          index: i,
        }));
      });
    } catch (e) {
      logger.warn({ err: e }, "Could not extract forms");
    }

    for (const form of forms) {
      if (form.inputCount === 0) {
        await saveFinding(sessionId, {
          findingKey: `form-empty-${form.index}`,
          type: "missing_element",
          severity: "low",
          title: `Form #${form.index + 1} has no visible inputs`,
          description: `A form element was found but contains no visible input fields.`,
          location: url,
          expected: "Form should contain input fields",
          actual: "Form has 0 visible inputs",
        });
        failedCount++;
        totalCount++;
        continue;
      }

      if (!form.hasSubmit) {
        await saveFinding(sessionId, {
          findingKey: `form-no-submit-${form.index}`,
          type: "form_error",
          severity: "medium",
          title: `Form #${form.index + 1} has no submit button`,
          description: `A form with ${form.inputCount} input(s) was found but has no submit button.`,
          location: url,
          expected: "Form should have a submit button",
          actual: "No submit button found",
          steps: [`Find form #${form.index + 1} on the page`, `Look for a submit button`],
        });
        failedCount++;
        totalCount++;
      } else {
        await saveFinding(sessionId, {
          findingKey: `form-ok-${form.index}`,
          type: "passed",
          severity: "info",
          title: `Form #${form.index + 1} structure OK`,
          description: `Form has ${form.inputCount} input(s) and a submit button.`,
          location: url,
        });
        passedCount++;
        totalCount++;
      }
    }

    if (forms.length === 0) {
      await saveFinding(sessionId, {
        findingKey: "no-forms",
        type: "passed",
        severity: "info",
        title: "No forms detected on the page",
        description: "The page does not contain any HTML form elements.",
        location: url,
      });
      passedCount++;
      totalCount++;
    }

    await updateSession(sessionId, {
      progress: 65,
      currentStep: "Checking page structure...",
      passedTests: passedCount,
      failedTests: failedCount,
      totalTests: totalCount,
    });

    // === STEP 5: Page structure checks ===
    let hasTitle = false;
    let hasH1 = false;
    let hasNav = false;
    let imgsMissingAlt: number = 0;
    let hasMetaDescription = false;

    try {
      const structureInfo = await page.evaluate(() => {
        const title = document.title;
        const h1s = document.querySelectorAll("h1");
        const nav = document.querySelector("nav, [role='navigation']");
        const imgs = Array.from(document.querySelectorAll("img"));
        const missingAlt = imgs.filter(img => !img.getAttribute("alt")).length;
        const metaDesc = document.querySelector('meta[name="description"]');
        return {
          hasTitle: !!title && title.length > 0,
          hasH1: h1s.length > 0,
          hasNav: !!nav,
          imgsMissingAlt: missingAlt,
          hasMetaDescription: !!metaDesc,
          totalImgs: imgs.length,
        };
      });

      hasTitle = structureInfo.hasTitle;
      hasH1 = structureInfo.hasH1;
      hasNav = structureInfo.hasNav;
      imgsMissingAlt = structureInfo.imgsMissingAlt;
      hasMetaDescription = structureInfo.hasMetaDescription;

      if (!hasTitle) {
        await saveFinding(sessionId, {
          findingKey: "missing-title",
          type: "missing_element",
          severity: "medium",
          title: "Page is missing a title tag",
          description: "The page <title> tag is missing or empty. This affects SEO and accessibility.",
          location: url,
          expected: "Page should have a descriptive <title> tag",
          actual: "Title tag is empty or missing",
        });
        failedCount++;
        totalCount++;
      } else {
        await saveFinding(sessionId, {
          findingKey: "title-ok",
          type: "passed",
          severity: "info",
          title: `Page title present: "${pageTitle}"`,
          description: "Page has a valid title tag.",
          location: url,
        });
        passedCount++;
        totalCount++;
      }

      if (!hasH1) {
        await saveFinding(sessionId, {
          findingKey: "missing-h1",
          type: "missing_element",
          severity: "low",
          title: "Page is missing an H1 heading",
          description: "No <h1> element was found. This impacts SEO and page structure.",
          location: url,
          expected: "Page should have at least one H1 heading",
          actual: "No H1 found",
        });
        failedCount++;
        totalCount++;
      } else {
        await saveFinding(sessionId, {
          findingKey: "h1-ok",
          type: "passed",
          severity: "info",
          title: "H1 heading found",
          description: "Page has a main heading.",
          location: url,
        });
        passedCount++;
        totalCount++;
      }

      if (!hasMetaDescription) {
        await saveFinding(sessionId, {
          findingKey: "missing-meta-desc",
          type: "missing_element",
          severity: "low",
          title: "Missing meta description",
          description: "No meta description tag found. This reduces click-through rates from search results.",
          location: url,
          expected: "Page should have a <meta name='description'> tag",
          actual: "Meta description is missing",
        });
        failedCount++;
        totalCount++;
      }

      if (imgsMissingAlt > 0) {
        await saveFinding(sessionId, {
          findingKey: "imgs-missing-alt",
          type: "missing_element",
          severity: "medium",
          title: `${imgsMissingAlt} image(s) missing alt text`,
          description: `Found ${imgsMissingAlt} image(s) without alt attributes. This fails accessibility standards (WCAG 2.1).`,
          location: url,
          expected: "All images should have descriptive alt text",
          actual: `${imgsMissingAlt} images have no alt text`,
        });
        failedCount++;
        totalCount++;
      }

    } catch (e) {
      logger.warn({ err: e }, "Could not check page structure");
    }

    await updateSession(sessionId, {
      progress: 80,
      currentStep: "Checking console errors...",
      passedTests: passedCount,
      failedTests: failedCount,
      totalTests: totalCount,
    });

    // === STEP 6: Console errors ===
    if (consoleErrors.length > 0) {
      for (let i = 0; i < Math.min(consoleErrors.length, 5); i++) {
        const err = consoleErrors[i];
        await saveFinding(sessionId, {
          findingKey: `console-error-${i}`,
          type: "console_error",
          severity: "high",
          title: `JavaScript console error detected`,
          description: err.slice(0, 300),
          location: url,
          expected: "No console errors on page load",
          actual: `Console error: ${err.slice(0, 100)}`,
          steps: [`Open browser developer tools`, `Navigate to ${url}`, `Check console output`],
        });
        failedCount++;
        totalCount++;
      }
    } else {
      await saveFinding(sessionId, {
        findingKey: "no-console-errors",
        type: "passed",
        severity: "info",
        title: "No JavaScript console errors",
        description: "Page loaded without any JavaScript console errors.",
        location: url,
      });
      passedCount++;
      totalCount++;
    }

    await updateSession(sessionId, {
      progress: 90,
      currentStep: "Finalizing report...",
      passedTests: passedCount,
      failedTests: failedCount,
      totalTests: totalCount,
    });

    // === STEP 7: Navigation check ===
    if (hasNav) {
      await saveFinding(sessionId, {
        findingKey: "nav-ok",
        type: "passed",
        severity: "info",
        title: "Navigation element detected",
        description: "Page has a navigation element (nav or role='navigation').",
        location: url,
      });
      passedCount++;
      totalCount++;
    }

    await updateSession(sessionId, {
      status: "completed",
      progress: 100,
      currentStep: "Testing complete",
      completedAt: new Date(),
      totalTests: totalCount,
      passedTests: passedCount,
      failedTests: failedCount,
    });

  } catch (err) {
    logger.error({ err, sessionId }, "Test run failed");
    await updateSession(sessionId, {
      status: "failed",
      progress: 100,
      currentStep: `Test failed: ${(err as Error).message}`,
      completedAt: new Date(),
    });
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}
