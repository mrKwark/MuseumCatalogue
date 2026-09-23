import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export type UserRole = "curator" | "senior_curator";
export type User = {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  createdAt: string;
};
export type Session = { tokenHash: string; userId: string; expiresAt: string };
export type Database = {
  users: User[];
  sessions: Session[];
  museums: Record<string, unknown>[];
  artworks: Record<string, unknown>[];
  artists: Record<string, unknown>[];
  exhibitions: Record<string, unknown>[];
  events: Record<string, unknown>[];
};

const databasePath = resolve(process.env.MUSEUM_DATA_FILE ?? "data/museum.json");
let writeQueue = Promise.resolve();

const seed: Database = {
  users: [],
  sessions: [],
  museums: [
    {
      id: "mu-1",
      name: "Louvre Museum",
      location: "Paris, France",
      description:
        "One of the world's largest and most visited museums, renowned for its collections of art and antiquities.",
      country: "France",
      city: "Paris",
      address: "Rue de Rivoli, 75001 Paris",
      latitude: 48.8606,
      longitude: 2.3376,
      website: "https://www.louvre.fr",
      image: "",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "mu-2",
      name: "National Gallery",
      location: "London, United Kingdom",
      description: "Historic collection of European paintings from the 13th to the 19th centuries.",
      country: "United Kingdom",
      city: "London",
      address: "Trafalgar Square, London WC2N 5DN",
      latitude: 51.5089,
      longitude: -0.1283,
      website: "https://www.nationalgallery.org.uk",
      image: "",
      createdAt: "2026-01-05T00:00:00.000Z",
      updatedAt: "2026-01-05T00:00:00.000Z",
    },
  ],
  artists: [
    {
      id: "ar-1",
      fullName: "Vincent van Gogh",
      country: "Netherlands",
      birthYear: 1853,
      artStyle: "Post-Impressionism",
      biography: "Dutch painter, one of the most famous figures in Western art.",
    },
    {
      id: "ar-2",
      fullName: "Leonardo da Vinci",
      country: "Italy",
      birthYear: 1452,
      artStyle: "Renaissance",
      biography: "Italian polymath of the High Renaissance.",
    },
    {
      id: "ar-3",
      fullName: "Frida Kahlo",
      country: "Mexico",
      birthYear: 1907,
      artStyle: "Surrealism",
      biography: "Mexican painter known for portraits and self-portraits.",
    },
  ],
  exhibitions: [
    {
      id: "ex-1",
      name: "Masters of Light",
      startDate: "2026-01-10",
      endDate: "2026-03-15",
      hall: "Hall A",
      curator: "Dr. Smith",
      museumId: "mu-1",
      description: "A journey through impressionism and post-impressionism.",
    },
    {
      id: "ex-2",
      name: "Renaissance Wonders",
      startDate: "2026-04-01",
      endDate: "2026-06-30",
      hall: "Hall B",
      curator: "Prof. Romano",
      museumId: "mu-2",
      description: "Iconic works from the Renaissance era.",
    },
  ],
  events: [
    {
      id: "ev-1",
      title: "Evening Lecture: Seeing Impressionism",
      description: "A public lecture about light, movement, and the birth of modern painting.",
      startDateTime: "2026-10-15T18:00:00.000Z",
      endDateTime: "2026-10-15T20:00:00.000Z",
      locationType: "MUSEUM",
      museumId: "mu-1",
      venueName: "Louvre Museum",
      postEventDescription: "",
      photos: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  ],
  artworks: [
    {
      id: "aw-1",
      title: "Starry Night",
      artistId: "ar-1",
      category: "Painting",
      yearCreated: 1889,
      estimatedValue: 100000000,
      condition: "Excellent",
      location: "Hall A",
      exhibitionId: "ex-1",
      museumId: "mu-2",
      description: "Oil on canvas, iconic swirling sky.",
    },
    {
      id: "aw-2",
      title: "Mona Lisa",
      artistId: "ar-2",
      category: "Painting",
      yearCreated: 1503,
      estimatedValue: 850000000,
      condition: "Excellent",
      location: "Hall B",
      exhibitionId: "ex-2",
      museumId: "mu-1",
      description: "World-famous portrait.",
    },
    {
      id: "aw-3",
      title: "The Two Fridas",
      artistId: "ar-3",
      category: "Painting",
      yearCreated: 1939,
      estimatedValue: 50000000,
      condition: "Good",
      location: "Hall A",
      exhibitionId: "ex-1",
      museumId: "mu-1",
      description: "Double self-portrait.",
    },
  ],
};

export async function readDatabase(): Promise<Database> {
  try {
    const database = JSON.parse(await readFile(databasePath, "utf8")) as Database;
    database.users ??= [];
    database.sessions ??= [];
    database.museums ??= [];
    database.artworks ??= [];
    database.artists ??= [];
    database.exhibitions ??= [];
    if (!Array.isArray(database.events)) database.events = structuredClone(seed.events);
    // Backward-compatible migration for accounts created before roles existed.
    database.users.forEach((user, index) => {
      user.role ??= index === 0 ? "senior_curator" : "curator";
    });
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
