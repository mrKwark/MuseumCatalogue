# Museum Catalogue

Museum Catalogue is a public museum collection application with email/password and
Google OpenID Connect sign-in, server-side role enforcement, user administration
and role-change auditing. The catalogue covers Museums, Artists, Artworks,
Exhibitions and Events. Visitors can browse without registering.

## Requirements and installation

- Node.js **22.15 or newer**; verification used Node 22.22.1.
- npm and a persistent, writable local filesystem for SQLite and uploaded images.
- A supported native `better-sqlite3` installation for the deployment's Node ABI.
- Python 3 and Unix PTYs for CLI security tests, not for the application or CLI.

From the directory containing `package.json`:

```bash
npm ci
cp .env.example .env
```

Edit the server configuration before starting. `.env` is ignored by Git. Do not
put secrets in `VITE_` variables, source files or command arguments. Google OAuth
is optional; its three example values are empty. Google Maps uses a separate key.

For a **fresh installation**, choose the database/uploads paths and run:

```bash
npm run dev -- --host localhost --port 5173 --strictPort
```

Open `http://localhost:5173`. The strict port prevents an unnoticed port change
from breaking the Google callback. Do not mix `localhost` and `127.0.0.1`.

For an **existing installation**, back up the database and uploads before first
access with the upgraded code. Opening a v1 database automatically migrates it to
v2. To test safely, use copies and export explicit paths:

```bash
MUSEUM_DB_FILE=/absolute/path/to/test/museum.db \
MUSEUM_UPLOAD_DIR=/absolute/path/to/test/uploads \
npm run dev -- --host localhost --port 5173 --strictPort
```

A locally prepared, Git-ignored `scripts/dev-google-oauth-test.local` profile may
also be used if it exists. Plain `npm run dev` otherwise uses the paths in the
server environment / `.env`, defaulting to `data/museum.db` and `data/uploads`.
CLI commands must select the same intended database explicitly.

## Roles and permissions

| Action                                    | Guest | Registered User | Curator | Senior Curator | Administrator |
| ----------------------------------------- | ----- | --------------- | ------- | -------------- | ------------- |
| Browse catalogue, photos, Maps/Waze links | Yes   | Yes             | Yes     | Yes            | Yes           |
| Create and edit catalogue records         | No    | No              | Yes     | Yes            | Yes           |
| Upload and delete photos                  | No    | No              | Yes     | Yes            | Yes           |
| Delete catalogue records                  | No    | No              | No      | Yes            | Yes           |
| Read users/Audit Log and change roles     | No    | No              | No      | No             | Yes           |

Guest has no database account. Every email or Google registration creates
`registered_user`; the first registration has no special rights. Existing roles
are preserved. Only administrators can change roles; the last administrator cannot
be demoted. The exhibition's curator field is descriptive text, not a user role.

`src/lib/permissions.ts` is the shared policy. Frontend visibility is a convenience;
the backend resolves the actual role from the current server session. Mutations
recheck authorization within the same SQLite transaction as the write, so a
concurrent downgrade, logout or expired session cannot authorize a stale write.

## Architecture

The stack is React 19, TypeScript, TanStack Router/Start, Vite 7, Tailwind CSS,
Radix UI and `better-sqlite3`. The custom Fetch server entry is registered through
`tanstackStart({ server: { entry: "server" } })` in `vite.config.ts`.

| Location                                                 | Responsibility                                                        |
| -------------------------------------------------------- | --------------------------------------------------------------------- |
| `src/server.ts`, `src/start.ts`                          | API/SSR entry, controlled error handling and security headers         |
| `src/routes/`                                            | Dashboard, collection lists/details, About, `/admin/users`            |
| `src/components/`                                        | Galleries, Google auth controls, administrative UI, shared UI library |
| `src/models/`                                            | Existing OOP domain model and JSON conversion                         |
| `src/services/MuseumStorageService.ts`                   | Typed frontend catalogue/auth API client                              |
| `src/lib/database.server.ts`, `sqlite-storage.server.ts` | SQLite access, snapshot compatibility and transactions                |
| `src/lib/sqlite-migrations.server.ts`                    | Transactional v1→v2 authentication schema migration                   |
| `src/lib/permissions.ts`, `auth.server.ts`               | Shared RBAC and current-session authorization                         |
| `src/lib/admin.server.ts`                                | Paginated directory, protected role changes and audit projection      |
| `src/lib/google-auth.server.ts`                          | Server-side authorization-code/OIDC flow                              |
| `src/lib/request-security.server.ts`                     | Origin checks, bounded JSON/multipart reads and HTTP errors           |
| `src/lib/catalogue-validation.server.ts`, `safe-urls.ts` | Server domain validation and safe link/image protocols                |
| `scripts/admin-init.mjs`                                 | Protected first-administrator CLI                                     |
| `tests/`                                                 | Temporary-database regression, security, CLI and browser checks       |

