import { useEffect, useRef, useState } from "react";
import { useLocation, useParams } from "wouter";
import {
  Terminal, Bug, CheckCircle2, ArrowRight, Loader2, AlertCircle,
  Globe, ExternalLink, Layers, ChevronRight, RefreshCw,
} from "lucide-react";
import { useGetSessionStatus } from "@workspace/api-client-react";
import { SeverityBadge } from "@/components/SeverityBadge";

// Build the proxy URL by resolving relative to the page origin
function getProxyUrl(targetUrl: string): string {
  return `/api/proxy?url=${encodeURIComponent(targetUrl)}`;
}

function SitePreview({ url }: { url: string }) {
  const [key, setKey] = useState(0); // force reload
  const proxyUrl = getProxyUrl(url);

  return (
    <div className="bg-[#080808] border border-border rounded-2xl overflow-hidden shadow-2xl flex flex-col">
      {/* Browser chrome */}
      <div className="bg-muted/40 border-b border-border px-4 py-2.5 flex items-center gap-3 shrink-0">
        <div className="flex gap-1.5">
          <span className="w-3 h-3 rounded-full bg-red-500/60" />
          <span className="w-3 h-3 rounded-full bg-yellow-500/60" />
          <span className="w-3 h-3 rounded-full bg-green-500/60" />
        </div>
        <div className="flex-1 bg-background/50 border border-border/50 rounded-md px-3 py-1 flex items-center gap-2 min-w-0">
          <Globe className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <span className="text-xs font-mono text-muted-foreground truncate">{url}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setKey(k => k + 1)}
            title="Reload preview"
            className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="p-1.5 rounded text-muted-foreground hover:text-primary transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* Iframe preview */}
      <div className="relative overflow-hidden" style={{ height: 360 }}>
        <iframe
          key={`${url}-${key}`}
          src={proxyUrl}
          title={`Preview of ${url}`}
          className="w-full h-full border-0 bg-white"
          sandbox="allow-scripts"
          loading="lazy"
          style={{ transformOrigin: "top left" }}
        />
      </div>
    </div>
  );
}

