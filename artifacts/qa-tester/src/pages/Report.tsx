import { useState, useMemo, useCallback } from "react";
import { useParams, useLocation } from "wouter";
import {
  Download, Bug, CheckCircle, ChevronDown,
  ExternalLink, Globe, Shield, Zap, Link2, FileText,
  Layout, Filter, Info, ArrowLeft, Copy, Check, Layers, Lock,
} from "lucide-react";
import { useGetReport } from "@workspace/api-client-react";
import type { BugFinding, BugFindingSeverity } from "@workspace/api-client-react";
import { SeverityBadge } from "@/components/SeverityBadge";
import { PaywallModal } from "@/components/PaywallModal";

const FREE_FINDING_LIMIT = 3;

// ─── Category config ─────────────────────────────────────────────────────────
const CATEGORIES = ["All", "Structure", "Accessibility", "Security", "Performance", "Links", "Forms"] as const;
type Category = (typeof CATEGORIES)[number];

const CATEGORY_ICONS: Record<Category, React.ElementType> = {
  All: Filter, Structure: Layout, Accessibility: Info,
  Security: Shield, Performance: Zap, Links: Link2, Forms: FileText,
};

const CATEGORY_COLORS: Record<Category, string> = {
  All: "#8b5cf6", Structure: "#3b82f6", Accessibility: "#06b6d4",
  Security: "#ef4444", Performance: "#f97316", Links: "#eab308", Forms: "#22c55e",
};

function getCategory(finding: BugFinding): Category {
  const key = finding.id.toLowerCase();
  const type = finding.type;
  if (type === "broken_link" || key.includes("-link-") || (key.includes("link") && !key.includes("noindex"))) return "Links";
  if (type === "form_error" || key.includes("form") || key.includes("password") || key.includes("label")) return "Forms";
  if (type === "broken_button" || key.includes("button") || key.includes("alt") || key.includes("img") || key.includes("nav") || key.includes("aria") || key.includes("skip") || key.includes("generic")) return "Accessibility";
  if (key.includes("https") || key.includes("mixed") || key.includes("noindex") || key.includes("no-https") || key.includes("page-error")) return "Security";
  if (key.includes("load") || key.includes("slow") || key.includes("ext-script")) return "Performance";
  if (key.includes("title") || key.includes("h1") || key.includes("heading") || key.includes("meta") || key.includes("viewport") || key.includes("lang") || key.includes("favicon") || key.includes("og") || key.includes("dup") || key.includes("id")) return "Structure";
  return "Structure";
}

const SEV_ORDER = ["critical", "high", "medium", "low", "info"] as const;
const SEV_COLORS: Record<string, string> = {
  critical: "#ef4444", high: "#f97316", medium: "#eab308", low: "#3b82f6", info: "#6b7280",
};

// ─── Sub-components ───────────────────────────────────────────────────────────
function CategoryScoreCard({
  category, findings, active, onClick,
}: {
  category: Category; findings: BugFinding[]; active: boolean; onClick: () => void;
}) {
  const Icon = CATEGORY_ICONS[category];
  const color = CATEGORY_COLORS[category];
  const issues = findings.filter(f => f.type !== "passed");
  const passed = findings.filter(f => f.type === "passed").length;
  const total = findings.length;
  const score = total > 0 ? Math.round((passed / total) * 100) : 100;

  const hasCritical = issues.some(f => f.severity === "critical");
  const hasHigh = issues.some(f => f.severity === "high");
  const scoreColor = score >= 80 ? "#22c55e" : score >= 60 ? "#eab308" : "#ef4444";

  return (
    <button
      onClick={onClick}
      className={`w-full text-left p-3.5 rounded-xl border transition-all ${
        active ? "border-primary/60 bg-primary/5 shadow-lg shadow-primary/10" : "border-border/50 bg-card hover:border-border"
      }`}
    >
      <div className="flex items-center justify-between mb-2.5">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ background: `${color}18` }}>
            <Icon className="w-3 h-3" style={{ color }} />
          </div>
          <span className="text-xs font-semibold">{category}</span>
        </div>
        <span className="text-base font-bold tabular-nums" style={{ color: scoreColor }}>{score}%</span>
      </div>

      <div className="h-1 bg-background rounded-full overflow-hidden mb-2.5">
        <div className="h-full rounded-full" style={{ width: `${score}%`, background: scoreColor }} />
      </div>

      <div className="flex justify-between text-[10px] text-muted-foreground">
        <span>{total} checks</span>
        <span>
          {issues.length > 0 ? (
            <span style={{ color: hasCritical ? "#ef4444" : hasHigh ? "#f97316" : "#eab308" }}>
              {issues.length} issue{issues.length !== 1 ? "s" : ""}
            </span>
          ) : (
            <span className="text-green-400">All passed</span>
          )}
        </span>
      </div>
    </button>
  );
}

