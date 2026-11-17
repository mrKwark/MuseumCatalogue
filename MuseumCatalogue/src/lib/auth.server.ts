import type SQLite from "better-sqlite3";
import type { UserRole } from "./permissions";
import { hashToken, withSqlTransaction, saveDatabase, type Database } from "./database.server";
import { hasPermission, type Permission } from "./permissions";

export const SESSION_COOKIE = "museum_session";
export class AccessError extends Error {
  constructor(public readonly status: 401 | 403) {
    super(status === 401 ? "Authentication required." : "Insufficient permissions.");
  }
}
export function sessionToken(request: Request): string | undefined {
  return request.headers
    .get("cookie")
    ?.split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
}
function userFromSession(request: Request, database: Database) {
  const token = sessionToken(request);
  if (!token) return null;
  const session = database.sessions.find(
    (item) => item.tokenHash === hashToken(token) && Date.parse(item.expiresAt) > Date.now(),
  );
  const user = session && database.users.find((item) => item.id === session.userId);
  return user ? { id: user.id, name: user.name, email: user.email, role: user.role } : null;
}
export async function currentUser(request: Request) {
  if (!sessionToken(request)) return null;
  return withSqlTransaction((db) => userFromSql(request, db));
}
export async function requireUser(request: Request) {
  const user = await currentUser(request);
  if (!user) throw new AccessError(401);
  return user;
}
type SessionUser = { id: string; name: string; email: string; role: UserRole };
function authorizeUser(user: SessionUser | null, permission: Permission) {
  if (!user) {
    if (hasPermission("guest", permission)) return null;
    throw new AccessError(401);
  }
  if (!hasPermission(user.role, permission)) throw new AccessError(403);
  return user;
}
export async function requirePermission(request: Request, permission: Permission) {
  return withSqlTransaction((db) => authorizeUser(userFromSql(request, db), permission));
}
// Recheck session and role under the same write lock as the actual save. A role
// change, logout or expiration while awaiting geocoding/uploads cannot grant a write.
export async function saveAuthorizedDatabase(
  request: Request,
  permission: Permission,
  database: Database,
) {
  await saveDatabase(database, (current) => {
    authorizeUser(userFromSession(request, current), permission);
  });
}

function userFromSql(request: Request, db: SQLite.Database): SessionUser | null {
  const token = sessionToken(request);
  return token
    ? ((db
        .prepare(
          `SELECT u.id, u.name, u.email, u.role FROM users u
    JOIN sessions s ON s.userId = u.id WHERE s.tokenHash = ? AND julianday(s.expiresAt) > julianday(?)`,
        )
        .get(hashToken(token), new Date().toISOString()) as SessionUser | undefined) ?? null)
    : null;
}

export function requirePermissionInTransaction(
  request: Request,
  permission: Permission,
  db: SQLite.Database,
) {
  const authorized = authorizeUser(userFromSql(request, db), permission);
  if (!authorized) throw new AccessError(401);
  return authorized;
}
