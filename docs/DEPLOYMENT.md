# Deployment

Production runs on the SocialMM Coolify server (`coolify.socialmm.in`), project **SaiBalaji_OrganicFarms_Dec2026**, environment `production`.

```
Browser ─► Cloudflare (DNS, SSL, WAF, CDN; wildcard *.socialmm.in, proxied)
            ├─► saibalaji.socialmm.in      saibalaji-frontend  nginx + React build   (Dockerfile.web)
            └─► api-saibalaji.socialmm.in  saibalaji-backend   Node 24 + Express API (Dockerfile)
                                              ├─► saibalaji-postgres  PostgreSQL 16, internal network only
                                              └─► Cloudflare R2       files + backups (not configured yet)
```

Redis is not used: one API instance, so rate limits and sessions need no shared cache.

## Resources

| Coolify resource | UUID | Notes |
|---|---|---|
| Project `SaiBalaji_OrganicFarms_Dec2026` | `fj8tom27pwvhvrve02c87rc4` | |
| `saibalaji-postgres` | `2jbnnnoy9vkxudyofd5swfqd` | postgres:16-alpine, database `saibalaji`, no public port |
| `saibalaji-backend` | `ziswcctrpvtqlvbh8crmibmk` | `/Dockerfile`, port 3000, `https://api-saibalaji.socialmm.in` |
| `saibalaji-frontend` | `2ago1m7stwjvy9sgf8u18jgp` | `/Dockerfile.web`, port 80, `https://saibalaji.socialmm.in` |

Both apps build from `https://github.com/udhaya3104/sri-balaji-organic-farms`, branch `main`. There is no push webhook: deploy from Coolify (Deploy button) or with the API:

```
POST https://coolify.socialmm.in/api/v1/deploy?uuid=<app uuid>
```

## Environment

Backend (runtime variables only; values are kept in Coolify, never in the repository):

| Variable | Value |
|---|---|
| `DATABASE_URL` | Coolify's internal URL for `saibalaji-postgres` |
| `ADMIN_MOBILE` | Owner's mobile number. Used once, on the first start, with `ADMIN_PASSWORD` |
| `ADMIN_PASSWORD` | First-start owner password (8+ characters). Remove it once the owner can sign in: the password is then managed in Team members. To recover a lost owner password, set a new one with `ADMIN_RESET=true`, redeploy, sign in, then remove both |
| `FRONTEND_ORIGIN` | `https://saibalaji.socialmm.in` |
| `CLIENT_IP_HEADER` | `cf-connecting-ip` |
| `DEMO_MODE` / `API_ONLY` / `COOKIE_SECURE` | `false` / `true` / `true` (also defaulted in the image) |
| `BACKUP_TIME` | `02:30` (India time) |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_BACKUP_BUCKET` | Not set yet (see below) |

Frontend: `VITE_API_URL=https://api-saibalaji.socialmm.in`, as a build variable. It is compiled into the app and also used for nginx's Content Security Policy.

## Database

The store runs on SQLite (local development, tests) or PostgreSQL (production) behind the same synchronous API. The PostgreSQL client runs in a worker thread (`backend/pg-worker.ts`); `backend/pg-sync.ts` blocks for each statement, as `node:sqlite` does. `backend/schema.pg.sql` mirrors `schema.sql`: the same tables, unique indexes and immutability triggers. It runs on every start.

To run the whole test suite on PostgreSQL:

```
docker run -d --name sb-pg -e POSTGRES_PASSWORD=test -p 127.0.0.1:55491:5432 postgres:16-alpine
TEST_DATABASE_URL=postgres://postgres:test@127.0.0.1:55491/postgres npm test
```

## Backups and restore

- **Nightly, 02:30 IST (the app).** The app:
  1. dumps every business table;
  2. gzips the dump;
  3. uploads it to `R2_BACKUP_BUCKET` and downloads it again;
  4. restores it into a scratch schema;
  5. compares every table's row count and SHA-256 checksum;
  6. drops the scratch schema.

  Results: `GET /api/system/backups` (Owner). To run one now: `POST /api/system/backups`. Without R2 it is verified but stays on the server.
- **Nightly, 02:00 IST (Coolify).** Coolify runs `pg_dump` and sends it to its S3 storage (`uvitpvwyreh80otgpgxfanb2`), keeping 30 copies there and 7 locally.
- **Command line.** `node scripts/database.ts export <file.json.gz>` writes a backup file. `verify <file>` restores it into memory and checks the checksums. `copy --to postgres://…` copies a SQLite database into an empty PostgreSQL database.
- **Restore into production.** This is how the first data load was done:
  1. Set `RESTORE_TOKEN` (32+ random characters) on the backend and redeploy.
  2. Send the backup file:
     `curl -X POST -H "Authorization: Bearer <token>" -H "Content-Type: application/gzip" --data-binary @backup.json.gz https://api-saibalaji.socialmm.in/api/system/restore`
  3. Remove the token and redeploy.

  The endpoint refuses any database that holds more than first-start defaults. It reports the per-table checksum result.

## Turning on R2

The Cloudflare token supplied for this deployment can only see `soulclubstore.com`. It has no R2 permission, so the buckets were not created. To finish:

1. In Cloudflare R2, create two buckets: `saibalaji-files` and `saibalaji-backups`.
2. Create an R2 API token with Object Read & Write on those two buckets.
3. On `saibalaji-backend`, set the five `R2_*` variables and redeploy.

New uploads then go to R2. The next nightly backup is copied off the server, read back and verified.
