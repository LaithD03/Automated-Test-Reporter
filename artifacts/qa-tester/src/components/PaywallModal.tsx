import { useState } from "react";
import {
  X, Zap, Shield, Check, Play, Star,
  CreditCard, Smartphone, Lock,
} from "lucide-react";

interface PaywallModalProps {
  onUnlock: () => void;
  onClose: () => void;
  issueCount: number;
}

type Step = "choose" | "watching-ad" | "subscribing" | "unlocked";

export function PaywallModal({ onUnlock, onClose, issueCount }: PaywallModalProps) {
  const [step, setStep] = useState<Step>("choose");
  const [adProgress, setAdProgress] = useState(0);
  const [adCountdown, setAdCountdown] = useState(15);
  const [payMethod, setPayMethod] = useState<"apple" | "card">("apple");
  const [cardNum, setCardNum] = useState("");
  const [cardName, setCardName] = useState("");
  const [cardExp, setCardExp] = useState("");
  const [cardCvc, setCardCvc] = useState("");

  function startAd() {
    setStep("watching-ad");
    setAdProgress(0);
    setAdCountdown(15);
    const interval = setInterval(() => {
      setAdProgress(p => {
        const next = p + (100 / 150);
        if (next >= 100) {
          clearInterval(interval);
          setTimeout(onUnlock, 400);
          return 100;
        }
        return next;
      });
      setAdCountdown(c => Math.max(0, c - 1));
    }, 100);
  }

  function handleSubscribe(e: React.FormEvent) {
    e.preventDefault();
    setStep("unlocked");
    setTimeout(onUnlock, 1200);
  }

  if (step === "watching-ad") {
    return (
      <ModalShell onClose={adProgress < 100 ? undefined : onClose}>
        <div className="text-center space-y-6 px-2">
          <div className="w-16 h-16 bg-gradient-to-br from-primary/30 to-violet-500/20 rounded-2xl mx-auto flex items-center justify-center">
            <Play className="w-8 h-8 text-primary fill-current" />
          </div>
          <div>
            <h2 className="text-xl font-bold">Watching ad…</h2>
            <p className="text-muted-foreground text-sm mt-1">
              {adCountdown > 0 ? `${adCountdown}s remaining — stay on this page` : "Almost there!"}
            </p>
          </div>

          {/* Fake ad creative */}
          <div className="bg-card border border-border rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center">
                <Zap className="w-5 h-5 text-white" />
              </div>
              <div className="text-left">
                <p className="font-semibold text-sm">SpeedTest Pro</p>
                <p className="text-xs text-muted-foreground">Sponsor • Advertisement</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground text-left leading-relaxed">
              Boost your website's performance. Real-time monitoring, instant alerts, 99.9% uptime guarantee.
            </p>
            <div className="text-left">
              <button className="text-xs bg-blue-600 hover:bg-blue-500 text-white px-4 py-1.5 rounded-lg font-medium transition-colors">
                Learn More
              </button>
            </div>
          </div>

          {/* Progress bar */}
          <div>
            <div className="h-2 bg-muted rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-primary to-violet-500 rounded-full transition-all"
                style={{ width: `${adProgress}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              {adProgress >= 100 ? "✓ Done! Unlocking report…" : "Please wait for the ad to finish"}
            </p>
          </div>
        </div>
      </ModalShell>
    );
  }

  if (step === "subscribing") {
    return (
      <ModalShell onClose={() => setStep("choose")}>
        <div className="space-y-5">
          <div className="text-center">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary text-xs font-bold mb-3">
              <Star className="w-3 h-3 fill-current" /> Pro Plan — $3 / month
            </div>
            <h2 className="text-xl font-bold">Unlock Full Access</h2>
            <p className="text-sm text-muted-foreground mt-1">Cancel anytime. No hidden fees.</p>
          </div>

          {/* Payment method toggle */}
          <div className="flex rounded-xl border border-border overflow-hidden">
            <button
              onClick={() => setPayMethod("apple")}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-medium transition-colors ${
                payMethod === "apple" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted/30"
              }`}
            >
              <Smartphone className="w-4 h-4" /> Apple / Google Pay
            </button>
            <button
              onClick={() => setPayMethod("card")}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-medium transition-colors ${
                payMethod === "card" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted/30"
              }`}
            >
              <CreditCard className="w-4 h-4" /> Card
            </button>
          </div>

          {payMethod === "apple" ? (
            <div className="space-y-3">
              <button
                onClick={handleSubscribe as any}
                className="w-full bg-black text-white rounded-xl py-3.5 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-zinc-900 transition-colors border border-white/10"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="white">
                  <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.7 9.05 7.42c1.39.07 2.35.78 3.14.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.52-1.31 3.03-2.59 3.97zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/>
                </svg>
                Subscribe with Apple Pay
              </button>
              <button
                onClick={handleSubscribe as any}
                className="w-full bg-white text-black rounded-xl py-3.5 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-gray-100 transition-colors"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                  <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                  <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                  <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                </svg>
                Subscribe with Google Pay
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubscribe} className="space-y-3">
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Card number</label>
                <div className="relative">
                  <input
                    type="text"
                    placeholder="1234 5678 9012 3456"
                    value={cardNum}
                    onChange={e => setCardNum(e.target.value.replace(/\D/g, "").slice(0, 16).replace(/(.{4})/g, "$1 ").trim())}
                    className="w-full bg-card border border-border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary/50 font-mono"
                    required
                    maxLength={19}
                  />
                  <CreditCard className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/40" />
                </div>
              </div>
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Name on card</label>
                <input
                  type="text"
                  placeholder="John Doe"
                  value={cardName}
                  onChange={e => setCardName(e.target.value)}
                  className="w-full bg-card border border-border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary/50"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Expiry</label>
                  <input
                    type="text"
                    placeholder="MM / YY"
                    value={cardExp}
                    onChange={e => {
                      const v = e.target.value.replace(/\D/g, "").slice(0, 4);
                      setCardExp(v.length > 2 ? `${v.slice(0, 2)} / ${v.slice(2)}` : v);
                    }}
                    className="w-full bg-card border border-border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary/50 font-mono"
                    required
                    maxLength={7}
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">CVC</label>
                  <input
                    type="text"
                    placeholder="•••"
                    value={cardCvc}
                    onChange={e => setCardCvc(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    className="w-full bg-card border border-border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary/50 font-mono"
                    required
                    maxLength={4}
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl py-3 font-bold text-sm transition-colors mt-1"
              >
                Subscribe — $3 / month
              </button>
            </form>
          )}

          <div className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground/50">
            <Lock className="w-3 h-3" />
            Secured by Stripe · Cancel anytime
          </div>
        </div>
      </ModalShell>
    );
  }

  if (step === "unlocked") {
    return (
      <ModalShell onClose={onClose}>
        <div className="text-center space-y-4 py-4">
          <div className="w-16 h-16 bg-green-500/10 border border-green-500/20 rounded-full mx-auto flex items-center justify-center">
            <Check className="w-8 h-8 text-green-400" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-green-400">Unlocked!</h2>
            <p className="text-muted-foreground text-sm mt-1">Loading your full report…</p>
          </div>
          <div className="w-8 h-8 border-2 border-green-500/30 border-t-green-400 rounded-full animate-spin mx-auto" />
        </div>
      </ModalShell>
    );
  }

  // ── Default: Choose screen ─────────────────────────────────────────
  const hiddenCount = Math.max(0, issueCount - 3);

  return (
    <ModalShell onClose={onClose}>
      <div className="space-y-6">
        {/* Header */}
        <div className="text-center">
          <div className="w-14 h-14 bg-primary/10 border border-primary/20 rounded-2xl mx-auto flex items-center justify-center mb-4">
            <Shield className="w-7 h-7 text-primary" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">Full Report Locked</h2>
          <p className="text-muted-foreground text-sm mt-2 leading-relaxed max-w-xs mx-auto">
            You're seeing 3 of {issueCount} issues.{" "}
            <span className="text-foreground font-medium">{hiddenCount} more {hiddenCount === 1 ? "finding is" : "findings are"} hidden.</span>{" "}
            Unlock to see the complete bug report.
          </p>
        </div>

        {/* What's locked */}
        <div className="bg-muted/30 rounded-xl p-4 space-y-2.5 border border-border/40">
          {[
            "All detailed findings with severity levels",
            "Expected vs actual for every issue",
            "Step-by-step reproduction steps",
            "CSV / JSON / PDF export",
            "Full category score breakdown",
          ].map(item => (
            <div key={item} className="flex items-center gap-2.5 text-sm">
              <div className="w-4 h-4 rounded-full bg-primary/15 border border-primary/25 flex items-center justify-center shrink-0">
                <Check className="w-2.5 h-2.5 text-primary" />
              </div>
              <span className="text-muted-foreground">{item}</span>
            </div>
          ))}
        </div>

        {/* Options */}
        <div className="grid grid-cols-2 gap-3">
          {/* Watch ad */}
          <button
            onClick={startAd}
            className="flex flex-col items-center gap-3 p-4 rounded-xl border border-border/50 bg-card hover:border-primary/30 hover:bg-primary/5 transition-all group"
          >
            <div className="w-10 h-10 rounded-xl bg-muted/50 group-hover:bg-primary/10 flex items-center justify-center transition-colors">
              <Play className="w-5 h-5 text-muted-foreground group-hover:text-primary transition-colors" />
            </div>
            <div className="text-center">
              <p className="font-semibold text-sm">Watch an Ad</p>
              <p className="text-xs text-muted-foreground mt-0.5">~15 seconds • Free</p>
            </div>
          </button>

          {/* Subscribe */}
          <button
            onClick={() => setStep("subscribing")}
            className="flex flex-col items-center gap-3 p-4 rounded-xl border border-primary/40 bg-primary/5 hover:bg-primary/10 transition-all group relative overflow-hidden"
          >
            <div className="absolute top-2 right-2 text-[9px] font-bold bg-primary text-primary-foreground px-1.5 py-0.5 rounded-full uppercase tracking-wide">
              Best
            </div>
            <div className="w-10 h-10 rounded-xl bg-primary/15 flex items-center justify-center">
              <Star className="w-5 h-5 text-primary fill-primary/30" />
            </div>
            <div className="text-center">
              <p className="font-semibold text-sm text-primary">Go Pro</p>
              <p className="text-xs text-muted-foreground mt-0.5">$3 / month • Unlimited</p>
            </div>
          </button>
        </div>

        {/* Pro benefits */}
        <div className="text-center space-y-1">
          <p className="text-xs text-muted-foreground/60">
            Pro includes · Unlimited full reports · No ads ever · Apple Pay &amp; Google Pay · Cancel anytime
          </p>
        </div>
      </div>
    </ModalShell>
  );
}

function ModalShell({ children, onClose }: { children: React.ReactNode; onClose?: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-background/80 backdrop-blur-md"
        onClick={onClose}
      />

      {/* Card */}
      <div className="relative w-full max-w-sm bg-card border border-border rounded-2xl p-6 shadow-2xl shadow-black/40">
        {onClose && (
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        {children}
      </div>
    </div>
  );
}
