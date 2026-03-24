import { useEffect, useRef, useState } from "react";
import { useLocation, useParams } from "wouter";
import { Terminal, Bug, CheckCircle2, ArrowRight, Loader2, AlertCircle, Globe, ExternalLink, ChevronRight, Layers } from "lucide-react";
import { useGetSessionStatus } from "@workspace/api-client-react";
import { SeverityBadge } from "@/components/SeverityBadge";

function SitePreview({ url }: { url: string }) {
  const [imgError, setImgError] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);

  // Use thum.io for free, no-API-key screenshots
  const screenshotUrl = `https://image.thum.io/get/width/900/crop/560/noanimate/${encodeURIComponent(url)}`;

  return (
    <div className="bg-[#0a0a0a] border border-border rounded-2xl overflow-hidden shadow-2xl">
      <div className="bg-muted/40 border-b border-border px-4 py-3 flex items-center gap-3">
        <div className="flex gap-1.5">
          <span className="w-3 h-3 rounded-full bg-red-500/70" />
          <span className="w-3 h-3 rounded-full bg-yellow-500/70" />
          <span className="w-3 h-3 rounded-full bg-green-500/70" />
        </div>
        <div className="flex-1 bg-background/60 rounded-md px-3 py-1.5 flex items-center gap-2">
          <Globe className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <span className="text-xs font-mono text-muted-foreground truncate">{url}</span>
        </div>
        <a href={url} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-primary transition-colors">
          <ExternalLink className="w-4 h-4" />
        </a>
      </div>

      <div className="relative" style={{ minHeight: 280 }}>
        {!imgLoaded && !imgError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0a0a0a]">
            <Loader2 className="w-8 h-8 text-primary/50 animate-spin" />
            <p className="text-xs text-muted-foreground">Loading preview...</p>
          </div>
        )}
        {imgError ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0a0a0a]">
            <Globe className="w-12 h-12 text-muted-foreground/20" />
            <p className="text-sm text-muted-foreground/50">Preview unavailable</p>
            <a href={url} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline flex items-center gap-1">
              Open in browser <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        ) : (
          <img
            src={screenshotUrl}
            alt={`Preview of ${url}`}
            onLoad={() => setImgLoaded(true)}
            onError={() => setImgError(true)}
            className={`w-full object-cover object-top transition-opacity duration-500 ${imgLoaded ? "opacity-100" : "opacity-0"}`}
            style={{ maxHeight: 320 }}
          />
        )}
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
        const state = query.state.data?.status;
        return (state === "pending" || state === "running") ? 1200 : false;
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
        <button onClick={() => setLocation("/")} className="mt-6 px-4 py-2 bg-background/20 hover:bg-background/40 rounded-lg transition-colors">
          Go back home
        </button>
      </div>
    );
  }

  const progress = status.progress || 0;
  const isFinished = status.status === "completed" || status.status === "failed";
  const currentUrl = (status as any).currentUrl || (status as any).id;
  const crawledUrls: string[] = (status as any).crawledUrls || [];

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold mb-1 flex items-center gap-3">
            Live Test Execution
            {status.status === "running" && (
              <span className="flex h-3 w-3 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                <span className="relative inline-flex rounded-full h-3 w-3 bg-primary" />
              </span>
            )}
          </h1>
          <p className="text-muted-foreground font-mono text-sm">Session #{status.id}</p>
        </div>

        {isFinished && (
          <button
            onClick={() => setLocation(`/sessions/${status.id}/report`)}
            className="bg-primary text-primary-foreground px-6 py-3 rounded-xl font-bold flex items-center gap-2 hover:bg-primary/90 transition-all"
          >
            View Full Report
            <ArrowRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Two-column layout: preview + progress */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Live Site Preview */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground uppercase tracking-wider">
            <Globe className="w-4 h-4" />
            Currently Testing
          </div>

          {currentUrl && typeof currentUrl === "string" && currentUrl.startsWith("http") ? (
            <SitePreview key={currentUrl} url={currentUrl} />
          ) : (
            <div className="bg-[#0a0a0a] border border-border rounded-2xl flex items-center justify-center" style={{ minHeight: 320 }}>
              <div className="text-center space-y-3">
                <Loader2 className="w-10 h-10 text-primary/30 animate-spin mx-auto" />
                <p className="text-sm text-muted-foreground">Initializing...</p>
              </div>
            </div>
          )}

          {/* Crawled sites list */}
          {crawledUrls.length > 1 && (
            <div className="bg-card border border-border/50 rounded-xl p-4">
              <div className="flex items-center gap-2 mb-3 text-xs font-bold text-muted-foreground uppercase tracking-wider">
                <Layers className="w-4 h-4" />
                Sites in This Run
              </div>
              <div className="space-y-2">
                {crawledUrls.map((siteUrl: string, i: number) => (
                  <div
                    key={siteUrl}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-colors ${
                      currentUrl === siteUrl
                        ? "bg-primary/10 text-primary border border-primary/20"
                        : "text-muted-foreground"
                    }`}
                  >
                    {currentUrl === siteUrl ? (
                      <span className="flex h-2 w-2 relative">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
                      </span>
                    ) : (
                      <ChevronRight className="w-3 h-3 shrink-0" />
                    )}
                    <span className="font-mono truncate">
                      {i === 0 ? "Main: " : `Deep ${i}: `}
                      {siteUrl}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Progress + Stats */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground uppercase tracking-wider">
            <Terminal className="w-4 h-4" />
            Test Progress
          </div>

          <div className="bg-card border border-border/50 rounded-2xl p-6 shadow-xl">
            <div className="flex justify-between items-end mb-4">
              <div className="flex-1 min-w-0 pr-4">
                <p className="text-xs font-medium text-primary mb-1 uppercase tracking-wider">Current Task</p>
                <p className="text-sm font-mono leading-relaxed break-words">{status.currentStep || "Initializing..."}</p>
              </div>
              <div className="text-right shrink-0">
                <span className="text-4xl font-bold tracking-tighter tabular-nums">{progress}%</span>
              </div>
            </div>

            <div className="h-3 bg-background rounded-full overflow-hidden border border-border/50">
              <div
                className="h-full bg-gradient-to-r from-primary/80 to-primary transition-all duration-700 ease-out rounded-full"
                style={{ width: `${progress}%` }}
              />
            </div>

            <div className="grid grid-cols-3 gap-4 mt-6 pt-6 border-t border-border/50">
              <div>
                <p className="text-xs text-muted-foreground mb-1">Tests Run</p>
                <p className="text-2xl font-bold font-mono">{status.totalTests || 0}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">Passed</p>
                <p className="text-2xl font-bold font-mono text-green-400">{status.passedTests || 0}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">Issues</p>
                <p className="text-2xl font-bold font-mono text-red-400">{status.failedTests || 0}</p>
              </div>
            </div>
          </div>

          {/* Execution Log */}
          <div className="bg-[#0c0c0c] border border-border rounded-2xl overflow-hidden shadow-2xl flex flex-col" style={{ height: 340 }}>
            <div className="bg-muted/40 border-b border-border px-4 py-2.5 flex items-center gap-2">
              <Terminal className="w-4 h-4 text-muted-foreground" />
              <span className="font-mono text-xs font-medium text-muted-foreground">Execution Log</span>
              {status.status === "running" && (
                <span className="ml-auto text-xs text-primary/60 font-mono animate-pulse">● LIVE</span>
              )}
            </div>

            <div
              ref={consoleRef}
              className="p-3 flex-1 overflow-y-auto font-mono text-xs space-y-2 scroll-smooth"
            >
              {status.findings?.length === 0 && !isFinished && (
                <div className="text-muted-foreground/40 italic pt-2">Waiting for findings...</div>
              )}

              {status.findings?.map((finding) => (
                <div
                  key={finding.id}
                  className={`px-3 py-2 rounded-lg border flex gap-2.5 items-start ${
                    finding.type === "passed"
                      ? "bg-white/3 border-white/8 text-muted-foreground"
                      : finding.severity === "critical" || finding.severity === "high"
                      ? "bg-red-500/8 border-red-500/25 text-foreground"
                      : finding.severity === "medium"
                      ? "bg-yellow-500/8 border-yellow-500/20"
                      : "bg-blue-500/5 border-blue-500/15"
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    {finding.type === "passed" ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
                    ) : (
                      <Bug className="w-3.5 h-3.5 text-red-400" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                      <span className="font-semibold text-xs leading-tight truncate">{finding.title}</span>
                      {finding.type !== "passed" && <SeverityBadge severity={finding.severity} />}
                    </div>
                    {(finding as any).sourceUrl && (finding as any).sourceUrl !== status.id?.toString() && (
                      <p className="text-[10px] text-primary/60 font-mono truncate">
                        ↳ {(finding as any).sourceUrl}
                      </p>
                    )}
                  </div>
                </div>
              ))}

              {isFinished && (
                <div className="pt-3 text-center text-xs font-mono">
                  <span className={status.status === "completed" ? "text-green-500" : "text-red-400"}>
                    [{status.status === "completed" ? "COMPLETED" : "FAILED"}]
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
