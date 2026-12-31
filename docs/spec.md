# HSE Incident Reporting — Spec

Workers report unsafe findings/incidents, HSE triages and closes them, and managers monitor all activity. The web app is responsive and installable as a PWA for mobile use.

## Roles and permissions

| Capability | Worker | HSE | Manager |
| --- | --- | --- | --- |
| Create a report | Yes | Yes | No |
| View reports | Own only | All | All |
| Edit report details | Own, while `submitted` | All | No |
| Change status / set corrective action, PIC, due date | No | Yes | No |
| Dashboard scope | Own reports | All reports | All reports |

## Report fields

| Field | Rules |
| --- | --- |
| `judul`, `deskripsi` | Required title and description |
| `temuan` | Required: `Unsafe Action`, `Unsafe Condition`, `Near Miss`, or `Other` |
| `lokasi_kerja` | Required: `Fuel Terminal`, `Integrated Terminal`, `Kantor Unit`, `Workshop`, or `Warehouse` |
| `division` | Required: `Operations`, `Maintenance`, `Engineering`, `HSE`, or `Administration` |
| `severity` | Required: `Low`, `Medium`, `High`, or `Critical` |
| `incident_at` | Required ISO date/time of the incident |
| `status` | System-managed; starts as `submitted` |
| `tindakan_perbaikan`, `pic`, `due_date` | HSE-managed corrective action details (optional until set) |
| `id`, `report_no`, `reporter`, timestamps | System-generated |

## Status workflow

Statuses: `submitted` → `in_review` → `action_required` → `closed`, plus `rejected`.

HSE-only transitions: `submitted → in_review | rejected`; `in_review → action_required | closed | rejected`; `action_required → closed | in_review`; `closed → in_review`; `rejected → in_review`. Every change records a history entry with actor, time, and optional note.

## API and data

- SQLite database (users, sessions, reports, report status history) with seeded demo accounts.
- Cookie-session auth and JSON REST API under `/api`: `auth` (`login`, `logout`, `me`), `meta`, `reports` (list, create, detail, update, `status`), and `dashboard`.
- Dashboard provides totals, monthly trend, status breakdown, and breakdowns by Temuan, Lokasi kerja, and Division, with optional filters; data is role-scoped.
- The Node API serves the built web app in production. `/api/health` reports health.

## Mobile and deploy

- Responsive layouts and an installable PWA (manifest, service worker, icons).
- Multi-stage Dockerfile and Compose file with a persistent `/data` volume for SQLite; production start is verified through the health check and smoke tests.
