// Run only after npm run build. All requests go directly to the built Fetch
// handler, using a brand new temporary database; no HTTP server is started.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const scratch = mkdtempSync(join(tmpdir(), "museum-production-smoke-"));
Object.assign(process.env, {
  MUSEUM_DB_FILE: join(scratch, "museum.db"),
  MUSEUM_DATA_FILE: join(scratch, "absent.json"),
  MUSEUM_UPLOAD_DIR: join(scratch, "uploads"),
  MUSEUM_APP_ORIGIN: "https://catalogue.example.test",
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  GOOGLE_REDIRECT_URI: "",
  GOOGLE_MAPS_API_KEY: "",
});
mkdirSync(process.env.MUSEUM_UPLOAD_DIR);
try {
  const server = (await import("../dist/server/server.js")).default;
  async function request(path, method = "GET", body, cookie) {
    return server.fetch(
      new Request(`https://catalogue.example.test${path}`, {
        method,
        headers: {
          origin: "https://catalogue.example.test",
          "content-type": "application/json",
          ...(cookie ? { cookie } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      {},
      {},
    );
  }
  const museums = await request("/api/museums");
  assert.equal(museums.status, 200);
  assert.equal((await museums.json()).length, 2);
  assert.equal(museums.headers.get("x-content-type-options"), "nosniff");
  const register = await request("/api/auth/register", "POST", {
    name: "Production Smoke",
    email: "production-smoke@example.test",
    password: "test-only-password",
  });
  assert.equal(register.status, 201);
  assert.equal((await register.json()).user.role, "registered_user");
  assert.ok(register.headers.getSetCookie()[0].includes("; Secure"));
  const cookie = register.headers.getSetCookie()[0].split(";")[0];
  assert.equal((await request("/api/admin/users", "GET", undefined, cookie)).status, 403);
  assert.equal((await request("/api/museums", "POST", {}, cookie)).status, 403);
  const html = await request("/");
  assert.equal(html.status, 200);
  assert.match(html.headers.get("content-type"), /text\/html/);
  assert.ok((await html.text()).includes("Museum Catalogue"));
  assert.equal(html.headers.get("x-frame-options"), "SAMEORIGIN");
  const google = await request("/api/auth/google/status");
  assert.equal((await google.json()).enabled, false);
  console.log(
    JSON.stringify({
      productionSmokePassed: true,
      api: true,
      ssr: true,
      registration: true,
      rbac: true,
      secureCookies: true,
      securityHeaders: true,
      googleDisabledFallback: true,
      temporaryDatabaseOnly: true,
    }),
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
