import { AlertCircle } from "lucide-react";
import { Link } from "wouter";

export default function NotFound() {
  return (
    <div className="min-h-[80vh] flex items-center justify-center">
      <div className="text-center space-y-6 max-w-md p-8 bg-card border border-border/50 rounded-2xl shadow-xl">
        <AlertCircle className="w-16 h-16 text-destructive mx-auto" />
        <div>
          <h1 className="text-3xl font-bold mb-2">404 - Not Found</h1>
          <p className="text-muted-foreground">
            The page or test session you're looking for doesn't exist or has been removed.
          </p>
        </div>
        <Link 
          href="/"
          className="inline-flex items-center justify-center px-6 py-3 rounded-xl bg-primary text-primary-foreground font-semibold hover:bg-primary/90 transition-colors"
        >
          Return to Dashboard
        </Link>
      </div>
    </div>
  );
}
