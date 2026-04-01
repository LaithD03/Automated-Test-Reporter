import { useState } from "react";
import { Link } from "wouter";
import { formatDistanceToNow, format } from "date-fns";
import {
  History, Bug, CheckCircle2, XCircle, Loader2, ArrowRight,
  Trash2, Clock, Search, Globe, Code2, Filter, X,
  BarChart2, ChevronDown, ChevronUp, AlertCircle,
} from "lucide-react";
import { useListSessions, useDeleteSession } from "@workspace/api-client-react";
import type { Session } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";

type SessionStatus = "pending" | "running" | "completed" | "failed";
type FilterStatus = "all" | SessionStatus;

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

function guessMode(url: string): "api" | "website" {
  const u = url.toLowerCase();
  if (/\/(api|v\d+|graphql|rest|endpoint)(\/|$|\?)/i.test(u) || u.endsWith(".json")) return "api";
  return "website";
}

function getScore(session: Session): number | null {
  if (session.totalTests == null || session.totalTests === 0) return null;
  const passed = session.passedTests ?? 0;
  return Math.round((passed / session.totalTests) * 100);
}

function scoreColor(score: number) {
  if (score >= 90) return "text-green-400";
  if (score >= 70) return "text-yellow-400";
  if (score >= 50) return "text-orange-400";
  return "text-red-400";
}