The existing models retain their interfaces, inheritance, encapsulation and
polymorphic display methods. `src/lib/api/example.functions.ts` remains a separate
greeting example; it is not part of catalogue authorization. Reusable UI exports
are retained even when individual controls are not currently used by a page.
`routeTree.gen.ts` is generated; do not edit it manually.

## Database and backups

Runtime configuration:

| Variable              | Purpose                                                      |
| --------------------- | ------------------------------------------------------------ |
| `MUSEUM_DB_FILE`      | SQLite path; default `data/museum.db`                        |
| `MUSEUM_UPLOAD_DIR`   | Image directory; default `data/uploads`                      |
| `MUSEUM_DATA_FILE`    | Legacy JSON import source only; default `data/museum.json`   |
| `MUSEUM_APP_ORIGIN`   | Public application origin; required for production mutations |
| `GOOGLE_MAPS_API_KEY` | Optional backend geocoding key                               |

Relative paths resolve from the application working directory. Exported values
take precedence over `.env`. The server never sends environment credentials to
the frontend.

Tables: `users`, `sessions`, `oauth_accounts`, `oauth_attempts`, `audit_log`,
`museums`, `artists`, `artworks`, `exhibitions`, `events`, `photos`.

- Users have four database roles and an optional local password hash.
- Session tokens are random; only SHA-256 token hashes and expiry are stored.
- OAuth identities are unique per `(provider, subject)` and reference a user.
- Audit entries retain history if a referenced user is removed externally.
- Domain foreign keys clear optional links on deletion; photo metadata cascades.
- Photos contain metadata; image bytes remain in the separate upload directory.

Foreign keys, prepared statements, WAL, a busy timeout and transactions are used.
Version 0 initializes once; version 1 migrates transactionally to 2; opening v2 is
idempotent and never reimports JSON. Future versions are rejected. Migration
preserves IDs, roles, password hashes, sessions, ordering and extra JSON fields.
Legacy JSON users missing a role receive Registered User. Failed migrations roll
back the schema, rows and `user_version` together.

Use SQLite's **Backup API** to snapshot a live database. Do not copy only a live
`.db` while ignoring WAL/SHM. Stop all writers while creating a complete database
and uploads backup, verify `integrity_check` / `foreign_key_check`, and test a
restore separately. Git is not a database backup. Rollback to v1 requires matching
code and a restored v1 backup; there is no down migration.

Catalogue snapshot reads still materialize the small catalogue in memory. The
administrative directory uses paginated SQL. Large datasets/multiple workers need
separate capacity planning and a filesystem appropriate for SQLite.

## Authentication and first administrator

Email/password registration validates field types, name length 2–200, normalized
email up to 254 and password length 8–1024. Password whitespace is preserved.
Passwords use salted Node `scrypt`; malformed stored hashes fail closed. Duplicate
email is rejected, including concurrent registration. User and initial session
save atomically. Successful login/registration rotates the presented session;
other sessions are not silently reused. Cookies are HttpOnly, SameSite=Lax and
Secure in production; normal session lifetime is seven days.

Select an existing **schema v2** database, then use either mode:

```bash
MUSEUM_DB_FILE=/absolute/path/to/museum.db npm run admin:init
MUSEUM_DB_FILE=/absolute/path/to/museum.db npm run admin:init -- --promote user@example.com
MUSEUM_DB_FILE=/absolute/path/to/museum.db npm run admin:init -- --create
```

Promotion requires `YES` confirmation and preserves the existing account and
sessions. Creation prompts for name, email, hidden password and confirmation.
An interactive terminal is mandatory; passwords cannot be passed through args or
pipes. Ctrl+C/Ctrl+D cancels and restores terminal settings. The command neither
creates a missing database nor migrates one. It requires no TypeScript loader.

Absence of administrators, user/role mutation and a credential-free audit entry
are checked/written under one immediate transaction. Both modes refuse once an
administrator exists; concurrent commands cannot create two first administrators.
There is no reset/force mode, public bootstrap API or frontend bootstrap button.

