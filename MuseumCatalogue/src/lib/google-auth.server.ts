import { jsonBody } from "./request-security.server";
import type SQLite from "better-sqlite3";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, customFetch, jwtVerify } from "jose";
import { getServerConfig } from "./config.server";
import { createToken, hashToken, verifyPassword, withSqlTransaction } from "./database.server";
import {
  currentUser,
  requirePermissionInTransaction,
  sessionToken,
  SESSION_COOKIE,
  AccessError,
} from "./auth.server";
import { enforceAuthLimit, AuthRateLimitError } from "./auth-rate-limit.server";

const AUTHORIZATION_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CALLBACK_PATH = "/api/auth/google/callback";
const ATTEMPT_SECONDS = 600;
const keys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"), {
  timeoutDuration: 5000,
  cacheMaxAge: 600000,
  cooldownDuration: 30000,
  [customFetch]: (url, options) => fetch(url, options),
});
type Config = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  origin: string;
  secure: boolean;
};
type Attempt = {
  stateHash: string;
  nonce: string;
  codeVerifier: string;
  browserBindingHash: string;
  purpose: "login" | "link";
  userId: string | null;
  redirectPath: string;
  expiresAt: string;
  consumedAt: string | null;
};
export class GoogleAuthError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
function configuration(): Config | null {
  const config = getServerConfig();
  const clientId = String(process.env.GOOGLE_CLIENT_ID ?? "").trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET ?? "").trim();
  const redirectUri = String(process.env.GOOGLE_REDIRECT_URI ?? "").trim();
  if (!clientId || !clientSecret || !redirectUri) return null;
  try {
    const redirect = new URL(redirectUri);
    const localhost = ["localhost", "127.0.0.1", "[::1]"].includes(redirect.hostname);
    if (config.appOrigin) {
      const origin = new URL(config.appOrigin);
      if (
        !["http:", "https:"].includes(origin.protocol) ||
        origin.pathname !== "/" ||
        origin.search ||
        origin.hash ||
        origin.username ||
        origin.password
      )
        return null;
    }
    if (
      redirect.pathname !== CALLBACK_PATH ||
      redirect.search ||
      redirect.hash ||
      redirect.username ||
      redirect.password ||
      (redirect.protocol !== "https:" &&
        !(redirect.protocol === "http:" && localhost && config.nodeEnv !== "production")) ||
      (config.appOrigin && new URL(config.appOrigin).origin !== redirect.origin)
    )
      return null;
    return {
      clientId,
      clientSecret,
      redirectUri,
      origin: redirect.origin,
      secure: redirect.protocol === "https:" || config.nodeEnv === "production",
    };
  } catch {
    return null;
  }
}
function configured(): Config {
  const config = configuration();
  if (!config)
    throw new GoogleAuthError(
      503,
      "unavailable",
      "Google sign-in is currently unavailable. Please use email and password.",
    );
  return config;
}
const json = (body: unknown, status = 200, extra: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      ...extra,
    },
  });
function redirect(path: string, cookies: string[] = []) {
  const headers = new Headers({
    location: path,
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
  });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers });
}
function cookieValue(request: Request, name: string) {
  return request.headers
    .get("cookie")
    ?.split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}
