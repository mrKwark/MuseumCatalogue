import SQLite from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { hashPassword } from "./password.server.mjs";

export class AdministratorInitError extends Error {}

function normalizeEmail(value) {
  if (typeof value !== "string") throw new AdministratorInitError("Email must be a string.");
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new AdministratorInitError("Enter a valid email of up to 254 characters.");
  return email;
}

// Deliberately not imported by the API. Requires filesystem access to an existing
// v2 database. No schema creation, migration, session creation or reset option.
export class FirstAdministrator {
  #db;
  constructor(databaseFile) {
    this.#db = new SQLite(databaseFile, { fileMustExist: true });
    try {
      this.#db.pragma("foreign_keys = ON");
      this.#db.pragma("busy_timeout = 5000");
      if (this.#db.pragma("user_version", { simple: true }) !== 2)
        throw new AdministratorInitError(
          "An existing schema v2 database is required. No migration was performed.",
        );
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  assertAvailable() {
    if (this.#db.prepare("SELECT 1 FROM users WHERE role = 'administrator' LIMIT 1").get())
      throw new AdministratorInitError(
        "An administrator already exists. Initialization is disabled.",
      );
  }

  initialize(input) {
    return this.#db
      .transaction(() => {
        // The write lock covers both the check and the user/audit writes. A second
        // CLI process must wait and then observe the committed administrator.
        this.assertAvailable();
        if (!input || !["promote", "create"].includes(input.mode))
          throw new AdministratorInitError("Choose promote or create.");
        const email = normalizeEmail(input.email);
        const existing = this.#db
          .prepare("SELECT id, role FROM users WHERE email = ? COLLATE NOCASE")
          .get(email);
        let id;
        let previousRole = null;
        const now = new Date().toISOString();
        if (input.mode === "promote") {
          if (!existing)
            throw new AdministratorInitError("User not found. No account was changed.");
          id = existing.id;
          previousRole = existing.role;
          this.#db.prepare("UPDATE users SET role = 'administrator' WHERE id = ?").run(id);
        } else {
          if (existing)
            throw new AdministratorInitError(
              "An account with this email already exists. Use promote instead.",
            );
          if (
            typeof input.name !== "string" ||
            input.name.trim().length < 2 ||
            input.name.trim().length > 200
          )
            throw new AdministratorInitError("Enter a name of 2–200 characters.");
          if (
            typeof input.password !== "string" ||
            input.password.length < 8 ||
            input.password.length > 1024
          )
            throw new AdministratorInitError("Enter a password of 8–1024 characters.");
          if (input.password !== input.passwordConfirmation)
            throw new AdministratorInitError("Passwords do not match.");
          id = randomUUID();
          this.#db
            .prepare(
              `INSERT INTO users
          (id, name, email, passwordHash, role, createdAt, position, extraJson)
          VALUES (?, ?, ?, ?, 'administrator', ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM users), '{}')`,
            )
            .run(id, input.name.trim(), email, hashPassword(input.password), now);
        }
        const details = { source: "cli", mode: input.mode, previousRole };
        this.#db
          .prepare(
            `INSERT INTO audit_log
        (id, actorUserId, targetUserId, action, detailsJson, createdAt)
        VALUES (?, NULL, ?, ?, ?, ?)`,
          )
          .run(
            randomUUID(),
            id,
            `administrator.bootstrap.${input.mode === "promote" ? "promoted" : "created"}`,
            JSON.stringify(details),
            now,
          );
        return { id, mode: input.mode };
      })
      .immediate();
  }

  close() {
    this.#db.close();
  }
}
