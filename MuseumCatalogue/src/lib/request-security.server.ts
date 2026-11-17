import { getServerConfig } from "./config.server";
export class RequestError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export function requireSameOrigin(request: Request) {
  const { appOrigin, nodeEnv } = getServerConfig();
  if (!appOrigin && nodeEnv === "production")
    throw new RequestError(503, "MUSEUM_APP_ORIGIN is required for changes in production.");
  let origin: string;
  try {
    const value = new URL(appOrigin ?? request.url);
    if (
      !["http:", "https:"].includes(value.protocol) ||
      value.username ||
      value.password ||
      (appOrigin && (value.pathname !== "/" || value.search || value.hash))
    )
      throw new Error();
    origin = value.origin;
  } catch {
    throw new RequestError(503, "Invalid application origin configuration.");
  }
  const site = request.headers.get("sec-fetch-site");
  if (request.headers.get("origin") !== origin || (site && !["same-origin", "none"].includes(site)))
    throw new RequestError(403, "Request origin could not be verified.");
}
export async function limitedBytes(request: Request, maximum: number) {
  const declared = request.headers.get("content-length");
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > maximum))
    throw new RequestError(413, "Request is too large.");
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maximum) {
        await reader.cancel();
        throw new RequestError(413, "Request is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}
export async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  )
    throw new RequestError(415, "JSON content type is required.");
  const bytes = await limitedBytes(request, 256 * 1024);
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new RequestError(400, "Invalid JSON body.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new RequestError(400, "A JSON object is required.");
  return value as Record<string, unknown>;
}
