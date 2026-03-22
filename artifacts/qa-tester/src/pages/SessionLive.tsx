import { useEffect, useRef } from "react";
import { useLocation, useParams } from "wouter";
import { Terminal, Bug, CheckCircle2, ArrowRight, Loader2, AlertCircle } from "lucide-react";
import { useGetSessionStatus } from "@workspace/api-client-react";
import { SeverityBadge } from "@/components/SeverityBadge";

export default function SessionLive() {
  const { id } = useParams();
  const [, setLocation] = useLocation();
  const consoleRef = useRef<HTMLDivElement>(null);

  const sessionId = parseInt(id || "0", 10);

  const { data: status, isLoading, error } = useGetSessionStatus(sessionId, {
    query: {
      refetchInterval: (query) => {
        const state = query.state.data?.status;
        return (state === 'pending' || state === 'running') ? 1500 : false;
      }
    }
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
      <div className="bg-destructive/10 border border-destructive/20 text-destructive-foreground p-6 rounded-xl text-center max-w-lg mx-auto mt-20">
        <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
        <h2 className="text-xl font-bold mb-2">Failed to load session</h2>
        <p className="text-sm opacity-80">The test session could not be found or the server is unreachable.</p>
        <button onClick={() => setLocation('/')} className="mt-6 px-4 py-2 bg-background/20 hover:bg-background/40 rounded-lg transition-colors">
          Go back home
        </button>
      </div>
    );
  }

  const progress = status.progress || 0;
  const isFinished = status.status === 'completed' || status.status === 'failed';

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold mb-1 flex items-center gap-3">
            Live Test Execution
            {status.status === 'running' && (
              <span className="flex h-3 w-3 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-primary"></span>
              </span>
            )}
          </h1>
          <p className="text-muted-foreground font-mono text-sm">Session ID: {status.id}</p>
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

      <div className="bg-card border border-border/50 rounded-2xl p-6 shadow-xl">
        <div className="flex justify-between items-end mb-4">
          <div>
            <p className="text-sm font-medium text-primary mb-1">Current Task</p>
            <p className="text-lg font-mono">{status.currentStep || 'Initializing browser...'}</p>
          </div>
          <div className="text-right">
            <span className="text-3xl font-bold tracking-tighter">{progress}%</span>
          </div>
        </div>

        <div className="h-4 bg-background rounded-full overflow-hidden border border-border/50 relative">
          <div 
            className="h-full bg-gradient-to-r from-primary/80 to-primary transition-all duration-1000 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>

        <div className="grid grid-cols-3 gap-4 mt-6 pt-6 border-t border-border/50">
          <div>
            <p className="text-sm text-muted-foreground">Tests Run</p>
            <p className="text-2xl font-semibold font-mono">{status.totalTests || 0}</p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Passed</p>
            <p className="text-2xl font-semibold font-mono text-green-400">{status.passedTests || 0}</p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Issues Found</p>
            <p className="text-2xl font-semibold font-mono text-red-400">{status.failedTests || 0}</p>
          </div>
        </div>
      </div>

      <div className="bg-[#0c0c0c] border border-border rounded-2xl overflow-hidden shadow-2xl flex flex-col h-[500px]">
        <div className="bg-muted/50 border-b border-border px-4 py-3 flex items-center gap-2">
          <Terminal className="w-5 h-5 text-muted-foreground" />
          <span className="font-mono text-sm font-medium text-muted-foreground">Execution Log</span>
        </div>
        
        <div 
          ref={consoleRef}
          className="p-4 flex-1 overflow-y-auto font-mono text-sm space-y-3 scroll-smooth"
        >
          {status.findings?.length === 0 && !isFinished && (
            <div className="text-muted-foreground/50 italic">Waiting for findings...</div>
          )}
          
          {status.findings?.map((finding) => (
            <div 
              key={finding.id}
              className={`p-3 rounded-lg border flex flex-col sm:flex-row gap-3 sm:items-start ${
                finding.severity === 'info' || finding.type === 'passed' 
                  ? 'bg-white/5 border-white/10' 
                  : 'bg-red-500/5 border-red-500/20'
              }`}
            >
              <div className="mt-0.5 shrink-0">
                {finding.type === 'passed' ? (
                  <CheckCircle2 className="w-5 h-5 text-green-500" />
                ) : (
                  <Bug className="w-5 h-5 text-red-400" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="font-bold text-foreground truncate">{finding.title}</span>
                  {finding.type !== 'passed' && <SeverityBadge severity={finding.severity} />}
                </div>
                <p className="text-muted-foreground break-words">{finding.description}</p>
                {finding.location && (
                  <p className="text-xs text-muted-foreground/70 mt-2 truncate">
                    <span className="text-primary/70">At:</span> {finding.location}
                  </p>
                )}
              </div>
            </div>
          ))}

          {isFinished && (
            <div className="pt-4 text-primary font-bold text-center">
              [Process Terminated - Status: {status.status.toUpperCase()}]
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
