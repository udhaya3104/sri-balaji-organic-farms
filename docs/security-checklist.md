# Security checklist

Last reviewed: 22 Dec 2026. Update this file whenever a security rule is added or changed.

## In place

| Area | What happens | Where |
|---|---|---|
| Sessions | Random 256-bit token in an `httpOnly`, `SameSite=Strict` cookie, valid for 8 hours. The server looks the token up on every API request, so a deleted session stops working at once. Logout deletes it. Expired sessions are purged every minute. | `backend/server.ts` (`createSession`, `/api` guard, scheduler) |
| Cross-site requests | Every non-GET request needs the session's CSRF token and a same-host `Origin`. | `backend/server.ts` (`safeOrigin`, `/api` guard) |
| Brute force | Login: 10 attempts per minute per IP. All requests: 400 per minute per IP. | `backend/server.ts` |
| Owner password | Compared with scrypt and `timingSafeEqual`. Password mode refuses to start without a 12+ character `ADMIN_PASSWORD`. | `backend/server.ts` |
| Roles | Each command maps to a module, and the role must have write access to it. The workspace snapshot only contains modules the role may view. | `backend/service.ts` (`roles`, `actionModule`, `command`, `snapshot`) |
| Franchise boundary | A Franchise Admin only sees and changes its own location: customers, orders, invoices and stock. | `backend/service.ts` (`command`), `backend/inventory.ts` (`inventorySnapshot`, `scope`) |
| Cost privacy | Costs, stock values and supplier receipts are removed from the data sent to roles without cost access. | `backend/inventory.ts` (`inventorySnapshot`) |
| Stock and audit history | Stock movements and audit entries cannot be edited or deleted. Database triggers enforce this. Finalized invoice amounts and lines are also locked. | `backend/schema.sql` |
| Replays | Every command needs an idempotency key. A repeated key returns the first result. The same key with a different request is refused. | `backend/service.ts` (`command`) |
| Input checks | Commands validate amounts, dates, quantities and references. Draft stock documents keep text only (max 200–500 characters) and at most 300 lines. | `backend/service.ts`, `backend/inventory.ts` (`draftField`) |
| Uploads | PDF, PNG and JPEG only, checked by file signature, max 10 MB. A download needs a session and must belong to a document the user may see. Files are always sent as downloads. | `backend/stock-files.ts` |
| Output | React escapes page text. The printable invoice escapes every value. CSV exports neutralise spreadsheet formulas. | `backend/server.ts` |
| Headers | `nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: SAMEORIGIN`, `Cache-Control: no-store`, no `X-Powered-By`. A Content Security Policy is added in production mode. | `backend/server.ts` |
| Saved views | A user can only save their own filters and cart, under three known names, max 20 KB each. | `backend/server.ts` (`/api/views/:key`) |
| Development server | It listens on `127.0.0.1` only. It refuses to serve `.env`, `data/`, database and certificate files. | `backend/server.ts` |
| Dependencies | `npm audit` reports 0 known vulnerabilities (Vite 7.3.8, body-parser 2.4.0). | `package-lock.json` |

## Open: decide or build before going online

1. **Staff sign-in.** Password mode signs in the owner only. Staff roles are only reachable through demo role switching. Per-user accounts are needed, with a random salt per user.
2. **One login, one device.** Not built. A login can be open in several browsers at once. Build it together with staff sign-in:
   - a second device asks before taking over, then signs the first one out;
   - each session records its device and IP address.
3. **Demo mode is the default.** In demo mode, anyone who can reach the port is the Owner. Keep `HOST=127.0.0.1`. Set `DEMO_MODE=false` before anyone else can reach the machine.
4. **HTTPS.** When deployed, serve over HTTPS and set `COOKIE_SECURE=true`.
5. **Activity log retention.** The CRM rule is a rolling 30-day activity log. The audit table is deliberately immutable, so nothing is deleted. Decide which rule wins before adding a cleanup job.
6. **Trash.** Deleted records should go to a Trash that auto-deletes after 60 days. Only customer archiving exists today.
7. **Rate limit behind a proxy.** The limit is per IP and counts static files. Behind a shared office IP or a reverse proxy, configure `trust proxy` and serve static files from a cache.
8. **Unattached uploads.** Files uploaded but never attached to a document stay in `stock_files`. Add a cleanup when uploads become common.
