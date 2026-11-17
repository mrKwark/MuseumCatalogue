import { Artwork } from "../models/Artwork";
import { Artist } from "../models/Artist";
import { Exhibition } from "../models/Exhibition";
import { Museum } from "../models/Museum";
import { Event } from "../models/Event";
import type { Photo } from "../models/Photo";
import type { BaseMuseumItem } from "../models/BaseMuseumItem";

type CollectionName = "museums" | "artworks" | "artists" | "exhibitions" | "events";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const headers =
    options?.body instanceof FormData
      ? options?.headers
      : { "content-type": "application/json", ...options?.headers };
  const response = await fetch(`/api${path}`, {
    ...options,
    headers,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (
      path !== "/auth/me" &&
      (response.status === 401 || response.status === 403) &&
      typeof window !== "undefined"
    )
      window.dispatchEvent(new window.Event("museum-auth-refresh"));
    throw new ApiError(response.status, data.error ?? "The server could not complete the request.");
  }
  return data as T;
}

const plainArtwork = (a: Artwork) => ({
  title: a.title,
  artistId: a.artistId,
  category: a.category,
  yearCreated: a.yearCreated,
  estimatedValue: a.estimatedValue,
  condition: a.condition,
  location: a.location,
  exhibitionId: a.exhibitionId,
  museumId: a.museumId,
  description: a.description,
  photos: a.photos,
});
const plainArtist = (a: Artist) => ({
  fullName: a.fullName,
  country: a.country,
  birthYear: a.birthYear,
  artStyle: a.artStyle,
  biography: a.biography,
  photos: a.photos,
});
const plainExhibition = (e: Exhibition) => ({
  name: e.name,
  startDate: e.startDate,
  endDate: e.endDate,
  hall: e.hall,
  curator: e.curator,
  museumId: e.museumId,
  description: e.description,
  photos: e.photos,
});
const plainMuseum = (m: Museum) => ({
  name: m.name,
  location: m.location,
  description: m.description,
  country: m.country,
  city: m.city,
  address: m.address,
  latitude: m.latitude,
  longitude: m.longitude,
  website: m.website,
  image: m.image,
  createdAt: m.createdAt,
  updatedAt: m.updatedAt,
  photos: m.photos,
});
const plainEvent = (event: Event) => ({
  title: event.title,
  description: event.description,
  startDateTime: event.startDateTime,
  endDateTime: event.endDateTime,
  locationType: event.locationType,
  museumId: event.museumId,
  venueName: event.venueName,
  address: event.address,
  city: event.city,
  country: event.country,
  latitude: event.latitude,
  longitude: event.longitude,
  postEventDescription: event.postEventDescription,
  ageRestriction: event.ageRestriction,
  photos: event.photos,
  createdAt: event.createdAt,
  updatedAt: event.updatedAt,
});

