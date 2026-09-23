import { BaseMuseumItem } from "./BaseMuseumItem";
import { photosFromJSON, type Photo } from "./Photo";

/**
 * Artist
 * Represents a person who created artworks in the catalogue.
 */
export class Artist extends BaseMuseumItem {
  private _fullName: string;
  private _country: string;
  private _birthYear: number;
  private _artStyle: string;
  private _biography: string;
  private _photos: Photo[];

  constructor(
    id: string,
    fullName: string,
    country: string,
    birthYear: number,
    artStyle: string,
    biography: string,
    photos: Photo[] = [],
  ) {
    super(id);
    this._fullName = fullName;
    this._country = country;
    this._birthYear = birthYear;
    this._artStyle = artStyle;
    this._biography = biography;
    this._photos = photos;
  }

  public get fullName() {
    return this._fullName;
  }
  public set fullName(v: string) {
    this._fullName = v;
  }

  public get country() {
    return this._country;
  }
  public set country(v: string) {
    this._country = v;
  }

  public get birthYear() {
    return this._birthYear;
  }
  public set birthYear(v: number) {
    this._birthYear = v;
  }

  public get artStyle() {
    return this._artStyle;
  }
  public set artStyle(v: string) {
    this._artStyle = v;
  }

  public get biography() {
    return this._biography;
  }
  public set biography(v: string) {
    this._biography = v;
  }
  public get photos() {
    return this._photos;
  }
  public set photos(v: Photo[]) {
    this._photos = v;
  }

  public getDisplayInfo(): string {
    return `Artist: ${this._fullName} (${this._country}, b. ${this._birthYear})`;
  }

  public static fromJSON(o: unknown): Artist {
    const item = o as Record<string, unknown>;
    return new Artist(
      String(item.id ?? ""),
      String(item.fullName ?? ""),
      String(item.country ?? ""),
      Number(item.birthYear ?? 0),
      String(item.artStyle ?? ""),
      String(item.biography ?? ""),
      photosFromJSON(item.photos),
    );
  }
}