function SiteCard({
  site, active, onClick,
}: {
  site: { url: string; totalTests: number; passed: number; failed: number; isMain?: boolean };
  active: boolean;
  onClick: () => void;
}) {
  const score = site.totalTests > 0 ? Math.round((site.passed / site.totalTests) * 100) : 100;
  const scoreColor = score >= 80 ? "#22c55e" : score >= 60 ? "#eab308" : "#ef4444";

  return (
    <button
      onClick={onClick}
      className={`w-full text-left p-4 rounded-xl border transition-all ${
        active ? "border-primary/60 bg-primary/5 shadow-lg shadow-primary/10" : "border-border/50 bg-card hover:border-border"
      }`}
    >
      <div className="flex items-center gap-2 mb-3">
        <Globe className="w-4 h-4 text-muted-foreground shrink-0" />
        <p className="text-sm font-mono truncate font-medium">{site.url}</p>
        {site.isMain && (
          <span className="ml-auto shrink-0 text-[9px] px-1.5 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/25 font-bold uppercase tracking-wider">
            Main
          </span>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div>
          <p className="text-lg font-bold tabular-nums">{site.totalTests}</p>
          <p className="text-[9px] text-muted-foreground uppercase">Total</p>
        </div>
        <div>
          <p className="text-lg font-bold tabular-nums text-green-400">{site.passed}</p>
          <p className="text-[9px] text-muted-foreground uppercase">Passed</p>
        </div>
        <div>
          <p className="text-lg font-bold tabular-nums" style={{ color: site.failed > 0 ? "#f97316" : "#22c55e" }}>{site.failed}</p>
          <p className="text-[9px] text-muted-foreground uppercase">Issues</p>
        </div>
      </div>
      <div className="mt-3 h-1 bg-background rounded-full overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${score}%`, background: scoreColor }} />
      </div>
    </button>
  );
}

function useCopy(text: string) {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { }
  }, [text]);
  return { copied, copy };
}

