# Security checklist

Last reviewed: 22 Dec 2026. Update this file whenever a security rule is added or changed.

## In place

| Area | What happens | Where |
|---|---|---|
| Sessions | Random 256-bit token in an `httpOnly`, `SameSite=Strict` cookie, valid for 8 hours. The server looks the token up on every API request, so a deleted session stops working at once. Logout deletes it. Expired sessions are purged every minute. | `backend/server.ts` (`createSession`, `/api` guard, scheduler) |
| Cross-site requests | Every non-GET request needs the session's CSRF token and an `Origin` that is the same host or listed in `FRONTEND_ORIGIN`. Only listed origins get CORS headers with credentials. | `backend/server.ts` (`safeOrigin`, CORS middleware, `/api` guard) |
| Brute force | Login: 10 attempts per minute per IP. All requests: 400 per minute per IP. In production the visitor's IP comes from Cloudflare's `CF-Connecting-IP` (`CLIENT_IP_HEADER`), and static files are served by nginx, so they are not counted. | `backend/server.ts` (`clientIp`) |
| Owner password | Compared with scrypt and `timingSafeEqual`. Password mode refuses to start without a 12+ character `ADMIN_PASSWORD`. | `backend/server.ts` |
| Roles | Each command maps to a module, and the role must have write access to it. The workspace snapshot only contains modules the role may view. | `backend/service.ts` (`roles`, `actionModule`, `command`, `snapshot`) |
| Franchise boundary | A Franchise Admin only sees and changes its own location: customers, orders, invoices and stock. | `backend/service.ts` (`command`), `backend/inventory.ts` (`inventorySnapshot`, `scope`) |
| Cost privacy | Costs, stock values and supplier receipts are removed from the data sent to roles without cost access. | `backend/inventory.ts` (`inventorySnapshot`) |
| Stock and audit history | Stock movements and audit entries cannot be edited or deleted. Database triggers enforce this. Finalized invoice amounts and lines are also locked. | `backend/schema.sql` |
| Replays | Every command needs an idempotency key. A repeated key returns the first result. The same key with a different request is refused. | `backend/service.ts` (`command`) |
| Input checks | Commands validate amounts, dates, quantities and references. Draft stock documents keep text only (max 200–500 characters) and at most 300 lines. | `backend/service.ts`, `backend/inventory.ts` (`draftField`) |
| Uploads | PDF, PNG and JPEG only, checked by file signature, max 10 MB. A download needs a session and must belong to a document the user may see. Files are always sent as downloads. | `backend/stock-files.ts` |
| Output | React escapes page text. The printable invoice escapes every value. CSV exports neutralise spreadsheet formulas. | `backend/server.ts` |
| Headers | API: `nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`, `Cache-Control: no-store`, HSTS, a deny-by-default CSP, no `X-Powered-By`. Web app (nginx): CSP allowing only itself and the API, HSTS, `X-Frame-Options: SAMEORIGIN`, `Permissions-Policy`. | `backend/server.ts`, `deploy/nginx.conf.template` |
| Saved views | A user can only save their own filters and cart, under three known names, max 20 KB each. | `backend/server.ts` (`/api/views/:key`) |
| Development server | It listens on `127.0.0.1` only. It refuses to serve `.env`, `data/`, database and certificate files. | `backend/server.ts` |
| HTTPS and cookies | Cloudflare terminates HTTPS for both subdomains. The API image sets `COOKIE_SECURE=true`, so the session cookie is `Secure; HttpOnly; SameSite=Strict`. Production runs with `DEMO_MODE=false`. | `Dockerfile`, Coolify environment |
| Database | Dedicated PostgreSQL per project, reachable only on Coolify's internal network (no public port). The same immutability triggers as SQLite. | `backend/schema.pg.sql`, `docs/DEPLOYMENT.md` |
| Secrets | Database URL and owner password live only in Coolify as runtime variables (not build arguments). Nothing secret is in the repository. | Coolify → saibalaji-backend → Environment Variables |
| Backups | Nightly logical backup at 02:30 IST, restored into a scratch schema and compared table by table (checksums); results at `/api/system/backups` (Owner only). Coolify also runs a nightly `pg_dump` to its S3 storage at 02:00 IST. | `backend/backup.ts`, `backend/server.ts` |
| Restore | `/api/system/restore` works only while `RESTORE_TOKEN` (32+ characters) is set, and only into a database holding first-start defaults. The token was removed after the first data load. | `backend/server.ts` |
| Dependencies | `npm audit` reports 0 known vulnerabilities (Vite 7.3.8, body-parser 2.4.0). | `package-lock.json` |

## Open

1. **Staff sign-in.** Password mode signs in the owner only. Staff roles are only reachable through demo role switching, which is off in production. Per-user accounts are needed, with a random salt per user.
2. **One login, one device.** Not built. A login can be open in several browsers at once. Build it together with staff sign-in:
   - a second device asks before taking over, then signs the first one out;
   - each session records its device and IP address.
3. **R2 is not configured yet.** Uploaded files stay in PostgreSQL and the nightly backup is verified but not copied off the server. Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` and `R2_BACKUP_BUCKET` on the backend (the Cloudflare token supplied cannot create buckets).
4. **Activity log retention.** The CRM rule is a rolling 30-day activity log. The audit table is deliberately immutable, so nothing is deleted. Decide which rule wins before adding a cleanup job.
5. **Trash.** Deleted records should go to a Trash that auto-deletes after 60 days. Only customer archiving exists today.
6. **Requests that bypass Cloudflare.** Anyone who reaches the server directly can set `CF-Connecting-IP` and dodge the per-IP limits. Restrict the origin to Cloudflare's IP ranges, or use a Cloudflare Tunnel.
7. **Public repository.** The source is public on GitHub. No secrets are in it, but a private repository with a deploy key, as other SocialMM projects use, is safer.
8. **Unattached uploads.** Files uploaded but never attached to a document stay in `stock_files`. Add a cleanup when uploads become common.
