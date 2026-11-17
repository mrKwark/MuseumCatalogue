import "./register-typescript.mjs";
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const scratch = mkdtempSync(join(tmpdir(), "museum-rbac-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
process.env.MUSEUM_DB_FILE = join(scratch, "museum.db");
process.env.MUSEUM_DATA_FILE = join(scratch, "missing.json");
process.env.MUSEUM_UPLOAD_DIR = join(scratch, "uploads");
process.env.GOOGLE_MAPS_API_KEY = "";
process.env.MUSEUM_APP_ORIGIN = "http://localhost";
const { readDatabase, saveDatabase, createToken, hashToken } =
  await import("../src/lib/database.server.ts");
const { permissions, hasPermission } = await import("../src/lib/permissions.ts");
const { requireUser, requirePermission, saveAuthorizedDatabase } =
  await import("../src/lib/auth.server.ts");
const { handleApi } = await import("../src/lib/api.server.ts");
const { seed } = await import("../src/lib/database-seed.server.ts");
const expected = {
  guest: ["catalogue.read"],
  registered_user: ["catalogue.read"],
  curator: [
    "catalogue.read",
    "catalogue.create",
    "catalogue.update",
    "photos.upload",
    "photos.delete",
  ],
  senior_curator: [
    "catalogue.read",
    "catalogue.create",
    "catalogue.update",
    "photos.upload",
    "photos.delete",
    "catalogue.delete",
  ],
  administrator: [...permissions],
};
const cookies = {};
const database = await readDatabase();
for (const role of Object.keys(expected).filter((role) => role !== "guest")) {
  database.users.push({
    id: role,
    name: role,
    email: `${role}@example.test`,
    passwordHash: null,
    role,
    createdAt: "2026-01-01",
  });
  const token = createToken();
  cookies[role] = `museum_session=${token}`;
  database.sessions.push({ tokenHash: hashToken(token), userId: role, expiresAt: "2099-01-01" });
}
await saveDatabase(database);
function request(path, method = "GET", data, cookie) {
  const headers = { origin: "http://localhost" };
  if (cookie) headers.cookie = cookie;
  if (data !== undefined && !(data instanceof FormData))
    headers["content-type"] = "application/json";
  return new Request(`http://localhost/api${path}`, {
    method,
    headers,
    body: data instanceof FormData ? data : data === undefined ? undefined : JSON.stringify(data),
  });
}
const api = (path, method, data, cookie) => handleApi(request(path, method, data, cookie));
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/HsAAAAASUVORK5CYII=",
  "base64",
);
function form(collection, id) {
  const f = new FormData();
  f.set("entityType", collection);
  f.set("entityId", id);
  f.set("file", new File([png], "test.png", { type: "image/png" }));
  return f;
}
for (const [role, allowed] of Object.entries(expected)) {
  test(`${role}: permission matrix and direct API requests for all five collections`, async () => {
    const cookie = cookies[role];
    const denied = role === "guest" ? 401 : 403;
    for (const permission of permissions)
      assert.equal(hasPermission(role, permission), allowed.includes(permission), permission);
    await requirePermission(request("/museums", "GET", undefined, cookie), "catalogue.read");
    if (role !== "guest") {
      assert.equal((await requireUser(request("/auth/me", "GET", undefined, cookie))).role, role);
      assert.equal(
        (await (await api("/auth/me", "GET", undefined, cookie)).json()).user.role,
        role,
      );
    }
    for (const permission of ["users.read", "users.roles.manage"]) {
      const operation = () =>
        requirePermission(request("/reserved", "GET", undefined, cookie), permission);
      if (role === "administrator") assert.equal((await operation()).role, role);
      else await assert.rejects(operation, (error) => error.status === denied);
    }
    for (const collection of ["museums", "artists", "artworks", "exhibitions", "events"]) {
      assert.equal((await api(`/${collection}`, "GET", undefined, cookie)).status, 200);
      const original = structuredClone(seed[collection][0]);
      assert.equal(
        (await api(`/${collection}/${original.id}`, "GET", undefined, cookie)).status,
        200,
      );
      if (collection === "museums")
        for (const key of ["address", "city", "country", "location"])
          original[key] = key === "location" ? "Test location" : "";
      const create = await api(
        `/${collection}`,
        "POST",
        { ...original, role: "administrator" },
        cookie,
      );
      if (!allowed.includes("catalogue.create")) {
        assert.equal(create.status, denied);
        assert.equal(
          (await api(`/${collection}/${original.id}`, "PUT", { ...original, photos: [] }, cookie))
            .status,
          denied,
        );
        assert.equal(
          (await api(`/${collection}/${original.id}`, "DELETE", undefined, cookie)).status,
          denied,
        );
        assert.equal(
          (await api("/photos", "POST", form(collection, original.id), cookie)).status,
          denied,
        );
        assert.equal((await api("/photos/missing", "DELETE", undefined, cookie)).status, denied);
        continue;
      }
      assert.equal(create.status, 201);
      const created = await create.json();
      assert.equal(
        (
          await api(
            `/${collection}/${created.id}`,
            "PUT",
            { ...created, description: "RBAC edited" },
            cookie,
          )
        ).status,
        200,
      );
      const upload = await api("/photos", "POST", form(collection, created.id), cookie);
      assert.equal(upload.status, 201);
      const photo = await upload.json();
      assert.ok(existsSync(join(scratch, "uploads", `${photo.id}.png`)));
      assert.equal((await api(`/photos/${photo.id}`)).status, 200);
      assert.equal((await api(`/photos/${photo.id}`, "DELETE", undefined, cookie)).status, 200);
      assert.ok(!existsSync(join(scratch, "uploads", `${photo.id}.png`)));
      const deletion = await api(`/${collection}/${created.id}`, "DELETE", undefined, cookie);
      assert.equal(deletion.status, allowed.includes("catalogue.delete") ? 200 : 403);
      if (deletion.status === 403)
        assert.equal((await api(`/${collection}/${created.id}`)).status, 200);
    }
  });
}

test("forged, expired, revoked and orphaned sessions never authorize writes", async () => {
  const db = await readDatabase();
  db.sessions.push({
    tokenHash: hashToken("expired"),
    userId: "administrator",
    expiresAt: "2000-01-01",
  });
  db.sessions.push({
    tokenHash: hashToken("invalid-date"),
    userId: "administrator",
    expiresAt: "invalid",
  });
  await saveDatabase(db);
  for (const cookie of [
    undefined,
    "museum_session=forged",
    "museum_session=expired",
    "museum_session=invalid-date",
    "role=administrator",
  ]) {
    assert.equal((await api("/auth/me", "GET", undefined, cookie)).status, 401);
    assert.equal((await api("/museums", "POST", { role: "administrator" }, cookie)).status, 401);
    await assert.rejects(
      () => requireUser(request("/auth/me", "GET", undefined, cookie)),
      (e) => e.status === 401,
    );
  }
  const revoked = await readDatabase();
  revoked.sessions = revoked.sessions.filter((s) => s.userId !== "registered_user");
  await saveDatabase(revoked);
  assert.equal((await api("/museums", "POST", {}, cookies.registered_user)).status, 401);
  const removed = await readDatabase();
  removed.users = removed.users.filter((u) => u.id !== "senior_curator");
  await saveDatabase(removed);
  assert.equal((await api("/museums", "POST", {}, cookies.senior_curator)).status, 401);
});

test("roles come from database, including a downgrade during asynchronous geocoding", async () => {
  const originalFetch = globalThis.fetch;
  process.env.GOOGLE_MAPS_API_KEY = "test-only-key";
  const before = await readDatabase();
  const count = before.museums.length;
  globalThis.fetch = async () => {
    const db = await readDatabase();
    db.users.find((u) => u.id === "administrator").role = "registered_user";
    await saveDatabase(db);
    return Response.json({
      status: "OK",
      results: [{ formatted_address: "Riga", geometry: { location: { lat: 57, lng: 24 } } }],
    });
  };
  try {
    assert.equal(
      (
        await api(
          "/museums",
          "POST",
          { name: "Must not save", address: "Riga", location: "Riga" },
          cookies.administrator,
        )
      ).status,
      403,
    );
    assert.equal((await readDatabase()).museums.length, count);
    assert.equal(
      (await (await api("/auth/me", "GET", undefined, cookies.administrator)).json()).user.role,
      "registered_user",
    );
    assert.equal(
      (await api("/museums/mu-1", "DELETE", { role: "administrator" }, cookies.administrator))
        .status,
      403,
    );
  } finally {
    globalThis.fetch = originalFetch;
    process.env.GOOGLE_MAPS_API_KEY = "";
  }
});

test("transaction guard also rejects revoked sessions without persisting changes", async () => {
  const edit = await readDatabase();
  edit.museums[0].name = "Must not persist";
  const revoked = await readDatabase();
  revoked.sessions = revoked.sessions.filter((s) => s.userId !== "curator");
  await saveDatabase(revoked);
  await assert.rejects(
    () =>
      saveAuthorizedDatabase(
        request("/museums", "PUT", undefined, cookies.curator),
        "catalogue.update",
        edit,
      ),
    (e) => e.status === 401,
  );
  assert.notEqual((await readDatabase()).museums[0].name, "Must not persist");
});

test("unknown permissions/roles fail closed; unsupported methods and future endpoints do not mutate", async () => {
  for (const role of ["invalid", "__proto__", "constructor", null, undefined]) {
    for (const permission of permissions) assert.equal(hasPermission(role, permission), false);
  }
  assert.equal(hasPermission("administrator", "unknown.permission"), false);
  assert.equal((await api("/museums/mu-1", "PATCH", {})).status, 405);
  assert.equal((await api("/photos/missing", "PUT", {})).status, 405);
  assert.equal((await api("/admin/users", "GET")).status, 401);
  assert.equal(
    (await api("/users", "POST", { role: "administrator" }, cookies.administrator)).status,
    404,
  );
  assert.equal((await api("/geocode")).status, 400);
  assert.equal((await api("/auth/logout", "POST")).status, 200);
});
