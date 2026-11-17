import { RequestError, jsonBody, limitedBytes, requireSameOrigin } from "./request-security.server";
import { validateCatalogue } from "./catalogue-validation.server";
import { handleGoogle, GoogleAuthError } from "./google-auth.server";
import { enforceAuthLimit, AuthRateLimitError } from "./auth-rate-limit.server";
import { getServerConfig } from "./config.server";
import { authEvents } from "./auth-events.server";
import { handleAdmin, AdminError } from "./admin.server";
import {
  createToken,
  hashPassword,
  hashToken,
  readDatabase,
  saveDatabase,
  verifyPassword,
} from "./database.server";
import { mkdir, readFile as readUpload, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { StorageConflictError } from "./sqlite-storage.server";
import { MAX_PHOTOS } from "../models/Photo";
import { normalizeAgeRestriction } from "../models/Event";

import {
  SESSION_COOKIE as COOKIE,
  sessionToken as cookieValue,
  currentUser,
  requirePermission,
  saveAuthorizedDatabase,
  AccessError,
} from "./auth.server";
const collections = ["museums", "artworks", "artists", "exhibitions", "events"] as const;
type Collection = (typeof collections)[number];

const json = (body: unknown, status = 200, headers?: HeadersInit) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });

const body = jsonBody;

function sessionCookie(token: string, maxAge = 60 * 60 * 24 * 7) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
}

type GeocodeApiResponse = {
  status?: string;
  results?: Array<{
    formatted_address?: string;
    geometry?: {
      location?: {
        lat?: number;
        lng?: number;
      };
    };
  }>;
};

function getGoogleMapsApiKey() {
  if (typeof process !== "undefined" && typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile();
    } catch {
      // Ignore missing .env files.
    }
  }

  return String(process.env.GOOGLE_MAPS_API_KEY ?? "").trim();
}

function getMuseumAddressValue(item: Record<string, unknown>): string {
  const parts = [
    String(item.address ?? ""),
    String(item.city ?? ""),
    String(item.country ?? ""),
    String(item.location ?? ""),
  ].filter((part) => part.trim().length > 0);

  return parts.join(", ");
}

function getEventAddressValue(item: Record<string, unknown>): string {
  return [item.venueName, item.address, item.city, item.country]
    .map((part) => String(part ?? "").trim())
    .filter(Boolean)
    .join(", ");
}

async function geocodeAddress(rawAddress: string): Promise<{
  latitude: number;
  longitude: number;
  formattedAddress: string;
} | null> {
  const address = rawAddress.trim();
  if (!address) return null;

  if (address.length > 500) throw new RequestError(400, "Address is too long.");
  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) return null;
  enforceAuthLimit("service:geocode", 60);

  try {
    const requestUrl = `https://maps.googleapis.com/maps/api/geocode/json?${new URLSearchParams({
      address,
      key: apiKey,
    }).toString()}`;

    const response = await fetch(requestUrl, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5000),
      redirect: "error",
    });

    if (!response.ok) return null;

    const payload = (await response.json()) as GeocodeApiResponse;
    const result = payload.results?.[0];
    const location = result?.geometry?.location;

    if (
      payload.status !== "OK" ||
      !result ||
      !location ||
      typeof location.lat !== "number" ||
      typeof location.lng !== "number"
    ) {
      return null;
    }

    return {
      latitude: location.lat,
      longitude: location.lng,
      formattedAddress: result.formatted_address ?? address,
    };
  } catch {
    return null;
  }
}

async function applyMuseumCoordinates(item: Record<string, unknown>): Promise<void> {
  const address = getMuseumAddressValue(item);
  if (!address) return;

  const geocode = await geocodeAddress(address);
  if (!geocode) return;

  item.latitude = geocode.latitude;
  item.longitude = geocode.longitude;
  if (!String(item.location ?? "").trim()) {
    item.location = geocode.formattedAddress;
  }
}

