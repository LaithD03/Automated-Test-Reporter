import { Link } from "wouter";
import {
  Github, Linkedin, Mail, Code2, Shield, Zap,
  GraduationCap, Users, Bug, Star, ExternalLink,
  CheckCircle2, Layers, Globe,
} from "lucide-react";

const SKILLS = [
  "JavaScript", "TypeScript", "Java", "PHP", "C++",
  "HTML", "CSS", "SQL", "React", "Node.js",
];

const QA_SKILLS = [
  "Manual Testing", "Automated Testing", "SDLC", "Test Planning",
  "Bug Reporting", "Accessibility (WCAG)", "Security Testing", "Performance Testing",
];

const TOOL_FEATURES = [
  { icon: Globe, label: "Structure & SEO", desc: "Meta tags, headings, sitemaps, open graph" },
  { icon: Shield, label: "Security", desc: "HTTPS, mixed content, CORS, security headers" },
  { icon: CheckCircle2, label: "Accessibility", desc: "WCAG checks, alt text, ARIA, color contrast" },
  { icon: Zap, label: "Performance", desc: "Load time, external scripts, response codes" },
  { icon: Code2, label: "API Testing", desc: "JSON validity, CORS, rate limits, HTTP methods" },
  { icon: Layers, label: "Multi-page", desc: "Crawls linked pages, external domain detection" },
];

