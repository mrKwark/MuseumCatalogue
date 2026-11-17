// Optional real-browser smoke test. Requires Firefox and geckodriver, no npm
// browser dependency. The app, browser profile, SQLite and screenshots are temporary.
import "./register-typescript.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { SQLiteStorage } = await import("../src/lib/sqlite-storage.server.ts");
const { hashPassword } = await import("../src/lib/password.server.mjs");
const directory = mkdtempSync(join(tmpdir(), "museum-admin-browser-"));
const file = join(directory, "museum.db");
const store = new SQLiteStorage(file, join(directory, "absent.json"));
const data = store.read();
const password = "browser-test-password";
const passwordHash = hashPassword(password);
mkdirSync(join(directory, "uploads"));
const testPhoto = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/HsAAAAASUVORK5CYII=",
  "base64",
);
for (const collection of ["museums", "artworks", "artists", "exhibitions", "events"]) {
  const id = `${collection}-browser-photo`;
  data[collection][0].photos = [
    {
      id,
      url: `/api/photos/${id}`,
      mime: "image/png",
      alt: "Browser test photo",
      createdAt: "2026-01-01",
    },
  ];
  writeFileSync(join(directory, "uploads", `${id}.png`), testPhoto);
}
data.museums[0].description = '<img src=x onerror="window.__museumXss=1">';
data.museums[0].website = "javascript:window.__museumXss=1";
for (const [id, name, role] of [
  ["browser-admin", "Browser Admin", "administrator"],
  ["other-admin", "Other Admin", "administrator"],
  ["test-curator", "Test Curator", "curator"],
  ["test-senior", "Test Senior", "senior_curator"],
  ["target", "Target User", "registered_user"],
  ...Array.from({ length: 22 }, (_, i) => [
    `reader-${i}`,
    `Reader ${String(i).padStart(2, "0")}`,
    "registered_user",
  ]),
]) {
  data.users.push({
    id,
    name,
    role,
    email: `${id}@example.test`,
    passwordHash,
    createdAt: "2026-01-01",
  });
}
store.save(data);
store.close();
async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
const appPort = await freePort(),
  driverPort = await freePort();