async function applyEventCoordinates(
  item: Record<string, unknown>,
  database: Awaited<ReturnType<typeof readDatabase>>,
): Promise<void> {
  if (item.locationType === "MUSEUM") {
    const museum = database.museums.find((candidate) => candidate.id === item.museumId);
    if (!museum) throw new Error("A valid museum is required for a museum event.");
    item.latitude = museum.latitude ?? null;
    item.longitude = museum.longitude ?? null;
    return;
  }
  if (item.locationType !== "CUSTOM") throw new Error("Event location type is invalid.");
  const address = getEventAddressValue(item);
  if (!address) throw new Error("Custom events require a venue or address.");
  const geocode = await geocodeAddress(address);
  if (geocode) {
    item.latitude = geocode.latitude;
    item.longitude = geocode.longitude;
  }
}

function validateEvent(item: Record<string, unknown>): string | null {
  const start = Date.parse(String(item.startDateTime ?? ""));
  const end = Date.parse(String(item.endDateTime ?? ""));
  if (!String(item.title ?? "").trim()) return "Event title is required.";
  if (!Number.isFinite(start) || !Number.isFinite(end))
    return "Event dates must be valid date-times.";
  if (end < start) return "Event end date-time must be after the start date-time.";
  if (
    item.ageRestriction !== undefined &&
    item.ageRestriction !== null &&
    item.ageRestriction !== "" &&
    normalizeAgeRestriction(item.ageRestriction) !== item.ageRestriction
  ) {
    return "Event age restriction is invalid.";
  }
  return null;
}

const uploadDirectory = resolve(process.env.MUSEUM_UPLOAD_DIR ?? "data/uploads");
const photoMimeExtensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const maxUploadBytes = 5 * 1024 * 1024;

function photoCollection(value: string): Collection | null {
  return collections.includes(value as Collection) ? (value as Collection) : null;
}

function isValidImageBytes(mime: string, bytes: Uint8Array) {
  if (mime === "image/jpeg")
    return (
      bytes.length >= 20 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff &&
      bytes[bytes.length - 2] === 0xff &&
      bytes[bytes.length - 1] === 0xd9
    );
  if (mime === "image/png")
    return (
      bytes.length >= 45 &&
      [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value) &&
      new TextDecoder().decode(bytes.slice(12, 16)) === "IHDR" &&
      new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(16) > 0 &&
      new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(20) > 0 &&
      new TextDecoder().decode(bytes.slice(-8, -4)) === "IEND"
    );
  return (
    mime === "image/webp" &&
    bytes.length >= 20 &&
    new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" &&
    new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP" &&
    ["VP8 ", "VP8L", "VP8X"].includes(new TextDecoder().decode(bytes.slice(12, 16))) &&
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true) ===
      bytes.length - 8
  );
}
const safePhotoId = (id: unknown): id is string =>
  typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
async function removePhotoFiles(photos: unknown) {
  if (!Array.isArray(photos)) return;
  for (const photo of photos)
    if (photo && safePhotoId(photo.id)) {
      const extension = photoMimeExtensions[String(photo.mime)] ?? "jpg";
      await unlink(resolve(uploadDirectory, `${photo.id}.${extension}`)).catch(() => undefined);
    }
}

async function handlePhotoUpload(
  request: Request,
  database: Awaited<ReturnType<typeof readDatabase>>,
) {
  await requirePermission(request, "photos.upload");
  requireSameOrigin(request);
  let form: FormData;
  try {
    form = await new Response(await limitedBytes(request, 6 * 1024 * 1024), {
      headers: { "content-type": request.headers.get("content-type") ?? "" },
    }).formData();
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, "Invalid multipart upload.");
  }
  const collection = photoCollection(String(form.get("entityType") ?? ""));
  const entityId = String(form.get("entityId") ?? "");
  const file = form.get("file");
  if (!collection || !entityId || !(file instanceof File))
    return json({ error: "Entity and image file are required." }, 400);
  const entity = database[collection].find((item) => item.id === entityId);
  if (!entity) return json({ error: "Item not found." }, 404);
  const photos = Array.isArray(entity.photos) ? entity.photos : [];
  if (photos.length >= MAX_PHOTOS)
    return json({ error: `Each item can have at most ${MAX_PHOTOS} photos.` }, 409);
  const extension = photoMimeExtensions[file.type];
  if (!extension) return json({ error: "Only JPEG, PNG, and WebP images are supported." }, 415);
  if (file.size > maxUploadBytes) return json({ error: "Images must be 5 MB or smaller." }, 413);
  if (String(form.get("alt") ?? "").length > 2000)
    return json({ error: "Photo description is too long." }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isValidImageBytes(file.type, bytes))
    return json({ error: "The uploaded file is not a valid image." }, 415);
  const id = crypto.randomUUID();
  await mkdir(uploadDirectory, { recursive: true });
  await writeFile(resolve(uploadDirectory, `${id}.${extension}`), bytes);
  const photo = {
    id,
    url: `/api/photos/${id}`,
    alt:
      String(form.get("alt") ?? "").trim() ||
      `${String(entity.title ?? entity.name ?? entity.fullName ?? "Catalogue item")} photo`,
    createdAt: new Date().toISOString(),
    mime: file.type,
  };
  entity.photos = [...photos, photo];
  try {
    await saveAuthorizedDatabase(request, "photos.upload", database);
  } catch (error) {
    // A rejected SQLite transaction must not leave an unreferenced upload behind.
    await unlink(resolve(uploadDirectory, `${id}.${extension}`)).catch(() => undefined);
    throw error;
  }
  return json(photo, 201);
}