export default function SessionLive() {
  const { id } = useParams();
  const [, setLocation] = useLocation();
  const consoleRef = useRef<HTMLDivElement>(null);

  const sessionId = parseInt(id || "0", 10);

  const { data: status, isLoading, error } = useGetSessionStatus(sessionId, {
    query: {
      refetchInterval: (query) => {
        const s = query.state.data?.status;
        return s === "pending" || s === "running" ? 1000 : false;
      },
    },
  });

  useEffect(() => {
    if (consoleRef.current) {
      consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
    }
  }, [status?.findings]);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <Loader2 className="w-12 h-12 text-primary animate-spin" />
        <p className="text-muted-foreground animate-pulse">Connecting to test runner...</p>
      </div>
    );
  }

  if (error || !status) {
    return (
      <div className="bg-destructive/10 border border-destructive/20 p-6 rounded-xl text-center max-w-lg mx-auto mt-20">
        <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
        <h2 className="text-xl font-bold mb-2">Failed to load session</h2>
        <button onClick={() => setLocation("/")} className="mt-6 px-4 py-2 bg-background/20 hover:bg-background/40 rounded-lg">
          Go back
        </button>
      </div>
    );
  }

  const progress = status.progress || 0;
  const isFinished = status.status === "completed" || status.status === "failed";
  const currentUrl = (status as any).currentUrl as string | null;
  const crawledUrls: string[] = (status as any).crawledUrls || [];

  return (
    <div className="max-w-7xl mx-auto space-y-6">

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-3">
            Live Test Execution
            {status.status === "running" && (
              <span className="flex h-3 w-3 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                <span className="relative inline-flex rounded-full h-3 w-3 bg-primary" />
              </span>
            )}
            {isFinished && (
              <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${status.status === "completed" ? "bg-green-500/10 text-green-400 border border-green-500/20" : "bg-red-500/10 text-red-400 border border-red-500/20"}`}>
                {status.status.toUpperCase()}
              </span>
            )}
          </h1>
          <p className="text-muted-foreground font-mono text-sm mt-1">Session #{status.id}</p>
        </div>

        {isFinished && (
          <button
            onClick={() => setLocation(`/sessions/${status.id}/report`)}
            className="bg-primary text-primary-foreground px-6 py-3 rounded-xl font-bold flex items-center gap-2 hover:bg-primary/90 transition-all shrink-0"
          >
            View Full Report <ArrowRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Main layout */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">

        {/* LEFT: Preview + Pages list (3/5 width) */}
        <div className="xl:col-span-3 space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" /> Currently Testing
            </p>
            {currentUrl && (
              <span className="text-xs font-mono text-muted-foreground truncate max-w-[60%]">{currentUrl}</span>
            )}
          </div>

          {currentUrl && currentUrl.startsWith("http") ? (
            <SitePreview key={currentUrl} url={currentUrl} />
          ) : (
            <div className="bg-[#080808] border border-border rounded-2xl flex items-center justify-center" style={{ minHeight: 380 }}>
              <div className="text-center space-y-3">
                <Loader2 className="w-10 h-10 text-primary/30 animate-spin mx-auto" />
                <p className="text-sm text-muted-foreground">Initializing...</p>
              </div>
            </div>
          )}

          {/* Pages being tested */}
          {crawledUrls.length > 0 && (
            <div className="bg-card border border-border/50 rounded-xl p-4">
              <div className="flex items-center gap-2 mb-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                <Layers className="w-3.5 h-3.5" />
                Pages in This Run ({crawledUrls.length})
              </div>
              <div className="space-y-1.5 max-h-32 overflow-y-auto">
                {crawledUrls.map((u: string, i: number) => {
                  const isCurrent = u === currentUrl;
                  const isMain = i === 0;
                  return (
                    <div
                      key={u}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs transition-colors ${
                        isCurrent ? "bg-primary/10 text-primary border border-primary/20" : "text-muted-foreground"
                      }`}
                    >
                      {isCurrent ? (
                        <span className="flex h-1.5 w-1.5 relative shrink-0">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-primary" />
                        </span>
                      ) : (
                        <ChevronRight className="w-3 h-3 shrink-0 opacity-50" />
                      )}
                      <span className="font-mono truncate">
                        {isMain ? <span className="text-primary/70 mr-1">Main:</span> : null}
                        {u}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT: Stats + Log (2/5 width) */}
        <div className="xl:col-span-2 space-y-4">

          {/* Progress card */}
          <div className="bg-card border border-border/50 rounded-2xl p-5 shadow-xl">
            <div className="flex justify-between items-start mb-4 gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-[10px] font-semibold text-primary uppercase tracking-wider mb-1.5">Current Task</p>
                <p className="text-xs font-mono leading-relaxed break-words text-foreground/80">
                  {status.currentStep || "Initializing..."}
                </p>
              </div>
              <div className="text-right shrink-0">
                <span className="text-4xl font-bold tracking-tighter tabular-nums">{progress}</span>
                <span className="text-lg text-muted-foreground">%</span>
              </div>
            </div>

            <div className="h-2.5 bg-background rounded-full overflow-hidden border border-border/40">
              <div
                className={`h-full rounded-full transition-all duration-700 ease-out ${
                  status.status === "failed"
                    ? "bg-red-500"
                    : "bg-gradient-to-r from-primary/70 to-primary"
                }`}
                style={{ width: `${progress}%` }}
              />
            </div>

            <div className="grid grid-cols-3 gap-3 mt-5 pt-5 border-t border-border/50">
              <div className="text-center">
                <p className="text-xl font-bold font-mono">{status.totalTests || 0}</p>
                <p className="text-[10px] text-muted-foreground mt-0.5">Checks</p>
              </div>
              <div className="text-center">
                <p className="text-xl font-bold font-mono text-green-400">{status.passedTests || 0}</p>
                <p className="text-[10px] text-muted-foreground mt-0.5">Passed</p>
              </div>
              <div className="text-center">
                <p className="text-xl font-bold font-mono text-red-400">{status.failedTests || 0}</p>
                <p className="text-[10px] text-muted-foreground mt-0.5">Issues</p>
              </div>
            </div>
          </div>

          {/* Log */}
          <div className="bg-[#050505] border border-border rounded-2xl overflow-hidden flex flex-col" style={{ height: 420 }}>
            <div className="bg-muted/30 border-b border-border px-4 py-2.5 flex items-center gap-2 shrink-0">
              <Terminal className="w-3.5 h-3.5 text-muted-foreground" />
              <div className="flex flex-col min-w-0">
                <span className="font-mono text-xs font-medium text-muted-foreground">Bug Detection Log</span>
                <span className="text-[9px] text-muted-foreground/40">Red = bugs found on target site · Green = checks passed</span>
              </div>
              {status.status === "running" && (
                <span className="ml-auto text-[10px] text-primary/60 font-mono animate-pulse shrink-0">● LIVE</span>
              )}
              {isFinished && (
                <span className="ml-auto text-[10px] font-mono text-muted-foreground/50 shrink-0">
                  {status.findings?.length || 0} entries
                </span>
              )}
            </div>

            <div ref={consoleRef} className="p-3 flex-1 overflow-y-auto font-mono text-[11px] space-y-1.5 scroll-smooth">
              {!status.findings?.length && !isFinished && (
                <div className="text-muted-foreground/30 italic pt-2 pl-1">Scanning… findings will appear here</div>
              )}

              {status.findings?.map((finding) => (
                <div
                  key={finding.id}
                  className={`px-2.5 py-2 rounded-md border flex gap-2 items-start ${
                    finding.type === "passed"
                      ? "border-white/5 text-muted-foreground/60"
                      : finding.severity === "critical" || finding.severity === "high"
                      ? "border-red-500/25 bg-red-500/5"
                      : finding.severity === "medium"
                      ? "border-yellow-500/20 bg-yellow-500/5"
                      : "border-blue-500/15 bg-blue-500/4"
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    {finding.type === "passed" ? (
                      <CheckCircle2 className="w-3 h-3 text-green-500/70" />
                    ) : (
                      <Bug className="w-3 h-3 text-red-400" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold leading-tight truncate text-[11px]">{finding.title}</span>
                      {finding.type !== "passed" && <SeverityBadge severity={finding.severity} />}
                    </div>
                    {(finding as any).sourceUrl && (
                      <p className="text-[9px] text-primary/50 font-mono truncate mt-0.5">
                        {(finding as any).sourceUrl}
                      </p>
                    )}
                  </div>
                </div>
              ))}

              {isFinished && (
                <div className={`text-center text-[10px] font-mono py-3 ${status.status === "completed" ? "text-green-500/60" : "text-red-400/60"}`}>
                  ■ {status.status === "completed" ? "COMPLETED" : "FAILED"}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
