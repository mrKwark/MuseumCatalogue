import { streamRequest } from "./helpers/stream-request.mjs";
import "./register-typescript.mjs";
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import SQLite from "better-sqlite3";
const scratch = mkdtempSync(join(tmpdir(), "museum-admin-panel-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
process.env.MUSEUM_DB_FILE = join(scratch, "museum.db");
process.env.MUSEUM_DATA_FILE = join(scratch, "missing.json");
process.env.MUSEUM_UPLOAD_DIR = join(scratch, "uploads");
process.env.MUSEUM_APP_ORIGIN = "http://localhost";
process.env.GOOGLE_MAPS_API_KEY = "";
const { readDatabase, saveDatabase, hashToken, createToken } =
  await import("../src/lib/database.server.ts");
const { handleApi } = await import("../src/lib/api.server.ts");
const { SQLiteStorage } = await import("../src/lib/sqlite-storage.server.ts");
const cookies = {};
const initial = await readDatabase();
for (const [id, role, name] of [
  ["admin-a", "administrator", "Alice Admin"],
  ["admin-b", "administrator", "Bob Admin"],
  ["registered_user", "registered_user", "Registered Alice"],
  ["curator", "curator", "Curator"],
  ["senior_curator", "senior_curator", "Senior"],
  ["literal", "registered_user", "100%_literal\\name"],
]) {
  initial.users.push({
    id,
    role,
    name,
    email: `${id}@example.test`,
    passwordHash: "sensitive-password-hash",
    createdAt: "2026-01-01",
    privateNote: "must-not-leak",
  });
  const token = createToken();
  cookies[id] = `museum_session=${token}`;
  initial.sessions.push({ tokenHash: hashToken(token), userId: id, expiresAt: "2099-01-01" });
}
await saveDatabase(initial);
const db = new SQLite(process.env.MUSEUM_DB_FILE);
after(() => db.close());
function request(path, cookie = cookies["admin-a"], method = "GET", data, headers = {}) {
  return new Request(`http://localhost/api/admin${path}`, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...headers },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
}
const api = (...args) => handleApi(request(...args));
async function csrf(cookie = cookies["admin-a"]) {
  const r = await api("/csrf", cookie);
  assert.equal(r.status, 200);
  return (await r.json()).csrfToken;
}
async function change(id, role, expectedRole, cookie = cookies["admin-a"], overrides = {}) {
  return api(
    `/users/${id}/role`,
    cookie,
    "PATCH",
    { role, expectedRole },
    {
      origin: "http://localhost",
      "content-type": "application/json",
      "x-csrf-token": await csrf(cookie),
      ...overrides,
    },
  );
}
function auditCount() {
  return db.prepare("SELECT count(*) AS n FROM audit_log").get().n;
}

test("all administrative endpoints reject Guest and nonadministrators, without revealing data", async () => {
  for (const id of [null, "registered_user", "curator", "senior_curator"]) {
    const cookie = id ? cookies[id] : null;
    for (const [path, method, data] of [
      ["/users", "GET"],
      ["/audit", "GET"],
      ["/csrf", "GET"],
      ["/users/curator/role", "PATCH", { role: "administrator", expectedRole: "curator" }],
      ["/users/curator", "DELETE"],
      ["/users", "POST", {}],
    ]) {
      const response = await api(path, cookie, method, data);
      assert.equal(response.status, id ? 403 : 401);
      assert.ok(!(await response.text()).includes("@example.test"));
    }
  }
  assert.equal(auditCount(), 0);
});

test("user list is paginated, sorted, searchable, filtered and contains only public fields", async () => {
  const result = await api("/users?sort=name&direction=asc&pageSize=2&page=2");
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  const page = await result.json();
  assert.equal(page.total, 6);
  assert.equal(page.page, 2);
  assert.equal(page.pageCount, 3);
  assert.equal(page.items.length, 2);
  for (const user of page.items)
    assert.deepEqual(Object.keys(user).sort(), ["createdAt", "email", "id", "name", "role"]);
  const names = (await (await api("/users?sort=name&direction=asc&pageSize=100")).json()).items.map(
    (u) => u.name,
  );
  assert.deepEqual(
    names,
    [...names].sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1)),
  );
  for (const q of ["ALICE", "admin-a@example.test"]) {
    const p = await (await api(`/users?q=${encodeURIComponent(q)}`)).json();
    assert.equal(p.total, q === "ALICE" ? 2 : 1);
  }
  const filtered = await (await api("/users?role=administrator&q=admin")).json();
  assert.equal(filtered.total, 2);
  const literal = await (await api(`/users?q=${encodeURIComponent("%_literal\\")}`)).json();
  assert.equal(literal.total, 1);
  const none = await (await api("/users?q=nonexistent&page=99")).json();
  assert.equal(none.total, 0);
  assert.equal(none.page, 1);
  const output = JSON.stringify(page);
  for (const secret of [
    "sensitive-password-hash",
    "passwordHash",
    "privateNote",
    "must-not-leak",
    "tokenHash",
  ])
    assert.ok(!output.includes(secret));
});