Password recovery, local password setup for Google-only users, MFA management and
user deletion are not implemented. A stolen, still-valid bearer session remains a
credential until revoked/expired; HTTPS and operator access controls are required.

## Google OAuth / OpenID Connect

Detailed [Google Cloud Console instructions in Russian](docs/GOOGLE_OAUTH_SETUP.md).
Use a Web application OAuth client with real server-only values:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_REDIRECT_URI`

Local authorized redirect URI: `http://localhost:5173/api/auth/google/callback`.
Authorized JavaScript origins are not used by this backend flow and can be empty.
`MUSEUM_APP_ORIGIN` must match the callback origin. Production uses an HTTPS
callback. A TLS-terminating proxy may forward internal HTTP but must preserve the
public Host; untrusted forwarded-origin headers are not used.

| Method | Endpoint                    | Purpose                                    |
| ------ | --------------------------- | ------------------------------------------ |
| GET    | `/api/auth/google/status`   | Availability and linked/canLink flags only |
| POST   | `/api/auth/google/start`    | Start login/registration                   |
| POST   | `/api/auth/google/link`     | Current-password-confirmed account linking |
| GET    | `/api/auth/google/callback` | Authorization-code processing              |

Missing/incomplete configuration or an invalid callback disables Google while
email/password remains usable. Google Maps is independent. The UI has **Continue
with Google** and **Link Google account**; Google-only accounts cannot confirm a
local password and are already linked.

Attempts last ten minutes and use hashed state, nonce, S256 PKCE and a distinct
HttpOnly browser-binding cookie per attempt. Linking additionally binds the
current session and password hash. Attempts are consumed atomically before code
exchange and sensitive proof fields are scrubbed. Failed attempts must restart.
Final account/session writes recheck link authorization and expiry.

`jose` checks RS256 signatures against fixed Google HTTPS JWKS, issuer, audience,
expiration, nonce, issuance time, `sub`, applicable authorized-party claims and
boolean `email_verified`. Token-supplied key URLs cannot redirect verification.
Google ID/access/refresh tokens are not persisted or sent to the frontend.

Users are resolved by Google `sub`, never automatically by matching email. New
users receive Registered User with NULL password. Existing roles are preserved,
even when Google changes its email claim. Email collision requires existing local
login followed by explicit password-confirmed linking. One Google identity cannot
be moved to another user; one Google account per local user is supported.

Callbacks redirect to recorded, allowlisted internal paths. They disable caching,
use Referrer-Policy no-referrer and return only fixed error codes to the UI.
Link/registration audit contains user IDs and provider only. Configure proxy logs
to omit callback query strings, auth bodies and Cookie headers. No credentials
should be included in diagnostic logs.

## Administration

Only Administrator sees **Administration** and can use `/admin/users`. The English
interface offers ID/name/email/role/registration date, search, role filtering,
sorting, page sizes, pagination, explicit role-change confirmation and **Audit Log**.
The tables scroll within their containers on mobile. There is no account deletion.

| Method | Endpoint                    | Permission           |
| ------ | --------------------------- | -------------------- |
| GET    | `/api/admin/users`          | `users.read`         |
| GET    | `/api/admin/audit`          | `users.read`         |
| GET    | `/api/admin/csrf`           | `users.roles.manage` |
| PATCH  | `/api/admin/users/:id/role` | `users.roles.manage` |

User query parameters: `q` (max 200), `role`, `sort` (`id`, `name`, `email`, `role`,
`createdAt`), `direction` (`asc`/`desc`), `page`, `pageSize` (1–100). Audit accepts
page/pageSize. Sort identifiers are allowlisted; filter values are bound SQL.
Only public user fields and projected role-audit fields are returned, never hashes,
session tokens, OAuth proofs or raw extra/audit JSON.

PATCH accepts only `{ "role": "curator", "expectedRole": "registered_user" }`.
Session/role recheck, stale-role detection, last-admin protection, role update and
audit write share an immediate transaction. Conflicts/no-ops return 409. The audit
records actor ID, target ID, previous/new role and time; audit failure rolls back.
SSE `/api/auth/changes` notifies the affected user's connected sessions after
commit. Frontend refreshes `/auth/me`; BroadcastChannel, focus/visibility and a
five-second poll are fallbacks. SSE is process-local, so multiple processes may
use the polling fallback. Configure unbuffered SSE at the reverse proxy.