const origin = `http://127.0.0.1:${appPort}`;
const driverOrigin = `http://127.0.0.1:${driverPort}`;
const env = {
  ...process.env,
  MUSEUM_DB_FILE: file,
  MUSEUM_DATA_FILE: join(directory, "absent.json"),
  MUSEUM_UPLOAD_DIR: join(directory, "uploads"),
  MUSEUM_APP_ORIGIN: origin,
  GOOGLE_MAPS_API_KEY: "",
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  GOOGLE_REDIRECT_URI: "",
};
const app = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "--host",
    "127.0.0.1",
    "--port",
    String(appPort),
    "--strictPort",
  ],
  { env, stdio: ["ignore", "pipe", "pipe"] },
);
const driver = spawn(
  process.env.GECKODRIVER_BINARY ?? "geckodriver",
  ["--host", "127.0.0.1", "--port", String(driverPort)],
  { env, stdio: ["ignore", "pipe", "pipe"] },
);
const logs = [];
for (const child of [app, driver]) {
  child.on("error", (error) => logs.push(error.message));
  child.stdout.on("data", (chunk) => logs.push(chunk.toString()));
  child.stderr.on("data", (chunk) => logs.push(chunk.toString()));
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let session;
let bidiSocket;
let bidiContext;
let bidiSequence = 0;
const bidiPending = new Map();
function bidi(method, params) {
  const id = ++bidiSequence;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      bidiPending.delete(id);
      reject(new Error(`BiDi timeout: ${method}`));
    }, 15000);
    bidiPending.set(id, {
      resolve: (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      reject: (error) => {
        clearTimeout(timeout);
        reject(error);
      },
    });
    bidiSocket.send(JSON.stringify({ id, method, params }));
  });
}
async function viewport(width, height) {
  await wd("POST", `/session/${session}/window/rect`, { width: Math.max(500, width), height });
  await bidi("browsingContext.setViewport", {
    context: bidiContext,
    viewport: { width, height },
    devicePixelRatio: 1,
  });
  assert.equal(await evaluate("return innerWidth"), width);
}
async function wd(method, path, body) {
  const r = await fetch(`${driverOrigin}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await r.json();
  if (json.value?.error) throw new Error(`${json.value.error}: ${json.value.message}`);
  return json.value;
}
const evaluate = (script) => wd("POST", `/session/${session}/execute/sync`, { script, args: [] });
async function waitFor(script) {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    try {
      if (await evaluate(`return Boolean(${script})`)) return;
    } catch {}
    await delay(150);
  }
  throw new Error(`Browser condition timed out: ${script}`);
}
async function ready(url) {
  const end = Date.now() + 25000;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await delay(200);
  }
  throw new Error(`Server did not start: ${url}`);
}
async function fill(selector, value) {
  await evaluate(
    `const el=document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event('input',{bubbles:true}));`,
  );
}
const click = (text) =>
  evaluate(
    `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)}).click();`,
  );
async function select(selector, value) {
  await evaluate(
    `const el=document.querySelector(${JSON.stringify(selector)});el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('change',{bubbles:true}));`,
  );
}
async function browserApi(path, body, method = "POST", headers = {}) {
  return wd("POST", `/session/${session}/execute/async`, {
    script: `const done=arguments[arguments.length-1];fetch(${JSON.stringify(path)},{method:${JSON.stringify(method)},headers:${JSON.stringify({ "content-type": "application/json", ...headers })},body:${JSON.stringify(JSON.stringify(body))}}).then(async r=>done({status:r.status,body:await r.json()})).catch(e=>done({error:String(e)}));`,
    args: [],
  });
}
try {
  await Promise.all([ready(`${origin}/`), ready(`${driverOrigin}/status`)]);
  const created = await wd("POST", "/session", {
    capabilities: {
      alwaysMatch: {
        browserName: "firefox",
        webSocketUrl: true,
        "moz:firefoxOptions": {
          ...(process.env.FIREFOX_BINARY ? { binary: process.env.FIREFOX_BINARY } : {}),
          args: ["-headless"],
        },
      },
    },
  });
  session = created.sessionId;
  bidiSocket = new WebSocket(created.capabilities.webSocketUrl);
  await new Promise((resolve, reject) => {
    bidiSocket.addEventListener("open", resolve, { once: true });
    bidiSocket.addEventListener("error", reject, { once: true });
  });
  bidiSocket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    const pending = bidiPending.get(message.id);
    if (pending) {
      bidiPending.delete(message.id);
      if (message.type === "error") pending.reject(new Error(message.message));
      else pending.resolve(message.result);
    }
  });
  bidiContext = (await bidi("browsingContext.getTree", {})).contexts[0].context;
  await viewport(1280, 900);
  await wd("POST", `/session/${session}/url`, { url: `${origin}/admin/users` });
  await waitFor("document.body.textContent.includes('Access denied')");
  await click("Sign in");
  await waitFor(
    "Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Continue with Google' && b.disabled) && document.body.textContent.includes('Google sign-in is currently unavailable')",
  );
  await fill("input[type=email]", "browser-admin@example.test");
  await fill("input[type=password]", password);
  await evaluate("document.querySelector('form button').click();");
  await waitFor("document.querySelectorAll('tbody tr').length===20");
  assert.equal(
    await evaluate(
      "return Array.from(document.querySelectorAll('a')).some(a=>a.textContent.trim()==='Administration')",
    ),
    true,
  );
  await click("Next");
  await waitFor("document.body.textContent.includes('Page 2 of 2')");
  await click("Previous");
  await waitFor("document.querySelectorAll('tbody tr').length===20");
  await select("label:has(select) select", "registered_user");
  await waitFor("document.body.textContent.includes('23 results')");
  await select("label:has(select) select", "");
  await waitFor("document.body.textContent.includes('27 results')");
  await fill("input[type=search]", "Target");
  await click("Search");
  await waitFor(
    "document.querySelectorAll('tbody tr').length===1 && document.querySelector('tbody').textContent.includes('target@example.test')",
  );
  await select("tbody select", "curator");
  await click("Change role");
  await waitFor("document.querySelector('dialog')?.open");
  await click("Cancel");
  await waitFor("!document.querySelector('dialog')");
  assert.equal(
    await evaluate(
      "return document.querySelector('tbody').textContent.includes('Registered User')",
    ),
    true,
  );
  await click("Change role");
  await waitFor("document.querySelector('dialog')?.open");
  await click("Confirm change");
  await waitFor(
    "document.querySelector('tbody')?.textContent.includes('Curator') && document.body.textContent.includes('Role updated successfully.')",
  );
  await click("Audit Log");
  await waitFor(
    "document.querySelector('tbody')?.textContent.includes('browser-admin') && document.querySelector('tbody')?.textContent.includes('target')",
  );
  await viewport(390, 844);
  assert.equal(
    await evaluate("return document.documentElement.scrollWidth<=window.innerWidth"),
    true,
    "Mobile viewport must not overflow horizontally",
  );
  const screenshot = await wd("GET", `/session/${session}/screenshot`);
  writeFileSync(join(directory, "admin-mobile.png"), Buffer.from(screenshot, "base64"));
  const csrf = await wd("POST", `/session/${session}/execute/async`, {
    script:
      "const done=arguments[arguments.length-1];fetch('/api/admin/csrf').then(r=>r.json()).then(done);",
    args: [],
  });
  const demote = await browserApi(
    "/api/admin/users/browser-admin/role",
    { role: "registered_user", expectedRole: "administrator" },
    "PATCH",
    { "x-csrf-token": csrf.csrfToken },
  );
  assert.equal(demote.status, 200);
  await waitFor(
    "document.body.textContent.includes('Access denied') && !Array.from(document.querySelectorAll('a')).some(a=>a.textContent.trim()==='Administration')",
  );
  const routeCases = [
    ["/", "Dashboard"],
    ["/museums", "Museums"],
    ["/artists", "Artists"],
    ["/artworks", "Artworks"],
    ["/exhibitions", "Exhibitions"],
    ["/events", "Events"],
    ["/about", "About Project"],
    [`/museums/${data.museums[0].id}`, data.museums[0].name],
    [`/artists/${data.artists[0].id}`, data.artists[0].fullName],
    [`/artworks/${data.artworks[0].id}`, data.artworks[0].title],
    [`/exhibitions/${data.exhibitions[0].id}`, data.exhibitions[0].name],
    [`/events/${data.events[0].id}`, data.events[0].title],
  ];
  let routeChecks = 0;
  await viewport(1280, 900);
  for (const [role, email] of [
    ["guest", null],
    ["registered_user", "reader-0@example.test"],
    ["curator", "test-curator@example.test"],
    ["senior_curator", "test-senior@example.test"],
    ["administrator", "other-admin@example.test"],
  ]) {
    await browserApi("/api/auth/logout", {});
    if (email) {
      const login = await browserApi("/api/auth/login", { email, password });
      assert.equal(login.status, 200);
    }
    for (const [path, heading] of routeCases) {
      await wd("POST", `/session/${session}/url`, { url: `${origin}${path}` });
      await waitFor(
        `Array.from(document.querySelectorAll('main h1, main h2')).some(h=>h.textContent.trim()===${JSON.stringify(heading)})`,
      );
      if (["/museums", "/artists", "/artworks", "/exhibitions", "/events"].includes(path)) {
        const canEdit = ["curator", "senior_curator", "administrator"].includes(role),
          canDelete = ["senior_curator", "administrator"].includes(role);
        await waitFor(
          `document.querySelectorAll('main article, main tbody tr').length>0 || document.querySelectorAll('main a').length>2`,
        );
        assert.equal(
          await evaluate(
            "return Array.from(document.querySelectorAll('main button')).some(b=>b.textContent.trim().startsWith('+ Add '))",
          ),
          canEdit,
          `${role} create ${path}`,
        );
        assert.equal(
          await evaluate(
            "return Array.from(document.querySelectorAll('main button')).some(b=>b.textContent.trim()==='Edit')",
          ),
          canEdit,
          `${role} edit ${path}`,
        );
        assert.equal(
          await evaluate(
            "return Array.from(document.querySelectorAll('main button')).some(b=>b.textContent.trim()==='Delete')",
          ),
          canDelete,
          `${role} delete ${path}`,
        );
      }
      if (/^\/(museums|artists|artworks|exhibitions|events)\//.test(path)) {
        assert.equal(
          await evaluate("return !!document.querySelector('main input[type=file]')"),
          ["curator", "senior_curator", "administrator"].includes(role),
          `${role} photos ${path}`,
        );
        assert.equal(
          await evaluate(
            "return window.__museumXss===undefined && !Array.from(document.querySelectorAll('a[href]')).some(a=>a.getAttribute('href').startsWith('javascript:'))",
          ),
          true,
        );
      }
      assert.equal(
        await evaluate("return document.documentElement.scrollWidth<=window.innerWidth"),
        true,
        `${role} desktop ${path}`,
      );
      if (role === "guest") {
        await viewport(390, 844);
        assert.equal(
          await evaluate("return document.documentElement.scrollWidth<=window.innerWidth"),
          true,
          `mobile ${path}`,
        );
        await viewport(1280, 900);
      }
      routeChecks++;
    }
    await wd("POST", `/session/${session}/url`, { url: `${origin}/admin/users` });
    await waitFor(
      role === "administrator"
        ? "document.querySelector('table')!==null"
        : "document.body.textContent.includes('Access denied')",
    );
    assert.equal(
      await evaluate(
        "return Array.from(document.querySelectorAll('a')).some(a=>a.textContent.trim()==='Administration')",
      ),
      role === "administrator",
    );
    console.log(`Browser role matrix passed: ${role}`);
  }
  await wd("POST", `/session/${session}/url`, { url: `${origin}/museums/mu-1` });
  await waitFor(
    "document.querySelector('main img')?.complete && document.querySelector('main img')?.naturalWidth>0",
  );
  await evaluate("document.querySelector('main img').closest('button').click()");
  await waitFor("document.querySelector('[role=dialog]')!==null");
  await evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
  await waitFor("document.querySelector('[role=dialog]')===null");
  const links = await evaluate(
    "return Array.from(document.querySelectorAll('main a[href]')).map(a=>a.href)",
  );
  assert.ok(links.some((url) => url.startsWith("https://www.google.com/maps/search/")));
  assert.ok(links.some((url) => url.startsWith("https://waze.com/ul?")));
  await wd("POST", `/session/${session}/url`, { url: `${origin}/` });
  await waitFor("document.body.textContent.includes('Use my location')");
  await evaluate(
    "Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition:(ok,fail)=>fail({code:1,PERMISSION_DENIED:1,POSITION_UNAVAILABLE:2,TIMEOUT:3})}})",
  );
  await click("Use my location");
  await waitFor("document.body.textContent.includes('Location permission was denied')");
  await evaluate(
    "Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition:ok=>ok({coords:{latitude:48.8606,longitude:2.3376,accuracy:5}})}})",
  );
  await click("Use my location");
  await waitFor("document.body.textContent.includes('0 m')");
  assert.equal(await evaluate("return localStorage.length"), 0);
  // Inject an upstream failure without contacting external services.
  await evaluate(
    "Array.from(document.querySelectorAll('a')).find(a=>a.getAttribute('href')==='/about').click()",
  );
  await waitFor("document.body.textContent.includes('About Project')");
  await evaluate(
    "window.__originalFetch=window.fetch;window.fetch=(url,options)=>String(url).startsWith('/api/museums')?Promise.resolve(new Response(JSON.stringify({error:'Simulated catalogue error'}),{status:503,headers:{'content-type':'application/json'}})):window.__originalFetch(url,options)",
  );
  await evaluate(
    "Array.from(document.querySelectorAll('a')).find(a=>a.getAttribute('href')==='/').click()",
  );
  await waitFor(
    "document.querySelector('[role=alert]')?.textContent.includes('Simulated catalogue error')",
  );
  await evaluate("window.fetch=window.__originalFetch;delete window.__originalFetch");
  await browserApi("/api/auth/logout", {});
  await wd("POST", `/session/${session}/url`, { url: origin });
  await waitFor("document.body.textContent.includes('Browsing as Guest')");
  await click("Register");
  await waitFor("document.querySelector('input[autocomplete=name]')!==null");
  await fill("input[autocomplete=name]", "Browser Registered");
  await fill("input[type=email]", "browser-registered@example.test");
  await fill("input[type=password]", password);
  await evaluate("document.querySelector('form button').click()");
  await waitFor(
    "document.body.textContent.includes('Browser Registered') && !document.querySelector('input[type=password]')",
  );
  assert.equal(
    await evaluate(
      "return Array.from(document.querySelectorAll('a')).some(a=>a.textContent.trim()==='Administration')",
    ),
    false,
  );
  await wd("POST", `/session/${session}/url`, { url: `${origin}/museums` });
  await waitFor("document.querySelector('main')?.textContent.includes('Louvre Museum')");
  assert.equal(
    await evaluate(
      "return Array.from(document.querySelectorAll('main button')).some(b=>b.textContent.includes('+ Add'))",
    ),
    false,
  );
  console.log(
    JSON.stringify(
      {
        passed: true,
        route_role_checks: routeChecks,
        five_role_matrix: true,
        geolocation_success_and_denial_mocked: true,
        gallery_escape_and_safe_links: true,
        viewport_mobile_width: 390,
        registration_ui: true,
        dashboard_error_handling: true,
        temporary_directory: directory,
        guest_access_denied: true,
        password_login_ui: true,
        google_unconfigured_fallback: true,
        admin_navigation: true,
        search_filter_pagination: true,
        confirmation_cancel_save: true,
        audit_log: true,
        mobile_no_page_overflow: true,
        live_self_demotion: true,
        screenshot: join(directory, "admin-mobile.png"),
      },
      null,
      2,
    ),
  );
} catch (error) {
  writeFileSync(join(directory, "browser-error.log"), `${error.stack}\n${logs.join("")}`);
  throw error;
} finally {
  bidiSocket?.close();
  if (session)
    try {
      await wd("DELETE", `/session/${session}`);
    } catch {}
  app.kill("SIGTERM");
  driver.kill("SIGTERM");
}
