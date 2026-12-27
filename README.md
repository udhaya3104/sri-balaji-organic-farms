# Sai Balaji Organic Farms — Business Operations CRM

Local client workspace for the Chennai distribution business. React + TypeScript + Vite, Express and Node's built-in SQLite. Requires **Node.js 24+**.

```powershell
npm install
npm run dev
```

Open http://localhost:3000/dashboard. Phone preview: http://localhost:3000/mobile-preview.html.

```powershell
npm run db:migrate
npm run typecheck
npm run lint
npm test
npm run build
```

`lint` is a targeted UTF-8/source hygiene check, not ESLint. Typecheck covers semantic and syntax checking. Tests use isolated disposable databases.

Read the [delivery status](docs/DELIVERY.md), [architecture](docs/ARCHITECTURE.md), [purchasing](docs/PURCHASING.md), [customers](docs/CUSTOMERS.md), [POS](docs/POS.md), [finance](docs/FINANCE.md), [team](docs/TEAM.md), and [repository audit](docs/AUDIT.md) for exact implementation scope and remaining limitations.

## Database and recovery

The server defaults to `data/client.sqlite`. An empty workspace starts without operational fixtures. The local role switch is separate from data initialization. Use only on a trusted loopback interface. Set `DEMO_MODE=false`, `ADMIN_MOBILE` and `ADMIN_PASSWORD` to require sign-in; the owner then adds team members with their own mobile numbers and passwords.

See the [client migration and recovery guide](docs/CLIENT-MIGRATION.md) before importing. With the original workbooks available, run `npm run db:client` once. The import targets the local client file explicitly. Never put customer exports or databases in public or source control. Use `npm run db:backup` for a standalone SQLite backup. Seed and reset are for separate disposable databases only.

## Environment and compiled serving

See `.env.example`. Environment variables are not automatically loaded from `.env`; use `node --env-file=.env server.js` or set them in your shell.

| Variable | Default | Purpose |
|---|---|---|
| PORT | 3000 | HTTP port |
| HOST | 127.0.0.1 | Local bind; Docker sets 0.0.0.0 |
| DATABASE_PATH | data/client.sqlite | Database file |
| DEMO_MODE | true | Explicit role switching and local automatic session |
| ADMIN_MOBILE / ADMIN_PASSWORD | none | Owner's sign-in, set on the first start when demo mode is false (8+ character password) |
| COOKIE_SECURE | false | Use true behind verified HTTPS |
| NODE_ENV | development | production serves compiled dist |

After building, set NODE_ENV to production and run `npm start` to serve compiled assets. Dockerfile is supplied for deployment preparation. Docker/Ubuntu/Nginx/HTTPS deployment has **not** been executed or certified. Persist `/app/data`, disable demo mode and provide private authentication configuration before any external exposure.

SQLite is a local prototype choice. Expanded PostgreSQL migration, external job workers and production staff credential enrollment remain deployment work.

## Simulation and accounting boundary

WhatsApp is entirely simulated. Live GPS, banking settlement, photo/signature/OTP uploads and cloud file storage are not connected. The local scheduler runs only while the server is running. Profit is explicitly estimated under the confirmation-invoicing/cost snapshot policy. Browser printing supports saving PDF; XLSX export and standalone server-generated PDF files are not included.
