import { BaseMuseumItem } from "./BaseMuseumItem";
import { photosFromJSON, type Photo } from "./Photo";

export class Museum extends BaseMuseumItem {
  private _name: string;
  private _location: string;
  private _description: string;
  private _country: string;
  private _city: string;
  private _address: string;
  private _latitude: number | null;
  private _longitude: number | null;
  private _website: string;
  private _image: string;
  private _createdAt: string;
  private _updatedAt: string;
  private _photos: Photo[];

  constructor(
    id: string,
    name: string,
    location: string,
    description: string,
    country = "",
    city = "",
    address = "",
    website = "",
    image = "",
    createdAt = new Date().toISOString(),
    updatedAt = new Date().toISOString(),
    latitude: number | null = null,
    longitude: number | null = null,
    photos: Photo[] = [],
  ) {
    super(id);
    this._name = name;
    this._location = location;
    this._description = description;
    this._country = country;
    this._city = city;
    this._address = address;
    this._latitude = latitude;
    this._longitude = longitude;
    this._website = website;
    this._image = image;
    this._createdAt = createdAt;
    this._updatedAt = updatedAt;
    this._photos =
      photos.length > 0
        ? photos
        : image
          ? [{ id: `legacy-${id}`, url: image, alt: name, createdAt }]
          : [];
  }

  public get name() {
    return this._name;
  }
  public set name(v: string) {
    this._name = v;
  }

  public get location() {
    return this._location;
  }
  public set location(v: string) {
    this._location = v;
  }

  public get description() {
    return this._description;
  }
  public set description(v: string) {
    this._description = v;
  }

  public get country() {
    return this._country;
  }
  public set country(v: string) {
    this._country = v;
  }

  public get city() {
    return this._city;
  }
  public set city(v: string) {
    this._city = v;
  }

  public get address() {
    return this._address;
  }
  public set address(v: string) {
    this._address = v;
  }

  public get latitude() {
    return this._latitude;
  }
  public set latitude(v: number | null) {
    this._latitude = v;
  }

  public get longitude() {
    return this._longitude;
  }
  public set longitude(v: number | null) {
    this._longitude = v;
  }

  public get website() {
    return this._website;
  }
  public set website(v: string) {
    this._website = v;
  }

  public get image() {
    return this._image;
  }
  public set image(v: string) {
    this._image = v;
  }

  public get createdAt() {
    return this._createdAt;
  }
  public set createdAt(v: string) {
    this._createdAt = v;
  }

  public get updatedAt() {
    return this._updatedAt;
  }
  public set updatedAt(v: string) {
    this._updatedAt = v;
  }
  public get photos() {
    return this._photos;
  }
  public set photos(v: Photo[]) {
    this._photos = v;
  }

  public getDisplayInfo(): string {
    return `Museum: ${this._name} (${this._location})`;
  }

  public static fromJSON(o: unknown): Museum {
    const item = o as Record<string, unknown>;
    const latitudeValue = item.latitude;
    const longitudeValue = item.longitude;

    const parseCoordinate = (value: unknown) => {
      if (value === null || value === undefined || value === "") return null;
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    };

    return new Museum(
      String(item.id ?? ""),
      String(item.name ?? ""),
      String(item.location ?? ""),
      String(item.description ?? ""),
      String(item.country ?? ""),
      String(item.city ?? ""),
      String(item.address ?? ""),
      String(item.website ?? ""),
      String(item.image ?? ""),
      String(item.createdAt ?? new Date().toISOString()),
      String(item.updatedAt ?? new Date().toISOString()),
      parseCoordinate(latitudeValue),
      parseCoordinate(longitudeValue),
      photosFromJSON(item.photos),
    );
  }
}
