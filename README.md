# StanforteEdge Portal

Staff portal for StanforteEdge — a monorepo with a Fastify API backend, shared contracts, and PWA / Desktop frontends.

## Stack

| Workspace | Path | Stack |
|-----------|------|-------|
| **API** | `apps/api/` | Fastify 5, TypeScript, Drizzle ORM (PostgreSQL), JWT auth, BullMQ, Socket.io |
| **Web (PWA)** | `apps/web/` | React 18, Vite, Tailwind CSS — browser app |
| **Desktop** | `apps/desktop/` | React 18, Vite, Tailwind CSS + Tauri 2 (native desktop shell) |
| **Shared** | `apps/shared/` | Shared TypeScript frontend utilities, auth helpers, API services |
| **Contracts** | `packages/contract/` | Shared TypeBox schemas and TypeScript DTOs/types |

**Package manager:** pnpm (v10.33.0 via Corepack).

> ⚠️ `package.json` overrides pin React to 18.2.0. Installing React 19 packages will cause incompatibilities.

## Architecture

### API (`apps/api/`)

Fastify application bootstrapped in `apps/api/src/server.ts` with:
- Global prefix `/v1`
- JWT auth (access + refresh tokens)
- Tenant isolation & RBAC checks
- Redis rate limiting and background queues (BullMQ)
- Drizzle ORM client with PostgreSQL
- Socket.io for real-time messaging and presence

**Modules** (located in `apps/api/src/apps/`):
- `identity`: Auth, RBAC, Users, Audit
- `tenancy`: Multi-tenant organization and workspace context
- `hr`: Employees, Onboarding, Attendance, Leave, Payroll, Policies, Projects, Requests, Tasks, Timesheets, Workflow
- `finance`: Accounting, Procurement, Purchase Orders, Vendor Portal
- `crm`: Accounts, Activities, Contacts, Leads, Opportunities, Pipelines
- `communication`: Chat, Mail (IMAP/SMTP/Sync), Groups
- `storage`: Presigned S3 file uploads and downloads
- `platform`: Health check, Version, Billing

## Prerequisites

- **Node.js** 20+
- **pnpm** 10.33+ (`corepack enable && corepack prepare pnpm@10.33.0 --activate`)
- **PostgreSQL** running locally (or via Docker Compose)
- **Redis** running locally (or via Docker Compose)
- **(Optional) Rust** for Tauri desktop builds (`apps/desktop/`) — install via `rustup.rs`

## Quick Start

### 1. Start Dependent Services

```bash
docker compose up -d postgres redis mailpit
```

### 2. Configure Environment

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
cp apps/desktop/.env.example apps/desktop/.env.local
```

### 3. Build Shared Contracts & Generate Schema

```bash
pnpm run build:contract
pnpm --filter portal-api-fastify drizzle:generate
pnpm --filter portal-api-fastify drizzle:migrate
```

### 4. Development

```bash
# Start API (http://localhost:3000/v1)
pnpm run dev:api

# Start Web PWA (http://localhost:5173)
pnpm run dev:web

# Start Desktop App (Tauri)
pnpm run tauri:dev
```

## Testing

```bash
# Run unit tests across API (Vitest)
pnpm run test:unit

# Run integration tests (Vitest)
pnpm run test:e2e

# Run Playwright browser tests
pnpm run test:playwright
```

## Production TLS

`deployment/setup-server.sh` installs an HTTP Nginx vhost, then obtains a
Let's Encrypt certificate with HTTP-01 webroot validation for the apex,
`www`, and API hostnames. Ensure those DNS records point to the server and
inbound port 80 is reachable. No Cloudflare API token or DNS plugin is needed.

This setup does not issue a wildcard certificate or route tenant subdomains;
those require a separate DNS-01 and wildcard TLS configuration.

## Automatic platform bootstrap

The production migration step idempotently creates the global baseline
permissions and roles (including Administrator and Tenant Owner) before the API
starts. It does not create demo tenants, users, or business records. The same
bootstrap can be run manually with `pnpm --filter portal-api-fastify seed:platform`.

## Optional production demo seed

The production deployment does not seed demo data automatically. The seed
script can be run manually, but it creates sample workspaces, users, and
business data. In production it requires both `ALLOW_PRODUCTION_SEED=true`
and a `PRODUCTION_SEED_PASSWORD` of at least 16 characters. Newly created
fixture accounts share that temporary password; existing account passwords
are not changed.

Run this only on a fresh/test production database. It adds demo records and
there is no automated cleanup; rotate the temporary password before real
users depend on those accounts.

```bash
read -rsp 'Temporary seed password (16+ characters): ' PRODUCTION_SEED_PASSWORD
printf '\n'
docker compose --env-file .env -f docker-compose.production.yml exec -T \
  -e ALLOW_PRODUCTION_SEED=true \
  -e "PRODUCTION_SEED_PASSWORD=${PRODUCTION_SEED_PASSWORD}" \
  api node scripts/seed.cjs
unset PRODUCTION_SEED_PASSWORD
```

## Contributing & PRs

1. Branch from `development` or `main`.
2. Ensure `pnpm run build:contract`, `pnpm run build:api`, and `pnpm run build:web` pass.
3. Ensure unit tests pass (`pnpm run test:unit`).


Here are the seeded local development login credentials from seed.cjs (all verified as active in your local database):

Password for all seeded accounts: Password123!

Acme Nigeria Ltd (workspace: acme)
Role	Email	Name
Administrator / Owner	admin@acme.com	Daniel Owonikoko
Department Manager	manager@acme.com	Folake Adeleke
Employee	employee@acme.com	Chidi Eze
Stanforte Global (workspace: stanforte)
Role	Email	Name
Administrator / Owner	admin@stanforte.com	Sarah Connor

Login URL: http://localhost:5173/ceo/login
Dashboard URL: http://localhost:5173/ceo
Email: ceo@stanforteedge.com
Password: CeoPortal2026!
