import { BaseMuseumItem } from "./BaseMuseumItem";
import { photosFromJSON, type Photo } from "./Photo";

/**
 * Exhibition
 * Represents a scheduled exhibition in the museum.
 */
export class Exhibition extends BaseMuseumItem {
  private _name: string;
  private _startDate: string; // ISO date string (YYYY-MM-DD)
  private _endDate: string;
  private _hall: string;
  private _curator: string;
  private _museumId: string;
  private _description: string;
  private _photos: Photo[];

  constructor(
    id: string,
    name: string,
    startDate: string,
    endDate: string,
    hall: string,
    curator: string,
    museumId: string,
    description: string,
    photos: Photo[] = [],
  ) {
    super(id);
    this._name = name;
    this._startDate = startDate;
    this._endDate = endDate;
    this._hall = hall;
    this._curator = curator;
    this._museumId = museumId;
    this._description = description;
    this._photos = photos;
  }

  public get name() {
    return this._name;
  }
  public set name(v: string) {
    this._name = v;
  }

  public get startDate() {
    return this._startDate;
  }
  public set startDate(v: string) {
    this._startDate = v;
  }

  public get endDate() {
    return this._endDate;
  }
  public set endDate(v: string) {
    this._endDate = v;
  }

  public get hall() {
    return this._hall;
  }
  public set hall(v: string) {
    this._hall = v;
  }

  public get curator() {
    return this._curator;
  }
  public set curator(v: string) {
    this._curator = v;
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

  public getDisplayInfo(): string {
    return `Exhibition: ${this._name} @ ${this._hall} (${this._startDate} → ${this._endDate})`;
  }

  public static fromJSON(o: unknown): Exhibition {
    const item = o as Record<string, unknown>;
    return new Exhibition(
      String(item.id ?? ""),
      String(item.name ?? ""),
      String(item.startDate ?? ""),
      String(item.endDate ?? ""),
      String(item.hall ?? ""),
      String(item.curator ?? ""),
      String(item.museumId ?? ""),
      String(item.description ?? ""),
      photosFromJSON(item.photos),
    );
  }
}
