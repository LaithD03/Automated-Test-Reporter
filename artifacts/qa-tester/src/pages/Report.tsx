import { useState } from "react";
import { useParams, useLocation } from "wouter";
import { format } from "date-fns";
import { Download, AlertTriangle, Bug, CheckCircle, ChevronDown, ExternalLink } from "lucide-react";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip, Legend } from "recharts";

import { useGetReport } from "@workspace/api-client-react";
import type { BugFinding, BugFindingSeverity } from "@workspace/api-client-react";
import { SeverityBadge } from "@/components/SeverityBadge";

const SEVERITY_COLORS = {
  critical: "#ef4444", // red-500
  high: "#f97316",     // orange-500
  medium: "#eab308",   // yellow-500
  low: "#3b82f6",      // blue-500
};

export default function Report() {
  const { id } = useParams();
  const [, setLocation] = useLocation();
  const [filter, setFilter] = useState<BugFindingSeverity | 'all'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const sessionId = parseInt(id || "0", 10);
  const { data: report, isLoading, error } = useGetReport(sessionId);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <div className="w-16 h-16 border-4 border-primary border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-lg font-mono text-muted-foreground">Generating comprehensive report...</p>
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="text-center py-20">
        <h2 className="text-2xl font-bold text-destructive mb-4">Report Not Found</h2>
        <button onClick={() => setLocation('/')} className="text-primary hover:underline">Return Home</button>
      </div>
    );
  }

  const { summary, findings, url, generatedAt } = report;

  const chartData = [
    { name: 'Critical', value: summary.critical, color: SEVERITY_COLORS.critical },
    { name: 'High', value: summary.high, color: SEVERITY_COLORS.high },
    { name: 'Medium', value: summary.medium, color: SEVERITY_COLORS.medium },
    { name: 'Low', value: summary.low, color: SEVERITY_COLORS.low },
  ].filter(d => d.value > 0);

  const filteredFindings = findings.filter(f => filter === 'all' || f.severity === filter);
  
  // Sort findings: critical -> high -> medium -> low -> info -> passed
  const severityWeight = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  filteredFindings.sort((a, b) => {
    if (a.type === 'passed') return 1;
    if (b.type === 'passed') return -1;
    return (severityWeight[a.severity] ?? 99) - (severityWeight[b.severity] ?? 99);
  });

  return (
    <div className="max-w-6xl mx-auto space-y-8 pb-20">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 bg-card border border-border/50 rounded-2xl p-6 shadow-lg bg-grid-pattern">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <h1 className="text-3xl font-bold tracking-tight">QA Automation Report</h1>
            <span className="px-3 py-1 bg-primary/10 text-primary border border-primary/20 rounded-full text-xs font-bold uppercase tracking-wider">
              Final
            </span>
          </div>
          <div className="flex items-center gap-4 text-sm text-muted-foreground font-mono">
            <a href={url} target="_blank" rel="noreferrer" className="flex items-center gap-1 hover:text-primary transition-colors">
              <ExternalLink className="w-4 h-4" /> {url}
            </a>
            <span>•</span>
            <span>{format(new Date(generatedAt), "MMM dd, yyyy - HH:mm:ss")}</span>
          </div>
        </div>
        <button 
          onClick={() => window.print()}
          className="flex items-center gap-2 px-4 py-2 bg-secondary text-secondary-foreground hover:bg-secondary/80 rounded-lg transition-colors border border-border"
        >
          <Download className="w-4 h-4" />
          Export PDF
        </button>
      </div>

      {/* Summary Grid */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-card border border-border/50 rounded-2xl p-6 flex flex-col justify-between shadow-md">
          <p className="text-muted-foreground font-medium mb-4">Total Tests Executed</p>
          <p className="text-5xl font-bold font-mono">{summary.totalTests}</p>
        </div>
        <div className="bg-card border border-green-500/20 rounded-2xl p-6 flex flex-col justify-between shadow-md relative overflow-hidden">
          <div className="absolute top-0 right-0 p-4 opacity-10"><CheckCircle className="w-16 h-16 text-green-500" /></div>
          <p className="text-muted-foreground font-medium mb-4">Passed</p>
          <p className="text-5xl font-bold font-mono text-green-400">{summary.passed}</p>
        </div>
        <div className="bg-card border border-red-500/20 rounded-2xl p-6 flex flex-col justify-between shadow-md relative overflow-hidden">
          <div className="absolute top-0 right-0 p-4 opacity-10"><AlertTriangle className="w-16 h-16 text-red-500" /></div>
          <p className="text-muted-foreground font-medium mb-4">Failed / Issues</p>
          <p className="text-5xl font-bold font-mono text-red-400">{summary.failed}</p>
        </div>
        <div className="bg-card border border-border/50 rounded-2xl p-4 shadow-md flex items-center justify-center">
          {chartData.length > 0 ? (
            <div className="h-full w-full min-h-[120px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={chartData}
                    cx="50%"
                    cy="50%"
                    innerRadius={40}
                    outerRadius={55}
                    paddingAngle={2}
                    dataKey="value"
                  >
                    {chartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <RechartsTooltip 
                    contentStyle={{ backgroundColor: 'hsl(var(--card))', borderColor: 'hsl(var(--border))', borderRadius: '8px' }}
                    itemStyle={{ color: 'hsl(var(--foreground))' }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
             <div className="text-center text-muted-foreground">
               <CheckCircle className="w-8 h-8 text-green-500 mx-auto mb-2" />
               <p className="text-sm font-medium">Zero Bugs Found</p>
             </div>
          )}
        </div>
      </div>

      {/* Findings Section */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-center gap-4 bg-card px-6 py-4 rounded-xl border border-border/50 shadow-sm">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Bug className="w-5 h-5 text-primary" />
            Detailed Findings
          </h2>
          
          <div className="flex bg-background rounded-lg border border-border p-1">
            {(['all', 'critical', 'high', 'medium', 'low'] as const).map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-4 py-1.5 rounded-md text-sm font-medium capitalize transition-all ${
                  filter === f 
                    ? 'bg-primary text-primary-foreground shadow-sm' 
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          {filteredFindings.length === 0 ? (
            <div className="text-center py-12 bg-card rounded-2xl border border-border/50 border-dashed">
              <CheckCircle className="w-12 h-12 text-green-500/50 mx-auto mb-4" />
              <p className="text-lg text-muted-foreground">No {filter !== 'all' ? filter : ''} findings to display.</p>
            </div>
          ) : (
            filteredFindings.map((finding) => (
              <div 
                key={finding.id}
                className={`bg-card rounded-xl border overflow-hidden transition-all ${
                  expandedId === finding.id ? 'border-primary/50 shadow-md shadow-primary/5' : 'border-border hover:border-border/80'
                }`}
              >
                {/* Row Header */}
                <div 
                  onClick={() => setExpandedId(expandedId === finding.id ? null : finding.id)}
                  className="px-6 py-4 flex items-center justify-between cursor-pointer hover:bg-muted/30 transition-colors"
                >
                  <div className="flex items-center gap-4 flex-1 min-w-0">
                    <div className="w-24 shrink-0">
                      <SeverityBadge severity={finding.severity} />
                    </div>
                    <div className="flex-1 min-w-0 pr-4">
                      <h3 className="font-semibold truncate text-foreground flex items-center gap-2">
                        {finding.title}
                        <span className="text-xs font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground uppercase">
                          {finding.type.replace('_', ' ')}
                        </span>
                      </h3>
                      {finding.location && (
                        <p className="text-sm text-muted-foreground truncate mt-1 font-mono">
                          {finding.location}
                        </p>
                      )}
                    </div>
                  </div>
                  <ChevronDown className={`w-5 h-5 text-muted-foreground transition-transform ${expandedId === finding.id ? 'rotate-180' : ''}`} />
                </div>

                {/* Expanded Details */}
                {expandedId === finding.id && (
                  <div className="px-6 py-5 border-t border-border/50 bg-background/50 grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-4">
                      <div>
                        <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Description</h4>
                        <p className="text-sm">{finding.description}</p>
                      </div>
                      
                      {finding.element && (
                        <div>
                          <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Element Selector</h4>
                          <code className="text-xs bg-muted px-2 py-1 rounded border border-border text-primary">
                            {finding.element}
                          </code>
                        </div>
                      )}
                    </div>

                    <div className="space-y-4">
                      {(finding.expected || finding.actual) && (
                        <div className="grid grid-cols-2 gap-4 bg-muted/30 p-4 rounded-lg border border-border/50">
                          {finding.expected && (
                            <div>
                              <h4 className="text-xs font-bold text-green-500 uppercase tracking-wider mb-1">Expected</h4>
                              <p className="text-sm font-mono">{finding.expected}</p>
                            </div>
                          )}
                          {finding.actual && (
                            <div>
                              <h4 className="text-xs font-bold text-red-500 uppercase tracking-wider mb-1">Actual</h4>
                              <p className="text-sm font-mono">{finding.actual}</p>
                            </div>
                          )}
                        </div>
                      )}

                      {finding.steps && finding.steps.length > 0 && (
                        <div>
                          <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Steps to Reproduce</h4>
                          <ol className="list-decimal list-inside text-sm space-y-1 pl-4 text-muted-foreground">
                            {finding.steps.map((step, i) => (
                              <li key={i}>{step}</li>
                            ))}
                          </ol>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
