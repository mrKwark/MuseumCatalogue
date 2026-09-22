# Museum Catalogue of Art

Museum Catalogue is a full-stack TypeScript application for managing artworks,
artists and exhibitions. Registered curators work with one shared catalogue,
while role-based permissions control who may delete records. The application
was created as a final project for the **Object-Oriented Development** module.

## Short description

Users create curator accounts and sign in before accessing the catalogue.
Regular curators can view, add and edit records. Senior curators can additionally
delete them. Accounts, sessions and catalogue data are stored on the server, so
changes are shared between every browser and user connected to the same server.

## Technologies used

- React + TypeScript
- TanStack Start and TanStack Router
- Vite
- Tailwind CSS
- Node.js server API
- Server-side JSON persistence
- Cookie-based authentication and role-based authorization
- Node.js `scrypt` password hashing

## How to run the project

```bash
npm install
npm run dev
```

Requirements: **Node.js 22 or newer** and npm.

Then open the URL printed by Vite, usually `http://localhost:5173`.

The database is created automatically at `data/museum.json`. Set
`MUSEUM_DATA_FILE` to use a different persistent path in production. The server
requires a writable persistent disk. Ephemeral or multi-instance serverless
hosting is not suitable for the bundled JSON database; use a production database
for that deployment model.

## Main functionality

- **Dashboard** — totals for artworks, artists, exhibitions and a per-category breakdown.
- **Artworks** — catalogue cards, title search, category filtering and editing.
- **Artists** — artist records presented in a table.
- **Exhibitions** — exhibition scheduling with date validation.
- **About Project** — application architecture, permissions and OOP overview.
- **Accounts** — curator registration, sign-in, seven-day secure sessions and sign-out.
- **Shared catalogue** — changes made by one curator are visible to every curator.
- **Role permissions** — curators can add and edit; senior curators can also delete.
- **Sample data** — starter artists, artworks and exhibitions are created on first run.
- **Validation** — forms provide readable validation messages and deletion confirmation.

The first registered account becomes the senior curator. Every account registered
after it receives the regular curator role. Permissions are enforced by the
server API, not only by hiding controls in the interface.

## Authentication and security

- Passwords are salted and hashed with `scrypt`; plaintext passwords are never stored.
- Session tokens are generated from cryptographically secure random bytes and only
  their SHA-256 hashes are stored.
- Authentication uses `HttpOnly`, `SameSite=Lax` cookies. Production cookies also
  use the `Secure` attribute.
- Sessions expire after seven days and are invalidated on sign-out.
- Every catalogue API request requires authentication.
- Delete authorization is checked by the server and returns HTTP `403` for a regular curator.

This is an educational application. A public production deployment should also
add rate limiting, audit logging, account recovery, administrative role management
and a transactional database.

## OOP concepts used

- **Interface** — `IMuseumItem` defines the contract every catalogue item must follow.
- **Abstract class** — `BaseMuseumItem` implements `IMuseumItem`, encapsulates the `id` field with a private backing property and getter/setter, and declares the abstract `getDisplayInfo()` method.
- **Inheritance** — `Artwork`, `Artist`, and `Exhibition` all extend `BaseMuseumItem`.
- **Encapsulation** — entity fields are private and exposed via getters and setters.
- **Polymorphism** — the dashboard collects items of different subclasses into a single `BaseMuseumItem[]` array and calls `getDisplayInfo()` on each; the actual implementation differs per subclass.
- **Optional parameters** — `MuseumStorageService.searchArtworks(items, title?, category?)` supports filtering by title, category, both or neither.

## Project structure

```
src/
├── models/
│   ├── IMuseumItem.ts          # Interface
│   ├── BaseMuseumItem.ts       # Abstract base class
│   ├── Artwork.ts              # Concrete class
│   ├── Artist.ts               # Concrete class
│   └── Exhibition.ts           # Concrete class
├── services/
│   ├── MuseumStorageService.ts # authenticated client for the shared API
│   └── ValidationService.ts    # User-friendly validation
├── lib/
│   ├── api.server.ts           # authentication and catalogue HTTP API
│   ├── auth.tsx                # authenticated-user React context
│   └── database.server.ts      # users, sessions and shared persistence
└── routes/
    ├── __root.tsx              # Sidebar layout
    ├── index.tsx               # Dashboard
    ├── artworks.tsx
    ├── artists.tsx
    ├── exhibitions.tsx
    └── about.tsx
```
