import "./register-typescript.mjs";
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import SQLite from "better-sqlite3";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
const scratch = mkdtempSync(join(tmpdir(), "museum-google-auth-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
Object.assign(process.env, {
  MUSEUM_DB_FILE: join(scratch, "museum.db"),
  MUSEUM_DATA_FILE: join(scratch, "missing.json"),
  MUSEUM_UPLOAD_DIR: join(scratch, "uploads"),
  MUSEUM_APP_ORIGIN: "http://localhost",
  GOOGLE_CLIENT_ID: "test-only.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "test-only-client-secret",
  GOOGLE_REDIRECT_URI: "http://localhost/api/auth/google/callback",
});
const { readDatabase, saveDatabase, hashPassword, hashToken, createToken } =
  await import("../src/lib/database.server.ts");
const { handleApi } = await import("../src/lib/api.server.ts");
const { createAuthRateLimiter, AuthRateLimitError } =
  await import("../src/lib/auth-rate-limit.server.ts");
const data = await readDatabase();
const passwordHash = hashPassword("existing-password");
data.users.push({
  id: "existing",
  name: "Existing Senior",
  email: "existing@example.test",
  passwordHash,
  role: "senior_curator",
  createdAt: "2026-01-01",
});
data.users.push({
  id: "other",
  name: "Other Curator",
  email: "other@example.test",
  passwordHash,
  role: "curator",
  createdAt: "2026-01-01",
});
await saveDatabase(data);
const db = new SQLite(process.env.MUSEUM_DB_FILE);
after(() => db.close());
const key = await generateKeyPair("RS256");
const otherKey = await generateKeyPair("RS256");
const jwk = {
  ...(await exportJWK(key.publicKey)),
  kid: "test-google-key",
  use: "sig",
  alg: "RS256",
};
const exchanges = new Map();
const calls = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  calls.push({ url: String(url), options });
  if (String(url) === "https://www.googleapis.com/oauth2/v3/certs")
    return Response.json({ keys: [jwk] });
  assert.equal(
    String(url),
    "https://oauth2.googleapis.com/token",
    "No requests to untrusted providers are allowed",
  );
  const body = options.body;
  assert.equal(body.get("client_id"), process.env.GOOGLE_CLIENT_ID);
  assert.equal(body.get("client_secret"), process.env.GOOGLE_CLIENT_SECRET);
  assert.equal(body.get("redirect_uri"), process.env.GOOGLE_REDIRECT_URI);
  assert.equal(options.redirect, "error");
  assert.ok(options.signal);
  const exchange = exchanges.get(body.get("code"));
  assert.ok(exchange, "Only prepared test codes may be exchanged");
  assert.equal(body.get("code_verifier"), exchange.verifier);
  if (exchange.action) exchange.action();
  if (exchange.fail) throw new Error("provider secret must not leak");
  if (exchange.status)
    return Response.json({ error: "provider secret must not leak" }, { status: exchange.status });
  return Response.json({
    id_token: exchange.token,
    access_token: "must-not-store-access-token",
    refresh_token: "must-not-store-refresh-token",
  });
};
after(() => {
  globalThis.fetch = originalFetch;
});
const request = (path, method = "GET", body, cookie, headers = {}) =>
  new Request(`http://localhost/api/auth${path}`, {
    method,
    headers: {
      origin: "http://localhost",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const api = (...args) => handleApi(request(...args));
const headers = {
  origin: "http://localhost",
  "content-type": "application/json",
  "x-museum-oauth": "1",
};
const sessionCookie = (r) =>
  r.headers
    .getSetCookie()
    .find((value) => value.startsWith("museum_session="))
    ?.split(";")[0];
let sequence = 0;
async function begin({ cookie, purpose = "login", body = {}, extra = {} } = {}) {
  const response = await api(
    purpose === "link" ? "/google/link" : "/google/start",
    "POST",
    body,
    cookie,
    { ...headers, ...extra },
  );
  assert.equal(response.status, 200, await response.clone().text());
  const authorizationUrl = (await response.clone().json()).authorizationUrl;
  const params = new URL(authorizationUrl).searchParams;
  const state = params.get("state");
  const attempt = db
    .prepare("SELECT * FROM oauth_attempts WHERE stateHash=?")
    .get(hashToken(state));
  assert.ok(attempt);
  return {
    state,
    attempt,
    params,
    cookie: response.headers.getSetCookie()[0].split(";")[0] + (cookie ? `; ${cookie}` : ""),
    response,
  };
}
async function prepare(flow, overrides = {}, options = {}) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: "https://accounts.google.com",
    aud: process.env.GOOGLE_CLIENT_ID,
    sub: `google-sub-${sequence++}`,
    exp: now + 3600,
    iat: now,
    nonce: flow.attempt.nonce,
    email: `google-${sequence}@example.test`,
    email_verified: true,
    name: "Google Test User",
    ...overrides,
  };
  const token =
    options.token ??
    (await new SignJWT(payload)
      .setProtectedHeader({
        alg: options.alg ?? "RS256",
        kid: "test-google-key",
        ...options.header,
      })
      .sign(
        options.alg === "HS256"
          ? new TextEncoder().encode("test-symmetric-secret")
          : options.otherKey
            ? otherKey.privateKey
            : key.privateKey,
      ));
  const code = `test-code-${sequence++}`;
  exchanges.set(code, { token, verifier: flow.attempt.codeVerifier, ...options });
  return { code, payload, token };
}
const callback = (flow, code, extra = "", cookie = flow.cookie) =>
  api(
    `/google/callback?state=${flow.state}${code ? `&code=${encodeURIComponent(code)}` : ""}${extra}`,
    "GET",
    undefined,
    cookie,
  );
async function login(email = "existing@example.test") {
  const r = await api("/login", "POST", { email, password: "existing-password" });
  assert.equal(r.status, 200);
  return sessionCookie(r);
}
function count(table) {
  return db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
}

let googleUserId, googleSubject, googleCookie;
test("unconfigured/partial/unsafe Google configuration disables only Google, not local login", async () => {
  const saved = { ...process.env };
  for (const config of [
    { GOOGLE_CLIENT_SECRET: "" },
    { GOOGLE_REDIRECT_URI: "https://evil.test/api/auth/google/callback" },
    { GOOGLE_REDIRECT_URI: "http://localhost/wrong-path" },
    { GOOGLE_REDIRECT_URI: "http://localhost/api/auth/google/callback?next=evil" },
  ]) {
    Object.assign(process.env, {
      GOOGLE_CLIENT_ID: saved.GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET: saved.GOOGLE_CLIENT_SECRET,
      GOOGLE_REDIRECT_URI: saved.GOOGLE_REDIRECT_URI,
      ...config,
    });
    const status = await (await api("/google/status")).json();
    assert.equal(status.enabled, false);
    assert.equal((await api("/google/start", "POST", {}, undefined, headers)).status, 503);
    assert.ok(await login());
  }
  for (const name of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI"])
    process.env[name] = saved[name];
});

test("start creates hashed state, nonce, browser binding and S256 PKCE without leaking secrets", async () => {
  const flow = await begin({ body: { redirectPath: "/museums" } });
  assert.equal(
    new URL((await flow.response.clone().json()).authorizationUrl).origin,
    "https://accounts.google.com",
  );
  for (const key of ["state", "nonce", "code_challenge", "client_id", "redirect_uri"])
    assert.ok(flow.params.get(key));
  assert.equal(flow.params.get("response_type"), "code");
  assert.equal(flow.params.get("scope"), "openid email profile");
  assert.equal(flow.params.get("code_challenge_method"), "S256");
  assert.equal(
    flow.params.get("code_challenge"),
    createHash("sha256").update(flow.attempt.codeVerifier).digest("base64url"),
  );
  assert.notEqual(flow.attempt.stateHash, flow.state);
  assert.equal(flow.attempt.stateHash, hashToken(flow.state));
  assert.equal(flow.attempt.purpose, "login");
  assert.equal(flow.attempt.userId, null);
  assert.equal(flow.attempt.consumedAt, null);
  const output = await flow.response.clone().text();
  for (const secret of [
    process.env.GOOGLE_CLIENT_SECRET,
    flow.attempt.codeVerifier,
    flow.attempt.browserBindingHash,
  ])
    assert.ok(!output.includes(secret));
  assert.match(flow.response.headers.getSetCookie()[0], /HttpOnly/);
  assert.match(flow.response.headers.getSetCookie()[0], /SameSite=Lax/);
});

test("new Google registration is Registered User with NULL password and hashed local session", async () => {
  const flow = await begin();
  const prepared = await prepare(flow, {
    sub: "stable-google-sub",
    role: "administrator",
    email: "google-only@example.test",
  });
  const before = count("users");
  const response = await callback(flow, prepared.code);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/");
  googleCookie = sessionCookie(response);
  assert.ok(googleCookie);
  assert.equal(count("users"), before + 1);
  const account = db
    .prepare("SELECT * FROM oauth_accounts WHERE subject=?")
    .get(prepared.payload.sub);
  googleUserId = account.userId;
  googleSubject = prepared.payload.sub;
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(googleUserId);
  assert.equal(user.role, "registered_user");
  assert.equal(user.passwordHash, null);
  const session = db.prepare("SELECT * FROM sessions WHERE userId=?").get(googleUserId);
  assert.equal(session.tokenHash, hashToken(googleCookie.slice("museum_session=".length)));
  const me = await (await api("/me", "GET", undefined, googleCookie)).json();
  assert.equal(me.user.role, "registered_user");
  assert.equal(me.user.passwordHash, undefined);
  const consumed = db
    .prepare("SELECT * FROM oauth_attempts WHERE stateHash=?")
    .get(hashToken(flow.state));
  assert.ok(consumed.consumedAt);
  assert.equal(consumed.codeVerifier, "");
  assert.equal(consumed.nonce, "");
  assert.equal(consumed.browserBindingHash, "");
  const dump = [
    ...db.prepare("SELECT * FROM oauth_accounts").all(),
    ...db.prepare("SELECT * FROM audit_log").all(),
  ];
  for (const secret of [
    prepared.token,
    "must-not-store-access-token",
    "must-not-store-refresh-token",
    process.env.GOOGLE_CLIENT_SECRET,
  ])
    assert.ok(!JSON.stringify(dump).includes(secret));
});

test("Google sub determines identity even when Google email changes, preserving current roles", async () => {
  db.prepare("UPDATE users SET role='curator' WHERE id=?").run(googleUserId);
  const before = count("users");
  const flow = await begin();
  const prepared = await prepare(flow, {
    sub: googleSubject,
    email: "changed-google-email@example.test",
    iss: "accounts.google.com",
  });
  const response = await callback(flow, prepared.code);
  assert.equal(response.headers.get("location"), "/");
  const me = await (await api("/me", "GET", undefined, sessionCookie(response))).json();
  assert.equal(me.user.id, googleUserId);
  assert.equal(me.user.role, "curator");
  assert.equal(me.user.email, "google-only@example.test");
  assert.equal(count("users"), before);
});

test("same-email Google identity never automatically links an existing privileged account", async () => {
  const flow = await begin();
  const prepared = await prepare(flow, { sub: "collision-sub", email: "EXISTING@EXAMPLE.TEST" });
  const before = count("users"),
    sessions = count("sessions");
  const response = await callback(flow, prepared.code);
  assert.equal(response.headers.get("location"), "/?google=account_exists");
  assert.equal(sessionCookie(response), undefined);
  assert.equal(count("users"), before);
  assert.equal(count("sessions"), sessions);
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM oauth_accounts WHERE subject='collision-sub'").get().n,
    0,
  );
  assert.equal(
    db.prepare("SELECT role FROM users WHERE id='existing'").get().role,
    "senior_curator",
  );
});

let linkedSession;
test("explicit linking confirms the existing password and preserves ID, hash, email and role", async () => {
  const localCookie = await login();
  const original = db.prepare("SELECT * FROM users WHERE id='existing'").get();
  const wrong = await api("/google/link", "POST", { password: "wrong" }, localCookie, headers);
  assert.equal(wrong.status, 403);
  assert.equal(
    (await api("/google/link", "POST", { password: "existing-password" }, undefined, headers))
      .status,
    401,
  );
  const flow = await begin({
    purpose: "link",
    cookie: localCookie,
    body: { password: "existing-password" },
  });
  const prepared = await prepare(flow, { sub: "collision-sub", email: "existing@example.test" });
  const response = await callback(flow, prepared.code);
  assert.equal(response.headers.get("location"), "/?google=linked");
  linkedSession = sessionCookie(response);
  assert.ok(linkedSession);
  assert.deepEqual(db.prepare("SELECT * FROM users WHERE id='existing'").get(), original);
  assert.equal(
    db.prepare("SELECT userId FROM oauth_accounts WHERE subject='collision-sub'").get().userId,
    "existing",
  );
  assert.equal((await api("/me", "GET", undefined, localCookie)).status, 401);
  assert.equal((await api("/me", "GET", undefined, linkedSession)).status, 200);
  const status = await (await api("/google/status", "GET", undefined, linkedSession)).json();
  assert.deepEqual(status, { enabled: true, linked: true, canLink: true });
  const passwordless = await (await api("/google/status", "GET", undefined, googleCookie)).json();
  assert.equal(passwordless.canLink, false);
  const audit = db.prepare("SELECT * FROM audit_log WHERE action='oauth.google.linked'").get();
  assert.equal(audit.actorUserId, "existing");
  assert.equal(audit.targetUserId, "existing");
  assert.deepEqual(JSON.parse(audit.detailsJson), { provider: "google" });
});

test("linked Google login retains existing Senior Curator privileges and local password login still works", async () => {
  const flow = await begin();
  const prepared = await prepare(flow, {
    sub: "collision-sub",
    email: "new-google-address@example.test",
  });
  const response = await callback(flow, prepared.code);
  const me = await (await api("/me", "GET", undefined, sessionCookie(response))).json();
  assert.equal(me.user.id, "existing");
  assert.equal(me.user.role, "senior_curator");
  assert.equal(me.user.email, "existing@example.test");
  assert.ok(await login("other@example.test"));
  assert.equal(
    (await api("/login", "POST", { email: "other@example.test", password: "wrong-password" }))
      .status,
    401,
  );
});

test("start/link reject cross-origin requests, role injection and arbitrary return addresses", async () => {
  const before = count("oauth_attempts");
  for (const extra of [
    { origin: "https://evil.test" },
    { origin: "" },
    { "x-museum-oauth": "" },
    { "sec-fetch-site": "cross-site" },
  ])
    assert.equal(
      (await api("/google/start", "POST", {}, undefined, { ...headers, ...extra })).status,
      403,
    );
  for (const redirectPath of [
    "//evil.test",
    "https://evil.test",
    "/\\evil.test",
    "/%2f%2fevil.test",
    "/../admin/users",
    "/museums?next=https://evil.test",
    "/\r\nLocation: evil",
  ])
    assert.equal(
      (await api("/google/start", "POST", { redirectPath }, undefined, headers)).status,
      400,
    );
  assert.equal(
    (await api("/google/start", "POST", { role: "administrator" }, undefined, headers)).status,
    400,
  );
  assert.equal((await api("/google/start", "GET")).status, 405);
  assert.equal(count("oauth_attempts"), before);
});

test("missing/incorrect state or browser cookie cannot consume an OAuth attempt", async () => {
  const flow = await begin();
  const prepared = await prepare(flow);
  const callsBefore = calls.length;
  for (const cookie of [undefined, `museum_oauth_${flow.state}=${createToken()}`]) {
    const r = await callback(flow, prepared.code, "", cookie ?? "");
    assert.equal(r.headers.get("location"), "/?google=invalid_attempt");
  }
  const r = await api(
    `/google/callback?state=${createToken()}&code=irrelevant`,
    "GET",
    undefined,
    flow.cookie,
  );
  assert.equal(r.headers.get("location"), "/?google=invalid_attempt");
  assert.equal(calls.length, callsBefore);
  assert.equal(
    db.prepare("SELECT consumedAt FROM oauth_attempts WHERE stateHash=?").get(hashToken(flow.state))
      .consumedAt,
    null,
  );
});

test("expired attempts and Google denial cannot issue sessions or disclose provider descriptions", async () => {
  const expired = await begin();
  db.prepare("UPDATE oauth_attempts SET expiresAt='2000-01-01' WHERE stateHash=?").run(
    hashToken(expired.state),
  );
  assert.equal(
    (await callback(expired, "unused")).headers.get("location"),
    "/?google=attempt_expired",
  );
  const denied = await begin();
  const before = count("sessions");
  const response = await callback(
    denied,
    null,
    "&error=access_denied&error_description=must-not-reflect",
  );
  assert.equal(response.headers.get("location"), "/?google=google_denied");
  assert.equal(count("sessions"), before);
  assert.equal(sessionCookie(response), undefined);
  assert.ok(
    db
      .prepare("SELECT consumedAt FROM oauth_attempts WHERE stateHash=?")
      .get(hashToken(denied.state)).consumedAt,
  );
});

for (const [label, claims, options] of [
  ["wrong signature", {}, { otherKey: true }],
  ["HS256 substitution", {}, { alg: "HS256" }],
  ["issuer", { iss: "https://evil.test" }],
  ["audience", { aud: "another-client" }],
  ["expiration", { exp: 1 }],
  ["missing expiration", { exp: undefined }],
  ["nonce", { nonce: "attacker-nonce" }],
  ["missing nonce", { nonce: undefined }],
  ["email_verified false", { email_verified: false }],
  ["email_verified string", { email_verified: "true" }],
  ["missing sub", { sub: undefined }],
  ["authorized party", { azp: "wrong-client" }],
  ["multiple audiences without azp", { aud: [process.env.GOOGLE_CLIENT_ID, "other-client"] }],
  ["future issuance", { iat: Math.floor(Date.now() / 1000) + 3600 }],
]) {
  test(`ID Token rejects ${label}`, async () => {
    const flow = await begin();
    const prepared = await prepare(flow, claims, options);
    const before = count("users"),
      sessions = count("sessions");
    const response = await callback(flow, prepared.code);
    assert.equal(response.headers.get("location"), "/?google=invalid_identity");
    assert.equal(count("users"), before);
    assert.equal(count("sessions"), sessions);
    assert.equal(sessionCookie(response), undefined);
    assert.ok(!(await response.text()).includes(prepared.token));
  });
}

test("provider failures consume the attempt, do not issue a session and never expose raw errors", async () => {
  for (const options of [{ fail: true }, { status: 400 }, { token: "not-a-jwt" }]) {
    const flow = await begin();
    const prepared = await prepare(flow, {}, options);
    const before = count("sessions");
    const response = await callback(flow, prepared.code);
    assert.equal(response.headers.get("location"), "/?google=invalid_identity");
    assert.equal(count("sessions"), before);
    assert.equal(
      (await callback(flow, prepared.code)).headers.get("location"),
      "/?google=invalid_attempt",
    );
  }
});

test("parallel callbacks for one attempt perform one code exchange and create one session", async () => {
  const flow = await begin();
  const prepared = await prepare(flow);
  const before = count("sessions");
  const responses = await Promise.all([
    callback(flow, prepared.code),
    callback(flow, prepared.code),
  ]);
  assert.deepEqual(responses.map((r) => r.headers.get("location")).sort(), [
    "/",
    "/?google=invalid_attempt",
  ]);
  assert.equal(count("sessions"), before + 1);
  assert.equal(
    calls.filter((call) => call.options?.body?.get?.("code") === prepared.code).length,
    1,
  );
});

test("a Google identity already linked to another user cannot be reassigned", async () => {
  const local = await login("other@example.test");
  const flow = await begin({
    purpose: "link",
    cookie: local,
    body: { password: "existing-password" },
  });
  const prepared = await prepare(flow, { sub: googleSubject, email: "google-only@example.test" });
  assert.equal(
    (await callback(flow, prepared.code)).headers.get("location"),
    "/?google=google_already_linked",
  );
  assert.equal(
    db.prepare("SELECT userId FROM oauth_accounts WHERE subject=?").get(googleSubject).userId,
    googleUserId,
  );
});

test("link proof is bound to the original session and password, including revocation during exchange", async () => {
  for (const action of ["session", "password", "inflight"]) {
    const cookie = await login("other@example.test");
    const flow = await begin({ purpose: "link", cookie, body: { password: "existing-password" } });
    const prepared = await prepare(flow);
    if (action === "session")
      db.prepare("DELETE FROM sessions WHERE tokenHash=?").run(
        hashToken(cookie.slice("museum_session=".length)),
      );
    if (action === "password")
      db.prepare("UPDATE users SET passwordHash=? WHERE id='other'").run(
        hashPassword("changed-password"),
      );
    if (action === "inflight")
      exchanges.get(prepared.code).action = () =>
        db
          .prepare("DELETE FROM sessions WHERE tokenHash=?")
          .run(hashToken(cookie.slice("museum_session=".length)));
    const r = await callback(flow, prepared.code);
    assert.ok(
      ["/?google=link_expired", "/?google=invalid_attempt"].includes(r.headers.get("location")),
    );
    assert.equal(sessionCookie(r), undefined);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM oauth_accounts WHERE userId='other'").get().n,
      0,
    );
    db.prepare("UPDATE users SET passwordHash=? WHERE id='other'").run(passwordHash);
  }
});

test("audit failure rolls back Google account creation, user and session atomically", async () => {
  const flow = await begin();
  const prepared = await prepare(flow);
  const users = count("users"),
    sessions = count("sessions"),
    accounts = count("oauth_accounts");
  db.exec(
    "CREATE TRIGGER reject_google_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT,'secret-error'); END;",
  );
  try {
    const response = await callback(flow, prepared.code);
    assert.equal(response.headers.get("location"), "/?google=google_failed");
  } finally {
    db.exec("DROP TRIGGER reject_google_audit");
  }
  assert.equal(count("users"), users);
  assert.equal(count("sessions"), sessions);
  assert.equal(count("oauth_accounts"), accounts);
});

test("status exposes no secrets; unknown JWT key URLs never control network destinations", async () => {
  const status = await (await api("/google/status")).json();
  assert.deepEqual(status, { enabled: true, linked: false, canLink: false });
  for (const call of calls)
    assert.ok(
      [
        "https://oauth2.googleapis.com/token",
        "https://www.googleapis.com/oauth2/v3/certs",
      ].includes(call.url),
    );
  assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("rate limiter is bounded, expires buckets and returns a retry delay", () => {
  let now = 0;
  const limit = createAuthRateLimiter(() => now);
  limit("account", 2);
  limit("account", 2);
  assert.throws(
    () => limit("account", 2),
    (e) => e instanceof AuthRateLimitError && e.retryAfter === 60,
  );
  now = 60000;
  limit("account", 2);
});

test("actual password login and registration endpoints enforce per-account throttles", async () => {
  for (let i = 0; i < 10; i++)
    assert.equal(
      (await api("/login", "POST", { email: "rate@example.test", password: "wrong" })).status,
      401,
    );
  const loginRate = await api("/login", "POST", {
    email: " RATE@EXAMPLE.TEST ",
    password: "wrong",
  });
  assert.equal(loginRate.status, 429);
  assert.ok(loginRate.headers.get("retry-after"));
  for (let i = 0; i < 5; i++)
    assert.equal(
      (
        await api("/register", "POST", {
          name: "Rate Test",
          email: "register-rate@example.test",
          password: "test-password",
        })
      ).status,
      i === 0 ? 201 : 409,
    );
  assert.equal(
    (
      await api("/register", "POST", {
        name: "Rate Test",
        email: "REGISTER-RATE@EXAMPLE.TEST",
        password: "test-password",
      })
    ).status,
    429,
  );
});

test("a replayed ID token cannot be substituted into a fresh attempt; callback return overrides are ignored", async () => {
  const first = await begin();
  const prepared = await prepare(first);
  const second = await begin();
  const replay = await prepare(second, {}, { token: prepared.token });
  assert.equal(
    (await callback(second, replay.code)).headers.get("location"),
    "/?google=invalid_identity",
  );
  const success = await callback(first, prepared.code, "&redirectPath=https://evil.test");
  assert.equal(success.headers.get("location"), "/");
});

test("untrusted JWT jku and unknown kid never select a key server controlled by the token", async () => {
  const flow = await begin();
  const prepared = await prepare(
    flow,
    {},
    { header: { jku: "https://evil.test/keys", kid: "unknown-key" } },
  );
  assert.equal(
    (await callback(flow, prepared.code)).headers.get("location"),
    "/?google=invalid_identity",
  );
  assert.ok(calls.every((call) => !call.url.includes("evil.test")));
});

test("production HTTPS attempts use Secure cookies and unsafe production HTTP configuration is disabled", async () => {
  const oldEnv = process.env.NODE_ENV,
    oldOrigin = process.env.MUSEUM_APP_ORIGIN,
    oldRedirect = process.env.GOOGLE_REDIRECT_URI;
  Object.assign(process.env, {
    NODE_ENV: "production",
    MUSEUM_APP_ORIGIN: "https://catalogue.example.test",
    GOOGLE_REDIRECT_URI: "https://catalogue.example.test/api/auth/google/callback",
  });
  try {
    const response = await handleApi(
      new Request("https://catalogue.example.test/api/auth/google/start", {
        method: "POST",
        headers: { ...headers, origin: "https://catalogue.example.test" },
        body: "{}",
      }),
    );
    assert.equal(response.status, 200);
    assert.match(response.headers.getSetCookie()[0], /; Secure/);
    const state = new URL((await response.json()).authorizationUrl).searchParams.get("state");
    const flow = {
      state,
      attempt: db.prepare("SELECT * FROM oauth_attempts WHERE stateHash=?").get(hashToken(state)),
      cookie: response.headers.getSetCookie()[0].split(";")[0],
    };
    const prepared = await prepare(flow);
    const wrongHost = await handleApi(
      new Request(
        `https://wrong.example.test/api/auth/google/callback?state=${state}&code=${prepared.code}`,
        { headers: { cookie: flow.cookie } },
      ),
    );
    assert.equal(wrongHost.headers.get("location"), "/?google=invalid_attempt");
    // Simulate HTTPS at the browser and HTTP behind the TLS-terminating proxy.
    const callback = await handleApi(
      new Request(
        `http://catalogue.example.test/api/auth/google/callback?state=${state}&code=${prepared.code}`,
        { headers: { cookie: flow.cookie } },
      ),
    );
    assert.equal(callback.headers.get("location"), "/");
    assert.ok(
      callback.headers
        .getSetCookie()
        .some((value) => value.startsWith("museum_session=") && value.includes("; Secure")),
    );
    process.env.GOOGLE_REDIRECT_URI = "http://localhost/api/auth/google/callback";
    assert.equal((await (await api("/google/status")).json()).enabled, false);
  } finally {
    process.env.MUSEUM_APP_ORIGIN = oldOrigin;
    process.env.GOOGLE_REDIRECT_URI = oldRedirect;
    if (oldEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = oldEnv;
  }
});

test("actual Google initiation endpoint enforces its global throttle without creating rejected attempts", async () => {
  const before = count("oauth_attempts");
  let blocked = false;
  for (let i = 0; i < 61; i++) {
    const response = await api("/google/start", "POST", {}, undefined, {
      ...headers,
      origin: "https://evil.test",
      "x-forwarded-for": `192.0.2.${i}`,
    });
    if (response.status === 429) {
      assert.ok(response.headers.get("retry-after"));
      blocked = true;
      break;
    }
    assert.equal(response.status, 403);
  }
  assert.equal(blocked, true);
  assert.equal(count("oauth_attempts"), before);
});