async function handlePhotoRequest(
  request: Request,
  photoId: string,
  database: Awaited<ReturnType<typeof readDatabase>>,
) {
  if (request.method !== "GET" && request.method !== "DELETE")
    return json({ error: "Method not allowed." }, 405);
  if (request.method === "DELETE") {
    await requirePermission(request, "photos.delete");
    requireSameOrigin(request);
  }
  if (!safePhotoId(photoId)) throw new RequestError(400, "Invalid photo ID.");
  for (const collection of collections) {
    const entity = database[collection].find(
      (item) => Array.isArray(item.photos) && item.photos.some((photo) => photo.id === photoId),
    );
    const photo =
      entity && (entity.photos as Record<string, unknown>[]).find((item) => item.id === photoId);
    if (!entity || !photo) continue;
    const extension =
      photo.mime === "image/png" ? "png" : photo.mime === "image/webp" ? "webp" : "jpg";
    const path = resolve(uploadDirectory, `${photoId}.${extension}`);
    if (request.method === "GET") {
      try {
        return new Response(await readUpload(path), {
          headers: {
            "content-type": String(photo.mime ?? "image/jpeg"),
            "cache-control": "public, max-age=31536000, immutable",
            "x-content-type-options": "nosniff",
          },
        });
      } catch {
        return json({ error: "Photo file not found." }, 404);
      }
    }
    if (request.method === "DELETE") {
      entity.photos = (entity.photos as Record<string, unknown>[]).filter(
        (item) => item.id !== photoId,
      );
      await saveAuthorizedDatabase(request, "photos.delete", database);
      await unlink(path).catch(() => undefined);
      return json({ ok: true });
    }
  }
  return json({ error: "Photo not found." }, 404);
}

export async function handleApi(request: Request): Promise<Response> {
  try {
    return await handleApiRequest(request);
  } catch (error) {
    if (error instanceof RequestError)
      return json({ error: error.message }, error.status, { "cache-control": "no-store" });
    if (error instanceof URIError) return json({ error: "Invalid URL encoding." }, 400);
    if (error instanceof AuthRateLimitError)
      return json({ error: error.message }, 429, {
        "retry-after": String(error.retryAfter),
        "cache-control": "no-store",
      });
    if (error instanceof GoogleAuthError)
      return json({ error: error.message, code: error.code }, error.status, {
        "cache-control": "no-store",
      });
    if (error instanceof AdminError)
      return json({ error: error.message }, error.status, { "cache-control": "no-store" });
    if (error instanceof AccessError)
      return json({ error: error.message }, error.status, { "cache-control": "no-store" });
    if (error instanceof StorageConflictError) return json({ error: error.message }, 409);
    const code = (error as { code?: string })?.code;
    if (code?.startsWith("SQLITE_CONSTRAINT")) {
      return json({ error: "Invalid or conflicting record references or required fields." }, 400);
    }
    console.error("Museum API request failed", {
      type: error instanceof Error ? error.name : "Unknown",
    });
    return json({ error: "The server could not complete the request." }, 500, {
      "cache-control": "no-store",
    });
  }
}