export default function HistoryPage() {
  const queryClient = useQueryClient();
  const { data: sessions, isLoading } = useListSessions();
  const deleteSession = useDeleteSession();

  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState<FilterStatus>("all");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");

  const handleDelete = async (e: React.MouseEvent, id: number) => {
    e.preventDefault();
    e.stopPropagation();
    if (confirm("Delete this test session?")) {
      await deleteSession.mutateAsync({ id });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions"] });
    }
  };

  const filtered = (sessions ?? [])
    .filter((s: Session) => {
      if (filterStatus !== "all" && s.status !== filterStatus) return false;
      if (search) {
        const q = search.toLowerCase();
        return s.url.toLowerCase().includes(q) || (s.name ?? "").toLowerCase().includes(q);
      }
      return true;
    })
    .sort((a: Session, b: Session) => {
      const da = new Date(a.createdAt).getTime();
      const db = new Date(b.createdAt).getTime();
      return sortDir === "desc" ? db - da : da - db;
    });

  const statusCounts = (sessions ?? []).reduce((acc: Record<string, number>, s: Session) => {
    acc[s.status] = (acc[s.status] ?? 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const STATUS_TABS: { value: FilterStatus; label: string }[] = [
    { value: "all", label: `All (${sessions?.length ?? 0})` },
    { value: "completed", label: `Passed (${statusCounts["completed"] ?? 0})` },
    { value: "failed", label: `Failed (${statusCounts["failed"] ?? 0})` },
    { value: "running", label: `Running (${statusCounts["running"] ?? 0})` },
    { value: "pending", label: `Pending (${statusCounts["pending"] ?? 0})` },
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* ── Header ── */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold tracking-tight flex items-center gap-3">
            <History className="w-8 h-8 text-primary" />
            Test History
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            All QA test sessions — click any row to view its report.
          </p>
        </div>
        <Link
          href="/"
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors"
        >
          <Bug className="w-4 h-4" />
          New Test
        </Link>
      </div>

      {/* ── Stats Strip ── */}
      {!isLoading && sessions && sessions.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Total Sessions", value: sessions.length, color: "text-foreground" },
            { label: "Completed", value: statusCounts["completed"] ?? 0, color: "text-green-400" },
            { label: "Failed", value: statusCounts["failed"] ?? 0, color: "text-red-400" },
            { label: "In Progress", value: (statusCounts["running"] ?? 0) + (statusCounts["pending"] ?? 0), color: "text-primary" },
          ].map(stat => (
            <div key={stat.label} className="bg-card rounded-xl border border-border/50 p-4 flex flex-col gap-1">
              <span className={`text-2xl font-bold ${stat.color}`}>{stat.value}</span>
              <span className="text-xs text-muted-foreground">{stat.label}</span>
            </div>
          ))}
        </div>
      )}

      {/* ── Filters ── */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            placeholder="Search by URL…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full bg-card border border-border/50 rounded-xl pl-9 pr-4 py-2.5 text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary/50 focus:border-primary/50 transition"
          />
          {search && (
            <button onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <button
          onClick={() => setSortDir(d => d === "desc" ? "asc" : "desc")}
          className="flex items-center gap-1.5 px-4 py-2.5 bg-card border border-border/50 rounded-xl text-sm text-muted-foreground hover:text-foreground hover:border-primary/30 transition-colors"
        >
          <Clock className="w-4 h-4" />
          Date {sortDir === "desc" ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
        </button>
      </div>

      {/* ── Status tabs ── */}
      <div className="flex gap-2 flex-wrap">
        {STATUS_TABS.map(tab => (
          <button
            key={tab.value}
            onClick={() => setFilterStatus(tab.value)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
              filterStatus === tab.value
                ? "bg-primary/10 border-primary/40 text-primary"
                : "bg-card border-border/50 text-muted-foreground hover:border-primary/20 hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
        {(search || filterStatus !== "all") && (
          <button
            onClick={() => { setSearch(""); setFilterStatus("all"); }}
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-border/50 bg-card text-muted-foreground hover:text-red-400 hover:border-red-500/20 transition-all flex items-center gap-1"
          >
            <Filter className="w-3 h-3" />
            Clear filters
          </button>
        )}
      </div>

      {/* ── Session list ── */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} className="h-20 bg-card rounded-xl border border-border/50 animate-pulse" />
          ))}
        </div>
      ) : sessions?.length === 0 ? (
        <div className="text-center py-20 bg-card rounded-2xl border border-border/50 border-dashed">
          <Bug className="w-12 h-12 text-muted-foreground/20 mx-auto mb-4" />
          <p className="font-semibold text-muted-foreground">No test sessions yet</p>
          <p className="text-sm text-muted-foreground/60 mt-1 mb-6">Run your first test to see results here.</p>
          <Link href="/" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
            <Bug className="w-4 h-4" /> Start Testing
          </Link>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 bg-card rounded-2xl border border-border/50 border-dashed">
          <AlertCircle className="w-10 h-10 text-muted-foreground/20 mx-auto mb-3" />
          <p className="font-semibold text-muted-foreground">No sessions match your filters</p>
          <button onClick={() => { setSearch(""); setFilterStatus("all"); }} className="mt-3 text-sm text-primary hover:underline">
            Clear filters
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((session: Session) => {
            const st = session.status as SessionStatus;
            const isApi = guessMode(session.url) === "api";
            const hostname = (() => { try { return new URL(session.url).hostname; } catch { return session.url; } })();
            const score = getScore(session);
            const href = st === "completed" ? `/sessions/${session.id}/report` : `/sessions/${session.id}`;

            const statusIcon = {
              completed: <CheckCircle2 className="w-5 h-5 text-green-500 shrink-0" />,
              failed: <XCircle className="w-5 h-5 text-red-500 shrink-0" />,
              running: <Loader2 className="w-5 h-5 text-primary animate-spin shrink-0" />,
              pending: <div className="w-5 h-5 rounded-full border-2 border-muted-foreground/40 shrink-0" />,
            }[st];

            return (
              <Link key={session.id} href={href}>
                <div className="group bg-card rounded-xl border border-border/50 hover:border-primary/30 px-5 py-4 flex items-center gap-4 transition-all hover:shadow-md hover:shadow-primary/5 cursor-pointer">

                  {/* Status icon */}
                  {statusIcon}

                  {/* URL + meta */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm truncate">{hostname}</span>
                      <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border shrink-0 ${
                        isApi
                          ? "text-violet-400 bg-violet-500/10 border-violet-500/20"
                          : "text-cyan-400 bg-cyan-500/10 border-cyan-500/10"
                      }`}>
                        {isApi ? "API" : "WEB"}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground font-mono truncate mt-0.5">{cleanUrl(session.url)}</p>
                  </div>

                  {/* Stats */}
                  {session.totalTests != null && session.totalTests > 0 ? (
                    <div className="hidden sm:flex items-center gap-4 text-xs shrink-0">
                      <span className="text-muted-foreground">{session.totalTests} checks</span>
                      <span className="text-green-400">{session.passedTests ?? 0} passed</span>
                      {(session.failedTests ?? 0) > 0 && (
                        <span className="text-red-400">{session.failedTests} issues</span>
                      )}
                    </div>
                  ) : (
                    <div className="hidden sm:block text-xs text-muted-foreground/40 shrink-0 capitalize">{st}</div>
                  )}

                  {/* Score */}
                  {score !== null && (
                    <div className={`hidden md:block text-xl font-bold shrink-0 w-12 text-right ${scoreColor(score)}`}>
                      {score}
                    </div>
                  )}

                  {/* Date */}
                  <div className="hidden lg:flex items-center gap-1 text-xs text-muted-foreground shrink-0 w-28 justify-end" title={format(new Date(session.createdAt), "PPpp")}>
                    <Clock className="w-3 h-3" />
                    {formatDistanceToNow(new Date(session.createdAt), { addSuffix: true })}
                  </div>

                  {/* CTA */}
                  <span className="shrink-0 text-sm font-medium text-primary flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    {st === "completed" ? "Report" : st === "running" ? "Live" : "Open"}
                    <ArrowRight className="w-4 h-4" />
                  </span>

                  {/* Delete */}
                  <button
                    onClick={(e) => handleDelete(e, session.id)}
                    className="shrink-0 p-1.5 rounded-lg text-muted-foreground hover:text-red-400 hover:bg-red-500/10 opacity-0 group-hover:opacity-100 transition-all"
                    title="Delete session"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </Link>
            );
          })}
          <p className="text-xs text-center text-muted-foreground/40 pt-2">
            {filtered.length} session{filtered.length !== 1 ? "s" : ""} shown
            {filtered.length !== sessions?.length && ` (${sessions?.length} total)`}
          </p>
        </div>
      )}
    </div>
  );
}
