import { BaseMuseumItem } from "./BaseMuseumItem";
import { photosFromJSON, type Photo } from "./Photo";

/**
 * Artwork
 * Represents a single piece of art in the catalogue.
 * Inherits id behaviour from BaseMuseumItem.
 */
export class Artwork extends BaseMuseumItem {
  private _title: string;
  private _artistId: string;
  private _category: string;
  private _yearCreated: number;
  private _estimatedValue: number;
  private _condition: string;
  private _location: string;
  private _exhibitionId: string;
  private _museumId: string;
  private _description: string;
  private _photos: Photo[];

  constructor(
    id: string,
    title: string,
    artistId: string,
    category: string,
    yearCreated: number,
    estimatedValue: number,
    condition: string,
    location: string,
    exhibitionId: string,
    museumId: string,
    description: string,
    photos: Photo[] = [],
  ) {
    super(id);
    this._title = title;
    this._artistId = artistId;
    this._category = category;
    this._yearCreated = yearCreated;
    this._estimatedValue = estimatedValue;
    this._condition = condition;
    this._location = location;
    this._exhibitionId = exhibitionId;
    this._museumId = museumId;
    this._description = description;
    this._photos = photos;
  }

  // ---- Getters / Setters ----
  public get title() {
    return this._title;
  }
  public set title(v: string) {
    this._title = v;
  }

  public get artistId() {
    return this._artistId;
  }
  public set artistId(v: string) {
    this._artistId = v;
  }

  public get category() {
    return this._category;
  }
  public set category(v: string) {
    this._category = v;
  }

  public get yearCreated() {
    return this._yearCreated;
  }
  public set yearCreated(v: number) {
    this._yearCreated = v;
  }

  public get estimatedValue() {
    return this._estimatedValue;
  }
  public set estimatedValue(v: number) {
    this._estimatedValue = v;
  }

  public get condition() {
    return this._condition;
  }
  public set condition(v: string) {
    this._condition = v;
  }

  public get location() {
    return this._location;
  }
  public set location(v: string) {
    this._location = v;
  }

  public get exhibitionId() {
    return this._exhibitionId;
  }
  public set exhibitionId(v: string) {
    this._exhibitionId = v;
  }

  public get museumId() {
    return this._museumId;
  }
  public set museumId(v: string) {
    this._museumId = v;
  }

  public get description() {
    return this._description;
  }
  public set description(v: string) {
    this._description = v;
  }
  public get photos() {
    return this._photos;
  }
  public set photos(v: Photo[]) {
    this._photos = v;
  }

  // Polymorphic implementation
  public getDisplayInfo(): string {
    return `Artwork: "${this._title}" (${this._category}, ${this._yearCreated})`;
  }

  // Rehydrate a plain JSON object into a real Artwork instance
  public static fromJSON(o: unknown): Artwork {
    const item = o as Record<string, unknown>;
    return new Artwork(
      String(item.id ?? ""),
      String(item.title ?? ""),
      String(item.artistId ?? ""),
      String(item.category ?? ""),
      Number(item.yearCreated ?? 0),
      Number(item.estimatedValue ?? 0),
      String(item.condition ?? ""),
      String(item.location ?? ""),
      String(item.exhibitionId ?? ""),
      String(item.museumId ?? ""),
      String(item.description ?? ""),
      photosFromJSON(item.photos),
    );
  }
}
