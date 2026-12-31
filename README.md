# HSE Incident Reporting

A full-stack HSE incident reporting app for **workers**, **HSE**, and **managers**. Workers report unsafe findings and incidents, HSE triages them through a status workflow and records corrective actions, and managers monitor everything read-only. The responsive web app is installable as a PWA for mobile use.

See [docs/spec.md](docs/spec.md) for the short specification and [docs/todo.md](docs/todo.md) for the implementation checklist.

## Demo accounts

Password for all accounts: `demo1234`

| Role | Email | Can do |
| --- | --- | --- |
| Worker | `worker@hse.local` | Create reports, view/edit own reports while submitted, view own dashboard |
| HSE | `hse@hse.local` | View/create/edit all reports, change status, manage corrective actions, view all dashboards |
| Manager | `manager@hse.local` | View all reports and dashboards (read-only) |

The default database is seeded with demo users and sample reports on first start (`data/hse.sqlite`). Delete that file to reset the demo data.

## Run locally

Requires Node.js 24+ (uses the built-in `node:sqlite` module) and pnpm.

```bash
pnpm install
pnpm dev
```

Open http://localhost:5173. The API runs on http://localhost:8787 and Vite proxies `/api` to it.

## Test

```bash
pnpm test
```

- API integration tests: auth/sessions, role permissions, validation, status workflow, dashboard aggregation/filters, seed data, static serving and security headers.
- Web unit tests: escaping, labels/formatting, datetime conversion, and role permission helpers.

## Production

```bash
pnpm build
pnpm start
```

Open http://localhost:8787. The Node API serves the built web app from `apps/web/dist`, including the PWA manifest, service worker, and icons.

Environment variables: `PORT` (default `8787`), `HOST` (default `0.0.0.0`), `DB_PATH` (default `data/hse.sqlite`), `STATIC_DIR` (default `apps/web/dist`), `COOKIE_SECURE=true` when serving over HTTPS.

### Docker / Compose

```bash
docker compose up --build
```

Open http://localhost:8787. SQLite data is stored in the `hse-data` volume mounted at `/data`; the image includes a health check against `/api/health`.

## Project layout

```text
apps/api/               Node HTTP API, SQLite schema, report service, tests
apps/web/               Vite PWA frontend (Bootstrap, ECharts), tests
apps/monthly-dashboard/ Previous monthly responses dashboard (kept intact)
docs/spec.md            Concise spec
docs/todo.md            Checklist
Dockerfile, compose.yaml
```

## API overview

All routes are under `/api`. Authentication uses an HttpOnly session cookie.

| Method | Route | Access |
| --- | --- | --- |
| `GET` | `/health` | Public |
| `POST` | `/auth/login`, `/auth/logout` | Public |
| `GET` | `/auth/me`, `/meta` | Signed in |
| `GET` | `/reports`, `/reports/:id` | Worker (own only), HSE, Manager |
| `POST` | `/reports` | Worker, HSE |
| `PATCH` | `/reports/:id` | Worker (own, `submitted` only), HSE |
| `POST` | `/reports/:id/status` | HSE only |
| `GET` | `/dashboard` | Signed in, scoped by role |

The legacy monthly responses dashboard is still available with `pnpm dev:monthly`; see its original upload/chart flow in `apps/monthly-dashboard`.
