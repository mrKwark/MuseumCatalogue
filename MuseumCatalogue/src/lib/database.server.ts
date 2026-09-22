import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export type UserRole = "curator" | "senior_curator";
export type User = { id: string; name: string; email: string; passwordHash: string; role: UserRole; createdAt: string };
export type Session = { tokenHash: string; userId: string; expiresAt: string };
export type Database = {
  users: User[];
  sessions: Session[];
  artworks: Record<string, unknown>[];
  artists: Record<string, unknown>[];
  exhibitions: Record<string, unknown>[];
};

const databasePath = resolve(process.env.MUSEUM_DATA_FILE ?? "data/museum.json");
let writeQueue = Promise.resolve();

const seed: Database = {
  users: [], sessions: [],
  artists: [
    { id: "ar-1", fullName: "Vincent van Gogh", country: "Netherlands", birthYear: 1853, artStyle: "Post-Impressionism", biography: "Dutch painter, one of the most famous figures in Western art." },
    { id: "ar-2", fullName: "Leonardo da Vinci", country: "Italy", birthYear: 1452, artStyle: "Renaissance", biography: "Italian polymath of the High Renaissance." },
    { id: "ar-3", fullName: "Frida Kahlo", country: "Mexico", birthYear: 1907, artStyle: "Surrealism", biography: "Mexican painter known for portraits and self-portraits." },
  ],
  exhibitions: [
    { id: "ex-1", name: "Masters of Light", startDate: "2026-01-10", endDate: "2026-03-15", hall: "Hall A", curator: "Dr. Smith", description: "A journey through impressionism and post-impressionism." },
    { id: "ex-2", name: "Renaissance Wonders", startDate: "2026-04-01", endDate: "2026-06-30", hall: "Hall B", curator: "Prof. Romano", description: "Iconic works from the Renaissance era." },
  ],
  artworks: [
    { id: "aw-1", title: "Starry Night", artistId: "ar-1", category: "Painting", yearCreated: 1889, estimatedValue: 100000000, condition: "Excellent", location: "Hall A", exhibitionId: "ex-1", description: "Oil on canvas, iconic swirling sky." },
    { id: "aw-2", title: "Mona Lisa", artistId: "ar-2", category: "Painting", yearCreated: 1503, estimatedValue: 850000000, condition: "Excellent", location: "Hall B", exhibitionId: "ex-2", description: "World-famous portrait." },
    { id: "aw-3", title: "The Two Fridas", artistId: "ar-3", category: "Painting", yearCreated: 1939, estimatedValue: 50000000, condition: "Good", location: "Hall A", exhibitionId: "ex-1", description: "Double self-portrait." },
  ],
};

export async function readDatabase(): Promise<Database> {
  try {
    const database = JSON.parse(await readFile(databasePath, "utf8")) as Database;
    // Backward-compatible migration for accounts created before roles existed.
    database.users.forEach((user, index) => { user.role ??= index === 0 ? "senior_curator" : "curator"; });
    return database;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    await saveDatabase(seed);
    return structuredClone(seed);
  }
}

export async function saveDatabase(database: Database): Promise<void> {
  writeQueue = writeQueue.then(async () => {
    await mkdir(dirname(databasePath), { recursive: true });
    const temporaryPath = `${databasePath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, JSON.stringify(database, null, 2), "utf8");
    await rename(temporaryPath, databasePath);
  });
  return writeQueue;
}

export function hashPassword(password: string, salt = randomBytes(16).toString("hex")): string {
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expected] = stored.split(":");
  if (!salt || !expected) return false;
  const actual = scryptSync(password, salt, 64);
  const expectedBuffer = Buffer.from(expected, "hex");
  return actual.length === expectedBuffer.length && timingSafeEqual(actual, expectedBuffer);
}

export const createToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
