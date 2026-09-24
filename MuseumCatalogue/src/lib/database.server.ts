import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import { SQLiteStorage } from "./sqlite-storage.server";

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

let storage: SQLiteStorage | undefined;

function getStorage(): SQLiteStorage {
  storage ??= new SQLiteStorage(
    resolve(process.env.MUSEUM_DB_FILE ?? "data/museum.db"),
    resolve(process.env.MUSEUM_DATA_FILE ?? "data/museum.json"),
  );
  return storage;
}

export async function readDatabase(): Promise<Database> {
  return getStorage().read();
}

export async function saveDatabase(database: Database): Promise<void> {
  getStorage().save(database);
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