const attemptCookieName = (state: string) => `museum_oauth_${state}`;
function attemptCookie(state: string, value: string, secure: boolean, maxAge = ATTEMPT_SECONDS) {
  return `${attemptCookieName(state)}=${value}; Path=${CALLBACK_PATH}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}
function sessionCookie(token: string, secure: boolean) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secure ? "; Secure" : ""}`;
}
function safePath(value: unknown): string {
  if (value === undefined) return "/";
  if (
    typeof value !== "string" ||
    !/^(?:\/|\/about|\/admin\/users|\/(?:museums|artists|artworks|exhibitions|events)(?:\/[A-Za-z0-9_-]+)?)$/.test(
      value,
    )
  )
    throw new GoogleAuthError(400, "invalid_request", "Choose a valid catalogue return path.");
  return value;
}
function validStartRequest(request: Request, config: Config) {
  const site = request.headers.get("sec-fetch-site");
  if (
    request.headers.get("origin") !== config.origin ||
    (site && !["same-origin", "none"].includes(site)) ||
    request.headers.get("x-museum-oauth") !== "1"
  )
    throw new GoogleAuthError(
      403,
      "invalid_request",
      "OAuth request origin could not be verified.",
    );
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  )
    throw new GoogleAuthError(415, "invalid_request", "JSON content type is required.");
}
const inputBody = jsonBody;
function passwordHashFor(request: Request, db: SQLite.Database, expectedId?: string) {
  const user = requirePermissionInTransaction(request, "catalogue.read", db);
  if (expectedId && user.id !== expectedId)
    throw new GoogleAuthError(403, "link_expired", "Sign in again and restart account linking.");
  return db.prepare("SELECT passwordHash FROM users WHERE id = ?").get(user.id) as {
    passwordHash: string | null;
  };
}
function bindingHash(binding: string, request: Request, passwordHash: string | null = null) {
  return hashToken(`${binding}:${sessionToken(request) ?? ""}:${passwordHash ?? ""}`);
}
function equalHash(a: string, b: string) {
  return (
    /^[a-f0-9]{64}$/.test(a) &&
    /^[a-f0-9]{64}$/.test(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
async function start(request: Request, purpose: "login" | "link") {
  const config = configured();
  validStartRequest(request, config);
  const data = await inputBody(request);
  const redirectPath = safePath(data.redirectPath);
  if (
    Object.keys(data).some(
      (key) => !["redirectPath", ...(purpose === "link" ? ["password"] : [])].includes(key),
    )
  )
    throw new GoogleAuthError(400, "invalid_request", "Unsupported OAuth request fields.");
  if (purpose === "login" && (await currentUser(request)))
    throw new GoogleAuthError(409, "already_signed_in", "Use Link Google account while signed in.");
  const state = createToken(),
    nonce = createToken(),
    codeVerifier = createToken(),
    browserBinding = createToken();
  withSqlTransaction((db) => {
    let userId: string | null = null,
      passwordHash: string | null = null;
    if (purpose === "link") {
      const user = requirePermissionInTransaction(request, "catalogue.read", db);
      userId = user.id;
      enforceAuthLimit(`google-link-account:${hashToken(user.id)}`, 5);
      passwordHash = passwordHashFor(request, db).passwordHash;
      if (
        typeof data.password !== "string" ||
        !data.password.length ||
        data.password.length > 1024 ||
        !verifyPassword(data.password, passwordHash)
      )
        throw new GoogleAuthError(
          403,
          "reauthentication_failed",
          "Confirm your current account password to link Google.",
        );
      if (
        db.prepare("SELECT 1 FROM oauth_accounts WHERE userId=? AND provider='google'").get(user.id)
      )
        throw new GoogleAuthError(409, "already_linked", "This account already has Google linked.");
    }
    const now = new Date();
    db.prepare("DELETE FROM oauth_attempts WHERE expiresAt <= ?").run(now.toISOString());
    db.prepare(
      `INSERT INTO oauth_attempts (stateHash,nonce,codeVerifier,browserBindingHash,provider,purpose,userId,redirectPath,createdAt,expiresAt)
      VALUES (?,?,?,?, 'google', ?,?,?,?,?)`,
    ).run(
      hashToken(state),
      nonce,
      codeVerifier,
      bindingHash(browserBinding, request, passwordHash),
      purpose,
      userId,
      redirectPath,
      now.toISOString(),
      new Date(now.getTime() + ATTEMPT_SECONDS * 1000).toISOString(),
    );
  }, true);
  const url = new URL(AUTHORIZATION_URL);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: createHash("sha256").update(codeVerifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  const response = json({ authorizationUrl: url.href });
  response.headers.append("set-cookie", attemptCookie(state, browserBinding, config.secure));
  return response;
}
function verifyAttemptBinding(
  attempt: Attempt,
  request: Request,
  binding: string,
  db: SQLite.Database,
) {
  if (
    !Number.isFinite(Date.parse(attempt.expiresAt)) ||
    Date.parse(attempt.expiresAt) <= Date.now()
  )
    throw new GoogleAuthError(
      400,
      "attempt_expired",
      "Google sign-in expired. Please start again.",
    );
  const hash =
    attempt.purpose === "link"
      ? passwordHashFor(request, db, attempt.userId ?? undefined).passwordHash
      : null;
  if (!equalHash(attempt.browserBindingHash, bindingHash(binding, request, hash)))
    throw new GoogleAuthError(
      403,
      "invalid_attempt",
      "Google sign-in could not be verified. Please start again.",
    );
}
async function identity(idToken: unknown, config: Config, nonce: string) {
  if (typeof idToken !== "string" || idToken.length > 16384) throw new Error("Invalid ID token");
  const { payload } = await jwtVerify(idToken, keys, {
    algorithms: ["RS256"],
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: config.clientId,
    requiredClaims: ["iss", "aud", "sub", "exp", "iat", "nonce", "email", "email_verified"],
    clockTolerance: 0,
  });
  if (
    payload.nonce !== nonce ||
    payload.email_verified !== true ||
    typeof payload.sub !== "string" ||
    !payload.sub.length ||
    payload.sub.length > 255 ||
    typeof payload.iat !== "number" ||
    payload.iat > Date.now() / 1000 + 30 ||
    (payload.azp !== undefined && payload.azp !== config.clientId) ||
    (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== config.clientId) ||
    typeof payload.email !== "string"
  )
    throw new Error("Invalid identity claims");
  const email = payload.email.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Error("Invalid email");
  const name = typeof payload.name === "string" ? payload.name.trim().slice(0, 200) : "";
  return { subject: payload.sub, email, name: name.length >= 2 ? name : "Google User" };
}
async function callback(request: Request) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const config = configuration();
  const clear = /^[A-Za-z0-9_-]{43}$/.test(state)
    ? [attemptCookie(state, "", config?.secure ?? process.env.NODE_ENV === "production", 0)]
    : [];
  try {
    enforceAuthLimit("endpoint:google-callback", 120);
    if (!config) throw new GoogleAuthError(503, "unavailable", "Google sign-in is unavailable.");
    if (
      // A TLS-terminating proxy may forward HTTP, but must preserve the public
      // host. Redirect URI and cookie security always come from configuration.
      url.host !== new URL(config.origin).host ||
      (url.protocol !== new URL(config.origin).protocol &&
        !(config.secure && url.protocol === "http:")) ||
      url.pathname !== CALLBACK_PATH ||
      !/^[A-Za-z0-9_-]{43}$/.test(state) ||
      url.searchParams.getAll("state").length !== 1
    )
      throw new GoogleAuthError(400, "invalid_attempt", "Invalid OAuth callback.");
    const binding = cookieValue(request, attemptCookieName(state));
    if (!binding || !/^[A-Za-z0-9_-]{43}$/.test(binding))
      throw new GoogleAuthError(403, "invalid_attempt", "OAuth browser binding is missing.");
    const attempt = withSqlTransaction((db) => {
      const row = db
        .prepare("SELECT * FROM oauth_attempts WHERE stateHash=? AND provider='google'")
        .get(hashToken(state)) as Attempt | undefined;
      if (!row || row.consumedAt)
        throw new GoogleAuthError(
          400,
          "invalid_attempt",
          "OAuth attempt has already been used or does not exist.",
        );
      verifyAttemptBinding(row, request, binding, db);
      db.prepare(
        "UPDATE oauth_attempts SET consumedAt=?,codeVerifier='',nonce='',browserBindingHash='' WHERE stateHash=? AND consumedAt IS NULL",
      ).run(new Date().toISOString(), row.stateHash);
      return row;
    }, true);
    if (url.searchParams.has("error"))
      throw new GoogleAuthError(
        400,
        url.searchParams.get("error") === "access_denied" ? "google_denied" : "google_failed",
        "Google authorization was not completed.",
      );
    const code = url.searchParams.get("code");
    if (!code || code.length > 4096 || url.searchParams.getAll("code").length !== 1)
      throw new GoogleAuthError(400, "google_failed", "Authorization code is missing.");
    let profile: Awaited<ReturnType<typeof identity>>;
    try {
      const response = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: config.clientId,
          client_secret: config.clientSecret,
          redirect_uri: config.redirectUri,
          code,
          code_verifier: attempt.codeVerifier,
        }),
      });
      if (!response.ok) throw new Error("Code exchange failed");
      const tokens = (await response.json()) as { id_token?: unknown };
      profile = await identity(tokens.id_token, config, attempt.nonce);
    } catch {
      throw new GoogleAuthError(
        400,
        "invalid_identity",
        "Google identity could not be verified. Please start again.",
      );
    }
    const token = createToken();
    withSqlTransaction((db) => {
      verifyAttemptBinding(attempt, request, binding, db);
      const existing = db
        .prepare("SELECT userId FROM oauth_accounts WHERE provider='google' AND subject=?")
        .get(profile.subject) as { userId: string } | undefined;
      let userId: string;
      const now = new Date().toISOString();
      if (attempt.purpose === "link") {
        const user = requirePermissionInTransaction(request, "catalogue.read", db);
        if (user.id !== attempt.userId)
          throw new GoogleAuthError(403, "link_expired", "Restart account linking.");
        userId = user.id;
        if (existing && existing.userId !== userId)
          throw new GoogleAuthError(
            409,
            "google_already_linked",
            "This Google account is already linked to another user.",
          );
        if (
          db
            .prepare("SELECT 1 FROM oauth_accounts WHERE userId=? AND provider='google'")
            .get(userId) &&
          !existing
        )
          throw new GoogleAuthError(
            409,
            "already_linked",
            "This account already has Google linked.",
          );
      } else if (existing) userId = existing.userId;
      else {
        if (db.prepare("SELECT 1 FROM users WHERE email=? COLLATE NOCASE").get(profile.email))
          throw new GoogleAuthError(
            409,
            "account_exists",
            "Sign in with the existing account and link Google explicitly.",
          );
        userId = randomUUID();
        db.prepare(
          `INSERT INTO users (id,name,email,passwordHash,role,createdAt,position,extraJson)
          VALUES (?,?,?,NULL,'registered_user',?,(SELECT COALESCE(MAX(position),-1)+1 FROM users),'{}')`,
        ).run(userId, profile.name, profile.email, now);
      }
      if (!existing) {
        db.prepare(
          "INSERT INTO oauth_accounts (id,userId,provider,subject,createdAt) VALUES (?,?,'google',?,?)",
        ).run(randomUUID(), userId, profile.subject, now);
        db.prepare(
          "INSERT INTO audit_log (id,actorUserId,targetUserId,action,detailsJson,createdAt) VALUES (?,?,?,?,?,?)",
        ).run(
          randomUUID(),
          attempt.purpose === "link" ? userId : null,
          userId,
          attempt.purpose === "link" ? "oauth.google.linked" : "oauth.google.registered",
          '{"provider":"google"}',
          now,
        );
      }
      const old = sessionToken(request);
      if (old) db.prepare("DELETE FROM sessions WHERE tokenHash=?").run(hashToken(old));
      db.prepare(
        "INSERT INTO sessions (tokenHash,userId,expiresAt,position,extraJson) VALUES (?,?,?,(SELECT COALESCE(MAX(position),-1)+1 FROM sessions),'{}')",
      ).run(hashToken(token), userId, new Date(Date.now() + 604800000).toISOString());
    }, true);
    return redirect(
      attempt.purpose === "link" ? "/?google=linked" : safePath(attempt.redirectPath),
      [...clear, sessionCookie(token, config.secure)],
    );
  } catch (error) {
    const code =
      error instanceof GoogleAuthError
        ? error.code
        : error instanceof AuthRateLimitError
          ? "rate_limited"
          : error instanceof AccessError
            ? "link_expired"
            : "google_failed";
    return redirect(`/?google=${code}`, clear);
  }
}
export async function handleGoogle(request: Request) {
  const { pathname } = new URL(request.url);
  if (pathname === CALLBACK_PATH && request.method === "GET") return callback(request);
  if (pathname === "/api/auth/google/status" && request.method === "GET") {
    const config = configuration();
    if (!config) return json({ enabled: false, linked: false, canLink: false });
    const user = await currentUser(request);
    const status = user
      ? withSqlTransaction((db) => ({
          linked: Boolean(
            db
              .prepare("SELECT 1 FROM oauth_accounts WHERE userId=? AND provider='google'")
              .get(user.id),
          ),
          canLink: Boolean(
            (
              db.prepare("SELECT passwordHash FROM users WHERE id=?").get(user.id) as
                { passwordHash: string | null } | undefined
            )?.passwordHash,
          ),
        }))
      : { linked: false, canLink: false };
    return json({ enabled: true, ...status });
  }
  if (pathname === "/api/auth/google/start" && request.method === "POST") {
    enforceAuthLimit("endpoint:google-start", 60);
    return start(request, "login");
  }
  if (pathname === "/api/auth/google/link" && request.method === "POST") {
    enforceAuthLimit("endpoint:google-link", 20);
    return start(request, "link");
  }
  return json({ error: "Method not allowed." }, 405);
}
