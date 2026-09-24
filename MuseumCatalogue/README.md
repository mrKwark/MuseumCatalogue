# Museum Catalogue

A public-facing museum catalogue with Guest browsing by default and curator-led editing for shared collection records.

## Role model

- Guest: public read-only access to catalogue pages, details, photos, Maps, and Waze.
- Curator: read, create, update, upload photos, and write event reports. No entity deletion.
- Senior curator: all Curator permissions plus entity deletion.

The root route opens as Guest. Sign in and registration are available but never required for public content.

## System overview

The catalogue contains Museums, Artworks, Artists, Exhibitions, and separate public Events. It uses React, TypeScript, Vite, TanStack Router/Start, Tailwind CSS, cookie sessions, server-side role enforcement, SQLite persistence, and `MuseumStorageService`.

Domain entities preserve the coursework OOP design: concrete models inherit from `BaseMuseumItem` and expose polymorphic `getDisplayInfo()` behavior. This implementation remains available in the codebase even though the technical preview is not shown on the public Dashboard.

The public Dashboard and Museums page support opt-in browser geolocation. Coordinates are kept only in an in-memory React context for the current page session; they are never sent to the backend or stored in JSON, database, profile, or localStorage. Museums without usable coordinates are skipped from distance results, while the full catalogue remains available without permission.

Events also expose an informational age restriction: `ALL`, `12_PLUS`, `16_PLUS`, or `18_PLUS`. Missing legacy values normalize to `ALL` (`All ages`). This field is displayed on Event cards, Nearby Events, and Event Details, and does not affect publication, lifecycle status, access, permissions, photos, or navigation.

## Events

Events support `title`, descriptions, start/end date-times, Museum or custom locations, coordinates, photos, creation/update metadata, and a separate `postEventDescription`.

Status is always computed from the current time:

- `PLANNED`: current time is before `startDateTime`.
- `ACTIVE`: current time is between start and end.
- `COMPLETED`: current time is after `endDateTime`.

Completed events remain public history. Events may use an existing Museum location or a custom venue/address. Custom locations use the existing backend Google geocoding flow. Event Details exposes Google Maps and Waze links.

## Photos

Museum, Artwork, Artist, Exhibition, and Event each support a maximum of five photos. Legacy Museum `image` values remain compatible and are exposed as the first gallery photo when no gallery metadata exists.

Image files are stored separately under `data/uploads` or the `MUSEUM_UPLOAD_DIR` directory. SQLite photo records store only metadata references such as URL, alt text, MIME type, ID, and creation time. Uploads are curator-only, accept JPEG/PNG/WebP, are limited to 5 MB, use unique server-generated names, validate file signatures server-side, and reject a sixth photo at the API boundary.

## Google Maps integration

Google Maps geocoding runs through the backend using the server-only `GOOGLE_MAPS_API_KEY`. The key is never placed in client code. Museum and Event Details build navigation links from stored coordinates when available, with a location query fallback. Waze is provided as an additional navigation link.

Create `.env` from `.env.example` when geocoding is needed:

```bash
cp .env.example .env
```

```env
GOOGLE_MAPS_API_KEY=your_google_maps_api_key_here
```

## Main project structure

```text
src/
├── lib/
│   ├── api.server.ts         # Auth, CRUD, geocoding, and photo enforcement
│   ├── auth.tsx              # Guest defaults and role context
│   └── database.server.ts    # Shared persisted data store
├── models/
│   ├── Museum.ts             # Museum entity
│   ├── Artwork.ts            # Artwork entity
│   ├── Artist.ts             # Artist entity
│   ├── Exhibition.ts         # Exhibition entity
│   ├── Event.ts              # Event entity and computed status
│   └── Photo.ts              # Shared photo metadata
├── routes/
│   ├── museums.tsx           # Museum list and management
│   ├── museums.$museumId.tsx # Museum Details
│   ├── events.tsx            # Public Events and management
│   ├── events.$eventId.tsx   # Event Details
│   └── ...                   # Existing catalogue routes and details
├── services/
│   └── MuseumStorageService.ts
└── components/
    └── PhotoGallery.tsx      # Shared responsive gallery/upload controls
```

## Running

From the directory containing `package.json`:

```bash
npm install
npm run dev
```

Validation commands:

```bash
npm run lint
npm run build
```

## SQLite persistence

The server uses `better-sqlite3` and `data/museum.db` (override with `MUSEUM_DB_FILE`).
Run from the application directory containing this package.json. Use a persistent,
writable local disk; keep the native driver and production dependencies available
when deploying the Node server. SQLite is not included in the browser bundle.

On first access to an uninitialized, empty database, one transaction creates the
schema, imports `data/museum.json`, and sets SQLite `user_version` to 1. Set
`MUSEUM_DATA_FILE` only to override the legacy import source; it is no longer a
runtime data file. If that file is missing, the bundled seed supports a fresh
installation. Invalid JSON or invalid relationships abort the import instead of
silently replacing data. Missing legacy Events and user roles retain the previous
seed/default behavior. Existing nonempty SQLite tables are never reseeded.

After initialization the JSON file is never read or written by persistence, even
when all catalogue records are deleted. It is retained as a migration backup.
IDs, credential hashes, sessions, coordinates, age restrictions and optional fields
are preserved. Photos are normalized into their own table, while image bytes stay
in `data/uploads` (`MUSEUM_UPLOAD_DIR`). Existing API URLs and OOP models remain.

Tables: `users`, `sessions`, `museums`, `artists`, `exhibitions`, `artworks`, `events`,
`photos`. Sessions reference users. Artworks reference artists, museums and
exhibitions; exhibitions and events reference museums. Each photo references
exactly one catalogue entity. The exhibition curator remains descriptive text,
not an invented user relationship. Optional empty references map to SQL NULL.
Deleting a referenced catalogue entity clears its links (`ON DELETE SET NULL`)
and deletes its photo metadata (`ON DELETE CASCADE`), preserving other entities.
The existing API remains responsible for image upload/deletion.

Foreign keys are enabled on every connection. Prepared statements bind data;
WAL, a busy timeout and transactions protect writes. `readDatabase` / `saveDatabase`
retain their async interface. Saves apply only changed records, so unrelated
concurrent changes survive; stale edits of the same record return HTTP 409 with
the existing `{ error }` response shape. Invalid foreign keys/constraints return
HTTP 400. Reload before retrying a conflict. This compatibility layer still reads
the entire small catalogue; pagination and dedicated repositories are future work.

SQLite databases and journal/WAL/SHM files are ignored by Git. For backups, stop
the server and copy the database and uploads together, or use SQLite's backup API;
do not copy only a live `.db` while ignoring its WAL.

Migration regression checks (temporary databases only):

```bash
node --test tests/sqlite-storage.test.mjs
```

Existing auth limitations (rate limiting, account recovery, CSRF-token hardening)
are outside this persistence migration. Guest/Curator/Senior Curator roles are
unchanged.