test("invalid queries and SQL injection attempts cannot alter tables", async () => {
  for (const query of [
    "role=guest",
    "page=0",
    "page=-1",
    "page=1.5",
    "pageSize=101",
    "pageSize=0",
    "sort=__proto__",
    "sort=name%3BDROP%20TABLE%20users",
    "direction=DESC%3BDELETE",
    "q=" + "x".repeat(201),
  ])
    assert.equal((await api(`/users?${query}`)).status, 400, query);
  const result = await (await api(`/users?q=${encodeURIComponent("' OR 1=1 --")}`)).json();
  assert.equal(result.total, 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM users").get().n, 6);
});

test("CSRF rejects missing/wrong origin, token, session binding and cross-site requests", async () => {
  const token = await csrf();
  const base = {
    origin: "http://localhost",
    "content-type": "application/json",
    "x-csrf-token": token,
  };
  for (const headers of [
    { ...base, origin: "https://attacker.test" },
    { ...base, origin: "null" },
    { ...base, origin: "" },
    { ...base, "x-csrf-token": "" },
    { ...base, "x-csrf-token": "x".repeat(43) },
    { ...base, "x-csrf-token": "ÿ".repeat(43) },
    { ...base, "sec-fetch-site": "cross-site" },
    { ...base, "x-csrf-token": await csrf(cookies["admin-b"]) },
  ]) {
    assert.equal(
      (
        await api(
          "/users/registered_user/role",
          cookies["admin-a"],
          "PATCH",
          { role: "curator", expectedRole: "registered_user" },
          headers,
        )
      ).status,
      403,
    );
  }
  assert.equal(
    (
      await api(
        "/users/registered_user/role",
        cookies["admin-a"],
        "PATCH",
        { role: "curator", expectedRole: "registered_user" },
        { ...base, "content-type": "text/plain" },
      )
    ).status,
    415,
  );
  assert.equal(auditCount(), 0);
  assert.equal(
    db.prepare("SELECT role FROM users WHERE id='registered_user'").get().role,
    "registered_user",
  );
});

test("production requires a fixed valid origin and rejects origin configuration with a path", async () => {
  const old = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    delete process.env.MUSEUM_APP_ORIGIN;
    assert.equal((await change("registered_user", "curator", "registered_user")).status, 503);
    process.env.MUSEUM_APP_ORIGIN = "http://localhost/untrusted-path";
    assert.equal((await change("registered_user", "curator", "registered_user")).status, 503);
  } finally {
    process.env.MUSEUM_APP_ORIGIN = "http://localhost";
    if (old === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = old;
  }
});

test("invalid roles, payloads, stale selections and unsupported deletion do not change accounts", async () => {
  const token = await csrf();
  const headers = {
    origin: "http://localhost",
    "content-type": "application/json",
    "x-csrf-token": token,
  };
  for (const data of [
    null,
    [],
    {},
    { role: "guest", expectedRole: "registered_user" },
    { role: "curator" },
    { role: "curator", expectedRole: "registered_user", passwordHash: "x" },
  ]) {
    assert.equal(
      (await api("/users/registered_user/role", cookies["admin-a"], "PATCH", data, headers)).status,
      400,
    );
  }
  const bad = request(
    "/users/registered_user/role",
    cookies["admin-a"],
    "PATCH",
    undefined,
    headers,
  );
  assert.equal((await handleApi(streamRequest(bad, () => "{invalid", true))).status, 400);
  assert.equal((await change("missing", "curator", "registered_user")).status, 404);
  assert.equal((await change("registered_user", "curator", "senior_curator")).status, 409);
  assert.equal((await change("registered_user", "registered_user", "registered_user")).status, 409);
  assert.equal((await api("/users/registered_user", cookies["admin-a"], "DELETE")).status, 404);
  assert.equal((await api("/users", cookies["admin-a"], "POST", {})).status, 405);
  assert.equal(auditCount(), 0);
});

test("each of the four roles can be assigned with an atomic secret-free audit entry", async () => {
  let previousRole = "registered_user";
  for (const role of ["curator", "senior_curator", "administrator", "registered_user"]) {
    const before = db.prepare("SELECT * FROM users WHERE id='registered_user'").get();
    const response = await change("registered_user", role, previousRole);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.user.role, role);
    assert.equal(body.user.passwordHash, undefined);
    assert.deepEqual(db.prepare("SELECT * FROM users WHERE id='registered_user'").get(), {
      ...before,
      role,
    });
    const entry = db.prepare("SELECT * FROM audit_log ORDER BY rowid DESC LIMIT 1").get();
    assert.equal(entry.actorUserId, "admin-a");
    assert.equal(entry.targetUserId, "registered_user");
    assert.equal(entry.action, "user.role_changed");
    assert.deepEqual(JSON.parse(entry.detailsJson), { previousRole, newRole: role });
    assert.ok(Number.isFinite(Date.parse(entry.createdAt)));
    previousRole = role;
  }
  assert.equal(auditCount(), 4);
  const result = await api("/audit?pageSize=2&page=2");
  assert.equal(result.headers.get("cache-control"), "no-store");
  const audit = await result.json();
  assert.equal(audit.total, 4);
  assert.equal(audit.items.length, 2);
  for (const entry of audit.items)
    assert.deepEqual(Object.keys(entry).sort(), [
      "action",
      "actorUserId",
      "createdAt",
      "id",
      "newRole",
      "previousRole",
      "targetUserId",
    ]);
  const output = JSON.stringify(audit);
  assert.ok(!output.includes("detailsJson"));
  assert.ok(!output.includes("passwordHash"));
});

