import "./register-typescript.mjs";
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const scratch = mkdtempSync(join(tmpdir(), "museum-final-security-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
Object.assign(process.env, {
  MUSEUM_DB_FILE: join(scratch, "museum.db"),
  MUSEUM_DATA_FILE: join(scratch, "absent.json"),
  MUSEUM_UPLOAD_DIR: join(scratch, "uploads"),
  MUSEUM_APP_ORIGIN: "http://localhost",
  GOOGLE_MAPS_API_KEY: "",
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  GOOGLE_REDIRECT_URI: "",
});
const { handleApi } = await import("../src/lib/api.server.ts");
const { readDatabase, saveDatabase, hashPassword, hashToken, createToken, verifyPassword } =
  await import("../src/lib/database.server.ts");
const { seed } = await import("../src/lib/database-seed.server.ts");
const { photosFromJSON } = await import("../src/models/Photo.ts");
const { safeWebUrl, safeImageUrl } = await import("../src/lib/safe-urls.ts");
const { buildGoogleMapsUrl, buildWazeUrl } = await import("../src/lib/location-links.ts");
const data = await readDatabase();
const token = createToken();
const cookie = `museum_session=${token}`;
data.users.push({
  id: "admin",
  name: "Admin",
  email: "admin@example.test",
  role: "administrator",
  passwordHash: hashPassword("test-password"),
  createdAt: "2026-01-01",
});
data.sessions.push({ tokenHash: hashToken(token), userId: "admin", expiresAt: "2099-01-01" });
await saveDatabase(data);
function api(path, method = "GET", body, options = {}) {
  const headers = {
    origin: "http://localhost",
    cookie,
    ...(body !== undefined && !(body instanceof FormData)
      ? { "content-type": "application/json" }
      : {}),
    ...options.headers,
  };
  return handleApi(
    new Request(`http://localhost/api${path}`, {
      method,
      headers,
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/HsAAAAASUVORK5CYII=",
  "base64",
);
function form(bytes = png, mime = "image/png", entityId = "mu-1", name = "photo.png") {
  const value = new FormData();
  value.set("entityType", "museums");
  value.set("entityId", entityId);
  value.set("file", new File([bytes], name, { type: mime }));
  return value;
}

test("malformed JSON, arrays, null and wrong content types receive controlled HTTP errors", async () => {
  for (const payload of [null, [], "text"])
    assert.equal((await api("/museums", "POST", payload)).status, 400);
  const malformed = await handleApi(
    new Request("http://localhost/api/museums", {
      method: "POST",
      headers: { origin: "http://localhost", cookie, "content-type": "application/json" },
      body: "{bad",
    }),
  );
  assert.equal(malformed.status, 400);
  assert.equal(
    (await api("/museums", "POST", {}, { headers: { "content-type": "text/plain" } })).status,
    415,
  );
  assert.equal((await api("/museums/%E0%A4%A")).status, 400);
  assert.equal((await api("/photos/%E0%A4%A")).status, 400);
});

test("JSON size checks cover actual streamed bytes, not only Content-Length", async () => {
  const value = { name: "Large", location: "Here", description: "x".repeat(270000) };
  assert.equal((await api("/museums", "POST", value)).status, 413);
  assert.equal(
    (await api("/museums", "POST", value, { headers: { "content-length": "12" } })).status,
    413,
  );
  assert.equal(
    (await api("/museums", "POST", {}, { headers: { "content-length": "9999999" } })).status,
    413,
  );
});

test("all password and catalogue mutation routes reject missing or foreign Origin", async () => {
  for (const origin of ["", "https://attacker.example", "http://other.localhost"]) {
    for (const [path, method, body] of [
      ["/auth/login", "POST", { email: "admin@example.test", password: "test-password" }],
      [
        "/auth/register",
        "POST",
        { name: "Attacker", email: "attacker@example.test", password: "test-password" },
      ],
      ["/auth/logout", "POST"],
      ["/museums", "POST", seed.museums[0]],
      ["/museums/mu-1", "PUT", seed.museums[0]],
      ["/museums/mu-1", "DELETE"],
      ["/photos", "POST", form()],
      ["/photos/missing", "DELETE"],
    ]) {
      assert.equal(
        (await api(path, method, body, { headers: { origin } })).status,
        403,
        `${method} ${path}`,
      );
    }
  }
  assert.equal((await readDatabase()).users.length, 1);
  assert.equal((await api("/auth/me")).status, 200);
});

test("server validation rejects invalid domain records and unsafe coordinates", async () => {
  for (const collection of ["museums", "artists", "artworks", "exhibitions", "events"])
    assert.equal((await api(`/${collection}`, "POST", {})).status, 400, collection);
  for (const record of [
    { ...seed.museums[0], latitude: 91 },
    { ...seed.museums[0], longitude: -181 },
    { ...seed.museums[0], name: { html: "x" } },
    { ...seed.museums[0], website: "javascript:alert(1)" },
    { ...seed.museums[0], image: "data:image/svg+xml,<svg onload=alert(1)>" },
  ])
    assert.equal((await api("/museums", "POST", record)).status, 400);
  assert.equal(
    (await api("/exhibitions", "POST", { ...seed.exhibitions[0], startDate: "invalid" })).status,
    400,
  );
  assert.equal(
    (await api("/artworks", "POST", { ...seed.artworks[0], estimatedValue: -1 })).status,
    400,
  );
});

test("SQL metacharacters remain bound data, foreign-key violations roll back", async () => {
  const name = "'); DROP TABLE users; --";
  const response = await api("/museums", "POST", { ...seed.museums[0], name });
  assert.equal(response.status, 201);
  const created = await response.json();
  assert.equal((await (await api(`/museums/${created.id}`)).json()).name, name);
  assert.equal((await readDatabase()).users.length, 1);
  assert.equal(
    (await api("/artworks", "POST", { ...seed.artworks[0], artistId: "missing" })).status,
    400,
  );
});

test("unsafe stored links are inert; Maps and Waze URLs keep their fixed hosts", () => {
  for (const value of [
    "javascript:alert(1)",
    "data:text/html,<script>x</script>",
    "vbscript:msgbox(1)",
    "https://user:password@example.test/",
  ])
    assert.equal(safeWebUrl(value), undefined);
  assert.equal(safeImageUrl("//attacker.example/image.png"), undefined);
  assert.equal(safeImageUrl("/\\attacker.example/x"), undefined);
  assert.equal(safeImageUrl("/images/legacy.png"), "/images/legacy.png");
  assert.equal(safeImageUrl("blob:somewhere"), undefined);
  assert.equal(photosFromJSON([{ id: "x", url: "javascript:alert(1)" }]).length, 0);
  const query = "javascript:alert(1)&redirect=https://evil.test";
  assert.equal(new URL(buildGoogleMapsUrl(query)).hostname, "www.google.com");
  assert.equal(new URL(buildWazeUrl(query)).hostname, "waze.com");
  assert.equal(new URL(buildGoogleMapsUrl(query)).searchParams.get("query"), query);
});

test("upload rejects empty, truncated, disguised and oversized files", async () => {
  for (const [bytes, mime] of [
    [Buffer.alloc(0), "image/png"],
    [png.subarray(0, 3), "image/png"],
    [png.subarray(0, 20), "image/png"],
    [Buffer.from("<svg onload=alert(1)>"), "image/png"],
    [Buffer.from([255, 216, 255]), "image/jpeg"],
    [Buffer.from("RIFFxxxxWEBP"), "image/webp"],
    [png, "image/svg+xml"],
  ])
    assert.equal((await api("/photos", "POST", form(bytes, mime))).status, 415);
  assert.equal((await api("/photos", "POST", form(Buffer.alloc(5 * 1024 * 1024 + 1)))).status, 413);
  const oversized = new FormData();
  oversized.set(
    "file",
    new File([Buffer.alloc(6 * 1024 * 1024 + 1)], "huge.png", { type: "image/png" }),
  );
  assert.equal((await api("/photos", "POST", oversized)).status, 413);
});

test("photo IDs cannot traverse directories and uploaded filenames are never trusted", async () => {
  const privateFile = join(scratch, "private.png");
  writeFileSync(privateFile, png);
  assert.equal((await api("/photos/..%2fprivate")).status, 400);
  assert.equal((await api("/photos/..%2fprivate", "DELETE")).status, 400);
  assert.ok(existsSync(privateFile));
  const body = {
    ...seed.museums[0],
    photos: [
      {
        id: "../private",
        url: "https://example.test/image.png",
        alt: "x",
        mime: "image/png",
        createdAt: "2026-01-01",
      },
    ],
  };
  assert.equal((await api("/museums", "POST", body)).status, 400);
  const uploaded = await api(
    "/photos",
    "POST",
    form(png, "image/png", "mu-1", "../../private.png"),
  );
  assert.equal(uploaded.status, 201);
  const photo = await uploaded.json();
  assert.match(photo.id, /^[a-f0-9-]{36}$/);
  assert.ok(existsSync(join(scratch, "uploads", `${photo.id}.png`)));
  assert.ok(existsSync(privateFile));
  const read = await api(`/photos/${photo.id}`);
  assert.equal(read.headers.get("x-content-type-options"), "nosniff");
  assert.equal((await api(`/photos/${photo.id}`, "DELETE")).status, 200);
});

test("photo count is enforced and deleting an entity removes its uploaded files", async () => {
  const created = await (
    await api("/museums", "POST", { ...seed.museums[0], name: "Photo owner" })
  ).json();
  const ids = [];
  for (let i = 0; i < 5; i++) {
    const response = await api("/photos", "POST", form(png, "image/png", created.id));
    assert.equal(response.status, 201);
    ids.push((await response.json()).id);
  }
  assert.equal((await api("/photos", "POST", form(png, "image/png", created.id))).status, 409);
  assert.equal((await api(`/museums/${created.id}`, "DELETE")).status, 200);
  for (const id of ids) assert.equal(existsSync(join(scratch, "uploads", `${id}.png`)), false);
});

test("password verification handles corrupt hashes and login rotates a presented session", async () => {
  for (const hash of [null, "", "bad", ":", 42, "a:" + "f".repeat(128)])
    assert.equal(verifyPassword("test-password", hash), false);
  const response = await api("/auth/login", "POST", {
    email: "admin@example.test",
    password: "test-password",
  });
  assert.equal(response.status, 200);
  const next = response.headers.get("set-cookie").split(";")[0];
  assert.notEqual(next, cookie);
  assert.equal((await api("/auth/me")).status, 401);
  assert.equal(
    (await api("/auth/me", "GET", undefined, { headers: { cookie: next } })).status,
    200,
  );
  assert.equal((await api("/auth/login", "POST", { email: {}, password: 123 })).status, 400);
});

test("known endpoints reject unsupported methods with an Allow header", async () => {
  for (const [path, method, allow] of [
    ["/auth/login", "GET", "POST"],
    ["/auth/register", "GET", "POST"],
    ["/auth/logout", "GET", "POST"],
    ["/auth/me", "POST", "GET"],
    ["/geocode", "POST", "GET"],
    ["/photos", "GET", "POST"],
  ]) {
    const response = await api(path, method);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), allow);
  }
  assert.equal((await api("/geocode?address=" + "x".repeat(501))).status, 400);
});

test("unexpected storage errors return JSON 500 without exposing internal messages", async () => {
  const { createRequire } = await import("node:module");
  const SQLite = createRequire(import.meta.url)("better-sqlite3");
  const db = new SQLite(process.env.MUSEUM_DB_FILE);
  db.exec("ALTER TABLE events RENAME TO unavailable_events");
  try {
    const response = await api("/museums");
    assert.equal(response.status, 500);
    const body = await response.json();
    assert.equal(body.error, "The server could not complete the request.");
    assert.ok(!JSON.stringify(body).includes("events"));
  } finally {
    db.exec("ALTER TABLE unavailable_events RENAME TO events");
    assert.deepEqual(db.pragma("foreign_key_check"), []);
    db.close();
  }
});
