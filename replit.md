# Workspace

## Overview

pnpm workspace monorepo using TypeScript. QA Web Tester — an automated website quality assurance tool that crawls websites, tests buttons/forms/links, and generates professional bug reports.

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
- **Browser automation**: Puppeteer (headless Chrome)
- **Routing**: Wouter

## Application Features

The QA Web Tester allows quality engineers to:
1. Enter any website URL
2. Run automated tests (links, buttons, forms, page structure, console errors)
3. Watch real-time progress as the browser crawls the site
4. View a detailed bug report with severity ratings, expected vs actual, and steps to reproduce

## Structure

```text
artifacts-monorepo/
├── artifacts/
│   ├── api-server/         # Express API server with Puppeteer test engine
│   └── qa-tester/          # React frontend (QA dashboard + live view + bug report)
├── lib/
│   ├── api-spec/           # OpenAPI spec + Orval codegen config
│   ├── api-client-react/   # Generated React Query hooks
│   ├── api-zod/            # Generated Zod schemas from OpenAPI
│   └── db/                 # Drizzle ORM schema + DB connection
├── scripts/                # Utility scripts
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── tsconfig.json
└── package.json
```

## Database Schema

- `sessions` table — test sessions (url, status, progress, stats)
- `findings` table — individual test findings per session (type, severity, title, expected, actual, steps)
- Enums: `session_status`, `finding_type`, `finding_severity`

## API Routes

- `GET /api/healthz` — health check
- `POST /api/sessions` — create test session
- `GET /api/sessions` — list all sessions
- `GET /api/sessions/:id` — get session by ID
- `DELETE /api/sessions/:id` — delete session
- `POST /api/sessions/:id/run` — start test run (async, puppeteer)
- `GET /api/sessions/:id/status` — live status + findings
- `GET /api/sessions/:id/report` — full bug report

## Testing Engine (Puppeteer)

Located in `artifacts/api-server/src/lib/tester.ts`. Tests performed:
1. Page load (HTTP status, load time)
2. Link checking (up to 10 links via HEAD request)
3. Button detection and state analysis
4. Form structure validation (inputs, submit button)
5. Page structure (title, H1, meta description, alt text on images)
6. JavaScript console error detection
7. Navigation element detection

## Key Technical Notes

- `@workspace/api-client-react` uses peer dependencies for React and react-query to avoid duplicate instances
- Puppeteer is externalized in esbuild config (not bundled)
- Frontend uses `dedupe` + `optimizeDeps` in Vite config to prevent React duplication
- framer-motion was removed from pages to prevent "Illegal constructor" errors in iframe environment
