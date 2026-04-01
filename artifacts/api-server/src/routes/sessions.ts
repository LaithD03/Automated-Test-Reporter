import { Router, type IRouter } from "express";
import { db, sessionsTable, findingsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { z } from "zod";
import { runTests } from "../lib/tester";

const router: IRouter = Router();

const createSessionBody = z.object({
  url: z.string().url(),
  name: z.string().optional(),
});

router.post("/sessions", async (req, res) => {
  const result = createSessionBody.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ error: "Invalid request: url is required and must be a valid URL" });
    return;
  }

  const { url, name } = result.data;

  const [session] = await db.insert(sessionsTable).values({
    url,
    name: name ?? null,
    status: "pending",
    progress: 0,
  }).returning();

  res.status(201).json(formatSession(session));
});

router.get("/sessions", async (req, res) => {
  const sessions = await db.select().from(sessionsTable).orderBy(desc(sessionsTable.createdAt));
  res.json(sessions.map(formatSession));
});

router.get("/sessions/:id", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid session ID" });
    return;
  }

  const [session] = await db.select().from(sessionsTable).where(eq(sessionsTable.id, id));
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  res.json(formatSession(session));
});

router.delete("/sessions/:id", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid session ID" });
    return;
  }

  await db.delete(sessionsTable).where(eq(sessionsTable.id, id));
  res.status(204).send();
});

router.post("/sessions/:id/run", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid session ID" });
    return;
  }

  const [session] = await db.select().from(sessionsTable).where(eq(sessionsTable.id, id));
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  if (session.status === "running") {
    res.json(formatSession(session));
    return;
  }

  await db.update(sessionsTable).set({ status: "pending", progress: 0, currentStep: "Queued..." }).where(eq(sessionsTable.id, id));

  runTests(id, session.url).catch((err) => {
    req.log.error({ err, sessionId: id }, "Test run crashed");
  });

  const [updated] = await db.select().from(sessionsTable).where(eq(sessionsTable.id, id));
  res.json(formatSession(updated));
});

router.get("/sessions/:id/status", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid session ID" });
    return;
  }

  const [session] = await db.select().from(sessionsTable).where(eq(sessionsTable.id, id));
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  const findings = await db.select().from(findingsTable).where(eq(findingsTable.sessionId, id));

  const crawledUrls = session.crawledUrls ? JSON.parse(session.crawledUrls) : null;

  res.json({
    id: session.id,
    status: session.status,
    currentStep: session.currentStep ?? null,
    currentUrl: session.currentUrl ?? null,
    progress: session.progress,
    totalTests: session.totalTests ?? null,
    passedTests: session.passedTests ?? null,
    failedTests: session.failedTests ?? null,
    crawledUrls,
    findings: findings.map(formatFinding),
  });
});

router.get("/sessions/:id/report", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid session ID" });
    return;
  }

  const [session] = await db.select().from(sessionsTable).where(eq(sessionsTable.id, id));
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  const findings = await db.select().from(findingsTable).where(eq(findingsTable.sessionId, id));
  const formatted = findings.map(formatFinding);

  const failed = formatted.filter(f => f.type !== "passed");
  const passed = formatted.filter(f => f.type === "passed");

  const bySeverity = (sev: string) => failed.filter(f => f.severity === sev).length;

  // Build crawled sites breakdown
  const crawledUrlsList: string[] = session.crawledUrls ? JSON.parse(session.crawledUrls) : [session.url];
  const crawledSites = crawledUrlsList.map((siteUrl: string) => {
    const siteFindings = formatted.filter(f => f.sourceUrl === siteUrl || (!f.sourceUrl && siteUrl === session.url));
    const sitePassed = siteFindings.filter(f => f.type === "passed").length;
    const siteFailed = siteFindings.filter(f => f.type !== "passed").length;
    return {
      url: siteUrl,
      totalTests: siteFindings.length,
      passed: sitePassed,
      failed: siteFailed,
      isMain: siteUrl === session.url,
    };
  });

  res.json({
    sessionId: session.id,
    url: session.url,
    status: session.status,
    createdAt: session.createdAt.toISOString(),
    generatedAt: (session.completedAt ?? new Date()).toISOString(),
    summary: {
      totalTests: session.totalTests ?? findings.length,
      passed: session.passedTests ?? passed.length,
      failed: session.failedTests ?? failed.length,
      warnings: 0,
      critical: bySeverity("critical"),
      high: bySeverity("high"),
      medium: bySeverity("medium"),
      low: bySeverity("low"),
    },
    crawledSites,
    findings: formatted,
  });
});

function formatSession(session: typeof sessionsTable.$inferSelect) {
  return {
    id: session.id,
    url: session.url,
    name: session.name ?? null,
    status: session.status,
    createdAt: session.createdAt.toISOString(),
    completedAt: session.completedAt?.toISOString() ?? null,
    totalTests: session.totalTests ?? null,
    passedTests: session.passedTests ?? null,
    failedTests: session.failedTests ?? null,
  };
}

function formatFinding(finding: typeof findingsTable.$inferSelect) {
  return {
    id: finding.findingKey,
    type: finding.type,
    severity: finding.severity,
    title: finding.title,
    description: finding.description,
    element: finding.element ?? null,
    location: finding.location ?? null,
    expected: finding.expected ?? null,
    actual: finding.actual ?? null,
    steps: finding.steps ? JSON.parse(finding.steps) : null,
    sourceUrl: finding.sourceUrl ?? null,
  };
}

export default router;