async function handleApiRequest(request: Request): Promise<Response> {
  getServerConfig();
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) return new Response(null, { status: 404 });
  const fixedMethods: Record<string, string> = {
    "/api/auth/register": "POST",
    "/api/auth/login": "POST",
    "/api/auth/logout": "POST",
    "/api/auth/me": "GET",
    "/api/auth/changes": "GET",
    "/api/geocode": "GET",
    "/api/photos": "POST",
  };
  const allowed = fixedMethods[url.pathname];
  if (allowed && request.method !== allowed)
    return json({ error: "Method not allowed." }, 405, { allow: allowed });

  if (url.pathname === "/api/admin" || url.pathname.startsWith("/api/admin/"))
    return handleAdmin(request);

  if (url.pathname.startsWith("/api/auth/google/")) return handleGoogle(request);

  if (url.pathname === "/api/auth/changes" && request.method === "GET") return authEvents(request);

  if (url.pathname === "/api/auth/register" && request.method === "POST") {
    enforceAuthLimit("endpoint:register", 120);
    requireSameOrigin(request);
    const data = await body(request);
    if (
      typeof data.name !== "string" ||
      typeof data.email !== "string" ||
      typeof data.password !== "string"
    )
      return json({ error: "Name, email and password must be strings." }, 400);
    const name = data.name.trim();
    const email = data.email.trim().toLowerCase();
    const password = data.password;
    if (
      name.length < 2 ||
      name.length > 200 ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      password.length < 8 ||
      password.length > 1024
    )
      return json(
        {
          error:
            "Enter a name of 2–200 characters, a valid email of up to 254 characters and a password of 8–1024 characters.",
        },
        400,
      );
    enforceAuthLimit(`register-account:${hashToken(email)}`, 5);
    const database = await readDatabase();
    if (database.users.some((user) => user.email.toLowerCase() === email))
      return json({ error: "An account with this email already exists." }, 409);
    // The request can never grant roles, including on a fresh installation.
    const role = "registered_user" as const;
    const user = {
      id: crypto.randomUUID(),
      name,
      email,
      passwordHash: hashPassword(password),
      role,
      createdAt: new Date().toISOString(),
    };
    const token = createToken();
    database.users.push(user);
    const previousToken = cookieValue(request);
    if (previousToken)
      database.sessions = database.sessions.filter(
        (session) => session.tokenHash !== hashToken(previousToken),
      );
    database.sessions.push({
      tokenHash: hashToken(token),
      userId: user.id,
      expiresAt: new Date(Date.now() + 604800000).toISOString(),
    });
    await saveDatabase(database);
    return json({ user: { id: user.id, name, email, role } }, 201, {
      "set-cookie": sessionCookie(token),
    });
  }

  if (url.pathname === "/api/auth/login" && request.method === "POST") {
    enforceAuthLimit("endpoint:login", 120);
    requireSameOrigin(request);
    const data = await body(request);
    if (
      typeof data.email !== "string" ||
      typeof data.password !== "string" ||
      data.email.length > 254 ||
      data.password.length > 1024
    )
      return json({ error: "Enter a valid email and password." }, 400);
    const email = String(data.email ?? "")
      .trim()
      .toLowerCase();
    enforceAuthLimit(`login-account:${hashToken(email)}`, 10);
    const database = await readDatabase();
    const user = database.users.find((item) => item.email === email);
    if (!user || !verifyPassword(String(data.password ?? ""), user.passwordHash))
      return json({ error: "Incorrect email or password." }, 401);
    const token = createToken();
    const previousToken = cookieValue(request);
    database.sessions = database.sessions.filter(
      (item) =>
        Date.parse(item.expiresAt) > Date.now() &&
        (!previousToken || item.tokenHash !== hashToken(previousToken)),
    );
    database.sessions.push({
      tokenHash: hashToken(token),
      userId: user.id,
      expiresAt: new Date(Date.now() + 604800000).toISOString(),
    });
    await saveDatabase(database);
    return json(
      { user: { id: user.id, name: user.name, email: user.email, role: user.role } },
      200,
      { "set-cookie": sessionCookie(token) },
    );
  }

  if (url.pathname === "/api/auth/logout" && request.method === "POST") {
    requireSameOrigin(request);
    const token = cookieValue(request);
    if (token) {
      const database = await readDatabase();
      database.sessions = database.sessions.filter((item) => item.tokenHash !== hashToken(token));
      await saveDatabase(database);
    }
    return json({ ok: true }, 200, { "set-cookie": sessionCookie("", 0) });
  }

  if (url.pathname === "/api/auth/me" && request.method === "GET") {
    const user = await currentUser(request);
    return user
      ? json({ user }, 200, { "cache-control": "no-store" })
      : json({ error: "Authentication required." }, 401, { "cache-control": "no-store" });
  }

  if (url.pathname === "/api/geocode" && request.method === "GET") {
    const address = url.searchParams.get("address") ?? "";
    if (!address.trim()) return json({ error: "Address is required." }, 400);

    const geocode = await geocodeAddress(address);
    if (!geocode) return json({ error: "Location could not be determined." }, 404);

    return json(geocode);
  }

  const photoMatch = url.pathname.match(/^\/api\/photos\/([^/]+)$/);
  const database = await readDatabase();
  if (photoMatch) return handlePhotoRequest(request, decodeURIComponent(photoMatch[1]), database);
  if (url.pathname === "/api/photos" && request.method === "POST")
    return handlePhotoUpload(request, database);

  const match = url.pathname.match(
    /^\/api\/(museums|artworks|artists|exhibitions|events)(?:\/([^/]+))?$/,
  );
  if (!match) return json({ error: "Not found." }, 404);
  const collection = match[1] as Collection | "museums";
  const id = match[2] ? decodeURIComponent(match[2]) : undefined;
  if (request.method === "GET" && !id) return json(database[collection]);
  if (request.method === "GET" && id) {
    const index = database[collection].findIndex((item) => item.id === id);
    if (index < 0) return json({ error: "Item not found." }, 404);
    return json(database[collection][index]);
  }

  const permission =
    request.method === "POST" && !id
      ? "catalogue.create"
      : request.method === "PUT" && id
        ? "catalogue.update"
        : request.method === "DELETE" && id
          ? "catalogue.delete"
          : null;
  if (!permission) return json({ error: "Method not allowed." }, 405);
  await requirePermission(request, permission);
  requireSameOrigin(request);

  if (request.method === "POST" && !id) {
    const item = await body(request);
    validateCatalogue(collection, item);
    if (collection === "museums") {
      await applyMuseumCoordinates(item);
    }
    if (collection === "events") {
      const eventError = validateEvent(item);
      if (eventError) return json({ error: eventError }, 400);
      item.ageRestriction = normalizeAgeRestriction(item.ageRestriction);
      try {
        await applyEventCoordinates(item, database);
      } catch (error) {
        if (error instanceof AuthRateLimitError) throw error;
        return json({ error: (error as Error).message }, 400);
      }
    }
    item.photos = Array.isArray(item.photos) ? item.photos.slice(0, MAX_PHOTOS) : [];
    item.createdAt ??= new Date().toISOString();
    item.updatedAt ??= new Date().toISOString();
    item.id = crypto.randomUUID();
    database[collection].push(item);
    await saveAuthorizedDatabase(request, permission, database);
    return json(item, 201);
  }
  const index = database[collection].findIndex((item) => item.id === id);
  if (index < 0) return json({ error: "Item not found." }, 404);
  if (request.method === "PUT" && id) {
    const item: Record<string, unknown> = { ...(await body(request)), id };
    validateCatalogue(collection, item);
    if (collection === "museums") {
      await applyMuseumCoordinates(item);
    }
    if (collection === "events") {
      const eventError = validateEvent(item);
      if (eventError) return json({ error: eventError }, 400);
      item.ageRestriction = normalizeAgeRestriction(item.ageRestriction);
      try {
        await applyEventCoordinates(item, database);
      } catch (error) {
        if (error instanceof AuthRateLimitError) throw error;
        return json({ error: (error as Error).message }, 400);
      }
    }
    item.photos = Array.isArray(item.photos)
      ? item.photos.slice(0, MAX_PHOTOS)
      : (database[collection][index].photos ?? []);
    item.updatedAt = new Date().toISOString();
    database[collection][index] = item;
    await saveAuthorizedDatabase(request, permission, database);
    return json(item);
  }
  if (request.method === "DELETE" && id) {
    const deletedPhotos = database[collection][index].photos;
    database[collection].splice(index, 1);
    await saveAuthorizedDatabase(request, permission, database);
    await removePhotoFiles(deletedPhotos);
    return json({ ok: true });
  }
  return json({ error: "Method not allowed." }, 405);
}
