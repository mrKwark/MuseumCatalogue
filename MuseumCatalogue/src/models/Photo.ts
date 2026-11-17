import { safeImageUrl } from "../lib/safe-urls";
export type Photo = {
  id: string;
  url: string;
  alt: string;
  createdAt: string;
  mime?: string;
};

export const MAX_PHOTOS = 5;

export function photosFromJSON(value: unknown): Photo[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_PHOTOS).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const photo = item as Record<string, unknown>;
    const url = safeImageUrl(photo.url);
    if (!url) return [];
    return [
      {
        id: String(photo.id ?? crypto.randomUUID()),
        url,
        alt: String(photo.alt ?? "Catalogue photo"),
        createdAt: String(photo.createdAt ?? new Date().toISOString()),
        mime: typeof photo.mime === "string" ? photo.mime : undefined,
      },
    ];
  });
}
