import { jsonBody } from "./request-security.server";
import { getServerConfig } from "./config.server";
import { publishRoleChange } from "./auth-events.server";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { withSqlTransaction } from "./database.server";
import { requirePermissionInTransaction, sessionToken } from "./auth.server";
import { userRoles, type UserRole } from "./permissions";
import type { AdminUser, RoleAudit } from "./admin-types";

export class AdminError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      vary: "Cookie",
    },
  });
const isRole = (value: unknown): value is UserRole =>
  typeof value === "string" && userRoles.includes(value as UserRole);
const publicUserColumns = "id, name, email, role, createdAt";
function integer(params: URLSearchParams, key: string, fallback: number, max: number) {
  const value = params.get(key);
  if (value === null) return fallback;
  if (!/^[1-9]\d*$/.test(value) || Number(value) > max)
    throw new AdminError(400, `Invalid ${key}.`);
  return Number(value);
}
function pageRequest(params: URLSearchParams) {
  return {
    page: integer(params, "page", 1, 1000000),
    pageSize: integer(params, "pageSize", 20, 100),
  };
}
function pagination(total: number, requested: ReturnType<typeof pageRequest>) {
  const pageCount = Math.max(1, Math.ceil(total / requested.pageSize));
  const page = Math.min(pageCount, requested.page);
  return { total, page, pageSize: requested.pageSize, pageCount };
}
function csrfToken(request: Request) {
  return createHmac("sha256", sessionToken(request) ?? "")
    .update("museum-admin-csrf-v1")
    .digest("base64url");
}
function verifyCsrf(request: Request) {
  const { appOrigin: configured, nodeEnv } = getServerConfig();
  if (!configured && nodeEnv === "production")
    throw new AdminError(503, "Administrative changes require MUSEUM_APP_ORIGIN configuration.");
  let origin: string;
  try {
    const url = new URL(configured ?? request.url);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      (configured && (url.pathname !== "/" || url.search || url.hash))
    )
      throw new Error();
    origin = url.origin;
  } catch {
    throw new AdminError(503, "Invalid MUSEUM_APP_ORIGIN configuration.");
  }
  const fetchSite = request.headers.get("sec-fetch-site");
  if (
    request.headers.get("origin") !== origin ||
    (fetchSite && !["same-origin", "none"].includes(fetchSite))
  )
    throw new AdminError(403, "CSRF origin check failed.");
  const actual = request.headers.get("x-csrf-token") ?? "";
  const expected = csrfToken(request);
  if (
    !/^[A-Za-z0-9_-]{43}$/.test(actual) ||
    actual.length !== expected.length ||
    !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
  )
    throw new AdminError(403, "Invalid CSRF token.");
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  )
    throw new AdminError(415, "JSON content type is required.");
}
function listUsers(request: Request, params: URLSearchParams) {
  return withSqlTransaction((db) => {
    requirePermissionInTransaction(request, "users.read", db);
    const requested = pageRequest(params);
    const q = (params.get("q") ?? "").trim();
    if (q.length > 200) throw new AdminError(400, "Search is too long.");
    const role = params.get("role") ?? "";
    if (role && !isRole(role)) throw new AdminError(400, "Invalid role filter.");
    const sort = params.get("sort") ?? "createdAt";
    if (!["id", "name", "email", "role", "createdAt"].includes(sort))
      throw new AdminError(400, "Invalid sort column.");
    const direction = params.get("direction") ?? "desc";
    if (!["asc", "desc"].includes(direction)) throw new AdminError(400, "Invalid sort direction.");
    const conditions: string[] = [];
    const values: string[] = [];
    if (q) {
      conditions.push("(name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\')");
      const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
      values.push(pattern, pattern);
    }
    if (role) {
      conditions.push("role = ?");
      values.push(role);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const { total } = db.prepare(`SELECT count(*) AS total FROM users ${where}`).get(...values) as {
      total: number;
    };
    const page = pagination(total, requested);
    // Sort identifiers are allowlisted above; all request values are bound.
    const items = db
      .prepare(
        `SELECT ${publicUserColumns} FROM users ${where} ORDER BY "${sort}" COLLATE NOCASE ${direction}, id ASC LIMIT ? OFFSET ?`,
      )
      .all(...values, page.pageSize, (page.page - 1) * page.pageSize) as AdminUser[];
    return { ...page, items };
  });
}
function listAudit(request: Request, params: URLSearchParams) {
  return withSqlTransaction((db) => {
    requirePermissionInTransaction(request, "users.read", db);
    const requested = pageRequest(params);
    const where =
      "WHERE action IN ('user.role_changed', 'administrator.bootstrap.created', 'administrator.bootstrap.promoted')";
    const { total } = db.prepare(`SELECT count(*) AS total FROM audit_log ${where}`).get() as {
      total: number;
    };
    const page = pagination(total, requested);
    const rows = db
      .prepare(
        `SELECT id, actorUserId, targetUserId, action, createdAt,
      json_extract(detailsJson, '$.previousRole') AS previousRole,
      CASE WHEN action = 'user.role_changed' THEN json_extract(detailsJson, '$.newRole') ELSE 'administrator' END AS newRole
      FROM audit_log ${where} ORDER BY createdAt DESC, rowid DESC LIMIT ? OFFSET ?`,
      )
      .all(page.pageSize, (page.page - 1) * page.pageSize) as RoleAudit[];
    const items = rows.map((row) => ({
      ...row,
      previousRole: isRole(row.previousRole) ? row.previousRole : null,
      newRole: isRole(row.newRole) ? row.newRole : null,
    }));
    return { ...page, items };
  });
}
export async function handleAdmin(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/api/admin/users" && request.method === "GET")
    return json(listUsers(request, url.searchParams));
  if (url.pathname === "/api/admin/audit" && request.method === "GET")
    return json(listAudit(request, url.searchParams));
  if (url.pathname === "/api/admin/csrf" && request.method === "GET") {
    withSqlTransaction((db) => requirePermissionInTransaction(request, "users.roles.manage", db));
    return json({ csrfToken: csrfToken(request) });
  }
  const match = url.pathname.match(/^\/api\/admin\/users\/([^/]+)\/role$/);
  if (match && request.method === "PATCH") {
    withSqlTransaction((db) => requirePermissionInTransaction(request, "users.roles.manage", db));
    verifyCsrf(request);
    const data = await jsonBody(request);
    if (
      !isRole(data.role) ||
      !isRole(data.expectedRole) ||
      Object.keys(data).some((key) => !["role", "expectedRole"].includes(key))
    )
      throw new AdminError(400, "Provide role and expectedRole using valid user roles.");
    let id: string;
    try {
      id = decodeURIComponent(match[1]);
    } catch {
      throw new AdminError(400, "Invalid user ID.");
    }
    const user = withSqlTransaction((db) => {
      const actor = requirePermissionInTransaction(request, "users.roles.manage", db);
      const target = db.prepare(`SELECT ${publicUserColumns} FROM users WHERE id = ?`).get(id) as
        AdminUser | undefined;
      if (!target) throw new AdminError(404, "User not found.");
      if (target.role !== data.expectedRole)
        throw new AdminError(409, "The user's role changed. Refresh and try again.");
      if (target.role === data.role) throw new AdminError(409, "The user already has this role.");
      if (target.role === "administrator" && data.role !== "administrator") {
        const { count } = db
          .prepare("SELECT count(*) AS count FROM users WHERE role = 'administrator'")
          .get() as { count: number };
        if (count <= 1) throw new AdminError(409, "The last administrator cannot be demoted.");
      }
      db.prepare("UPDATE users SET role = ? WHERE id = ?").run(data.role, id);
      db.prepare(
        `INSERT INTO audit_log (id, actorUserId, targetUserId, action, detailsJson, createdAt)
        VALUES (?, ?, ?, 'user.role_changed', ?, ?)`,
      ).run(
        randomUUID(),
        actor.id,
        id,
        JSON.stringify({ previousRole: target.role, newRole: data.role }),
        new Date().toISOString(),
      );
      return { ...target, role: data.role as UserRole };
    }, true);
    publishRoleChange(user.id);
    return json({ user });
  }
  // Every administrative route, including unsupported methods, requires an admin.
  withSqlTransaction((db) => requirePermissionInTransaction(request, "users.read", db));
  const known =
    match || ["/api/admin/users", "/api/admin/audit", "/api/admin/csrf"].includes(url.pathname);
  return json({ error: known ? "Method not allowed." : "Not found." }, known ? 405 : 404);
}
