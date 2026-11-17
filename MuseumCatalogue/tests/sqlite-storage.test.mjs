import "./register-typescript.mjs";
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import SQLite from "better-sqlite3";

const { SQLiteStorage, StorageConflictError } = await import("../src/lib/sqlite-storage.server.ts");
const { seed } = await import("../src/lib/database-seed.server.ts");
const scratch = mkdtempSync(join(tmpdir(), "museum-sqlite-tests-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
let sequence = 0;
function fixture(data = seed) {
  const prefix = join(scratch, `case-${sequence++}`);
  const legacy = `${prefix}.json`;
  const file = `${prefix}.db`;
  writeFileSync(legacy, JSON.stringify(data));
  return { legacy, file, open: () => new SQLiteStorage(file, legacy) };
}
const counts = (data) =>
  Object.fromEntries(Object.entries(data).map(([key, rows]) => [key, rows.length]));

test("imports actual legacy records/IDs once, retains source, restart never reads JSON", () => {
  const sourceFile = new URL("../data/museum.json", import.meta.url);
  const source = existsSync(sourceFile) ? readFileSync(sourceFile, "utf8") : JSON.stringify(seed);
  const input = JSON.parse(source);
  const f = fixture(input);
  let store = f.open();
  const result = store.read();
  for (const [table, rows] of Object.entries(input)) {
    assert.equal(result[table].length, rows.length);
    for (const [index, row] of rows.entries()) {
      // Boolean assertion avoids ever printing credential values on a failure.
      assert.ok(
        Object.entries(row).every(
          ([key, value]) => JSON.stringify(result[table][index][key]) === JSON.stringify(value),
        ),
      );
    }
  }
  assert.equal(result.events.length, input.events?.length ?? seed.events.length);
  result.museums[0].name = "SQLite survives restart";
  store.save(result);
  store.close();
  assert.equal(readFileSync(f.legacy, "utf8"), JSON.stringify(input));
  writeFileSync(f.legacy, "intentionally invalid after import");
  store = f.open();
  assert.equal(store.read().museums[0].name, "SQLite survives restart");
  store.close();
  // Reopen in a new process, not just another connection in this process.
  const child = spawnSync(
    process.execPath,
    [
      "--import",
      "./tests/register-typescript.mjs",
      "--input-type=module",
      "-e",
      `import { SQLiteStorage } from './src/lib/sqlite-storage.server.ts';
     const s = new SQLiteStorage(process.env.TEST_DB, process.env.TEST_JSON);
     if(s.read().museums[0].name !== 'SQLite survives restart') process.exit(1);
     s.close();`,
    ],
    { env: { ...process.env, TEST_DB: f.file, TEST_JSON: f.legacy }, encoding: "utf8" },
  );
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr);
});

test("empty database imports once, empty catalogue stays empty after restart", () => {
  const empty = Object.fromEntries(Object.keys(seed).map((key) => [key, []]));
  const f = fixture(empty);
  writeFileSync(f.file, "");
  let store = f.open();
  assert.deepEqual(counts(store.read()), counts(empty));
  store.close();
  writeFileSync(f.legacy, JSON.stringify(seed));
  store = f.open();
  assert.deepEqual(counts(store.read()), counts(empty));
  store.close();
});

test("failed import rolls back fully and is retryable without duplicates", () => {
  const invalid = structuredClone(seed);
  invalid.artworks[0].artistId = "missing-artist";
  const f = fixture(invalid);
  assert.throws(f.open, /FOREIGN KEY/);
  const db = new SQLite(f.file);
  assert.equal(db.pragma("user_version", { simple: true }), 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'").get().n, 0);
  db.close();
  writeFileSync(f.legacy, JSON.stringify(seed));
  const store = f.open();
  assert.deepEqual(counts(store.read()), counts(seed));
  store.close();
});

test("malformed JSON does not silently fall back to seed", () => {
  const f = fixture();
  writeFileSync(f.legacy, "{invalid");
  assert.throws(f.open, /Import was not completed/);
});

test("snapshot writes preserve unrelated concurrent changes and reject stale same-row writes", () => {
  const f = fixture();
  const first = f.open();
  const second = f.open();
  const a = first.read();
  const b = second.read();
  a.museums[0].name = "A";
  b.artists[0].fullName = "B";
  first.save(a);
  second.save(b);
  assert.equal(first.read().museums[0].name, "A");
  assert.equal(first.read().artists[0].fullName, "B");
  const c = first.read();
  const d = second.read();
  c.museums[0].name = "C";
  d.museums[0].name = "D";
  first.save(c);
  assert.throws(() => second.save(d), StorageConflictError);
  assert.equal(first.read().museums[0].name, "C");
  first.close();
  second.close();
});

test("failed save rolls back, later valid saves still work, data binds SQL metacharacters", () => {
  const f = fixture();
  const store = f.open();
  const bad = store.read();
  bad.museums[0].name = "must roll back";
  bad.artworks[0].artistId = "missing";
  assert.throws(() => store.save(bad), /FOREIGN KEY/);
  assert.equal(store.read().museums[0].name, seed.museums[0].name);
  const good = store.read();
  good.museums[0].name = "O'Brien'); DROP TABLE users; --";
  store.save(good);
  assert.equal(store.read().museums[0].name, good.museums[0].name);
  assert.equal(store.read().users.length, 0);
  store.close();
});

test("photos normalize, optional/unknown fields survive, delete clears FK and cascades metadata", () => {
  const input = structuredClone(seed);
  input.museums[0].photos = [
    {
      id: "photo1",
      url: "/api/photos/photo1",
      alt: "Original alt",
      mime: "image/png",
      createdAt: "2026-01-01",
    },
  ];
  input.events[0].ageRestriction = "16_PLUS";
  input.events[0].latitude = 48.8606;
  input.events[0].longitude = 2.3376;
  input.events[0].futureField = { nested: "retained" };
  input.events[0].address = null;
  const f = fixture(input);
  const store = f.open();
  let data = store.read();
  assert.deepEqual(data.museums[0].photos, input.museums[0].photos);
  assert.deepEqual(data.events[0], input.events[0]);
  data.museums = data.museums.filter((row) => row.id !== "mu-1");
  store.save(data);
  data = store.read();
  assert.equal(data.artworks.length, 3);
  assert.equal(data.artworks.find((row) => row.id === "aw-2").museumId, undefined);
  assert.equal(data.events[0].museumId, undefined);
  const db = new SQLite(f.file);
  assert.equal(db.prepare("SELECT count(*) AS n FROM photos").get().n, 0);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
  assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
  db.close();
  store.close();
});

test("existing auth hashes, sessions and legacy roles survive import", async () => {
  const { hashPassword, hashToken, verifyPassword } = await import("../src/lib/database.server.ts");
  const input = structuredClone(seed);
  const passwordHash = hashPassword("test-only-password");
  const tokenHash = hashToken("test-only-token");
  input.users = [
    {
      id: "existing-user",
      name: "Existing",
      email: "existing@example.test",
      passwordHash,
      createdAt: "2026-01-01",
    },
  ];
  input.sessions = [{ tokenHash, userId: "existing-user", expiresAt: "2099-01-01" }];
  const f = fixture(input);
  const store = f.open();
  const data = store.read();
  assert.ok(data.users[0].passwordHash === passwordHash);
  assert.ok(data.sessions[0].tokenHash === tokenHash);
  assert.ok(verifyPassword("test-only-password", data.users[0].passwordHash));
  assert.equal(data.users[0].role, "registered_user");
  store.close();
});

test("API: Guest/auth/roles, all entity CRUD, Events, photo upload/read/delete, logout", async () => {
  const f = fixture();
  process.env.MUSEUM_DB_FILE = f.file;
  process.env.MUSEUM_DATA_FILE = f.legacy;
  process.env.MUSEUM_UPLOAD_DIR = join(scratch, "uploads");
  process.env.MUSEUM_APP_ORIGIN = "http://localhost";
  process.env.GOOGLE_MAPS_API_KEY = "";
  const { handleApi } = await import("../src/lib/api.server.ts");
  async function api(path, method = "GET", body, cookie) {
    const headers = { origin: "http://localhost" };
    if (cookie) headers.cookie = cookie;
    if (body && !(body instanceof FormData)) headers["content-type"] = "application/json";
    return handleApi(
      new Request(`http://localhost/api${path}`, {
        method,
        headers,
        body:
          body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }
  const collections = ["museums", "artists", "exhibitions", "artworks", "events"];
  for (const collection of collections) {
    const response = await api(`/${collection}`);
    assert.equal(response.status, 200);
    const rows = await response.json();
    assert.equal(rows.length, seed[collection].length);
    assert.equal((await api(`/${collection}/${rows[0].id}`)).status, 200);
    assert.equal((await api(`/${collection}`, "POST", {})).status, 401);
  }
  assert.equal((await api("/auth/me")).status, 401);
  const admin = await api("/auth/register", "POST", {
    name: "Senior",
    email: "senior@example.test",
    password: "test-password",
  });
  assert.equal(admin.status, 201);
  const seniorUser = (await admin.json()).user;
  assert.equal(seniorUser.role, "registered_user");
  const adminCookie = admin.headers.get("set-cookie").split(";")[0];
  const curator = await api("/auth/register", "POST", {
    name: "Curator",
    email: "curator@example.test",
    password: "test-password",
  });
  assert.equal(curator.status, 201);
  const curatorUser = (await curator.json()).user;
  assert.equal(curatorUser.role, "registered_user");
  // Privileged CRUD actors are fixtures, never a side effect of registration.
  const { readDatabase, saveDatabase } = await import("../src/lib/database.server.ts");
  const actors = await readDatabase();
  actors.users.find((user) => user.id === seniorUser.id).role = "senior_curator";
  actors.users.find((user) => user.id === curatorUser.id).role = "curator";
  await saveDatabase(actors);
  const cookie = curator.headers.get("set-cookie").split(";")[0];
  assert.equal(
    (await api("/auth/login", "POST", { email: "curator@example.test", password: "wrong" })).status,
    401,
  );
  assert.equal(
    (await api("/auth/login", "POST", { email: "curator@example.test", password: "test-password" }))
      .status,
    200,
  );
  assert.equal(
    (
      await api("/auth/register", "POST", {
        name: "Duplicate",
        email: "curator@example.test",
        password: "test-password",
      })
    ).status,
    409,
  );
  assert.equal((await api("/auth/me", "GET", undefined, cookie)).status, 200);
  for (const collection of collections) {
    const item = structuredClone(seed[collection][0]);
    if (collection === "museums") {
      item.address = "";
      item.city = "";
      item.country = "";
      item.location = "Test location";
    }
    const response = await api(`/${collection}`, "POST", item, cookie);
    assert.equal(response.status, 201, collection);
    const created = await response.json();
    assert.notEqual(created.id, item.id);
    created.description = "Edited through existing API";
    assert.equal((await api(`/${collection}/${created.id}`, "PUT", created, cookie)).status, 200);
    assert.equal(
      (await (await api(`/${collection}/${created.id}`)).json()).description,
      created.description,
    );
    assert.equal(
      (await api(`/${collection}/${created.id}`, "DELETE", undefined, cookie)).status,
      403,
    );
    assert.equal(
      (await api(`/${collection}/${created.id}`, "DELETE", undefined, adminCookie)).status,
      200,
    );
    assert.equal((await api(`/${collection}/${created.id}`)).status, 404);
  }
  assert.equal(
    (await api("/artworks", "POST", { title: "Invalid reference", artistId: "missing" }, cookie))
      .status,
    400,
  );
  assert.equal(
    (await api("/events", "POST", { ...seed.events[0], ageRestriction: "bad" }, cookie)).status,
    400,
  );
  // Avoid external geocoding; only this response is stubbed, not storage or API logic.
  const originalFetch = globalThis.fetch;
  const previousKey = process.env.GOOGLE_MAPS_API_KEY;
  process.env.GOOGLE_MAPS_API_KEY = "test-only-placeholder";
  globalThis.fetch = async () =>
    Response.json({
      status: "OK",
      results: [
        { formatted_address: "Riga", geometry: { location: { lat: 56.9496, lng: 24.1052 } } },
      ],
    });
  try {
    const response = await api(
      "/events",
      "POST",
      {
        ...seed.events[0],
        locationType: "CUSTOM",
        museumId: "",
        venueName: "Venue",
        address: "Riga",
        ageRestriction: "18_PLUS",
      },
      cookie,
    );
    assert.equal(response.status, 201);
    const created = await response.json();
    const stored = await (await api(`/events/${created.id}`)).json();
    assert.equal(stored.latitude, 56.9496);
    assert.equal(stored.longitude, 24.1052);
    assert.equal(stored.ageRestriction, "18_PLUS");
    assert.equal(stored.museumId, "");
  } finally {
    globalThis.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = previousKey;
  }
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/HsAAAAASUVORK5CYII=",
    "base64",
  );
  for (const collection of collections) {
    const form = new FormData();
    form.set("entityType", collection);
    form.set("entityId", seed[collection][0].id);
    form.set("alt", "Preserved alt text");
    form.set("file", new File([png], "test.png", { type: "image/png" }));
    assert.equal((await api("/photos", "POST", form)).status, 401);
    const upload = await api("/photos", "POST", form, cookie);
    assert.equal(upload.status, 201);
    const photo = await upload.json();
    assert.equal(photo.alt, "Preserved alt text");
    const path = join(process.env.MUSEUM_UPLOAD_DIR, `${photo.id}.png`);
    assert.ok(existsSync(path));
    const image = await api(`/photos/${photo.id}`);
    assert.equal(image.status, 200);
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
    const entity = await (await api(`/${collection}/${seed[collection][0].id}`)).json();
    assert.ok(entity.photos.some((p) => p.id === photo.id && p.alt === photo.alt));
    assert.equal((await api(`/photos/${photo.id}`, "DELETE", undefined, cookie)).status, 200);
    assert.ok(!existsSync(path));
    assert.equal((await api(`/photos/${photo.id}`)).status, 404);
  }
  assert.equal((await api("/auth/logout", "POST", undefined, cookie)).status, 200);
  assert.equal((await api("/auth/me", "GET", undefined, cookie)).status, 401);
  const passwordless = await readDatabase();
  passwordless.users.push({
    id: "passwordless",
    name: "Google Only",
    email: "google@example.test",
    passwordHash: null,
    role: "registered_user",
    createdAt: "2026-01-01",
  });
  await saveDatabase(passwordless);
  assert.equal(
    (await api("/auth/login", "POST", { email: "google@example.test", password: "anything" }))
      .status,
    401,
  );
  assert.equal(readFileSync(f.legacy, "utf8"), JSON.stringify(seed));
});

test("fresh installation without legacy file uses bundled seed only once", () => {
  const file = join(scratch, "fresh.db");
  const absent = join(scratch, "absent.json");
  const store = new SQLiteStorage(file, absent);
  assert.deepEqual(counts(store.read()), counts(seed));
  store.close();
});

test("concurrent user snapshots reject stale writes", async () => {
  const { hashPassword } = await import("../src/lib/database.server.ts");
  const f = fixture();
  const store = f.open();
  const a = store.read();
  const b = store.read();
  const passwordHash = hashPassword("test-only-password");
  a.users.push({
    id: "first",
    name: "First",
    email: "first@example.test",
    passwordHash,
    role: "registered_user",
    createdAt: "2026-01-01",
  });
  b.users.push({
    id: "second",
    name: "Second",
    email: "second@example.test",
    passwordHash,
    role: "registered_user",
    createdAt: "2026-01-01",
  });
  store.save(a);
  assert.throws(() => store.save(b), StorageConflictError);
  assert.equal(store.read().users.length, 1);
  store.close();
});

test("duplicate legacy IDs abort instead of silently overwriting records", () => {
  const input = structuredClone(seed);
  input.museums.push({ ...input.museums[0], name: "Duplicate" });
  const f = fixture(input);
  assert.throws(f.open, /Duplicate identifier in legacy museums/);
});

// Build an independent v1 users/sessions fixture over the unchanged catalogue schema.
function versionOneFixture() {
  const input = structuredClone(seed);
  input.users = ["curator", "senior_curator"].map((role, index) => ({
    id: `legacy-${index}`,
    name: `Legacy ${index}`,
    email: `legacy${index}@example.test`,
    passwordHash: "preserved-salt:preserved-hash",
    role,
    createdAt: "2026-01-01",
    custom: { retained: true },
  }));
  input.sessions = [
    { tokenHash: "retained-token-hash", userId: "legacy-0", expiresAt: "2099-01-01" },
  ];
  const f = fixture(input);
  f.open().close();
  const db = new SQLite(f.file);
  db.pragma("foreign_keys = OFF");
  db.exec(`DROP TABLE oauth_accounts; DROP TABLE oauth_attempts; DROP TABLE audit_log;
    CREATE TABLE users_v1 (
      id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE, passwordHash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('curator', 'senior_curator')),
      createdAt TEXT NOT NULL, position INTEGER NOT NULL, extraJson TEXT NOT NULL DEFAULT '{}');
    INSERT INTO users_v1 SELECT * FROM users;
    DROP TABLE users; ALTER TABLE users_v1 RENAME TO users;
    CREATE INDEX idx_test_users_name ON users(name);
    PRAGMA user_version = 1;`);
  db.close();
  return f;
}

const rawTables = (db) =>
  Object.fromEntries(
    ["users", "sessions", "museums", "artists", "exhibitions", "artworks", "events", "photos"].map(
      (table) => [table, db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()],
    ),
  );

test("v1 to v2 preserves every existing column, role, session and user index; reopen is idempotent", () => {
  const f = versionOneFixture();
  let db = new SQLite(f.file);
  const before = rawTables(db);
  assert.equal(before.sessions.length, 1);
  db.close();
  writeFileSync(f.legacy, "invalid JSON must not be read during migration");
  let store = f.open();
  db = new SQLite(f.file);
  assert.deepEqual(rawTables(db), before);
  assert.equal(db.pragma("user_version", { simple: true }), 2);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
  assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name='idx_test_users_name'").get());
  const schema = db.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all();
  store.close();
  store = f.open();
  assert.deepEqual(db.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all(), schema);
  assert.deepEqual(rawTables(db), before);
  db.close();
  store.close();
});

test("v1 migration failure rolls back users rebuild, new tables and version; retry succeeds", () => {
  const f = versionOneFixture();
  let db = new SQLite(f.file);
  db.exec("CREATE TABLE oauth_attempts (collision TEXT)");
  const before = rawTables(db);
  const schema = db.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all();
  db.close();
  assert.throws(f.open, /already exists/);
  db = new SQLite(f.file);
  assert.equal(db.pragma("user_version", { simple: true }), 1);
  assert.deepEqual(rawTables(db), before);
  assert.deepEqual(db.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all(), schema);
  db.exec("DROP TABLE oauth_attempts");
  db.close();
  const store = f.open();
  store.close();
});

test("v2 supports four roles and passwordless round trips, rejects Guest and invalid roles", async () => {
  const { verifyPassword } = await import("../src/lib/database.server.ts");
  const f = fixture();
  const store = f.open();
  const data = store.read();
  for (const role of ["registered_user", "curator", "senior_curator", "administrator"]) {
    data.users.push({
      id: role,
      name: role,
      email: `${role}@example.test`,
      passwordHash: null,
      role,
      createdAt: "2026-01-01",
    });
  }
  store.save(data);
  assert.ok(store.read().users.every((user) => user.passwordHash === null));
  assert.equal(verifyPassword("anything", null), false);
  const edit = store.read();
  edit.museums[0].name = "Passwordless users survive unrelated saves";
  store.save(edit);
  assert.ok(store.read().users.every((user) => user.passwordHash === null));
  for (const role of ["guest", "invalid"]) {
    const invalid = store.read();
    invalid.users[0].role = role;
    assert.throws(() => store.save(invalid), /CHECK/);
  }
  const db = new SQLite(f.file);
  assert.throws(
    () =>
      db
        .prepare("UPDATE users SET email=? WHERE id=?")
        .run("CURATOR@EXAMPLE.TEST", "administrator"),
    /UNIQUE/,
  );
  db.close();
  store.close();
});

test("v2 OAuth constraints, user cascades, audit retention and snapshot compatibility", () => {
  const f = versionOneFixture();
  const store = f.open();
  const db = new SQLite(f.file);
  db.pragma("foreign_keys = ON");
  const account = db.prepare("INSERT INTO oauth_accounts VALUES (?, ?, ?, ?, ?)");
  account.run("account", "legacy-0", "google", "subject", "2026-01-01");
  assert.throws(
    () => account.run("duplicate", "legacy-1", "google", "subject", "2026-01-01"),
    /UNIQUE/,
  );
  assert.throws(
    () => account.run("orphan", "missing", "google", "other", "2026-01-01"),
    /FOREIGN KEY/,
  );
  const attempt = db.prepare(`INSERT INTO oauth_attempts
    (stateHash,nonce,codeVerifier,browserBindingHash,provider,purpose,userId,createdAt,expiresAt)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  attempt.run(
    "state-hash",
    "nonce",
    "verifier",
    "binding-hash",
    "google",
    "link",
    "legacy-0",
    "2026-01-01",
    "2026-01-02",
  );
  assert.throws(
    () => attempt.run("state-hash", "n", "v", "b", "google", "login", null, "a", "b"),
    /UNIQUE/,
  );
  assert.throws(
    () => attempt.run("unbound", "n", "v", "b", "google", "link", null, "a", "b"),
    /CHECK/,
  );
  db.prepare("UPDATE oauth_attempts SET consumedAt=? WHERE stateHash=?").run(
    "2026-01-01",
    "state-hash",
  );
  db.prepare("INSERT INTO audit_log VALUES (?,?,?,?,?,?)").run(
    "audit",
    "legacy-0",
    "legacy-0",
    "test",
    "{}",
    "2026-01-01",
  );
  assert.throws(() => db.prepare("UPDATE audit_log SET detailsJson='invalid'").run(), /CHECK/);
  const data = store.read();
  data.museums[0].name = "Existing snapshot API still works";
  store.save(data);
  for (const table of ["oauth_accounts", "oauth_attempts", "audit_log"]) {
    assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 1);
  }
  db.prepare("DELETE FROM users WHERE id=?").run("legacy-0");
  for (const table of ["sessions", "oauth_accounts", "oauth_attempts"]) {
    assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 0);
  }
  const audit = db.prepare("SELECT * FROM audit_log").get();
  assert.equal(audit.actorUserId, null);
  assert.equal(audit.targetUserId, null);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
  db.close();
  store.close();
});

test("future schema versions are rejected without changing data or version", () => {
  const f = versionOneFixture();
  let db = new SQLite(f.file);
  db.pragma("user_version = 3");
  const before = rawTables(db);
  db.close();
  assert.throws(f.open, /Unsupported/);
  db = new SQLite(f.file);
  assert.equal(db.pragma("user_version", { simple: true }), 3);
  assert.deepEqual(rawTables(db), before);
  db.close();
});

test("foreign key violations in v1 abort migration without discarding orphaned sessions", () => {
  const f = versionOneFixture();
  let db = new SQLite(f.file);
  db.pragma("foreign_keys = OFF");
  db.prepare("UPDATE sessions SET userId=?").run("missing-user");
  const before = rawTables(db);
  db.close();
  assert.throws(f.open, /FOREIGN KEY/);
  db = new SQLite(f.file);
  assert.equal(db.pragma("user_version", { simple: true }), 1);
  assert.deepEqual(rawTables(db), before);
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='oauth_accounts'").get().n,
    0,
  );
  db.close();
});
