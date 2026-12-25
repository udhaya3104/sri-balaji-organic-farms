# Security checklist

Last reviewed: 25 Dec 2026. Update this file whenever a security rule is added or changed.

## In place

| Area | What happens | Where |
|---|---|---|
| Sessions | Random 256-bit token in an `httpOnly`, `SameSite=Strict` cookie. It lasts 12 hours from the last use (renewed at most every 10 minutes). The server looks the token up on every API request, so an ended session stops working at once. Logout deletes it. Ended sessions are purged after a day. | `backend/server.ts` (`createSession`, `/api` guard, scheduler) |
| Sign-in | Each person signs in with their mobile number (or email) and password. No OTP, no invite links: the owner sets each team member's password. A wrong number and a wrong password get the same message and take the same time. | `backend/auth.ts`, `backend/server.ts` (`/api/login`), `src/app/login.tsx` |
| Passwords | scrypt (N=16384) with a random salt per user, compared with `timingSafeEqual`. Hashes live in their own `credentials` table, so they never reach the browser, the activity log or the replay (idempotency) record; the replay record stores `[hidden]` in place of the password. Minimum 8 characters. | `backend/auth.ts`, `backend/service.ts` (`staff`, `command`) |
| One login, one device | A second device is asked first ("already open on Chrome · Windows since…"), then the first device is signed out and told why. Signing in again in the same browser is not a second device. Each session records its device and IP address, and every sign-in is written to the activity log. A new password from the owner, or switching an account off, signs that person out everywhere. | `backend/server.ts` (`/api/login`), `backend/auth.ts` (`endSessions`) |
| Owner sign-in setup | On the first start the owner gets `ADMIN_MOBILE` and `ADMIN_PASSWORD`; after that the variables are ignored and the password is changed in Team members. `ADMIN_RESET=true` with a new `ADMIN_PASSWORD` recovers a lost owner password. Production refuses to start if the owner cannot sign in. | `backend/auth.ts` (`ensureOwnerLogin`), `backend/server.ts` |
| Cross-site requests | Every non-GET request needs the session's CSRF token and an `Origin` that is the same host or listed in `FRONTEND_ORIGIN`. Only listed origins get CORS headers with credentials. | `backend/server.ts` (`safeOrigin`, CORS middleware, `/api` guard) |
| Brute force | Login: 10 attempts per minute per IP, and 8 wrong passwords for one login (however the number is typed) lock it for 15 minutes. All requests: 400 per minute per IP. In production the visitor's IP comes from Cloudflare's `CF-Connecting-IP` (`CLIENT_IP_HEADER`), and static files are served by nginx, so they are not counted. | `backend/server.ts` (`clientIp`) |
| Roles | Each command maps to a module, and the role must have write access to it. The workspace snapshot only contains modules the role may view. | `backend/service.ts` (`roles`, `actionModule`, `command`, `snapshot`) |
| Franchise boundary | A Franchise Admin only sees and changes its own location: customers, orders, invoices and stock. | `backend/service.ts` (`command`), `backend/inventory.ts` (`inventorySnapshot`, `scope`) |
| Purchase money | Only the owner can void a supplier bill (and only with no payment applied) or reverse a supplier payment; reversals keep the record. Debit notes follow their purchase return and cannot be reversed by hand. Supplier invoice numbers and payment references are checked for duplicates. Purchase Manager writes orders, receipts and bills; Accountant writes supplier payments. | `backend/purchasing.ts` (`voidBill`, `reverseSupplierPayment`, `supplierBill`, `paySupplier`), `backend/service.ts` (`roles`, `actionModule`) |
| Cost privacy | Costs, stock values and supplier receipts are removed from the data sent to roles without cost access. Supplier bills and payments are sent only to roles that may view purchases or suppliers. | `backend/inventory.ts` (`inventorySnapshot`), `backend/service.ts` (`snapshot`) |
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
| Secrets | The database URL lives only in Coolify as a runtime variable (not a build argument). The owner's first-start password was removed from Coolify once it was stored as a hash. Nothing secret is in the repository. | Coolify → saibalaji-backend → Environment Variables |
| Backups | Nightly logical backup at 02:30 IST, restored into a scratch schema and compared table by table (checksums); results at `/api/system/backups` (Owner only). Coolify also runs a nightly `pg_dump` to its S3 storage at 02:00 IST. | `backend/backup.ts`, `backend/server.ts` |
| Restore | `/api/system/restore` works only while `RESTORE_TOKEN` (32+ characters) is set, and only into a database holding first-start defaults. The token was removed after the first data load. | `backend/server.ts` |
| Dependencies | `npm audit` reports 0 known vulnerabilities (Vite 7.3.8, body-parser 2.4.0). | `package-lock.json` |

## Open

1. **Sample team members.** The imported data still has the six sample people (Divya, Selvam, Revathi, Naveen, Murugan, Priya). They cannot sign in (no mobile or password). Switch them off or replace them with the real team.
2. **R2 is not configured yet.** Uploaded files stay in PostgreSQL and the nightly backup is verified but not copied off the server. Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` and `R2_BACKUP_BUCKET` on the backend (the Cloudflare token supplied cannot create buckets).
3. **Activity log retention.** The CRM rule is a rolling 30-day activity log. The audit table is deliberately immutable, so nothing is deleted. Decide which rule wins before adding a cleanup job.
4. **Trash.** Deleted records should go to a Trash that auto-deletes after 60 days. Only customer archiving exists today.
5. **Requests that bypass Cloudflare.** Anyone who reaches the server directly can set `CF-Connecting-IP` and dodge the per-IP limits. Restrict the origin to Cloudflare's IP ranges, or use a Cloudflare Tunnel.
6. **Public repository.** The source is public on GitHub. No secrets are in it, but a private repository with a deploy key, as other SocialMM projects use, is safer.
7. **Unattached uploads.** Files uploaded but never attached to a document stay in `stock_files`. Add a cleanup when uploads become common.
