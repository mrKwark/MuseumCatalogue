import "./register-typescript.mjs";
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const scratch = mkdtempSync(join(tmpdir(), "museum-registration-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
process.env.MUSEUM_DB_FILE = join(scratch, "museum.db");
process.env.MUSEUM_DATA_FILE = join(scratch, "missing.json");
process.env.MUSEUM_UPLOAD_DIR = join(scratch, "uploads");
process.env.MUSEUM_APP_ORIGIN = "http://localhost";
const { handleApi } = await import("../src/lib/api.server.ts");
const { readDatabase, saveDatabase, verifyPassword, hashToken } =
  await import("../src/lib/database.server.ts");
const valid = { name: "New User", email: "first@example.test", password: "test-password" };
function api(path, data, cookie, method = "POST") {
  const headers = { "content-type": "application/json", origin: "http://localhost" };
  if (cookie) headers.cookie = cookie;
  return handleApi(
    new Request(`http://localhost/api${path}`, {
      method,
      headers,
      body: data === undefined ? undefined : JSON.stringify(data),
    }),
  );
}
const cookieOf = (response) => response.headers.get("set-cookie")?.split(";")[0];
let firstCookie;

test("first registration gets Registered User, salted password hash and hashed server session", async () => {
  assert.equal((await readDatabase()).users.length, 0);
  const response = await api("/auth/register", {
    ...valid,
    name: "  New User  ",
    email: " FIRST@EXAMPLE.TEST ",
  });
  assert.equal(response.status, 201);
  const { user } = await response.json();
  assert.equal(user.role, "registered_user");
  assert.equal(user.name, "New User");
  assert.equal(user.email, valid.email);
  assert.deepEqual(Object.keys(user).sort(), ["email", "id", "name", "role"]);
  firstCookie = cookieOf(response);
  assert.ok(firstCookie);
  assert.match(response.headers.get("set-cookie"), /HttpOnly/);
  assert.match(response.headers.get("set-cookie"), /SameSite=Lax/);
  const db = await readDatabase();
  assert.equal(db.users.length, 1);
  assert.equal(db.sessions.length, 1);
  const stored = db.users[0];
  assert.ok(stored.passwordHash !== valid.password);
  assert.match(stored.passwordHash, /^[a-f0-9]{32}:[a-f0-9]{128}$/);
  assert.ok(verifyPassword(valid.password, stored.passwordHash));
  const token = firstCookie.slice("museum_session=".length);
  assert.equal(db.sessions[0].tokenHash, hashToken(token));
  assert.notEqual(db.sessions[0].tokenHash, token);
  assert.equal(db.sessions[0].userId, stored.id);
  const ttl = Date.parse(db.sessions[0].expiresAt) - Date.now();
  assert.ok(ttl > 604790000 && ttl <= 604800000);
});

for (const role of [undefined, "administrator", "curator", "senior_curator", "guest", "invalid"]) {
  test(`subsequent registration ignores role injection: ${String(role)}`, async () => {
    const email = `injected-${role ?? "omitted"}@example.test`;
    const response = await api("/auth/register", {
      ...valid,
      email,
      role,
      id: "attacker-id",
      permissions: ["users.roles.manage"],
      user: { role: "administrator" },
    });
    assert.equal(response.status, 201);
    const { user } = await response.json();
    assert.equal(user.role, "registered_user");
    assert.notEqual(user.id, "attacker-id");
    assert.equal(
      (await readDatabase()).users.find((u) => u.id === user.id).role,
      "registered_user",
    );
  });
}

test("validation rejects malformed JSON, nonobjects, wrong types and invalid values without changes", async () => {
  const invalid = [
    null,
    [],
    "text",
    123,
    {},
    { ...valid, name: null },
    { ...valid, name: ["User"] },
    { ...valid, email: 123 },
    { ...valid, password: 12345678 },
    { ...valid, name: " " },
    { ...valid, name: "a" },
    { ...valid, name: "a".repeat(201) },
    { ...valid, email: "no-at-sign" },
    { ...valid, email: "a@@b.test" },
    { ...valid, email: "a @b.test" },
    { ...valid, email: "a".repeat(250) + "@x.test" },
    { ...valid, password: "1234567" },
    { ...valid, password: "a".repeat(1025) },
  ];
  const before = await readDatabase();
  for (const data of invalid)
    assert.equal((await api("/auth/register", data)).status, 400, JSON.stringify(data));
  const bad = await handleApi(
    new Request("http://localhost/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: "{invalid",
    }),
  );
  assert.equal(bad.status, 400);
  assert.deepEqual(await readDatabase(), before);
});

test("duplicate normalized email returns 409, creates no session and preserves the existing user", async () => {
  const before = await readDatabase();
  for (const email of [valid.email, " FIRST@EXAMPLE.TEST "]) {
    const response = await api("/auth/register", {
      ...valid,
      email,
      password: "other-password",
      role: "administrator",
    });
    assert.equal(response.status, 409);
    assert.equal(response.headers.get("set-cookie"), null);
  }
  assert.deepEqual(await readDatabase(), before);
});

test("simultaneous same-email requests yield one account and one initial session", async () => {
  const before = await readDatabase();
  const responses = await Promise.all([
    api("/auth/register", { ...valid, email: " concurrent@example.test ", role: "administrator" }),
    api("/auth/register", { ...valid, email: "CONCURRENT@EXAMPLE.TEST", role: "curator" }),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409]);
  assert.equal(responses.filter((r) => cookieOf(r)).length, 1);
  const db = await readDatabase();
  assert.equal(db.users.length, before.users.length + 1);
  assert.equal(db.sessions.length, before.sessions.length + 1);
  const users = db.users.filter((u) => u.email === "concurrent@example.test");
  assert.equal(users.length, 1);
  assert.equal(users[0].role, "registered_user");
});

test("correct password logs in; wrong password returns 401 without creating a session", async () => {
  const before = await readDatabase();
  const wrong = await api("/auth/login", { email: valid.email, password: "wrong-password" });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get("set-cookie"), null);
  assert.deepEqual(await readDatabase(), before);
  const correct = await api("/auth/login", {
    email: " FIRST@EXAMPLE.TEST ",
    password: valid.password,
    role: "administrator",
  });
  assert.equal(correct.status, 200);
  assert.equal((await correct.json()).user.role, "registered_user");
  const cookie = cookieOf(correct);
  assert.equal((await api("/auth/me", undefined, cookie, "GET")).status, 200);
  assert.equal((await api("/auth/logout", undefined, cookie)).status, 200);
  assert.equal((await api("/auth/me", undefined, cookie, "GET")).status, 401);
});

test("new Registered User can browse but cannot mutate any collection or photos", async () => {
  for (const collection of ["museums", "artists", "artworks", "exhibitions", "events"]) {
    const get = await api(`/${collection}`, undefined, firstCookie, "GET");
    assert.equal(get.status, 200);
    const [item] = await get.json();
    assert.equal(
      (await api(`/${collection}/${item.id}`, undefined, firstCookie, "GET")).status,
      200,
    );
    assert.equal(
      (await api(`/${collection}`, { ...item, role: "administrator" }, firstCookie)).status,
      403,
    );
    assert.equal(
      (await api(`/${collection}/${item.id}`, { ...item, photos: [] }, firstCookie, "PUT")).status,
      403,
    );
    assert.equal(
      (await api(`/${collection}/${item.id}`, undefined, firstCookie, "DELETE")).status,
      403,
    );
  }
  assert.equal((await api("/photos", {}, firstCookie)).status, 403);
  assert.equal((await api("/photos/missing", undefined, firstCookie, "DELETE")).status, 403);
});

test("new registration preserves existing accounts, hashes, roles and sessions", async () => {
  // Explicit fixture setup emulates preexisting privileged accounts, not an admin endpoint.
  const fixture = await readDatabase();
  for (const [index, role] of ["curator", "senior_curator", "administrator"].entries())
    fixture.users[index].role = role;
  await saveDatabase(fixture);
  const before = await readDatabase();
  const response = await api("/auth/register", { ...valid, email: "after-existing@example.test" });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).user.role, "registered_user");
  const after = await readDatabase();
  assert.deepEqual(after.users.slice(0, before.users.length), before.users);
  assert.deepEqual(after.sessions.slice(0, before.sessions.length), before.sessions);
});

test("passwords retain whitespace, salts differ, and production cookies are Secure", async () => {
  const oldEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const password = "  pass word  ";
    for (const email of ["salt-one@example.test", "salt-two@example.test"]) {
      const response = await api("/auth/register", { ...valid, email, password });
      assert.equal(response.status, 201);
      assert.match(response.headers.get("set-cookie"), /; Secure/);
    }
    const users = (await readDatabase()).users.filter((u) => u.email.startsWith("salt-"));
    assert.equal(users.length, 2);
    assert.notEqual(users[0].passwordHash, users[1].passwordHash);
    assert.ok(users.every((u) => verifyPassword(password, u.passwordHash)));
    assert.ok(users.every((u) => !verifyPassword(password.trim(), u.passwordHash)));
  } finally {
    if (oldEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = oldEnv;
  }
});
