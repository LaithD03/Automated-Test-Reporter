import { useState, useEffect, useRef } from "react";
import { useLocation, Link } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { formatDistanceToNow } from "date-fns";
import {
  Play, Globe, CheckCircle2, XCircle, Loader2, ArrowRight, Trash2,
  History, Bug, Clock, X, Code2, Monitor, ChevronDown,
} from "lucide-react";
import { useCreateSession, useRunSession, useListSessions, useDeleteSession } from "@workspace/api-client-react";
import type { Session } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";

const LS_HISTORY_KEY = "qa-url-history";
const MAX_HISTORY = 8;

type SessionStatus = "pending" | "running" | "completed" | "failed";
type TestMode = "auto" | "website" | "api";

const formSchema = z.object({
  url: z.string().url("Please enter a valid URL (e.g., https://example.com)"),
});

function loadHistory(): string[] {
  try { return JSON.parse(localStorage.getItem(LS_HISTORY_KEY) || "[]"); }
  catch { return []; }
}

function saveHistory(url: string) {
  const prev = loadHistory();
  const next = [url, ...prev.filter(u => u !== url)].slice(0, MAX_HISTORY);
  localStorage.setItem(LS_HISTORY_KEY, JSON.stringify(next));
}

function removeFromHistory(url: string) {
  const prev = loadHistory();
  localStorage.setItem(LS_HISTORY_KEY, JSON.stringify(prev.filter(u => u !== url)));
}

const TRACKING_PARAMS = ["fbclid", "gclid", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "_ga", "igsh", "aem_"];
function cleanUrl(raw: string): string {
  try {
    const u = new URL(raw);
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.some(t => key.toLowerCase().startsWith(t))) u.searchParams.delete(key);
    }
    return u.toString().replace(/\?$/, "");
  } catch { return raw; }
}

function guessMode(url: string): TestMode {
  if (!url) return "auto";
  const u = url.toLowerCase();
  if (/\/(api|v\d+|graphql|rest|endpoint)(\/|$|\?)/i.test(u) || u.endsWith(".json")) return "api";
  return "website";
}