export class MuseumStorageService {
  private static async list<T>(
    collection: CollectionName,
    fromJSON: (value: unknown) => T,
  ): Promise<T[]> {
    return (await api<unknown[]>(`/${collection}`)).map(fromJSON);
  }
  static getMuseums(): Promise<Museum[]> {
    return this.list<Museum>("museums", Museum.fromJSON);
  }
  static getArtworks(): Promise<Artwork[]> {
    return this.list<Artwork>("artworks", Artwork.fromJSON);
  }
  static getArtists(): Promise<Artist[]> {
    return this.list<Artist>("artists", Artist.fromJSON);
  }
  static getExhibitions(): Promise<Exhibition[]> {
    return this.list<Exhibition>("exhibitions", Exhibition.fromJSON);
  }
  static getEvents(): Promise<Event[]> {
    return this.list<Event>("events", Event.fromJSON);
  }
  static async geocodeAddress(address: string) {
    const query = new URLSearchParams({ address });
    return api<{ latitude: number; longitude: number; formattedAddress: string }>(
      `/geocode?${query.toString()}`,
    );
  }
  static async addMuseum(item: Museum) {
    return Museum.fromJSON(
      await api("/museums", { method: "POST", body: JSON.stringify(plainMuseum(item)) }),
    );
  }
  static async updateMuseum(item: Museum) {
    return Museum.fromJSON(
      await api(`/museums/${encodeURIComponent(item.id)}`, {
        method: "PUT",
        body: JSON.stringify(plainMuseum(item)),
      }),
    );
  }
  static async deleteMuseum(id: string) {
    await api(`/museums/${encodeURIComponent(id)}`, { method: "DELETE" });
  }
  static async addArtwork(item: Artwork) {
    return Artwork.fromJSON(
      await api("/artworks", { method: "POST", body: JSON.stringify(plainArtwork(item)) }),
    );
  }
  static async updateArtwork(item: Artwork) {
    return Artwork.fromJSON(
      await api(`/artworks/${encodeURIComponent(item.id)}`, {
        method: "PUT",
        body: JSON.stringify(plainArtwork(item)),
      }),
    );
  }
  static async deleteArtwork(id: string) {
    await api(`/artworks/${encodeURIComponent(id)}`, { method: "DELETE" });
  }
  static async addArtist(item: Artist) {
    return Artist.fromJSON(
      await api("/artists", { method: "POST", body: JSON.stringify(plainArtist(item)) }),
    );
  }
  static async updateArtist(item: Artist) {
    return Artist.fromJSON(
      await api(`/artists/${encodeURIComponent(item.id)}`, {
        method: "PUT",
        body: JSON.stringify(plainArtist(item)),
      }),
    );
  }
  static async deleteArtist(id: string) {
    await api(`/artists/${encodeURIComponent(id)}`, { method: "DELETE" });
  }
  static async addExhibition(item: Exhibition) {
    return Exhibition.fromJSON(
      await api("/exhibitions", { method: "POST", body: JSON.stringify(plainExhibition(item)) }),
    );
  }
  static async updateExhibition(item: Exhibition) {
    return Exhibition.fromJSON(
      await api(`/exhibitions/${encodeURIComponent(item.id)}`, {
        method: "PUT",
        body: JSON.stringify(plainExhibition(item)),
      }),
    );
  }
  static async deleteExhibition(id: string) {
    await api(`/exhibitions/${encodeURIComponent(id)}`, { method: "DELETE" });
  }
  static async addEvent(item: Event) {
    return Event.fromJSON(
      await api("/events", { method: "POST", body: JSON.stringify(plainEvent(item)) }),
    );
  }
  static async updateEvent(item: Event) {
    return Event.fromJSON(
      await api(`/events/${encodeURIComponent(item.id)}`, {
        method: "PUT",
        body: JSON.stringify(plainEvent(item)),
      }),
    );
  }
  static async deleteEvent(id: string) {
    await api(`/events/${encodeURIComponent(id)}`, { method: "DELETE" });
  }
  static async uploadPhoto(entityType: CollectionName, entityId: string, file: File, alt = "") {
    const form = new FormData();
    form.set("entityType", entityType);
    form.set("entityId", entityId);
    form.set("alt", alt);
    form.set("file", file);
    return api<Photo>("/photos", { method: "POST", body: form });
  }
  static async deletePhoto(photoId: string) {
    await api(`/photos/${encodeURIComponent(photoId)}`, { method: "DELETE" });
  }
  static searchArtworks(items: Artwork[], title?: string, category?: string): Artwork[] {
    return items.filter(
      (item) =>
        (!title || item.title.toLowerCase().includes(title.toLowerCase())) &&
        (!category || item.category === category),
    );
  }
  static describeAll(items: BaseMuseumItem[]): string[] {
    return items.map((item) => item.getDisplayInfo());
  }
  static generateId(prefix: string): string {
    return `${prefix}-${Date.now()}`;
  }
}

export type AuthRole = import("../lib/permissions").AuthRole;
export type AuthUser = { id: string | null; name: string; email: string; role: AuthRole };
export const AuthService = {
  async me() {
    return (await api<{ user: AuthUser }>("/auth/me", { cache: "no-store" })).user;
  },
  async register(name: string, email: string, password: string) {
    return (
      await api<{ user: AuthUser }>("/auth/register", {
        method: "POST",
        body: JSON.stringify({ name, email, password }),
      })
    ).user;
  },
  async login(email: string, password: string) {
    return (
      await api<{ user: AuthUser }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      })
    ).user;
  },
  async logout() {
    await api("/auth/logout", { method: "POST" });
  },
};
