import { useState } from "react";
import { useLocation, Link } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { formatDistanceToNow } from "date-fns";
import { Play, Globe, CheckCircle2, XCircle, Loader2, ArrowRight, Trash2, History, Bug } from "lucide-react";

import { useCreateSession, useRunSession, useListSessions, useDeleteSession } from "@workspace/api-client-react";
import type { Session } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";

type SessionStatus = "pending" | "running" | "completed" | "failed";

const formSchema = z.object({
  url: z.string().url("Please enter a valid URL (e.g., https://example.com)"),
  name: z.string().optional(),
});

export default function Dashboard() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  
  const createSession = useCreateSession();
  const runSession = useRunSession();
  const deleteSession = useDeleteSession();
  
  const { data: sessions, isLoading: sessionsLoading } = useListSessions();

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      url: "",
      name: "",
    },
  });

  const onSubmit = async (values: z.infer<typeof formSchema>) => {
    try {
      const session = await createSession.mutateAsync({ data: values });
      await runSession.mutateAsync({ id: session.id });
      setLocation(`/sessions/${session.id}`);
    } catch (error) {
      console.error("Failed to start session:", error);
    }
  };

  const handleDelete = async (id: number) => {
    if (confirm("Are you sure you want to delete this test session?")) {
      await deleteSession.mutateAsync({ id });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions"] });
    }
  };

  const getStatusIcon = (status: SessionStatus) => {
    switch (status) {
      case 'completed': return <CheckCircle2 className="w-5 h-5 text-green-500" />;
      case 'failed': return <XCircle className="w-5 h-5 text-red-500" />;
      case 'running': return <Loader2 className="w-5 h-5 text-primary animate-spin" />;
      default: return <div className="w-5 h-5 rounded-full border-2 border-muted-foreground/50" />;
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-12">
      <section className="text-center space-y-6 py-12">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-sm font-medium border border-primary/20">
          <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
          Automated QA Engine v1.0
        </div>
        
        <h1 className="text-4xl md:text-6xl font-bold tracking-tight text-transparent bg-clip-text bg-gradient-to-br from-white to-white/50">
          Test any website, instantly.
        </h1>
        
        <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
          Enter a URL and our engine will crawl, click, and analyze your application to generate a comprehensive bug report in seconds.
        </p>

        <form 
          onSubmit={form.handleSubmit(onSubmit)} 
          className="max-w-2xl mx-auto mt-8 bg-card border border-border/50 rounded-2xl p-2 shadow-2xl shadow-black/50 flex flex-col md:flex-row gap-2 relative z-10"
        >
          <div className="flex-1 relative flex items-center bg-background rounded-xl border border-border focus-within:border-primary/50 focus-within:ring-1 focus-within:ring-primary/25 transition-all">
            <Globe className="absolute left-4 w-5 h-5 text-muted-foreground" />
            <input
              {...form.register("url")}
              placeholder="https://your-staging-site.com"
              className="w-full bg-transparent border-none py-4 pl-12 pr-4 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-0 font-mono"
            />
          </div>
          <button
            type="submit"
            disabled={createSession.isPending || runSession.isPending}
            className="bg-primary text-primary-foreground hover:bg-primary/90 px-8 py-4 rounded-xl font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            {createSession.isPending || runSession.isPending ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                Initializing...
              </>
            ) : (
              <>
                <Play className="w-5 h-5 fill-current" />
                Run Tests
              </>
            )}
          </button>
        </form>
        {form.formState.errors.url && (
          <p className="text-red-400 text-sm mt-2">{form.formState.errors.url.message}</p>
        )}
      </section>

      <section className="space-y-6">
        <div className="flex items-center justify-between border-b border-border/50 pb-4">
          <h2 className="text-xl font-semibold flex items-center gap-2">
            <History className="w-5 h-5 text-muted-foreground" />
            Recent Test Sessions
          </h2>
        </div>

        {sessionsLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-40 bg-card rounded-xl border border-border/50 animate-pulse" />
            ))}
          </div>
        ) : sessions?.length === 0 ? (
          <div className="text-center py-12 bg-card rounded-2xl border border-border/50 border-dashed">
            <Bug className="w-12 h-12 text-muted-foreground/30 mx-auto mb-4" />
            <p className="text-muted-foreground">No test sessions yet. Start your first test above.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sessions?.map((session: Session) => (
              <div 
                key={session.id} 
                className="group bg-card rounded-xl border border-border/50 hover:border-primary/30 p-5 flex flex-col justify-between transition-all hover:shadow-lg hover:shadow-primary/5 relative"
              >
                <button 
                  onClick={() => handleDelete(session.id)}
                  className="absolute top-4 right-4 p-2 rounded-lg text-muted-foreground hover:text-red-400 hover:bg-red-500/10 opacity-0 group-hover:opacity-100 transition-all"
                  title="Delete Session"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    {getStatusIcon(session.status as SessionStatus)}
                    <span className="text-sm font-medium capitalize text-muted-foreground">
                      {session.status}
                    </span>
                  </div>
                  
                  <div>
                    <h3 className="font-semibold text-lg truncate pr-8" title={session.name || session.url}>
                      {session.name || (() => { try { return new URL(session.url).hostname; } catch { return session.url; } })()}
                    </h3>
                    <p className="text-sm text-muted-foreground font-mono truncate" title={session.url}>
                      {session.url}
                    </p>
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-between">
                  <div className="text-xs text-muted-foreground">
                    {formatDistanceToNow(new Date(session.createdAt), { addSuffix: true })}
                  </div>
                  
                  <Link 
                    href={session.status === 'completed' ? `/sessions/${session.id}/report` : `/sessions/${session.id}`}
                    className="text-sm font-medium text-primary hover:text-primary/80 flex items-center gap-1"
                  >
                    {session.status === 'completed' ? 'View Report' : 'View Live'}
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