test("audit failure rolls back the role, and audit API never exposes raw details", async () => {
  const count = auditCount();
  db.exec(
    "CREATE TRIGGER fail_admin_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'test audit failure'); END;",
  );
  try {
    assert.equal((await change("registered_user", "curator", "registered_user")).status, 400);
  } finally {
    db.exec("DROP TRIGGER fail_admin_audit");
  }
  assert.equal(
    db.prepare("SELECT role FROM users WHERE id='registered_user'").get().role,
    "registered_user",
  );
  assert.equal(auditCount(), count);
  db.prepare("INSERT INTO audit_log VALUES (?,?,?,?,?,?)").run(
    "projection",
    null,
    "registered_user",
    "user.role_changed",
    JSON.stringify({
      previousRole: "registered_user",
      newRole: "curator",
      password: "must-not-leak",
      token: "token-secret",
    }),
    "2099-01-01",
  );
  const output = await (await api("/audit")).text();
  assert.ok(!output.includes("must-not-leak"));
  assert.ok(!output.includes("token-secret"));
});

test("role changes take effect immediately for existing sessions on backend", async () => {
  assert.equal(
    (
      await handleApi(
        new Request("http://localhost/api/museums", {
          method: "POST",
          headers: {
            cookie: cookies.registered_user,
            "content-type": "application/json",
            origin: "http://localhost",
          },
          body: JSON.stringify({ name: "Role check museum", location: "Test location" }),
        }),
      )
    ).status,
    403,
  );
  assert.equal((await change("registered_user", "curator", "registered_user")).status, 200);
  assert.equal(
    (
      await handleApi(
        new Request("http://localhost/api/museums", {
          method: "POST",
          headers: {
            cookie: cookies.registered_user,
            "content-type": "application/json",
            origin: "http://localhost",
          },
          body: JSON.stringify({ name: "Role check museum", location: "Test location" }),
        }),
      )
    ).status,
    201,
  );
  assert.equal((await change("registered_user", "registered_user", "curator")).status, 200);
  assert.equal(
    (
      await handleApi(
        new Request("http://localhost/api/museums", {
          method: "POST",
          headers: {
            cookie: cookies.registered_user,
            "content-type": "application/json",
            origin: "http://localhost",
          },
          body: JSON.stringify({ name: "Role check museum", location: "Test location" }),
        }),
      )
    ).status,
    403,
  );
});

test("administrator authorization is rechecked inside the transaction after parsing the body", async () => {
  const token = await csrf(cookies["admin-b"]);
  const before = auditCount();
  const req = request(
    "/users/registered_user/role",
    cookies["admin-b"],
    "PATCH",
    {},
    { origin: "http://localhost", "content-type": "application/json", "x-csrf-token": token },
  );
  const streamed = streamRequest(req, () => {
    db.prepare("UPDATE users SET role='registered_user' WHERE id='admin-b'").run();
    return { role: "curator", expectedRole: "registered_user" };
  });
  assert.equal((await handleApi(streamed)).status, 403);
  assert.equal(auditCount(), before);
  assert.equal(
    db.prepare("SELECT role FROM users WHERE id='registered_user'").get().role,
    "registered_user",
  );
});

