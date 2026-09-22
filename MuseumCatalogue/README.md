# Museum Catalogue of Art

A web application for managing a museum's collection of artworks, artists,
and exhibitions. Registered curators work with one shared server-side catalogue.
Built as a final project for the **Object-Oriented Development** module.

## Short description

The system lets registered museum curators sign in, browse a dashboard, and add,
edit, search, filter and delete artworks, artists and exhibitions. Accounts,
sessions and catalogue data are persisted on the server, so every curator sees
the same collection. Catalogue JSON is automatically rehydrated into real
TypeScript class instances in the client.

## Technologies used

- React + TypeScript
- Vite (build tool / dev server)
- TanStack Router (file-based routing)
- Tailwind CSS (styling)
- Server API with cookie-based authentication
- Server-side JSON persistence (shared between users)
- Passwords hashed with Node.js `scrypt`

## How to run the project

```bash
npm install
npm run dev
```

Then open the URL shown in the terminal (usually `http://localhost:5173`).

The database is created automatically at `data/museum.json`. Set
`MUSEUM_DATA_FILE` to use a different persistent path in production. The server
needs Node.js 22 or newer and a writable persistent disk; ephemeral/serverless
storage is not suitable for this JSON database.

## Main functionality

- **Dashboard** — totals for artworks, artists, exhibitions and a per-category breakdown.
- **Artworks** — full CRUD with search by title and filter by category.
- **Artists** — full CRUD in a table layout.
- **Exhibitions** — full CRUD with date validation.
- **About Project** — description of the assignment.
- **Accounts** — curator registration, sign-in, seven-day secure sessions and sign-out.
- **Shared catalogue** — changes made by one curator are visible to every curator.
- **Role permissions** — curators can add and edit; senior curators can also delete.

The first registered account becomes the senior curator. Every account registered
after it receives the regular curator role. Permissions are enforced by the
server API, not only by hiding controls in the interface.
- Sample data is seeded automatically on first run.
- All forms include user-friendly validation messages.
- Delete actions require confirmation.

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
│   └── database.server.ts      # users, sessions and shared persistence
└── routes/
    ├── __root.tsx              # Sidebar layout
    ├── index.tsx               # Dashboard
    ├── artworks.tsx
    ├── artists.tsx
    ├── exhibitions.tsx
    └── about.tsx
```