export default function Dashboard() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);

  const [urlHistory, setUrlHistory] = useState<string[]>(() => loadHistory());
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [inputVal, setInputVal] = useState("");
  const [detectedMode, setDetectedMode] = useState<TestMode>("auto");

  const createSession = useCreateSession();
  const runSession = useRunSession();
  const deleteSession = useDeleteSession();
  const { data: sessions, isLoading: sessionsLoading } = useListSessions();

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { url: "" },
  });

  const watchedUrl = form.watch("url");

  useEffect(() => {
    setInputVal(watchedUrl);
    setDetectedMode(guessMode(watchedUrl));
  }, [watchedUrl]);

  const filteredSuggestions = urlHistory.filter(u =>
    !inputVal || u.toLowerCase().includes(inputVal.toLowerCase())
  );

  const onSubmit = async (values: z.infer<typeof formSchema>) => {
    try {
      saveHistory(values.url);
      setUrlHistory(loadHistory());
      setShowSuggestions(false);
      const session = await createSession.mutateAsync({ data: { url: values.url } });
      await runSession.mutateAsync({ id: session.id });
      setLocation(`/sessions/${session.id}`);
    } catch (error) {
      console.error("Failed to start session:", error);
    }
  };

  const handleDelete = async (id: number) => {
    if (confirm("Delete this test session?")) {
      await deleteSession.mutateAsync({ id });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions"] });
    }
  };

  const selectSuggestion = (url: string) => {
    form.setValue("url", url, { shouldValidate: true });
    setInputVal(url);
    setShowSuggestions(false);
    inputRef.current?.focus();
  };

  const deleteSuggestion = (e: React.MouseEvent, url: string) => {
    e.stopPropagation();
    removeFromHistory(url);
    setUrlHistory(loadHistory());
  };

  const getStatusIcon = (status: SessionStatus) => {
    switch (status) {
      case "completed": return <CheckCircle2 className="w-5 h-5 text-green-500" />;
      case "failed": return <XCircle className="w-5 h-5 text-red-500" />;
      case "running": return <Loader2 className="w-5 h-5 text-primary animate-spin" />;
      default: return <div className="w-5 h-5 rounded-full border-2 border-muted-foreground/50" />;
    }
  };

  const getStatusColor = (status: SessionStatus) =>
    status === "completed" ? "text-green-400" :
    status === "failed" ? "text-red-400" :
    status === "running" ? "text-primary" : "text-muted-foreground";

  const isLoading = createSession.isPending || runSession.isPending;

  const modeBadge = detectedMode === "api"
    ? { label: "API Endpoint detected", Icon: Code2, color: "text-violet-400 bg-violet-500/10 border-violet-500/20" }
    : detectedMode === "website"
    ? { label: "Website detected", Icon: Monitor, color: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20" }
    : null;

  return (
    <div className="max-w-5xl mx-auto space-y-12">
      {/* ── Hero ── */}
      <section className="text-center space-y-6 py-10">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-sm font-medium border border-primary/20">
          <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
          Automated QA Engine v1.0
        </div>

        <h1 className="text-4xl md:text-6xl font-bold tracking-tight text-transparent bg-clip-text bg-gradient-to-br from-white to-white/50">
          Test any website, instantly.
        </h1>

        <p className="text-muted-foreground max-w-xl mx-auto text-base leading-relaxed">
          Enter a URL — website or API endpoint. The engine auto-detects the type and runs a full QA sweep, generating a detailed bug report.
        </p>

        {/* ── Form ── */}
        <div className="max-w-2xl mx-auto mt-8 space-y-2 relative z-10">
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="bg-card border border-border/50 rounded-2xl p-2 shadow-2xl shadow-black/50 flex flex-col md:flex-row gap-2"
          >
            <div className="flex-1 relative">
              <div className="flex items-center bg-background rounded-xl border border-border focus-within:border-primary/50 focus-within:ring-1 focus-within:ring-primary/25 transition-all overflow-hidden">
                <Globe className="absolute left-4 w-5 h-5 text-muted-foreground pointer-events-none z-10" />
                <input
                  ref={inputRef}
                  {...form.register("url")}
                  onChange={(e) => {
                    form.setValue("url", e.target.value, { shouldValidate: false });
                    setInputVal(e.target.value);
                    setDetectedMode(guessMode(e.target.value));
                    setShowSuggestions(true);
                  }}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                  placeholder="https://your-site.com  or  https://api.yoursite.com/v1/users"
                  className="w-full bg-transparent border-none py-4 pl-12 pr-10 text-foreground placeholder:text-muted-foreground/50 focus:outline-none font-mono text-sm"
                  autoComplete="off"
                />
                {inputVal && (
                  <button
                    type="button"
                    onClick={() => { form.setValue("url", ""); setInputVal(""); setShowSuggestions(false); }}
                    className="absolute right-3 p-1 text-muted-foreground/50 hover:text-muted-foreground transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* URL history dropdown */}
              {showSuggestions && filteredSuggestions.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1.5 bg-card border border-border rounded-xl shadow-2xl overflow-hidden z-50">
                  <div className="px-3 py-1.5 text-[10px] font-bold text-muted-foreground/50 uppercase tracking-wider flex items-center gap-1.5 border-b border-border/50">
                    <History className="w-3 h-3" /> Recent URLs
                  </div>
                  {filteredSuggestions.map((url) => {
                    const mode = guessMode(url);
                    return (
                      <div
                        key={url}
                        onClick={() => selectSuggestion(url)}
                        className="flex items-center gap-3 px-3 py-2.5 hover:bg-muted/40 cursor-pointer transition-colors group border-b border-border/20 last:border-none"
                      >
                        {mode === "api"
                          ? <Code2 className="w-4 h-4 text-violet-400 shrink-0" />
                          : <Globe className="w-4 h-4 text-cyan-400 shrink-0" />
                        }
                        <span className="flex-1 font-mono text-sm truncate text-muted-foreground group-hover:text-foreground">
                          {url}
                        </span>
                        <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                          mode === "api" ? "text-violet-400 bg-violet-500/10 border-violet-500/20" : "text-cyan-400 bg-cyan-500/10 border-cyan-500/20"
                        }`}>
                          {mode}
                        </span>
                        <button
                          onClick={(e) => deleteSuggestion(e, url)}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-muted text-muted-foreground hover:text-red-400 transition-all"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="bg-primary text-primary-foreground hover:bg-primary/90 px-8 py-4 rounded-xl font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isLoading ? (
                <><Loader2 className="w-5 h-5 animate-spin" />Initializing...</>
              ) : (
                <><Play className="w-5 h-5 fill-current" />Run Tests</>
              )}
            </button>
          </form>

          {/* Mode badge */}
          {modeBadge && !form.formState.errors.url && (
            <div className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border font-medium ${modeBadge.color}`}>
              <modeBadge.Icon className="w-3 h-3" />
              {modeBadge.label} — engine will run {detectedMode === "api" ? "API endpoint" : "website"} checks
            </div>
          )}

          {form.formState.errors.url && (
            <p className="text-red-400 text-sm">{form.formState.errors.url.message}</p>
          )}
        </div>

        {/* What gets tested */}
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-muted-foreground/60 max-w-2xl mx-auto pt-2">
          {["Structure & SEO", "Accessibility (WCAG)", "Security headers", "Broken links", "Forms & buttons", "API: CORS, rate limits, JSON validity"].map(f => (
            <span key={f} className="flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3 text-green-500/50" /> {f}
            </span>
          ))}
        </div>
      </section>

      {/* ── Recent Sessions ── */}
      <section className="space-y-5">
        <div className="flex items-center justify-between border-b border-border/50 pb-4">
          <h2 className="text-xl font-semibold flex items-center gap-2">
            <History className="w-5 h-5 text-muted-foreground" />
            Recent Test Sessions
          </h2>
          {sessions && sessions.length > 0 && (
            <span className="text-xs text-muted-foreground">{sessions.length} session{sessions.length !== 1 ? "s" : ""}</span>
          )}
        </div>

        {sessionsLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-40 bg-card rounded-xl border border-border/50 animate-pulse" />
            ))}
          </div>
        ) : sessions?.length === 0 ? (
          <div className="text-center py-16 bg-card rounded-2xl border border-border/50 border-dashed">
            <Bug className="w-12 h-12 text-muted-foreground/20 mx-auto mb-4" />
            <p className="font-semibold text-muted-foreground">No test sessions yet</p>
            <p className="text-sm text-muted-foreground/60 mt-1">Enter a URL above and hit Run Tests to get started.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sessions?.map((session: Session) => {
              const st = session.status as SessionStatus;
              const hostname = (() => { try { return new URL(session.url).hostname; } catch { return session.url; } })();
              const isApi = guessMode(session.url) === "api";

              return (
                <div
                  key={session.id}
                  className="group bg-card rounded-xl border border-border/50 hover:border-primary/30 p-5 flex flex-col justify-between transition-all hover:shadow-lg hover:shadow-primary/5 relative"
                >
                  <button
                    onClick={() => handleDelete(session.id)}
                    className="absolute top-3.5 right-3.5 p-1.5 rounded-lg text-muted-foreground hover:text-red-400 hover:bg-red-500/10 opacity-0 group-hover:opacity-100 transition-all"
                    title="Delete session"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>

                  <div className="space-y-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      {getStatusIcon(st)}
                      <span className={`text-xs font-bold capitalize ${getStatusColor(st)}`}>{st}</span>
                      <span className={`ml-auto text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                        isApi ? "text-violet-400 bg-violet-500/10 border-violet-500/20" : "text-cyan-400/70 bg-cyan-500/5 border-cyan-500/10"
                      }`}>
                        {isApi ? "API" : "Web"}
                      </span>
                    </div>

                    <div>
                      <h3 className="font-semibold text-base truncate pr-6" title={hostname}>
                        {hostname}
                      </h3>
                      <p className="text-xs text-muted-foreground font-mono truncate mt-0.5" title={session.url}>
                        {cleanUrl(session.url)}
                      </p>
                    </div>

                    {session.totalTests != null && session.totalTests > 0 && (
                      <div className="flex items-center gap-3 text-xs">
                        <span className="text-muted-foreground">{session.totalTests} checks</span>
                        {session.passedTests != null && (
                          <span className="text-green-400">{session.passedTests} passed</span>
                        )}
                        {session.failedTests != null && session.failedTests > 0 && (
                          <span className="text-red-400">{session.failedTests} issues</span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mt-5 flex items-center justify-between">
                    <div className="text-xs text-muted-foreground flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatDistanceToNow(new Date(session.createdAt), { addSuffix: true })}
                    </div>
                    <Link
                      href={st === "completed" ? `/sessions/${session.id}/report` : `/sessions/${session.id}`}
                      className="text-sm font-medium text-primary hover:text-primary/80 flex items-center gap-1 transition-colors"
                    >
                      {st === "completed" ? "View Report" : st === "running" ? "Watch Live" : "Open"}
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
