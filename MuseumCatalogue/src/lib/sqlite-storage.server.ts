import SQLite from "better-sqlite3";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Database } from "./database.server";
import { seed } from "./database-seed.server";
import {
  DATABASE_VERSION,
  userRoleColumn,
  migrateVersionOne,
  createAuthenticationTables,
} from "./sqlite-migrations.server";

// Identifiers below are fixed schema metadata, never request input.
const reference = (table: string) =>
  `TEXT REFERENCES ${table}(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED`;
const timestamps = { createdAt: "TEXT", updatedAt: "TEXT" };
const schema = {
  users: {
    id: "TEXT PRIMARY KEY NOT NULL",
    name: "TEXT NOT NULL",
    email: "TEXT NOT NULL UNIQUE COLLATE NOCASE",
    passwordHash: "TEXT",
    role: userRoleColumn,
    createdAt: "TEXT NOT NULL",
  },
  sessions: {
    tokenHash: "TEXT PRIMARY KEY NOT NULL",
    userId: "TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED",
    expiresAt: "TEXT NOT NULL",
  },
  museums: {
    id: "TEXT PRIMARY KEY NOT NULL",
    name: "TEXT",
    location: "TEXT",
    description: "TEXT",
    country: "TEXT",
    city: "TEXT",
    address: "TEXT",
    latitude: "REAL",
    longitude: "REAL",
    website: "TEXT",
    image: "TEXT",
    ...timestamps,
  },
  artists: {
    id: "TEXT PRIMARY KEY NOT NULL",
    fullName: "TEXT",
    country: "TEXT",
    birthYear: "INTEGER",
    artStyle: "TEXT",
    biography: "TEXT",
    ...timestamps,
  },
  exhibitions: {
    id: "TEXT PRIMARY KEY NOT NULL",
    name: "TEXT",
    startDate: "TEXT",
    endDate: "TEXT",
    hall: "TEXT",
    curator: "TEXT",
    museumId: reference("museums"),
    description: "TEXT",
    ...timestamps,
  },
  artworks: {
    id: "TEXT PRIMARY KEY NOT NULL",
    title: "TEXT",
    artistId: reference("artists"),
    category: "TEXT",
    yearCreated: "INTEGER",
    estimatedValue: "REAL",
    condition: "TEXT",
    location: "TEXT",
    exhibitionId: reference("exhibitions"),
    museumId: reference("museums"),
    description: "TEXT",
    ...timestamps,
  },
  events: {
    id: "TEXT PRIMARY KEY NOT NULL",
    title: "TEXT",
    description: "TEXT",
    startDateTime: "TEXT",
    endDateTime: "TEXT",
    locationType: "TEXT",
    ageRestriction: "TEXT",
    museumId: reference("museums"),
    venueName: "TEXT",
    address: "TEXT",
    city: "TEXT",
    country: "TEXT",
    latitude: "REAL",
    longitude: "REAL",
    postEventDescription: "TEXT",
    ...timestamps,
  },
} as const;
type Table = keyof typeof schema;
type RecordData = Record<string, unknown>;
const tables = Object.keys(schema) as Table[];
const owners = {
  museums: "museumId",
  artists: "artistId",
  exhibitions: "exhibitionId",
  artworks: "artworkId",
  events: "eventId",
} as const;
type Collection = keyof typeof owners;
const photoFields = ["id", "url", "alt", "createdAt", "mime"];
const keyFor = (table: Table) => (table === "sessions" ? "tokenHash" : "id");
const records = (data: Database, table: Table) => data[table] as RecordData[];

export class StorageConflictError extends Error {
  constructor() {
    super("The record changed in another request. Reload and try again.");
  }
}

export class SQLiteStorage {
  private readonly db: SQLite.Database;
  private readonly snapshots = new WeakMap<Database, Database>();

