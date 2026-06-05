import { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Activity, Bug, History, User } from "lucide-react";

export function Layout({ children }: { children: ReactNode }) {
  const [location] = useLocation();

  return (
    <div className="min-h-screen flex flex-col bg-background">
      {/* Background ambient light — clipped to its own container so it never bleeds */}
      <div className="absolute top-0 left-0 right-0 h-[420px] overflow-hidden pointer-events-none">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[1100px] h-[420px] opacity-[0.18] bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-primary/50 via-background to-background" />
      </div>

      <header className="sticky top-0 z-40 w-full border-b border-border/50 bg-background/80 backdrop-blur-md">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 group">
            <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary group-hover:bg-primary/20 transition-colors">
              <Activity className="w-5 h-5" />
            </div>
            <span className="font-bold text-lg tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white to-white/70">
              QA Web Tester
            </span>
          </Link>

          <nav className="flex items-center gap-6 text-sm font-medium text-muted-foreground">
            <Link
              href="/"
              className={`hover:text-foreground transition-colors flex items-center gap-2 ${location === "/" ? "text-primary" : ""}`}
            >
              <Bug className="w-4 h-4" />
              New Test
            </Link>
            <Link
              href="/history"
              className={`hover:text-foreground transition-colors flex items-center gap-2 ${location === "/history" ? "text-primary" : ""}`}
            >
              <History className="w-4 h-4" />
              History
            </Link>
            <Link
              href="/about"
              className={`hover:text-foreground transition-colors flex items-center gap-2 ${location === "/about" ? "text-primary" : ""}`}
            >
              <User className="w-4 h-4" />
              About
            </Link>
          </nav>
        </div>
      </header>

      {/* No z-index on main — avoids creating a stacking context that would trap modals */}
      <main className="flex-1 container mx-auto px-4 py-8 relative">
        {children}
      </main>

      <footer className="border-t border-border/50 py-6 text-center text-sm text-muted-foreground">
        <div className="container mx-auto flex items-center justify-between opacity-50">
          <p>© {new Date().getFullYear()} QA Test Engine</p>
          <div className="flex items-center gap-1">
            <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
            System Online
          </div>
        </div>
      </footer>
    </div>
  );
}
