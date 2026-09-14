# Museum Catalogue of Art

A web application for managing a museum's collection of artworks, artists,
and exhibitions. Built as a final project for the **Object-Oriented
Development** module.

## Short description

The system lets a museum curator browse a dashboard, and add, edit, search,
filter and delete artworks, artists and exhibitions. All data is persisted
in the browser via `localStorage`, and is automatically rehydrated into
real TypeScript class instances on load.

## Technologies used

- React + TypeScript
- Vite (build tool / dev server)
- TanStack Router (file-based routing)
- Tailwind CSS (styling)
- `localStorage` for persistence (no backend)

## How to run the project

```bash
npm install
npm run dev
```

Then open the URL shown in the terminal (usually `http://localhost:5173`).

## Main functionality

- **Dashboard** — totals for artworks, artists, exhibitions and a per-category breakdown.
- **Artworks** — full CRUD with search by title and filter by category.
- **Artists** — full CRUD in a table layout.
- **Exhibitions** — full CRUD with date validation.
- **About Project** — description of the assignment.
- Sample data is seeded automatically on first run.
- All forms include user-friendly validation messages.
- Delete actions require confirmation.

## OOP concepts used

- **Interface** — `IMuseumItem` defines the contract every catalogue item must follow.
- **Abstract class** — `BaseMuseumItem` implements `IMuseumItem`, encapsulates the `id` field with a private backing property and getter/setter, and declares the abstract `getDisplayInfo()` method.
- **Inheritance** — `Artwork`, `Artist`, and `Exhibition` all extend `BaseMuseumItem`.
- **Encapsulation** — entity fields are private and exposed via getters and setters.
- **Polymorphism** — the dashboard collects items of different subclasses into a single `BaseMuseumItem[]` array and calls `getDisplayInfo()` on each; the actual implementation differs per subclass.
- **Method overloading via optional parameters** — `MuseumStorageService.searchArtworks(title?, category?)` supports calling with neither, either, or both arguments.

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
│   ├── MuseumStorageService.ts # localStorage persistence + sample data
│   └── ValidationService.ts    # User-friendly validation
└── routes/
    ├── __root.tsx              # Sidebar layout
    ├── index.tsx               # Dashboard
    ├── artworks.tsx
    ├── artists.tsx
    ├── exhibitions.tsx
    └── about.tsx
```
