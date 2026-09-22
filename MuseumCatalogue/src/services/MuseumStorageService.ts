import { Artwork } from "../models/Artwork";
import { Artist } from "../models/Artist";
import { Exhibition } from "../models/Exhibition";
import type { BaseMuseumItem } from "../models/BaseMuseumItem";

type CollectionName = "artworks" | "artists" | "exhibitions";

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, { ...options, headers: { "content-type": "application/json", ...options?.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? "The server could not complete the request.");
  return data as T;
}

const plainArtwork = (a: Artwork) => ({ title: a.title, artistId: a.artistId, category: a.category, yearCreated: a.yearCreated, estimatedValue: a.estimatedValue, condition: a.condition, location: a.location, exhibitionId: a.exhibitionId, description: a.description });
const plainArtist = (a: Artist) => ({ fullName: a.fullName, country: a.country, birthYear: a.birthYear, artStyle: a.artStyle, biography: a.biography });
const plainExhibition = (e: Exhibition) => ({ name: e.name, startDate: e.startDate, endDate: e.endDate, hall: e.hall, curator: e.curator, description: e.description });

export class MuseumStorageService {
  private static async list<T>(collection: CollectionName, fromJSON: (value: any) => T): Promise<T[]> {
    return (await api<unknown[]>(`/${collection}`)).map(fromJSON);
  }
  static getArtworks() { return this.list("artworks", Artwork.fromJSON); }
  static getArtists() { return this.list("artists", Artist.fromJSON); }
  static getExhibitions() { return this.list("exhibitions", Exhibition.fromJSON); }
  static async addArtwork(item: Artwork) { return Artwork.fromJSON(await api("/artworks", { method: "POST", body: JSON.stringify(plainArtwork(item)) })); }
  static async updateArtwork(item: Artwork) { return Artwork.fromJSON(await api(`/artworks/${encodeURIComponent(item.id)}`, { method: "PUT", body: JSON.stringify(plainArtwork(item)) })); }
  static async deleteArtwork(id: string) { await api(`/artworks/${encodeURIComponent(id)}`, { method: "DELETE" }); }
  static async addArtist(item: Artist) { return Artist.fromJSON(await api("/artists", { method: "POST", body: JSON.stringify(plainArtist(item)) })); }
  static async updateArtist(item: Artist) { return Artist.fromJSON(await api(`/artists/${encodeURIComponent(item.id)}`, { method: "PUT", body: JSON.stringify(plainArtist(item)) })); }
  static async deleteArtist(id: string) { await api(`/artists/${encodeURIComponent(id)}`, { method: "DELETE" }); }
  static async addExhibition(item: Exhibition) { return Exhibition.fromJSON(await api("/exhibitions", { method: "POST", body: JSON.stringify(plainExhibition(item)) })); }
  static async updateExhibition(item: Exhibition) { return Exhibition.fromJSON(await api(`/exhibitions/${encodeURIComponent(item.id)}`, { method: "PUT", body: JSON.stringify(plainExhibition(item)) })); }
  static async deleteExhibition(id: string) { await api(`/exhibitions/${encodeURIComponent(id)}`, { method: "DELETE" }); }
  static searchArtworks(items: Artwork[], title?: string, category?: string): Artwork[] {
    return items.filter((item) => (!title || item.title.toLowerCase().includes(title.toLowerCase())) && (!category || item.category === category));
  }
  static describeAll(items: BaseMuseumItem[]): string[] { return items.map((item) => item.getDisplayInfo()); }
  static generateId(prefix: string): string { return `${prefix}-${Date.now()}`; }
}

export type AuthUser = { id: string; name: string; email: string; role: "curator" | "senior_curator" };
export const AuthService = {
  async me() { return (await api<{ user: AuthUser }>("/auth/me")).user; },
  async register(name: string, email: string, password: string) { return (await api<{ user: AuthUser }>("/auth/register", { method: "POST", body: JSON.stringify({ name, email, password }) })).user; },
  async login(email: string, password: string) { return (await api<{ user: AuthUser }>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) })).user; },
  async logout() { await api("/auth/logout", { method: "POST" }); },
};