## Catalogue, media and security boundaries

- Lists/details and photos are public; mutations require current permissions.
- JSON input is limited to 256 KiB; multipart to 6 MiB; each image to 5 MiB.
- Backend validates domain fields, dates, coordinates, references and metadata.
- Website/image protocols are restricted; old unsafe links are rendered inert.
- Uploads accept JPEG/PNG/WebP only, validate signatures/container markers and
  enforce five photos per entity. File names are server UUIDs; photo IDs cannot
  traverse paths. Entity deletion removes its uploaded files on a best-effort basis.
- Raster files use explicit MIME and nosniff. No SVG/HTML upload is accepted.
  Full image decoding/transcoding, malware scanning and EXIF stripping are not
  implemented. Treat publicly displayed files as public data.
- Password/catalogue/logout changes require matching Origin and reject cross-site
  fetch metadata. Admin role changes also require a session-bound CSRF token;
  Google start/link also require `X-Museum-OAuth: 1`. No permissive CORS is enabled.
- JSON/parser failures produce controlled 400/413/415; unauthorized/forbidden are
  401/403. Unknown internal API errors return generic JSON 500 without stack/values.
- HTTP responses set nosniff, same-origin framing restrictions and referrer policy.
  CSP restricts frames/objects/base URI; it is not a full script-src policy.

Authentication windows are process-local, sixty seconds: 120 per login/register
endpoint plus 10 per login email / 5 per registration email; Google start 60,
link 20 plus 5 per account, callback 120. API rate errors return 429/Retry-After;
callback rate errors redirect to a fixed retry message. Geocoding is limited to
60 upstream calls per process/minute and has a five-second timeout. Forwarded-IP
spoofing does not bypass limits. Use an edge/shared limiter for deployment-wide
quotas with multiple workers.

Session theft prevention is bounded by bearer-cookie security: a valid stolen
cookie is not distinguishable from its owner solely by these checks. TLS, secure
host/proxy configuration, secret management and restricted database/backups are
operational requirements. No load/DDoS certification is implied.

## Existing location and event behavior

Dashboard/Museums request browser geolocation only on explicit action. Coordinates
stay in memory for local distance calculations, not database/profile/localStorage.
Denial, timeout and unavailable hardware leave public browsing usable. Google Maps
and Waze links use encoded address fallback or coordinates; navigation launches
are external services. Backend Maps geocoding is optional and preserves catalogue
operations when unavailable.

Events retain computed Planned/Active/Completed status, historical publication,
museum/custom venue coordinates, reports, photos and age labels. Age restriction
is informational and does not change roles, publication or permissions.

## Verification and deployment

```bash
npm run typecheck
npm test
npm run lint
npm audit
npm run build
node tests/production-smoke.mjs
```

Tests create temporary databases/uploads and never target the original `.env`
database. Google uses generated RSA signatures and mocked token/JWKS responses.
CLI tests require child processes/PTYs. Development dependencies supply a test-only
TypeScript/TSX loader; production and admin:init do not use it. `typecheck` also
checks unused locals/parameters. Shared UI Fast Refresh warnings are informational.

Optional real Firefox/WebDriver check (no npm browser library):

```bash
FIREFOX_BINARY=/path/to/firefox \
GECKODRIVER_BINARY=/path/to/geckodriver \
node tests/admin-browser.mjs
```

It starts only isolated local servers and temporary profiles, exercises pages and
five roles, real 390px/1280px viewports, registration/login, administration, gallery,
mocked geolocation and failure handling. Google credentials are explicitly blank.
The test needs WebDriver BiDi and saves its screenshot in its temporary directory.

TanStack Start, Router and Vite are deliberately pinned to reviewed compatible
versions. Do not use `npm audit fix --force` blindly. Zod 4 compatibility was
checked against the project's sole direct object/string/min schema usage. npm's
lock is authoritative; the Bun lock was regenerated from it.

Build output includes `dist/client` assets and `dist/server/server.js`, a Fetch
handler. Static-only hosting is insufficient. `npm run preview` is for local
preview; use an appropriate Node-compatible hosting adapter, persistent SQLite and
uploads, HTTPS and backups for production. No public deployment, production TLS
proxy configuration or real Google consent exchange is performed by automated tests.

See [the final verification report](docs/FINAL_TEST_REPORT.md) for measured results,
remaining limitations and changes. `PROJECT_DESCRIPTION.txt` is historical coursework
material; this README describes the current architecture and operating procedures.
