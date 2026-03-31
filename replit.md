# Workspace

## Overview

pnpm workspace monorepo using TypeScript. **QA Web Tester** — an automated quality assurance tool for Laith (QA engineer) that tests websites and API endpoints, then generates detailed professional bug reports.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod, drizzle-zod
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (ESM bundle)
- **Frontend**: React 19 + Vite + Tailwind CSS v4
- **HTTP**: Node's native `https.request` / `http.request` (no Puppeteer; Puppeteer was removed)
- **HTML parsing**: Cheerio
- **Routing**: Wouter

## Application Features

1. **Auto-detection**: HEAD probe checks Content-Type to decide Website vs API mode; URL patterns (`/api/`, `.json`, etc.) also trigger API mode
2. **Website testing** (40+ checks across 3 phases):
   - Phase 1: Full suite on main page (structure, accessibility, security, performance, links, forms)
   - Phase 2: Up to 4 internal pages deep-crawled
   - Phase 3: Up to 2 external sites checked
   - Checks include: duplicate IDs, heading hierarchy, ARIA, OG tags, generic link text, mixed content, noindex, password autocomplete, CSP, X-Frame-Options, HSTS, etc.
3. **API endpoint testing** (12 checks): status codes, response time, HTTPS, Content-Type, JSON validity, CORS (with Origin header probe), OPTIONS preflight, HSTS, rate limiting, caching, server info disclosure
4. **Live session view**: sandboxed proxy iframe renders actual site while crawler moves between pages; real browser chrome mock with URL bar
5. **Report UI**: Score 0–100, severity distribution bar, 6 category score cards (click-to-filter), per-site breakdown, expandable findings with expected/actual/steps, copy-to-clipboard per finding
6. **Exports**: CSV, JSON, PDF download buttons
7. **URL history**: localStorage (`"qa-url-history"`, max 8 entries) with API/Web badges, auto-deduplication, dropdown suggestions

## Structure

```text
artifacts-monorepo/
├── artifacts/
│   ├── api-server/         # Express API + test engines
│   │   └── src/lib/
│   │       ├── tester.ts   # Website crawler (cheerio + https.request)
│   │       └── apiTester.ts # API endpoint tester
│   └── qa-tester/          # React frontend
│       └── src/pages/
│           ├── Dashboard.tsx   # URL input + session history
│           ├── SessionLive.tsx # Real-time progress + proxy iframe
│           └── Report.tsx      # Bug report with exports
├── lib/
│   ├── api-spec/           # OpenAPI spec + Orval codegen config
│   ├── api-client-react/   # Generated React Query hooks
│   ├── api-zod/            # Generated Zod schemas
│   └── db/                 # Drizzle ORM schema + DB connection
└── ...
```

## Database Schema

- `sessions` table — test sessions (url, status, progress, currentStep, stats, mode)
- `findings` table — individual findings per session (type, severity, title, expected, actual, steps, location, findingKey)
- Enums: `session_status`, `finding_type`, `finding_severity`

## API Routes

- `GET /api/healthz` — health check
- `POST /api/sessions` — create test session
- `GET /api/sessions` — list all sessions
- `GET /api/sessions/:id` — get session by ID
- `DELETE /api/sessions/:id` — delete session
- `POST /api/sessions/:id/run` — start test run (async)
- `GET /api/sessions/:id/status` — live status + progress
- `GET /api/sessions/:id/report` — full bug report with findings
- `GET /api/proxy?url=...` — proxy HTML for live iframe preview

## Key Technical Notes

- Node's native `fetch` fails in Replit TLS proxy — MUST use `https.request`/`http.request` with `rejectUnauthorized: false` for all outbound HTTP
- Puppeteer is FULLY REMOVED — use cheerio + node http/https only
- `framer-motion` causes "Illegal constructor" in Replit iframe — do not use
- Deep imports from `@workspace/api-client-react/src/...` cause duplicate React — always import from package root
- Proxy iframe sandbox: `sandbox="allow-scripts"` only (NOT `allow-same-origin`)
- API CORS check sends `Origin: https://qa-tester.example.com` header to trigger CORS response headers
- Category scoring derived at runtime from `findingKey` field (no DB column)
- Polling interval: 1000ms while running/pending
- Codegen: `pnpm --filter @workspace/api-spec run codegen`
- `zod` (not `zod/v4`) in server routes