export default function About() {
  return (
    <div className="max-w-4xl mx-auto space-y-16 pb-16">

      {/* ── Hero ── */}
      <section className="text-center space-y-6 pt-8">
        <div className="relative inline-block">
          <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-primary/30 via-primary/10 to-violet-500/20 border border-primary/25 flex items-center justify-center mx-auto shadow-2xl shadow-primary/20">
            <span className="text-4xl font-black text-primary">L</span>
          </div>
          <div className="absolute -bottom-1 -right-1 w-6 h-6 bg-green-500 rounded-full border-2 border-background flex items-center justify-center">
            <div className="w-2 h-2 rounded-full bg-white animate-pulse" />
          </div>
        </div>

        <div>
          <h1 className="text-4xl font-black tracking-tight">Laith Ahmad</h1>
          <p className="text-primary font-semibold mt-1 text-lg">Software Engineer · QA Specialist</p>
          <p className="text-muted-foreground text-sm mt-2 max-w-lg mx-auto leading-relaxed">
            Software Engineering graduate with a passion for quality assurance, web development, and building tools that actually matter.
          </p>
        </div>

        <div className="flex items-center justify-center gap-3">
          <a
            href="https://github.com/LaithD03"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-card border border-border/50 hover:border-primary/40 text-sm font-medium transition-all hover:bg-primary/5"
          >
            <Github className="w-4 h-4" /> GitHub
          </a>
          <a
            href="https://www.linkedin.com/in/laith-dawd-b28826197/"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-card border border-border/50 hover:border-blue-500/40 text-sm font-medium transition-all hover:bg-blue-500/5"
          >
            <Linkedin className="w-4 h-4 text-blue-400" /> LinkedIn
          </a>
          <a
            href="mailto:l.laith03ah@gmail.com"
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-card border border-border/50 hover:border-primary/40 text-sm font-medium transition-all hover:bg-primary/5"
          >
            <Mail className="w-4 h-4" /> Email
          </a>
        </div>
      </section>

      {/* ── About me ── */}
      <section className="bg-card border border-border/50 rounded-2xl p-8 space-y-4">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center">
            <GraduationCap className="w-4 h-4 text-primary" />
          </div>
          <h2 className="text-xl font-bold">About Me</h2>
        </div>
        <p className="text-muted-foreground leading-relaxed">
          I am a Software Engineering graduate with a strong passion for software development, quality assurance, and continuous learning. Throughout my academic journey and personal projects, I have gained hands-on experience in designing, developing, testing, and maintaining software solutions.
        </p>
        <p className="text-muted-foreground leading-relaxed">
          I have a solid understanding of Software Development Life Cycle (SDLC) principles, software testing methodologies, and problem-solving techniques. In addition to technical skills, I have developed leadership and teamwork abilities through co-founding and organizing activities for a university coding club, where I helped students improve their programming and problem-solving skills.
        </p>
        <p className="text-muted-foreground leading-relaxed">
          I am committed to building reliable, user-focused applications and continuously expanding my knowledge of modern software engineering practices. I enjoy tackling challenging problems, learning new technologies, and contributing to projects that create meaningful impact.
        </p>
      </section>

      {/* ── Skills ── */}
      <section className="space-y-6">
        <h2 className="text-xl font-bold flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-violet-500/10 border border-violet-500/20 flex items-center justify-center">
            <Code2 className="w-4 h-4 text-violet-400" />
          </div>
          Technical Skills
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="bg-card border border-border/50 rounded-2xl p-6 space-y-4">
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Languages & Technologies</p>
            <div className="flex flex-wrap gap-2">
              {SKILLS.map(s => (
                <span key={s} className="px-3 py-1.5 rounded-lg bg-primary/8 border border-primary/15 text-sm font-medium text-primary/90">
                  {s}
                </span>
              ))}
            </div>
          </div>

          <div className="bg-card border border-border/50 rounded-2xl p-6 space-y-4">
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">QA & Testing</p>
            <div className="flex flex-wrap gap-2">
              {QA_SKILLS.map(s => (
                <span key={s} className="px-3 py-1.5 rounded-lg bg-green-500/8 border border-green-500/15 text-sm font-medium text-green-400/90">
                  {s}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── Leadership ── */}
      <section className="bg-gradient-to-r from-primary/5 via-violet-500/5 to-background border border-primary/15 rounded-2xl p-8">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0 mt-0.5">
            <Users className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h3 className="font-bold text-lg">University Coding Club — Co-founder</h3>
            <p className="text-muted-foreground text-sm mt-2 leading-relaxed">
              Co-founded and organized a university coding club where I led workshops and activities to help fellow students improve their programming and problem-solving skills. Built a collaborative environment that bridged the gap between academic learning and real-world software development.
            </p>
            <div className="flex flex-wrap gap-2 mt-4">
              {["Leadership", "Teaching", "Community Building", "Mentorship"].map(tag => (
                <span key={tag} className="text-xs px-2.5 py-1 rounded-full border border-primary/20 text-primary/70 bg-primary/5">
                  {tag}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── About this tool ── */}
      <section className="space-y-6">
        <h2 className="text-xl font-bold flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center">
            <Bug className="w-4 h-4 text-cyan-400" />
          </div>
          About This Tool
        </h2>

        <div className="bg-card border border-border/50 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-3">
            <Star className="w-4 h-4 text-primary fill-primary/30" />
            <p className="text-sm font-semibold text-muted-foreground">
              QA Web Tester — an automated quality assurance engine built by Laith Ahmad
            </p>
          </div>
          <p className="text-muted-foreground leading-relaxed text-sm">
            This tool was built to solve a real problem in web development — running comprehensive QA checks on any website instantly, without manual effort. It crawls pages, checks links, tests forms, analyzes security headers, runs accessibility audits, and generates detailed bug reports with severity levels, expected vs actual results, and reproduction steps.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {TOOL_FEATURES.map(({ icon: Icon, label, desc }) => (
            <div key={label} className="bg-card border border-border/50 rounded-xl p-4 space-y-2 hover:border-primary/30 transition-colors">
              <div className="flex items-center gap-2">
                <Icon className="w-4 h-4 text-primary shrink-0" />
                <span className="text-sm font-semibold">{label}</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── CTA ── */}
      <section className="text-center bg-card border border-border/50 rounded-2xl p-10 space-y-4">
        <h2 className="text-2xl font-bold">Ready to test your website?</h2>
        <p className="text-muted-foreground text-sm">Run a full QA sweep in seconds. No setup required.</p>
        <Link
          href="/"
          className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-6 py-3 rounded-xl font-bold hover:bg-primary/90 transition-colors"
        >
          <Bug className="w-4 h-4" />
          Start Testing
          <ExternalLink className="w-3.5 h-3.5 opacity-70" />
        </Link>
      </section>

    </div>
  );
}
