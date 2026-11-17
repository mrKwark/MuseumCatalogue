import { resolve } from "node:path";
import { emitKeypressEvents } from "node:readline";
import { FirstAdministrator, AdministratorInitError } from "../src/lib/admin-init.server.mjs";

const usage = `Initialize the first Museum Catalogue administrator (existing schema v2 only).
Usage:
  npm run admin:init
  npm run admin:init -- --create
  npm run admin:init -- --promote user@example.com

Requires an interactive terminal. Passwords are accepted only via hidden prompts.
Database: MUSEUM_DB_FILE, or data/museum.db, relative to the working directory.
The local .env is loaded without overriding exported environment variables.
No public API, force/reset mode, password arguments or password environment variables.
`;

// Raw terminal input disables echo before printing the password prompt. No
// readline history, shell command, log or masking buffer receives the password.
function prompt(label, hidden = false) {
  return new Promise((resolvePrompt, reject) => {
    const input = process.stdin;
    const output = process.stdout;
    const wasRaw = Boolean(input.isRaw);
    let value = "";
    let tooLong = false;
    const cleanup = () => {
      input.removeListener("keypress", onKey);
      input.removeListener("end", onEnd);
      input.removeListener("error", onError);
      process.removeListener("SIGTERM", onEnd);
      input.setRawMode(wasRaw);
      input.pause();
      output.write("\n");
    };
    const onEnd = () => {
      cleanup();
      value = "";
      reject(new AdministratorInitError("Initialization cancelled."));
    };
    const onError = () => {
      cleanup();
      value = "";
      reject(new AdministratorInitError("Terminal input failed."));
    };
    const onKey = (text, key = {}) => {
      if (key.ctrl && ["c", "d"].includes(key.name)) return onEnd();
      if (key.name === "return" || key.name === "enter") {
        cleanup();
        if (tooLong)
          reject(
            new AdministratorInitError("Input exceeds 1024 characters. Initialization cancelled."),
          );
        else resolvePrompt(value);
        value = "";
        return;
      }
      if (key.name === "backspace") {
        if (value.length) {
          value = Array.from(value).slice(0, -1).join("");
          if (!hidden) output.write("\b \b");
        }
        return;
      }
      if (!text || key.ctrl || key.meta || /[\u0000-\u001f\u007f]/.test(text)) return;
      // Bound terminal buffers before validation; passwords must never be echoed.
      if (value.length + text.length > 1024) {
        tooLong = true;
        return;
      }
      value += text;
      if (!hidden) output.write(text);
    };
    emitKeypressEvents(input);
    input.setRawMode(true);
    input.on("keypress", onKey);
    input.once("end", onEnd);
    input.once("error", onError);
    process.once("SIGTERM", onEnd);
    output.write(label);
    input.resume();
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
    process.stdout.write(usage);
    return;
  }
  let mode;
  let email;
  if (args.length === 1 && args[0] === "--create") mode = "create";
  else if (args.length === 2 && args[0] === "--promote" && !args[1].startsWith("--")) {
    mode = "promote";
    email = args[1];
  } else if (args.length)
    throw new AdministratorInitError(
      "Unsupported arguments. Use --help. Never pass passwords as arguments.",
    );
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw new AdministratorInitError(
      "An interactive terminal is required; redirected input is not accepted.",
    );
  try {
    process.loadEnvFile?.();
  } catch (error) {
    if (error.code !== "ENOENT") throw new AdministratorInitError("Could not load .env.");
  }
  const databaseFile = resolve(process.env.MUSEUM_DB_FILE ?? "data/museum.db");
  process.stdout.write(`Database: ${databaseFile}\n`);
  const service = new FirstAdministrator(databaseFile);
  let password;
  let passwordConfirmation;
  try {
    service.assertAvailable();
    mode ??= (await prompt("Mode (promote/create): ")).trim().toLowerCase();
    if (!["promote", "create"].includes(mode))
      throw new AdministratorInitError("Choose promote or create.");
    let name;
    if (mode === "create") name = await prompt("Name: ");
    email ??= await prompt("Email: ");
    if (mode === "create") {
      password = await prompt("Password: ", true);
      passwordConfirmation = await prompt("Confirm password: ", true);
    } else {
      if ((await prompt(`Promote ${email} to Administrator? Type YES: `)) !== "YES")
        throw new AdministratorInitError("Initialization cancelled.");
    }
    service.initialize({ mode, name, email, password, passwordConfirmation });
    process.stdout.write("First administrator initialized.\n");
  } finally {
    password = undefined;
    passwordConfirmation = undefined;
    service.close();
  }
}
main().catch((error) => {
  // Driver errors may contain SQL or values. Only our controlled errors are shown.
  process.stderr.write(
    `${error instanceof AdministratorInitError ? error.message : "Administrator initialization failed. Check the database path, permissions and schema; no credentials are printed."}\n`,
  );
  process.exitCode = 1;
});
