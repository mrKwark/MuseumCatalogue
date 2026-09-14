import { Artwork } from "../models/Artwork";
import { Artist } from "../models/Artist";
import { Exhibition } from "../models/Exhibition";
import type { BaseMuseumItem } from "../models/BaseMuseumItem";

/**
 * MuseumStorageService
 * Handles persistence of artworks, artists, and exhibitions in localStorage.
 * Loads sample data on first run and converts plain JSON back into class instances.
 *
 * Demonstrates method overloading via optional parameters in search/filter methods.
 */

const LS_ARTWORKS = "museum.artworks";
const LS_ARTISTS = "museum.artists";
const LS_EXHIBITIONS = "museum.exhibitions";

// Safe localStorage access (handles SSR or disabled storage)
function safeGet(key: string): string | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function safeSet(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(key, value); } catch { /* ignore */ }
}

export class MuseumStorageService {
  // ---------- Sample data ----------
  private static sampleArtists(): Artist[] {
    return [
      new Artist("ar-1", "Vincent van Gogh", "Netherlands", 1853, "Post-Impressionism",
        "Dutch painter, one of the most famous figures in Western art."),
      new Artist("ar-2", "Leonardo da Vinci", "Italy", 1452, "Renaissance",
        "Italian polymath of the High Renaissance."),
      new Artist("ar-3", "Frida Kahlo", "Mexico", 1907, "Surrealism",
        "Mexican painter known for portraits and self-portraits."),
    ];
  }

  private static sampleExhibitions(): Exhibition[] {
    return [
      new Exhibition("ex-1", "Masters of Light", "2026-01-10", "2026-03-15",
        "Hall A", "Dr. Smith", "A journey through impressionism and post-impressionism."),
      new Exhibition("ex-2", "Renaissance Wonders", "2026-04-01", "2026-06-30",
        "Hall B", "Prof. Romano", "Iconic works from the Renaissance era."),
    ];
  }

  private static sampleArtworks(): Artwork[] {
    return [
      new Artwork("aw-1", "Starry Night", "ar-1", "Painting", 1889, 100000000,
        "Excellent", "Hall A", "ex-1", "Oil on canvas, iconic swirling sky."),
      new Artwork("aw-2", "Mona Lisa", "ar-2", "Painting", 1503, 850000000,
        "Excellent", "Hall B", "ex-2", "World-famous portrait."),
      new Artwork("aw-3", "The Two Fridas", "ar-3", "Painting", 1939, 50000000,
        "Good", "Hall A", "ex-1", "Double self-portrait."),
    ];
  }

  // ---------- Artworks ----------
  static getArtworks(): Artwork[] {
    const raw = safeGet(LS_ARTWORKS);
    if (!raw) {
      const seed = this.sampleArtworks();
      this.saveArtworks(seed);
      return seed;
    }
    try {
      const arr = JSON.parse(raw) as any[];
      return arr.map(Artwork.fromJSON);
    } catch {
      return [];
    }
  }

  static saveArtworks(items: Artwork[]): void {
    const plain = items.map((a) => ({
      id: a.id, title: a.title, artistId: a.artistId, category: a.category,
      yearCreated: a.yearCreated, estimatedValue: a.estimatedValue,
      condition: a.condition, location: a.location,
      exhibitionId: a.exhibitionId, description: a.description,
    }));
    safeSet(LS_ARTWORKS, JSON.stringify(plain));
  }

  static addArtwork(item: Artwork): void {
    const all = this.getArtworks();
    all.push(item);
    this.saveArtworks(all);
  }

  static updateArtwork(item: Artwork): void {
    const all = this.getArtworks().map((a) => (a.id === item.id ? item : a));
    this.saveArtworks(all);
  }

  static deleteArtwork(id: string): void {
    this.saveArtworks(this.getArtworks().filter((a) => a.id !== id));
  }

  /**
   * searchArtworks: demonstrates optional parameters (overloading style).
   * - searchArtworks()                 -> all artworks
   * - searchArtworks("star")           -> filter by title
   * - searchArtworks(undefined, "Painting") -> filter by category
   * - searchArtworks("star", "Painting")    -> both
   */
  static searchArtworks(title?: string, category?: string): Artwork[] {
    return this.getArtworks().filter((a) => {
      const matchTitle = !title || a.title.toLowerCase().includes(title.toLowerCase());
      const matchCat = !category || a.category === category;
      return matchTitle && matchCat;
    });
  }

  // ---------- Artists ----------
  static getArtists(): Artist[] {
    const raw = safeGet(LS_ARTISTS);
    if (!raw) {
      const seed = this.sampleArtists();
      this.saveArtists(seed);
      return seed;
    }
    try {
      return (JSON.parse(raw) as any[]).map(Artist.fromJSON);
    } catch {
      return [];
    }
  }

  static saveArtists(items: Artist[]): void {
    const plain = items.map((a) => ({
      id: a.id, fullName: a.fullName, country: a.country,
      birthYear: a.birthYear, artStyle: a.artStyle, biography: a.biography,
    }));
    safeSet(LS_ARTISTS, JSON.stringify(plain));
  }

  static addArtist(item: Artist): void {
    const all = this.getArtists();
    all.push(item);
    this.saveArtists(all);
  }

  static updateArtist(item: Artist): void {
    const all = this.getArtists().map((a) => (a.id === item.id ? item : a));
    this.saveArtists(all);
  }

  static deleteArtist(id: string): void {
    this.saveArtists(this.getArtists().filter((a) => a.id !== id));
  }

  // ---------- Exhibitions ----------
  static getExhibitions(): Exhibition[] {
    const raw = safeGet(LS_EXHIBITIONS);
    if (!raw) {
      const seed = this.sampleExhibitions();
      this.saveExhibitions(seed);
      return seed;
    }
    try {
      return (JSON.parse(raw) as any[]).map(Exhibition.fromJSON);
    } catch {
      return [];
    }
  }

  static saveExhibitions(items: Exhibition[]): void {
    const plain = items.map((e) => ({
      id: e.id, name: e.name, startDate: e.startDate, endDate: e.endDate,
      hall: e.hall, curator: e.curator, description: e.description,
    }));
    safeSet(LS_EXHIBITIONS, JSON.stringify(plain));
  }

  static addExhibition(item: Exhibition): void {
    const all = this.getExhibitions();
    all.push(item);
    this.saveExhibitions(all);
  }

  static updateExhibition(item: Exhibition): void {
    const all = this.getExhibitions().map((e) => (e.id === item.id ? item : e));
    this.saveExhibitions(all);
  }

  static deleteExhibition(id: string): void {
    this.saveExhibitions(this.getExhibitions().filter((e) => e.id !== id));
  }

  /**
   * Polymorphism helper:
   * Returns display strings for any list of BaseMuseumItem subclasses
   * by calling getDisplayInfo() — implementation depends on actual subclass.
   */
  static describeAll(items: BaseMuseumItem[]): string[] {
    return items.map((i) => i.getDisplayInfo());
  }

  static generateId(prefix: string): string {
    return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  }
}
