import { useState } from "react";
import { useParams, useLocation } from "wouter";
import { format } from "date-fns";
import {
  Download, AlertTriangle, Bug, CheckCircle, ChevronDown,
  ExternalLink, Globe, Layers, ChevronRight,
} from "lucide-react";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip } from "recharts";

import { useGetReport } from "@workspace/api-client-react";
import type { BugFinding, BugFindingSeverity } from "@workspace/api-client-react";
import { SeverityBadge } from "@/components/SeverityBadge";

const SEVERITY_COLORS = {
  critical: "#ef4444",
  high:     "#f97316",
  medium:   "#eab308",
  low:      "#3b82f6",
};

const severityWeight: Record<string, number> = {
  critical: 0, high: 1, medium: 2, low: 3, info: 4,
};

function sortFindings(findings: BugFinding[]) {
  return [...findings].sort((a, b) => {
    if (a.type === "passed") return 1;
    if (b.type === "passed") return -1;
    return (severityWeight[a.severity] ?? 99) - (severityWeight[b.severity] ?? 99);
  });
}

function FindingCard({
  finding,
  expanded,
  onToggle,
}: {
  finding: BugFinding;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      className={`bg-card rounded-xl border overflow-hidden transition-all ${
        expanded ? "border-primary/50 shadow-md shadow-primary/5" : "border-border hover:border-border/80"
      }`}
    >
      <div
        onClick={onToggle}
        className="px-5 py-4 flex items-center justify-between cursor-pointer hover:bg-muted/30 transition-colors"
      >
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="w-20 shrink-0">
            <SeverityBadge severity={finding.severity} />
          </div>
          <div className="flex-1 min-w-0 pr-3">
            <h3 className="font-semibold truncate text-sm flex items-center gap-2">
              {finding.title}
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground uppercase shrink-0">
                {finding.type.replace("_", " ")}
              </span>
            </h3>
            {finding.location && (
              <p className="text-xs text-muted-foreground truncate mt-0.5 font-mono">{finding.location}</p>
            )}
          </div>
        </div>
        <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform shrink-0 ${expanded ? "rotate-180" : ""}`} />
      </div>

      {expanded && (
        <div className="px-5 py-4 border-t border-border/50 bg-background/50 grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-4">
            <div>
              <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Description</h4>
              <p className="text-sm leading-relaxed">{finding.description}</p>
            </div>
            {finding.element && (
              <div>
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Element</h4>
                <code className="text-xs bg-muted px-2 py-1 rounded border border-border text-primary">
                  {finding.element}
                </code>
              </div>
            )}
          </div>

          <div className="space-y-4">
            {(finding.expected || finding.actual) && (
              <div className="grid grid-cols-2 gap-3 bg-muted/30 p-3 rounded-lg border border-border/50">
                {finding.expected && (
                  <div>
                    <h4 className="text-xs font-bold text-green-500 uppercase tracking-wider mb-1">Expected</h4>
                    <p className="text-xs font-mono leading-relaxed">{finding.expected}</p>
                  </div>
                )}
                {finding.actual && (
                  <div>
                    <h4 className="text-xs font-bold text-red-500 uppercase tracking-wider mb-1">Actual</h4>
                    <p className="text-xs font-mono leading-relaxed">{finding.actual}</p>
                  </div>
                )}
              </div>
            )}
            {finding.steps && finding.steps.length > 0 && (
              <div>
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Steps to Reproduce</h4>
                <ol className="list-decimal list-inside text-xs space-y-1 pl-2 text-muted-foreground">
                  {finding.steps.map((step, i) => <li key={i}>{step}</li>)}
                </ol>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Report() {
  const { id } = useParams();
  const [, setLocation] = useLocation();
  const [filter, setFilter] = useState<BugFindingSeverity | "all">("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [activeSite, setActiveSite] = useState<string | "all">("all");

  const sessionId = parseInt(id || "0", 10);
  const { data: report, isLoading, error } = useGetReport(sessionId);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <div className="w-16 h-16 border-4 border-primary border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-lg font-mono text-muted-foreground">Generating report...</p>
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="text-center py-20">
        <h2 className="text-2xl font-bold text-destructive mb-4">Report Not Found</h2>
        <button onClick={() => setLocation("/")} className="text-primary hover:underline">Return Home</button>
      </div>
    );
  }

  const { summary, findings, url, generatedAt } = report;
  const crawledSites = (report as any).crawledSites as Array<{
    url: string; totalTests: number; passed: number; failed: number; isMain: boolean;
  }> | undefined;

  const isMultiSite = crawledSites && crawledSites.length > 1;

  const chartData = [
    { name: "Critical", value: summary.critical, color: SEVERITY_COLORS.critical },
    { name: "High",     value: summary.high,     color: SEVERITY_COLORS.high },
    { name: "Medium",   value: summary.medium,   color: SEVERITY_COLORS.medium },
    { name: "Low",      value: summary.low,       color: SEVERITY_COLORS.low },
  ].filter(d => d.value > 0);

  // Filter by site + severity
  let filteredFindings = findings.filter(f => {
    const siteMatch = activeSite === "all" || (f as any).sourceUrl === activeSite || (!((f as any).sourceUrl) && activeSite === url);
    const severityMatch = filter === "all" || f.severity === filter;
    return siteMatch && severityMatch;
  });
  filteredFindings = sortFindings(filteredFindings);

  const issuesOnly = filteredFindings.filter(f => f.type !== "passed");
  const passedOnly = filteredFindings.filter(f => f.type === "passed");
  const displayFindings = [...issuesOnly, ...passedOnly];

  return (
    <div className="max-w-6xl mx-auto space-y-8 pb-20">

      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 bg-card border border-border/50 rounded-2xl p-6 shadow-lg">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <h1 className="text-3xl font-bold tracking-tight">QA Automation Report</h1>
            <span className="px-3 py-1 bg-primary/10 text-primary border border-primary/20 rounded-full text-xs font-bold uppercase tracking-wider">
              Final
            </span>
          </div>
          <div className="flex items-center gap-3 text-sm text-muted-foreground font-mono flex-wrap">
            <a href={url} target="_blank" rel="noreferrer" className="flex items-center gap-1 hover:text-primary transition-colors">
              <ExternalLink className="w-4 h-4" /> {url}
            </a>
            <span>•</span>
            <span>{format(new Date(generatedAt), "MMM dd, yyyy HH:mm")}</span>
            {isMultiSite && (
              <>
                <span>•</span>
                <span className="text-primary">{crawledSites!.length} sites tested</span>
              </>
            )}
          </div>
        </div>
        <button
          onClick={() => window.print()}
          className="flex items-center gap-2 px-4 py-2 bg-secondary text-secondary-foreground hover:bg-secondary/80 rounded-lg transition-colors border border-border whitespace-nowrap"
        >
          <Download className="w-4 h-4" />
          Export PDF
        </button>
      </div>

      {/* Summary Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-card border border-border/50 rounded-2xl p-5 flex flex-col justify-between shadow-md">
          <p className="text-muted-foreground text-sm font-medium mb-3">Total Checks</p>
          <p className="text-5xl font-bold font-mono">{summary.totalTests}</p>
        </div>
        <div className="bg-card border border-green-500/20 rounded-2xl p-5 shadow-md relative overflow-hidden">
          <div className="absolute top-0 right-0 p-3 opacity-10"><CheckCircle className="w-14 h-14 text-green-500" /></div>
          <p className="text-muted-foreground text-sm font-medium mb-3">Passed</p>
          <p className="text-5xl font-bold font-mono text-green-400">{summary.passed}</p>
        </div>
        <div className="bg-card border border-red-500/20 rounded-2xl p-5 shadow-md relative overflow-hidden">
          <div className="absolute top-0 right-0 p-3 opacity-10"><AlertTriangle className="w-14 h-14 text-red-500" /></div>
          <p className="text-muted-foreground text-sm font-medium mb-3">Issues Found</p>
          <p className="text-5xl font-bold font-mono text-red-400">{summary.failed}</p>
        </div>
        <div className="bg-card border border-border/50 rounded-2xl p-4 shadow-md flex items-center justify-center">
          {chartData.length > 0 ? (
            <div className="h-full w-full min-h-[120px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={chartData} cx="50%" cy="50%" innerRadius={38} outerRadius={52} paddingAngle={2} dataKey="value">
                    {chartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <RechartsTooltip
                    contentStyle={{ backgroundColor: "hsl(var(--card))", borderColor: "hsl(var(--border))", borderRadius: "8px" }}
                    itemStyle={{ color: "hsl(var(--foreground))" }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="text-center text-muted-foreground">
              <CheckCircle className="w-8 h-8 text-green-500 mx-auto mb-2" />
              <p className="text-sm font-medium">Zero Bugs</p>
            </div>
          )}
        </div>
      </div>

      {/* Multi-site breakdown */}
      {isMultiSite && (
        <div className="bg-card border border-border/50 rounded-2xl p-6 shadow-md">
          <div className="flex items-center gap-2 mb-5">
            <Layers className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-bold">Sites Tested</h2>
            <span className="text-xs text-muted-foreground ml-1">— click to filter findings</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {crawledSites!.map(site => (
              <button
                key={site.url}
                onClick={() => setActiveSite(activeSite === site.url ? "all" : site.url)}
                className={`text-left p-4 rounded-xl border transition-all ${
                  activeSite === site.url
                    ? "border-primary/50 bg-primary/5 shadow-sm"
                    : "border-border/50 hover:border-border bg-background/30"
                }`}
              >
                <div className="flex items-start gap-2 mb-3">
                  <Globe className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-mono truncate text-foreground">{site.url}</p>
                    {site.isMain && (
                      <span className="text-[10px] bg-primary/10 text-primary px-1.5 py-0.5 rounded font-bold mt-1 inline-block">
                        Main Site
                      </span>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div>
                    <p className="text-lg font-bold font-mono">{site.totalTests}</p>
                    <p className="text-[10px] text-muted-foreground">Total</p>
                  </div>
                  <div>
                    <p className="text-lg font-bold font-mono text-green-400">{site.passed}</p>
                    <p className="text-[10px] text-muted-foreground">Passed</p>
                  </div>
                  <div>
                    <p className="text-lg font-bold font-mono text-red-400">{site.failed}</p>
                    <p className="text-[10px] text-muted-foreground">Issues</p>
                  </div>
                </div>
              </button>
            ))}
          </div>
          {activeSite !== "all" && (
            <button
              onClick={() => setActiveSite("all")}
              className="mt-4 text-xs text-primary hover:underline flex items-center gap-1"
            >
              <ChevronRight className="w-3 h-3" /> Show all sites
            </button>
          )}
        </div>
      )}

      {/* Findings */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-center gap-4 bg-card px-6 py-4 rounded-xl border border-border/50 shadow-sm">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Bug className="w-5 h-5 text-primary" />
            Detailed Findings
            {activeSite !== "all" && (
              <span className="text-sm font-mono text-muted-foreground ml-1">
                — {activeSite.replace(/^https?:\/\//, "").slice(0, 30)}
              </span>
            )}
          </h2>

          <div className="flex bg-background rounded-lg border border-border p-1 flex-wrap gap-1">
            {(["all", "critical", "high", "medium", "low"] as const).map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize transition-all ${
                  filter === f
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          {displayFindings.length === 0 ? (
            <div className="text-center py-12 bg-card rounded-2xl border border-border/50 border-dashed">
              <CheckCircle className="w-12 h-12 text-green-500/50 mx-auto mb-4" />
              <p className="text-lg text-muted-foreground">No findings match the current filter.</p>
            </div>
          ) : (
            displayFindings.map(finding => (
              <FindingCard
                key={finding.id}
                finding={finding}
                expanded={expandedId === finding.id}
                onToggle={() => setExpandedId(expandedId === finding.id ? null : finding.id)}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
}
