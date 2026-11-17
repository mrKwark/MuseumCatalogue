import "./register-typescript.mjs";
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import SQLite from "better-sqlite3";
import { FirstAdministrator } from "../src/lib/admin-init.server.mjs";
import { verifyPassword, hashPassword } from "../src/lib/password.server.mjs";
const { SQLiteStorage } = await import("../src/lib/sqlite-storage.server.ts");
const scratch = mkdtempSync(join(tmpdir(), "museum-admin-init-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
let sequence = 0;
function fixture() {
  const file = join(scratch, `case-${sequence++}.db`);
  const store = new SQLiteStorage(file, join(scratch, "absent.json"));
  const data = store.read();
  for (const role of ["registered_user", "curator", "senior_curator"]) {
    data.users.push({
      id: role,
      name: role,
      email: `${role}@example.test`,
      passwordHash: hashPassword("existing-password"),
      role,
      createdAt: "2026-01-01",
    });
    data.sessions.push({ tokenHash: `preserved-${role}`, userId: role, expiresAt: "2099-01-01" });
  }
  store.save(data);
  store.close();
  return file;
}
const create = (email = "admin@example.test") => ({
  mode: "create",
  name: "Administrator",
  email,
  password: "synthetic-secret-123",
  passwordConfirmation: "synthetic-secret-123",
});
function snapshot(db) {
  return Object.fromEntries(
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all()
      .map(({ name }) => [name, db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all()]),
  );
}
function pty(plans) {
  const result = spawnSync("python3", ["tests/helpers/admin-cli-pty.py"], {
    input: JSON.stringify(plans),
    encoding: "utf8",
    timeout: 25000,
    env: { ...process.env, NODE_BINARY: process.execPath, NODE_OPTIONS: "" },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}
function createSteps(email, secret = "synthetic-secret-123", barrier = false) {
  return [
    { prompt: "Name: ", answer: "Administrator\r" },
    { prompt: "Email: ", answer: `${email}\r` },
    { prompt: "Password: ", answer: `${secret}\r` },
    { prompt: "Confirm password: ", answer: `${secret}\r`, barrier },
  ];
}

test("promotion changes only the role and atomically appends a secret-free audit entry", () => {
  for (const role of ["registered_user", "curator", "senior_curator"]) {
    const file = fixture();
    const db = new SQLite(file);
    const before = snapshot(db);
    const service = new FirstAdministrator(file);
    const result = service.initialize({
      mode: "promote",
      email: ` ${role.toUpperCase()}@EXAMPLE.TEST `,
    });
    assert.equal(result.id, role);
    const after = snapshot(db);
    const expected = structuredClone(before);
    expected.users.find((user) => user.id === role).role = "administrator";
    const [audit] = after.audit_log;
    assert.equal(after.audit_log.length, 1);
    assert.equal(audit.action, "administrator.bootstrap.promoted");
    assert.equal(audit.actorUserId, null);
    assert.equal(audit.targetUserId, role);
    assert.deepEqual(JSON.parse(audit.detailsJson), {
      source: "cli",
      mode: "promote",
      previousRole: role,
    });
    expected.audit_log = after.audit_log;
    assert.deepEqual(after, expected);
    assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
    assert.deepEqual(db.pragma("foreign_key_check"), []);
    service.close();
    db.close();
  }
});

test("create uses the existing scrypt format, preserves data and creates no session", () => {
  const file = fixture();
  const db = new SQLite(file);
  const before = snapshot(db);
  const service = new FirstAdministrator(file);
  const result = service.initialize({
    ...create(),
    name: "  Administrator  ",
    email: " ADMIN@EXAMPLE.TEST ",
  });
  const after = snapshot(db);
  const user = after.users.at(-1);
  assert.equal(user.id, result.id);
  assert.equal(user.name, "Administrator");
  assert.equal(user.email, "admin@example.test");
  assert.equal(user.role, "administrator");
  assert.ok(verifyPassword(create().password, user.passwordHash));
  assert.match(user.passwordHash, /^[a-f0-9]{32}:[a-f0-9]{128}$/);
  assert.equal(after.audit_log.length, 1);
  assert.equal(after.audit_log[0].action, "administrator.bootstrap.created");
  assert.equal(after.audit_log[0].targetUserId, user.id);
  assert.deepEqual(JSON.parse(after.audit_log[0].detailsJson), {
    source: "cli",
    mode: "create",
    previousRole: null,
  });
  const expected = structuredClone(before);
  expected.users.push(user);
  expected.audit_log = after.audit_log;
  assert.deepEqual(after, expected);
  assert.ok(!JSON.stringify(after.audit_log).includes(create().password));
  assert.ok(!JSON.stringify(after.audit_log).includes(user.passwordHash));
  assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
  assert.deepEqual(db.pragma("foreign_key_check"), []);
  service.close();
  db.close();
});

test("existing administrator disables both modes, even across separate connections", () => {
  const file = fixture();
  const first = new FirstAdministrator(file);
  const second = new FirstAdministrator(file);
  first.initialize({ mode: "promote", email: "curator@example.test" });
  const db = new SQLite(file);
  const before = snapshot(db);
  assert.throws(() => second.initialize(create()), /already exists/);
  assert.throws(
    () => first.initialize({ mode: "promote", email: "senior_curator@example.test" }),
    /already exists/,
  );
  assert.throws(() => second.assertAvailable(), /already exists/);
  assert.deepEqual(snapshot(db), before);
  first.close();
  second.close();
  db.close();
});

test("invalid input, duplicate email and missing promotion target leave no partial changes", () => {
  const file = fixture();
  const service = new FirstAdministrator(file);
  const db = new SQLite(file);
  const before = snapshot(db);
  const inputs = [
    null,
    { mode: "reset" },
    { mode: "promote", email: "missing@example.test" },
    create("CURATOR@EXAMPLE.TEST"),
    { ...create(), name: "a" },
    { ...create(), name: "a".repeat(201) },
    { ...create(), email: "invalid" },
    { ...create(), password: "short", passwordConfirmation: "short" },
    { ...create(), password: "a".repeat(1025) },
    { ...create(), passwordConfirmation: "different" },
  ];
  for (const input of inputs) {
    assert.throws(() => service.initialize(input));
    assert.deepEqual(snapshot(db), before);
  }
  service.close();
  db.close();
});

test("audit failure rolls back promotion and creation", () => {
  for (const input of [{ mode: "promote", email: "curator@example.test" }, create()]) {
    const file = fixture();
    const db = new SQLite(file);
    db.exec(
      "CREATE TRIGGER reject_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'test audit failure'); END;",
    );
    const before = snapshot(db);
    const service = new FirstAdministrator(file);
    assert.throws(() => service.initialize(input), /test audit failure/);
    assert.deepEqual(snapshot(db), before);
    db.exec("DROP TRIGGER reject_audit");
    service.initialize(input);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM users WHERE role='administrator'").get().n,
      1,
    );
    service.close();
    db.close();
  }
});

test("missing database is not created; v1 is refused without migration", () => {
  const missing = join(scratch, "missing.db");
  assert.throws(() => new FirstAdministrator(missing));
  assert.equal(existsSync(missing), false);
  const file = fixture();
  const db = new SQLite(file);
  db.pragma("user_version = 1");
  const before = snapshot(db);
  assert.throws(() => new FirstAdministrator(file), /schema v2/);
  assert.equal(db.pragma("user_version", { simple: true }), 1);
  assert.deepEqual(snapshot(db), before);
  db.close();
});

test("CLI rejects password arguments and redirected input; help needs no database", () => {
  const missing = join(scratch, "must-not-exist.db");
  const env = { ...process.env, MUSEUM_DB_FILE: missing, NODE_OPTIONS: "" };
  for (const args of [
    ["--create"],
    ["--promote", "curator@example.test"],
    ["--create", "--password", "must-not-print"],
  ]) {
    const result = spawnSync(process.execPath, ["scripts/admin-init.mjs", ...args], {
      env,
      input: "synthetic-secret-123\n",
      encoding: "utf8",
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.ok(!`${result.stdout}${result.stderr}`.includes("must-not-print"));
    assert.equal(existsSync(missing), false);
  }
  const help = spawnSync("npm", ["run", "admin:init", "--", "--help"], { env, encoding: "utf8" });
  assert.ifError(help.error);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--promote/);
  assert.equal(existsSync(missing), false);
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(pkg.scripts["admin:init"], "node scripts/admin-init.mjs");
});

test("real CLI hidden prompts create an administrator without echoing either password", () => {
  const file = fixture();
  const secret = "pty-hidden-password-932";
  const [result] = pty([
    { database: file, args: ["--create"], steps: createSteps("pty@example.test", secret) },
  ]);
  assert.equal(result.code, 0, result.output);
  assert.equal(result.terminal_restored, true);
  assert.ok(!result.output.includes(secret));
  assert.ok(!result.output.includes("pty-hidden"));
  const db = new SQLite(file);
  const user = db.prepare("SELECT * FROM users WHERE email=?").get("pty@example.test");
  assert.ok(verifyPassword(secret, user.passwordHash));
  assert.equal(user.role, "administrator");
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM audit_log").all()).includes(secret));
  db.close();
});

test("real CLI mismatch and Ctrl+C restore terminal and do not create an administrator", () => {
  for (const cancel of [false, true]) {
    const file = fixture();
    const steps = createSteps("cancel@example.test");
    steps.at(-1).answer = cancel ? "\u0003" : "different-password\r";
    const [result] = pty([{ database: file, args: ["--create"], steps }]);
    assert.equal(result.code, 1, result.output);
    assert.equal(result.terminal_restored, true);
    assert.ok(!result.output.includes("synthetic-secret-123"));
    assert.ok(!result.output.includes("different-password"));
    const db = new SQLite(file);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM users WHERE role='administrator'").get().n,
      0,
    );
    assert.equal(db.prepare("SELECT count(*) AS n FROM audit_log").get().n, 0);
    db.close();
  }
});

test("real CLI promotes only after explicit confirmation; existing admin refuses without prompting", () => {
  const file = fixture();
  const [result] = pty([
    {
      database: file,
      args: ["--promote", "curator@example.test"],
      steps: [{ prompt: "Type YES: ", answer: "YES\r" }],
    },
  ]);
  assert.equal(result.code, 0, result.output);
  assert.equal(result.terminal_restored, true);
  const [blocked] = pty([{ database: file, args: ["--create"], steps: [] }]);
  assert.equal(blocked.code, 1);
  assert.match(blocked.output, /already exists/);
  assert.ok(!blocked.output.includes("Password: "));
});

test("two independent CLI create processes commit exactly one administrator and audit event", () => {
  const file = fixture();
  const results = pty(
    ["one", "two"].map((label) => ({
      database: file,
      args: ["--create"],
      steps: createSteps(`${label}@example.test`, "race-hidden-password", true),
    })),
  );
  assert.deepEqual(results.map((r) => r.code).sort(), [0, 1]);
  for (const result of results) {
    assert.equal(result.terminal_restored, true);
    assert.ok(!result.output.includes("race-hidden-password"));
  }
  const db = new SQLite(file);
  assert.equal(db.prepare("SELECT count(*) AS n FROM users WHERE role='administrator'").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM audit_log").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM users").get().n, 4);
  assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
  assert.deepEqual(db.pragma("foreign_key_check"), []);
  db.close();
});

test("concurrent promotion/create and promotion/promotion share the same bootstrap lock", () => {
  for (const bothPromote of [false, true]) {
    const file = fixture();
    const promotePlan = {
      database: file,
      args: ["--promote", "curator@example.test"],
      steps: [{ prompt: "Type YES: ", answer: "YES\r", barrier: true }],
    };
    const other = bothPromote
      ? {
          database: file,
          args: ["--promote", "senior_curator@example.test"],
          steps: [{ prompt: "Type YES: ", answer: "YES\r", barrier: true }],
        }
      : {
          database: file,
          args: ["--create"],
          steps: createSteps("mixed@example.test", "mixed-hidden-password", true),
        };
    const results = pty([promotePlan, other]);
    assert.deepEqual(results.map((r) => r.code).sort(), [0, 1]);
    for (const result of results) assert.equal(result.terminal_restored, true);
    const db = new SQLite(file);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM users WHERE role='administrator'").get().n,
      1,
    );
    assert.equal(db.prepare("SELECT count(*) AS n FROM audit_log").get().n, 1);
    assert.equal(db.prepare("SELECT count(*) AS n FROM sessions").get().n, 3);
    db.close();
  }
});

test("CLI default interactive promotion can be cancelled without writes", () => {
  const file = fixture();
  const db = new SQLite(file);
  const before = snapshot(db);
  const [result] = pty([
    {
      database: file,
      args: [],
      steps: [
        { prompt: "Mode (promote/create): ", answer: "promote\r" },
        { prompt: "Email: ", answer: "curator@example.test\r" },
        { prompt: "Type YES: ", answer: "NO\r" },
      ],
    },
  ]);
  assert.equal(result.code, 1);
  assert.equal(result.terminal_restored, true);
  assert.deepEqual(snapshot(db), before);
  db.close();
});

test("CLI masks unexpected driver errors and rolls back audit failure", () => {
  const file = fixture();
  const db = new SQLite(file);
  const before = snapshot(db);
  db.exec(
    "CREATE TRIGGER fail_cli_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'private-audit-error-marker'); END;",
  );
  const [result] = pty([
    { database: file, args: ["--create"], steps: createSteps("audit-failure@example.test") },
  ]);
  assert.equal(result.code, 1);
  assert.equal(result.terminal_restored, true);
  assert.ok(!result.output.includes("private-audit-error-marker"));
  assert.ok(!result.output.includes("synthetic-secret-123"));
  assert.deepEqual(snapshot(db), before);
  db.close();
});

test("overlength hidden input is rejected rather than silently truncated", () => {
  const file = fixture();
  const steps = createSteps("too-long@example.test", "a".repeat(1025)).slice(0, 3);
  const [result] = pty([{ database: file, args: ["--create"], steps }]);
  assert.equal(result.code, 1);
  assert.equal(result.terminal_restored, true);
  assert.match(result.output, /exceeds 1024/);
  assert.ok(!result.output.includes("a".repeat(20)));
  const db = new SQLite(file);
  assert.equal(db.prepare("SELECT count(*) AS n FROM users WHERE role='administrator'").get().n, 0);
  db.close();
});

test("bootstrap has no public endpoint and registration still cannot grant administrator", async () => {
  const file = fixture();
  process.env.MUSEUM_DB_FILE = file;
  process.env.MUSEUM_APP_ORIGIN = "http://localhost";
  process.env.MUSEUM_DATA_FILE = join(scratch, "absent.json");
  process.env.MUSEUM_UPLOAD_DIR = join(scratch, "uploads");
  const { handleApi } = await import("../src/lib/api.server.ts");
  for (const path of ["/admin/init", "/auth/admin/init", "/admin-init", "/admin/users"]) {
    const response = await handleApi(
      new Request(`http://localhost/api${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost" },
        body: JSON.stringify({ ...create(), role: "administrator" }),
      }),
    );
    assert.equal(response.status, path.startsWith("/admin/") ? 401 : 404);
  }
  const response = await handleApi(
    new Request("http://localhost/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({ ...create("api@example.test"), role: "administrator" }),
    }),
  );
  assert.equal(response.status, 201);
  assert.equal((await response.json()).user.role, "registered_user");
  const db = new SQLite(file);
  assert.equal(db.prepare("SELECT count(*) AS n FROM users WHERE role='administrator'").get().n, 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM audit_log").get().n, 0);
  db.close();
});