  constructor(databaseFile: string, legacyFile: string) {
    if (resolve(databaseFile) === resolve(legacyFile)) {
      throw new Error("MUSEUM_DB_FILE must not point to the legacy JSON file.");
    }
    mkdirSync(dirname(databaseFile), { recursive: true });
    this.db = new SQLite(databaseFile);
    try {
      this.db.pragma("foreign_keys = ON");
      this.db.pragma("busy_timeout = 5000");
      this.db.pragma("journal_mode = WAL");
      this.initialize(legacyFile);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  private initialize(legacyFile: string) {
    // SQLite requires this switch outside the transaction when rebuilding users.
    this.db.pragma("foreign_keys = OFF");
    try {
      this.db
        .transaction(() => {
          const version = this.db.pragma("user_version", { simple: true }) as number;
          if (version > DATABASE_VERSION)
            throw new Error("Unsupported museum database schema version.");
          if (version === DATABASE_VERSION) return;
          if (version === 1) {
            migrateVersionOne(this.db);
          } else {
            for (const table of tables) {
              const columns = Object.entries(schema[table]).map(
                ([name, type]) => `"${name}" ${type}`,
              );
              this.db.exec(`CREATE TABLE IF NOT EXISTS ${table} (
          ${columns.join(", ")}, position INTEGER NOT NULL, extraJson TEXT NOT NULL DEFAULT '{}'
        )`);
              for (const [name, type] of Object.entries(schema[table])) {
                if (type.includes("REFERENCES")) {
                  this.db.exec(
                    `CREATE INDEX IF NOT EXISTS idx_${table}_${name} ON ${table}("${name}")`,
                  );
                }
              }
            }
            this.db.exec(`CREATE TABLE IF NOT EXISTS photos (
        id TEXT PRIMARY KEY NOT NULL, url TEXT NOT NULL, alt TEXT, createdAt TEXT, mime TEXT,
        museumId TEXT REFERENCES museums(id) ON DELETE CASCADE,
        artistId TEXT REFERENCES artists(id) ON DELETE CASCADE,
        exhibitionId TEXT REFERENCES exhibitions(id) ON DELETE CASCADE,
        artworkId TEXT REFERENCES artworks(id) ON DELETE CASCADE,
        eventId TEXT REFERENCES events(id) ON DELETE CASCADE,
        position INTEGER NOT NULL, extraJson TEXT NOT NULL DEFAULT '{}',
        CHECK ((museumId IS NOT NULL) + (artistId IS NOT NULL) + (exhibitionId IS NOT NULL)
          + (artworkId IS NOT NULL) + (eventId IS NOT NULL) = 1)
      )`);
            for (const owner of Object.values(owners)) {
              this.db.exec(`CREATE INDEX IF NOT EXISTS idx_photos_${owner} ON photos(${owner})`);
            }
            const occupied = [...tables, "photos"].some((table) =>
              this.db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get(),
            );
            if (!occupied) {
              const imported = this.loadLegacy(legacyFile);
              for (const table of tables) {
                records(imported, table).forEach((row, index) => this.writeRow(table, row, index));
              }
            }
          }
          createAuthenticationTables(this.db);
          if ((this.db.pragma("foreign_key_check") as unknown[]).length > 0)
            throw new Error("FOREIGN KEY violations; database migration was rolled back.");
          // Schema, imported records and version are committed together.
          this.db.pragma(`user_version = ${DATABASE_VERSION}`);
        })
        .immediate();
    } finally {
      this.db.pragma("foreign_keys = ON");
    }
  }

  private loadLegacy(path: string): Database {
    let value: unknown;
    try {
      value = JSON.parse(readFileSync(path, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        // Do not expose JSON contents (which can include credential hashes) in errors.
        throw new Error("Legacy JSON could not be read or parsed. Import was not completed.");
      }
      value = structuredClone(seed);
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("Legacy JSON must contain a database object.");
    }
    const input = value as RecordData;
    const result = {} as Database;
    for (const table of tables) {
      const rows = input[table] ?? (table === "events" ? structuredClone(seed.events) : []);
      if (
        !Array.isArray(rows) ||
        rows.some((row) => !row || typeof row !== "object" || Array.isArray(row))
      ) {
        throw new Error(`Invalid legacy collection: ${table}. Import was not completed.`);
      }
      const identifiers = rows.map((row: RecordData) => row[keyFor(table)]);
      if (new Set(identifiers).size !== identifiers.length) {
        throw new Error(`Duplicate identifier in legacy ${table}. Import was not completed.`);
      }
      (result[table] as RecordData[]) = rows;
    }
    result.users.forEach((user) => {
      user.role ??= "registered_user";
    });
    return result;
  }

  // Preserve unknown API fields and explicit null/empty optional fields without
  // hiding domain fields or relationships in a JSON document column.
  private extra(row: RecordData, fields: string[]) {
    return JSON.stringify(
      Object.fromEntries(
        Object.entries(row).filter(
          ([key, value]) =>
            key !== "photos" && (!fields.includes(key) || value === null || value === ""),
        ),
      ),
    );
  }

  private writeRow(table: Table, row: RecordData, position: number) {
    const columns = Object.keys(schema[table]);
    const key = keyFor(table);
    if (typeof row[key] !== "string" || !row[key])
      throw new Error(`Missing identifier in ${table}.`);
    const values = columns.map((column) => {
      const value = row[column];
      const declaration = (schema[table] as Record<string, string>)[column];
      if (value === undefined || (value === "" && declaration.includes("REFERENCES"))) return null;
      if (value === null || typeof value === "string" || typeof value === "number") return value;
      throw new Error(`Invalid field type in ${table}.${column}.`);
    });
    const names = [...columns, "position", "extraJson"];
    this.db
      .prepare(
        `INSERT INTO ${table} (${names.map((name) => `"${name}"`).join(",")})
      VALUES (${names.map(() => "?").join(",")})
      ON CONFLICT("${key}") DO UPDATE SET ${names
        .filter((name) => name !== key)
        .map((name) => `"${name}" = excluded."${name}"`)
        .join(",")}`,
      )
      .run(...values, position, this.extra(row, columns));
    if (table in owners) {
      const owner = owners[table as Collection];
      this.db.prepare(`DELETE FROM photos WHERE ${owner} = ?`).run(row.id);
      if (row.photos !== undefined && !Array.isArray(row.photos)) {
        throw new Error(`Invalid photos in ${table}.`);
      }
      const photos = (row.photos ?? []) as RecordData[];
      const insert = this.db.prepare(`INSERT INTO photos
        (id, url, alt, createdAt, mime, ${owner}, position, extraJson) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
      photos.forEach((photo, index) => {
        insert.run(
          ...photoFields.map((field) => photo[field] ?? null),
          row.id,
          index,
          this.extra(photo, photoFields),
        );
      });
    }
  }

  private decode(row: RecordData, columns: string[]): RecordData {
    const result = JSON.parse(String(row.extraJson)) as RecordData;
    for (const field of columns) {
      if (row[field] !== null || field === "passwordHash") result[field] = row[field];
    }
    return result;
  }

  private readRows(): Database {
    const result = {} as Database;
    for (const table of tables) {
      const rows = this.db
        .prepare(`SELECT * FROM ${table} ORDER BY position, rowid`)
        .all() as RecordData[];
      const decoded = rows.map((row) => this.decode(row, Object.keys(schema[table])));
      if (table in owners) {
        const owner = owners[table as Collection];
        const photos = this.db
          .prepare(`SELECT * FROM photos WHERE ${owner} IS NOT NULL ORDER BY position, rowid`)
          .all() as RecordData[];
        const grouped = new Map<unknown, RecordData[]>();
        for (const photo of photos) {
          const group = grouped.get(photo[owner]) ?? [];
          group.push(this.decode(photo, photoFields));
          grouped.set(photo[owner], group);
        }
        for (const row of decoded) row.photos = grouped.get(row.id) ?? [];
      }
      (result[table] as RecordData[]) = decoded;
    }
    return result;
  }

  read(): Database {
    const result = this.db.transaction(() => this.readRows())();
    this.snapshots.set(result, structuredClone(result));
    return result;
  }

  save(database: Database, authorize?: (current: Database) => void): void {
    const previous = this.snapshots.get(database);
    if (!previous) throw new Error("saveDatabase requires a snapshot from readDatabase.");
    this.db
      .transaction(() => {
        const current = this.readRows();
        authorize?.(current);
        // Reject stale user snapshots, including simultaneous registrations.
        if (
          !isDeepStrictEqual(database.users, previous.users) &&
          !isDeepStrictEqual(current.users, previous.users)
        )
          throw new StorageConflictError();
        const changes: { table: Table; row: RecordData; position: number }[] = [];
        const removals: { table: Table; key: unknown }[] = [];
        for (const table of tables) {
          const key = keyFor(table);
          const before = new Map(records(previous, table).map((row) => [row[key], row]));
          const now = new Map(records(current, table).map((row) => [row[key], row]));
          const seen = new Set();
          records(database, table).forEach((row, position) => {
            if (seen.has(row[key])) throw new Error(`Duplicate identifier in ${table}.`);
            seen.add(row[key]);
            const original = before.get(row[key]);
            if (!isDeepStrictEqual(original, row)) {
              if (!isDeepStrictEqual(original, now.get(row[key]))) throw new StorageConflictError();
              changes.push({ table, row, position });
            }
          });
          for (const [id, row] of before) {
            if (!seen.has(id)) {
              if (!isDeepStrictEqual(row, now.get(id))) throw new StorageConflictError();
              removals.push({ table, key: id });
            }
          }
        }
        for (const { table, row, position } of changes) this.writeRow(table, row, position);
        for (const { table, key } of removals.reverse()) {
          this.db.prepare(`DELETE FROM ${table} WHERE "${keyFor(table)}" = ?`).run(key);
        }
      })
      .immediate();
    // Keep the caller's baseline, so a later save cannot undo concurrent changes
    // the caller has never read. FK cascades will produce a conflict if necessary.
    this.snapshots.set(database, structuredClone(database));
  }

  transaction<T>(operation: (db: SQLite.Database) => T, write = false): T {
    const transaction = this.db.transaction(() => operation(this.db));
    return write ? transaction.immediate() : transaction.deferred();
  }

  close(): void {
    this.db.close();
  }
}