test("the last administrator cannot be demoted, including by their own session", async () => {
  const before = auditCount();
  assert.equal((await change("admin-a", "curator", "administrator")).status, 409);
  assert.equal(auditCount(), before);
  assert.equal(db.prepare("SELECT role FROM users WHERE id='admin-a'").get().role, "administrator");
  assert.equal((await api("/users", cookies["admin-b"])).status, 403);
});

test("expired or revoked sessions cannot use a previously issued CSRF token", async () => {
  const token = await csrf();
  const expires = db.prepare("SELECT * FROM sessions WHERE userId='admin-a'").get();
  db.prepare("UPDATE sessions SET expiresAt='2000-01-01' WHERE userId='admin-a'").run();
  const headers = {
    origin: "http://localhost",
    "content-type": "application/json",
    "x-csrf-token": token,
  };
  assert.equal(
    (
      await api(
        "/users/registered_user/role",
        cookies["admin-a"],
        "PATCH",
        { role: "curator", expectedRole: "registered_user" },
        headers,
      )
    ).status,
    401,
  );
  db.prepare("UPDATE sessions SET expiresAt=? WHERE userId='admin-a'").run(expires.expiresAt);
});

function race(file, actors) {
  return new Promise((resolve, reject) => {
    let ready = 0,
      completed = 0;
    const statuses = [];
    const children = [];
    const timeout = setTimeout(() => {
      children.forEach((child) => child.kill());
      reject(new Error("Admin race timeout"));
    }, 15000);
    const fail = (error) => {
      clearTimeout(timeout);
      children.forEach((child) => child.kill());
      reject(error);
    };
    for (const actor of actors) {
      const child = spawn(process.execPath, ["tests/helpers/admin-race-worker.mjs"], {
        env: { ...process.env, MUSEUM_DB_FILE: file },
        stdio: ["ignore", "ignore", "pipe", "ipc"],
      });
      children.push(child);
      child.on("error", fail);
      child.on("message", (message) => {
        if (message.type === "ready" && ++ready === actors.length)
          children.forEach((c) => c.send({ type: "go" }));
        if (message.type === "result") statuses.push(message.status);
      });
      child.on("exit", (code) => {
        if (code !== 0) return fail(new Error("Admin race worker failed"));
        if (++completed === actors.length) {
          clearTimeout(timeout);
          resolve(statuses);
        }
      });
      child.send({ type: "prepare", ...actor });
    }
  });
}

test("two independent processes cannot demote both remaining administrators", async () => {
  for (const crossDemote of [false, true]) {
    const file = join(scratch, `race-${crossDemote}.db`);
    const store = new SQLiteStorage(file, join(scratch, "missing.json"));
    const fixture = store.read();
    const actors = [];
    for (const id of ["one", "two"]) {
      const token = createToken();
      fixture.users.push({
        id,
        name: id,
        email: `${id}@example.test`,
        role: "administrator",
        passwordHash: null,
        createdAt: "2026-01-01",
      });
      fixture.sessions.push({ tokenHash: hashToken(token), userId: id, expiresAt: "2099-01-01" });
      actors.push({
        id: crossDemote ? (id === "one" ? "two" : "one") : id,
        cookie: `museum_session=${token}`,
      });
    }
    store.save(fixture);
    store.close();
    const statuses = await race(file, actors);
    assert.deepEqual(statuses.sort(), crossDemote ? [200, 403] : [200, 409]);
    const connection = new SQLite(file);
    assert.equal(
      connection.prepare("SELECT count(*) AS n FROM users WHERE role='administrator'").get().n,
      1,
    );
    assert.equal(connection.prepare("SELECT count(*) AS n FROM audit_log").get().n, 1);
    assert.equal(connection.pragma("integrity_check", { simple: true }), "ok");
    assert.deepEqual(connection.pragma("foreign_key_check"), []);
    connection.close();
  }
});

test("authenticated permission events notify the affected user after commit without exposing secrets", async () => {
  const guest = await handleApi(new Request("http://localhost/api/auth/changes"));
  assert.equal(guest.status, 401);
  const controller = new AbortController();
  const response = await handleApi(
    new Request("http://localhost/api/auth/changes", {
      headers: { cookie: cookies.registered_user },
      signal: controller.signal,
    }),
  );
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  const reader = response.body.getReader();
  assert.equal(
    new TextDecoder().decode((await reader.read()).value),
    "event: permissions\ndata: refresh\n\n",
  );
  const pending = reader.read();
  assert.equal((await change("registered_user", "curator", "registered_user")).status, 200);
  const message = new TextDecoder().decode((await pending).value);
  assert.equal(message, "event: permissions\ndata: refresh\n\n");
  assert.equal(
    db.prepare("SELECT role FROM users WHERE id='registered_user'").get().role,
    "curator",
  );
  controller.abort();
  await reader.cancel();
});
