import { createToken, hashPassword, hashToken, readDatabase, saveDatabase, verifyPassword } from "./database.server";

const COOKIE = "museum_session";
const collections = ["artworks", "artists", "exhibitions"] as const;
type Collection = (typeof collections)[number];

const json = (body: unknown, status = 200, headers?: HeadersInit) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });

function cookieValue(request: Request): string | undefined {
  return request.headers.get("cookie")?.split(";").map((value) => value.trim()).find((value) => value.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
}

async function currentUser(request: Request) {
  const token = cookieValue(request);
  if (!token) return null;
  const database = await readDatabase();
  const now = Date.now();
  const session = database.sessions.find((item) => item.tokenHash === hashToken(token) && Date.parse(item.expiresAt) > now);
  if (!session) return null;
  const user = database.users.find((item) => item.id === session.userId);
  return user ? { id: user.id, name: user.name, email: user.email, role: user.role } : null;
}

async function body(request: Request): Promise<Record<string, unknown>> {
  try { return await request.json() as Record<string, unknown>; }
  catch { throw new Error("Invalid JSON body"); }
}

function sessionCookie(token: string, maxAge = 60 * 60 * 24 * 7) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
}

export async function handleApi(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) return new Response(null, { status: 404 });

  if (url.pathname === "/api/auth/register" && request.method === "POST") {
    const data = await body(request);
    const name = String(data.name ?? "").trim();
    const email = String(data.email ?? "").trim().toLowerCase();
    const password = String(data.password ?? "");
    if (name.length < 2 || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8)
      return json({ error: "Enter a name, a valid email and a password of at least 8 characters." }, 400);
    const database = await readDatabase();
    if (database.users.some((user) => user.email === email)) return json({ error: "An account with this email already exists." }, 409);
    const role = database.users.length === 0 ? "senior_curator" as const : "curator" as const;
    const user = { id: crypto.randomUUID(), name, email, passwordHash: hashPassword(password), role, createdAt: new Date().toISOString() };
    const token = createToken();
    database.users.push(user);
    database.sessions.push({ tokenHash: hashToken(token), userId: user.id, expiresAt: new Date(Date.now() + 604800000).toISOString() });
    await saveDatabase(database);
    return json({ user: { id: user.id, name, email, role } }, 201, { "set-cookie": sessionCookie(token) });
  }

  if (url.pathname === "/api/auth/login" && request.method === "POST") {
    const data = await body(request);
    const email = String(data.email ?? "").trim().toLowerCase();
    const database = await readDatabase();
    const user = database.users.find((item) => item.email === email);
    if (!user || !verifyPassword(String(data.password ?? ""), user.passwordHash)) return json({ error: "Incorrect email or password." }, 401);
    const token = createToken();
    database.sessions = database.sessions.filter((item) => Date.parse(item.expiresAt) > Date.now());
    database.sessions.push({ tokenHash: hashToken(token), userId: user.id, expiresAt: new Date(Date.now() + 604800000).toISOString() });
    await saveDatabase(database);
    return json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } }, 200, { "set-cookie": sessionCookie(token) });
  }

  if (url.pathname === "/api/auth/logout" && request.method === "POST") {
    const token = cookieValue(request);
    if (token) { const database = await readDatabase(); database.sessions = database.sessions.filter((item) => item.tokenHash !== hashToken(token)); await saveDatabase(database); }
    return json({ ok: true }, 200, { "set-cookie": sessionCookie("", 0) });
  }

  if (url.pathname === "/api/auth/me" && request.method === "GET") {
    const user = await currentUser(request);
    return user ? json({ user }) : json({ error: "Authentication required." }, 401);
  }

  const user = await currentUser(request);
  if (!user) return json({ error: "Authentication required." }, 401);
  const match = url.pathname.match(/^\/api\/(artworks|artists|exhibitions)(?:\/([^/]+))?$/);
  if (!match) return json({ error: "Not found." }, 404);
  const collection = match[1] as Collection;
  const id = match[2] ? decodeURIComponent(match[2]) : undefined;
  const database = await readDatabase();

  if (request.method === "GET" && !id) return json(database[collection]);
  if (request.method === "POST" && !id) {
    const item = await body(request); item.id = crypto.randomUUID(); database[collection].push(item); await saveDatabase(database); return json(item, 201);
  }
  const index = database[collection].findIndex((item) => item.id === id);
  if (index < 0) return json({ error: "Item not found." }, 404);
  if (request.method === "PUT" && id) {
    const item = { ...await body(request), id }; database[collection][index] = item; await saveDatabase(database); return json(item);
  }
  if (request.method === "DELETE" && id) {
    if (user.role !== "senior_curator") return json({ error: "Only a senior curator can delete catalogue items." }, 403);
    database[collection].splice(index, 1); await saveDatabase(database); return json({ ok: true });
  }
  return json({ error: "Method not allowed." }, 405);
}