function FindingCard({
  finding, expanded, onToggle,
}: {
  finding: BugFinding; expanded: boolean; onToggle: () => void;
}) {
  const cat = getCategory(finding);
  const CatIcon = CATEGORY_ICONS[cat];
  const catColor = CATEGORY_COLORS[cat];

  const findingText = [
    `[${finding.severity.toUpperCase()}] ${finding.title}`,
    `Category: ${cat}`,
    finding.description,
    finding.location ? `Location: ${finding.location}` : "",
    finding.expected ? `Expected: ${finding.expected}` : "",
    finding.actual ? `Actual: ${finding.actual}` : "",
    finding.element ? `Element: ${finding.element}` : "",
    finding.steps?.length ? `Steps:\n${finding.steps.map((s, i) => `  ${i + 1}. ${s}`).join("\n")}` : "",
  ].filter(Boolean).join("\n");

  const { copied, copy } = useCopy(findingText);

  return (
    <div
      className={`rounded-xl border overflow-hidden transition-all ${
        expanded ? "border-primary/40 shadow-md shadow-primary/5 bg-card" : "border-border/50 bg-card hover:border-border/80"
      }`}
    >
      <div
        onClick={onToggle}
        className="px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-muted/10 transition-colors"
      >
        <div
          className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
          style={{ background: `${catColor}12` }}
        >
          {finding.type === "passed"
            ? <CheckCircle className="w-3.5 h-3.5 text-green-500" />
            : <CatIcon className="w-3.5 h-3.5" style={{ color: catColor }} />
          }
        </div>

        <div className="w-[90px] shrink-0">
          <SeverityBadge severity={finding.severity} />
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium leading-tight truncate">{finding.title}</p>
          {finding.location && (
            <p className="text-[10px] font-mono text-muted-foreground/60 truncate mt-0.5">{finding.location}</p>
          )}
        </div>

        <div className="hidden md:flex items-center gap-2 shrink-0">
          <span
            className="text-[9px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md border"
            style={{ color: catColor, borderColor: `${catColor}30`, background: `${catColor}10` }}
          >
            {cat}
          </span>
        </div>

        <button
          onClick={(e) => { e.stopPropagation(); copy(); }}
          title="Copy finding to clipboard"
          className="p-1.5 rounded-md text-muted-foreground/40 hover:text-muted-foreground hover:bg-muted/60 transition-colors shrink-0"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
        </button>

        <ChevronDown className={`w-4 h-4 text-muted-foreground/50 shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`} />
      </div>

      {expanded && (
        <div className="px-4 pb-5 pt-3 border-t border-border/40 bg-background/30 space-y-4">
          <p className="text-sm text-muted-foreground leading-relaxed">{finding.description}</p>

          {(finding.expected || finding.actual) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {finding.expected && (
                <div className="bg-green-500/5 border border-green-500/20 rounded-lg p-3.5">
                  <p className="text-[9px] font-bold text-green-500 uppercase tracking-widest mb-2">Expected</p>
                  <p className="text-xs font-mono leading-relaxed text-foreground/80">{finding.expected}</p>
                </div>
              )}
              {finding.actual && (
                <div className="bg-red-500/5 border border-red-500/20 rounded-lg p-3.5">
                  <p className="text-[9px] font-bold text-red-500 uppercase tracking-widest mb-2">Actual</p>
                  <p className="text-xs font-mono leading-relaxed text-foreground/80">{finding.actual}</p>
                </div>
              )}
            </div>
          )}

          {(finding.element || finding.location) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {finding.element && (
                <div>
                  <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest mb-1.5">Element</p>
                  <code className="text-[11px] bg-muted px-2.5 py-1.5 rounded-lg border border-border text-primary font-mono break-all block">
                    {finding.element}
                  </code>
                </div>
              )}
              {finding.location && (
                <div>
                  <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest mb-1.5">Location</p>
                  <p className="text-[11px] font-mono text-muted-foreground break-all">{finding.location}</p>
                </div>
              )}
            </div>
          )}

          {finding.steps && finding.steps.length > 0 && (
            <div>
              <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest mb-2.5">Steps to Reproduce</p>
              <ol className="space-y-2">
                {finding.steps.map((step, i) => (
                  <li key={i} className="flex gap-3 text-xs text-muted-foreground">
                    <span className="flex-shrink-0 w-5 h-5 rounded-full bg-muted/80 border border-border flex items-center justify-center text-[9px] font-bold text-foreground/60">
                      {i + 1}
                    </span>
                    <span className="leading-relaxed pt-0.5">{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Export utilities ─────────────────────────────────────────────────────────
function exportJson(findings: BugFinding[], url: string) {
  const data = {
    url,
    exportedAt: new Date().toISOString(),
    totalFindings: findings.length,
    issues: findings.filter(f => f.type !== "passed").length,
    passed: findings.filter(f => f.type === "passed").length,
    findings: findings.map(f => ({
      severity: f.severity,
      category: getCategory(f),
      title: f.title,
      type: f.type,
      description: f.description,
      location: f.location ?? "",
      expected: f.expected ?? "",
      actual: f.actual ?? "",
      element: f.element ?? "",
      steps: f.steps ?? [],
    })),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `qa-report-${new URL(url).hostname}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
}

function exportCsv(findings: BugFinding[], url: string) {
  const headers = ["Severity", "Category", "Type", "Title", "Description", "Expected", "Actual", "Element", "Location", "Steps"];
  const esc = (v: string) => `"${(v ?? "").replace(/"/g, '""')}"`;
  const rows = findings.map(f => [
    esc(f.severity),
    esc(getCategory(f)),
    esc(f.type),
    esc(f.title),
    esc(f.description),
    esc(f.expected ?? ""),
    esc(f.actual ?? ""),
    esc(f.element ?? ""),
    esc(f.location ?? ""),
    esc((f.steps ?? []).join(" → ")),
  ].join(","));
  const csv = [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `qa-report-${new URL(url).hostname}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

// ─── URL helpers ─────────────────────────────────────────────────────────────
const TRACKING_PARAMS = ["fbclid", "gclid", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "_ga", "ref", "aem_", "igsh"];

function cleanUrl(raw: string): string {
  try {
    const u = new URL(raw);
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.some(t => key.toLowerCase().startsWith(t))) {
        u.searchParams.delete(key);
      }
    }
    const clean = u.toString().replace(/\?$/, "");
    // Truncate extremely long URLs
    return clean.length > 80 ? clean.slice(0, 77) + "…" : clean;
  } catch {
    return raw.length > 80 ? raw.slice(0, 77) + "…" : raw;
  }
}

// ─── Main Report page ─────────────────────────────────────────────────────────
export default function Report() {
  const { id } = useParams();
  const [, setLocation] = useLocation();
  const [severityFilter, setSeverityFilter] = useState<BugFindingSeverity | "all">("all");
  const [categoryFilter, setCategoryFilter] = useState<Category>("All");
  const [activeSite, setActiveSite] = useState<string | "all">("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showPassed, setShowPassed] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [showPaywall, setShowPaywall] = useState(false);

  const sessionId = parseInt(id || "0", 10);
  const { data: report, isLoading, error } = useGetReport(sessionId);

  const crawledSites = useMemo(
    () => (report as any)?.crawledSites as Array<{ url: string; totalTests: number; passed: number; failed: number; isMain?: boolean }> | undefined,
    [report]
  );

  const allFindings = useMemo(() => report?.findings ?? [], [report]);

  const siteFilteredFindings = useMemo(() => {
    if (activeSite === "all") return allFindings;
    return allFindings.filter(f => {
      const src = (f as any).sourceUrl as string | undefined;
      return src === activeSite || (!src && activeSite === report?.url);
    });
  }, [allFindings, activeSite, report]);

  const categoryFindings = useMemo((): Record<Category, BugFinding[]> => {
    const out: Record<string, BugFinding[]> = {};
    for (const cat of CATEGORIES) {
      out[cat] = cat === "All" ? siteFilteredFindings : siteFilteredFindings.filter((f) => getCategory(f) === cat);
    }
    return out as Record<Category, BugFinding[]>;
  }, [siteFilteredFindings]);

  const visibleFindings = useMemo(() => {
    const base = categoryFilter === "All" ? siteFilteredFindings : (categoryFindings[categoryFilter] ?? []);
    const bySev = severityFilter === "all" ? base : base.filter(f => f.severity === severityFilter);
    const withPassed = showPassed ? bySev : bySev.filter(f => f.type !== "passed");
    return [...withPassed].sort((a, b) => {
      const sa = SEV_ORDER.indexOf(a.severity as any);
      const sb = SEV_ORDER.indexOf(b.severity as any);
      return sa - sb;
    });
  }, [categoryFilter, siteFilteredFindings, categoryFindings, severityFilter, showPassed]);

  const severityCounts = useMemo(() => {
    const counts: Record<string, number> = { critical: 0, high: 0, medium: 0, low: 0 };
    const issues = siteFilteredFindings.filter(f => f.type !== "passed");
    issues.forEach(f => { if (counts[f.severity] !== undefined) counts[f.severity]++; });
    return counts;
  }, [siteFilteredFindings]);

  const overallScore = useMemo(() => {
    if (!allFindings.length) return 100;
    const passed = allFindings.filter(f => f.type === "passed").length;
    return Math.round((passed / allFindings.length) * 100);
  }, [allFindings]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center space-y-4">
          <div className="w-12 h-12 border-2 border-primary/30 border-t-primary rounded-full animate-spin mx-auto" />
          <p className="text-muted-foreground animate-pulse text-sm">Loading report...</p>
        </div>
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="text-center py-20">
        <p className="text-muted-foreground">Failed to load report.</p>
        <button onClick={() => setLocation("/")} className="mt-4 px-4 py-2 bg-muted rounded-lg text-sm">
          Go back
        </button>
      </div>
    );
  }

  const totalChecks = allFindings.length;
  const totalPassed = allFindings.filter((f) => f.type === "passed").length;
  const totalIssues = allFindings.filter((f) => f.type !== "passed").length;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* ── Header ── */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setLocation("/")}
              className="p-1.5 rounded-lg hover:bg-muted/50 text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h1 className="text-2xl font-bold">QA Automation Report</h1>
            <span className={`text-xs px-2.5 py-1 rounded-full font-bold border ${
              report.status === "completed"
                ? totalIssues === 0
                  ? "bg-green-500/10 text-green-400 border-green-500/20"
                  : "bg-yellow-500/10 text-yellow-400 border-yellow-500/20"
                : report.status === "failed"
                ? "bg-red-500/10 text-red-400 border-red-500/20"
                : "bg-muted/30 text-muted-foreground border-border/50"
            }`}>
              {report.status === "completed"
                ? totalIssues === 0 ? "PASSED" : "ISSUES FOUND"
                : report.status === "failed"
                ? "RUN ERROR"
                : (report.status ?? "UNKNOWN").toUpperCase()}
            </span>
          </div>
          <div className="flex items-center gap-3 text-sm text-muted-foreground pl-9 flex-wrap">
            <a href={report.url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 font-mono hover:text-primary transition-colors min-w-0">
              <ExternalLink className="w-3 h-3 shrink-0" />
              <span className="truncate max-w-[420px]">{cleanUrl(report.url)}</span>
            </a>
            {(report as any).createdAt && (
              <span>
                {new Date((report as any).createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
            {crawledSites && crawledSites.length > 1 && (
              <span className="flex items-center gap-1 text-primary">
                <Layers className="w-3 h-3" /> {crawledSites.length} pages tested
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => exportCsv(allFindings, report.url)}
            className="flex items-center gap-2 bg-card border border-border/50 hover:border-primary/40 px-3.5 py-2 rounded-xl text-sm font-medium transition-all"
            title="Download findings as CSV (opens in Excel/Sheets)"
          >
            <Download className="w-4 h-4" /> CSV
          </button>
          <button
            onClick={() => exportJson(allFindings, report.url)}
            className="flex items-center gap-2 bg-card border border-border/50 hover:border-primary/40 px-3.5 py-2 rounded-xl text-sm font-medium transition-all"
            title="Download full report as JSON"
          >
            <Download className="w-4 h-4" /> JSON
          </button>
          <button
            onClick={() => window.print()}
            className="flex items-center gap-2 bg-card border border-border/50 hover:border-primary/40 px-3.5 py-2 rounded-xl text-sm font-medium transition-all"
            title="Print / Save as PDF"
          >
            PDF
          </button>
        </div>
      </div>

      {/* ── Summary stats ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {/* Overall score */}
        <div className="bg-card border border-border/50 rounded-2xl p-5 col-span-2 md:col-span-1 flex flex-col items-center justify-center text-center">
          <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2">Score</p>
          <div
            className="text-5xl font-black tabular-nums"
            style={{ color: overallScore >= 80 ? "#22c55e" : overallScore >= 60 ? "#eab308" : "#ef4444" }}
          >
            {overallScore}
          </div>
          <p className="text-muted-foreground text-xs mt-1">/ 100</p>
        </div>

        <div className="bg-card border border-border/50 rounded-2xl p-5 flex flex-col justify-center">
          <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2">Total Checks</p>
          <p className="text-4xl font-bold tabular-nums">{totalChecks}</p>
        </div>

        <div className="bg-card border border-border/50 rounded-2xl p-5 flex flex-col justify-center">
          <p className="text-[10px] font-bold text-green-500/80 uppercase tracking-wider mb-2">Passed</p>
          <p className="text-4xl font-bold tabular-nums text-green-400">{totalPassed}</p>
        </div>

        <div className="bg-card border border-border/50 rounded-2xl p-5 flex flex-col justify-center">
          <p className="text-[10px] font-bold text-red-500/80 uppercase tracking-wider mb-2">Issues</p>
          <p className="text-4xl font-bold tabular-nums text-red-400">{totalIssues}</p>
        </div>
      </div>

      {/* ── Severity distribution bar ── */}
      {totalIssues > 0 && (
        <div className="bg-card border border-border/50 rounded-2xl p-5">
          <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-4">Issue Severity Distribution</p>
          <div className="flex h-4 rounded-full overflow-hidden gap-0.5">
            {SEV_ORDER.filter(s => s !== "info").map(sev => {
              const count = severityCounts[sev] ?? 0;
              const pct = totalIssues > 0 ? (count / totalIssues) * 100 : 0;
              if (pct < 0.5) return null;
              return (
                <div
                  key={sev}
                  title={`${sev}: ${count}`}
                  className="transition-all cursor-default rounded-sm"
                  style={{ width: `${pct}%`, background: SEV_COLORS[sev] }}
                />
              );
            })}
          </div>
          <div className="flex gap-5 mt-3 flex-wrap">
            {SEV_ORDER.filter(s => s !== "info").map(sev => {
              const count = severityCounts[sev] ?? 0;
              if (!count) return null;
              return (
                <button
                  key={sev}
                  onClick={() => setSeverityFilter(sev === severityFilter ? "all" : sev as BugFindingSeverity)}
                  className={`flex items-center gap-1.5 text-xs transition-opacity ${
                    severityFilter !== "all" && severityFilter !== sev ? "opacity-30" : ""
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ background: SEV_COLORS[sev] }} />
                  <span className="capitalize font-medium">{sev}</span>
                  <span className="text-muted-foreground">({count})</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Sites tested ── */}
      {crawledSites && crawledSites.length > 1 && (
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Globe className="w-4 h-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Pages Tested</h2>
            <span className="text-xs text-muted-foreground/50">— click to filter findings</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {crawledSites.map((site) => (
              <SiteCard
                key={site.url}
                site={site}
                active={activeSite === site.url}
                onClick={() => setActiveSite(activeSite === site.url ? "all" : site.url)}
              />
            ))}
          </div>
        </div>
      )}

      {/* ── Category Scores ── */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <Bug className="w-4 h-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Category Scores</h2>
          <span className="text-xs text-muted-foreground/50">— click to filter findings</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {(["Structure", "Accessibility", "Security", "Performance", "Links", "Forms"] as Category[]).map(cat => (
            <CategoryScoreCard
              key={cat}
              category={cat}
              findings={categoryFindings[cat] ?? []}
              active={categoryFilter === cat}
              onClick={() => setCategoryFilter(categoryFilter === cat ? "All" : cat)}
            />
          ))}
        </div>
      </div>

      {/* ── Detailed Findings ── */}
      <div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <Bug className="w-4 h-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Detailed Findings
            </h2>
            <span className="text-xs text-muted-foreground/40">
              ({unlocked ? visibleFindings.length : Math.min(visibleFindings.length, FREE_FINDING_LIMIT)} shown)
            </span>
            {!unlocked && visibleFindings.length > FREE_FINDING_LIMIT && (
              <button
                onClick={() => setShowPaywall(true)}
                className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-lg border border-primary/30 bg-primary/5 text-primary font-medium hover:bg-primary/10 transition-colors"
              >
                <Lock className="w-3 h-3" />
                {visibleFindings.length - FREE_FINDING_LIMIT} more locked
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Severity filter pills */}
            <div className="flex items-center gap-1.5">
              {(["all", "critical", "high", "medium", "low"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setSeverityFilter(s)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-all ${
                    severityFilter === s
                      ? "bg-foreground text-background border-foreground"
                      : "bg-transparent border-border/50 text-muted-foreground hover:border-border"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>

            <button
              onClick={() => setShowPassed(!showPassed)}
              className={`flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg border transition-all ${
                showPassed ? "border-green-500/40 text-green-400 bg-green-500/5" : "border-border/50 text-muted-foreground"
              }`}
            >
              <CheckCircle className="w-3 h-3" /> {showPassed ? "Hide" : "Show"} Passed
            </button>
          </div>
        </div>

        {visibleFindings.length === 0 ? (
          <div className="text-center py-16 bg-card border border-border/50 rounded-2xl">
            <CheckCircle className="w-12 h-12 text-green-500/40 mx-auto mb-4" />
            <p className="font-semibold">No issues in this filter</p>
            <p className="text-sm text-muted-foreground mt-1">
              {showPassed ? "Nothing matches your filter." : "Toggle 'Show Passed' to see all checks."}
            </p>
          </div>
        ) : (
          <div className="relative space-y-2">
            {/* Free findings (always visible) */}
            {visibleFindings.slice(0, unlocked ? visibleFindings.length : FREE_FINDING_LIMIT).map((finding) => (
              <FindingCard
                key={finding.id}
                finding={finding}
                expanded={expandedId === finding.id}
                onToggle={() => setExpandedId(expandedId === finding.id ? null : finding.id)}
              />
            ))}

            {/* Locked blur preview + paywall trigger */}
            {!unlocked && visibleFindings.length > FREE_FINDING_LIMIT && (
              <div className="relative">
                {/* Blurred ghost rows */}
                <div className="space-y-2 select-none pointer-events-none">
                  {visibleFindings.slice(FREE_FINDING_LIMIT, FREE_FINDING_LIMIT + 4).map((finding) => (
                    <div key={finding.id} className="blur-sm opacity-50">
                      <FindingCard
                        finding={finding}
                        expanded={false}
                        onToggle={() => {}}
                      />
                    </div>
                  ))}
                </div>

                {/* Gradient + CTA */}
                <div className="absolute inset-0 bg-gradient-to-b from-transparent via-background/60 to-background rounded-xl flex flex-col items-center justify-end pb-6 gap-4">
                  <div className="text-center px-4">
                    <div className="w-10 h-10 bg-primary/10 border border-primary/25 rounded-full flex items-center justify-center mx-auto mb-3">
                      <Lock className="w-5 h-5 text-primary" />
                    </div>
                    <p className="font-bold text-base">
                      {visibleFindings.length - FREE_FINDING_LIMIT} more {visibleFindings.length - FREE_FINDING_LIMIT === 1 ? "finding" : "findings"} hidden
                    </p>
                    <p className="text-sm text-muted-foreground mt-1">
                      Watch a short ad or subscribe to unlock the full report.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setShowPaywall(true)}
                      className="bg-primary hover:bg-primary/90 text-primary-foreground px-6 py-2.5 rounded-xl font-bold text-sm transition-colors"
                    >
                      Unlock Full Report
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Paywall Modal ── */}
      {showPaywall && (
        <PaywallModal
          issueCount={visibleFindings.length}
          onUnlock={() => { setUnlocked(true); setShowPaywall(false); }}
          onClose={() => setShowPaywall(false)}
        />
      )}
    </div>
  );
}
