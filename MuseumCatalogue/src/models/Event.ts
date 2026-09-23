import { BaseMuseumItem } from "./BaseMuseumItem";
import { photosFromJSON, type Photo } from "./Photo";

export type EventLocationType = "MUSEUM" | "CUSTOM";
export type EventStatus = "PLANNED" | "ACTIVE" | "COMPLETED";
export type EventAgeRestriction = "ALL" | "12_PLUS" | "16_PLUS" | "18_PLUS";
export const EVENT_AGE_RESTRICTIONS: EventAgeRestriction[] = [
  "ALL",
  "12_PLUS",
  "16_PLUS",
  "18_PLUS",
];

export function normalizeAgeRestriction(value: unknown): EventAgeRestriction {
  return EVENT_AGE_RESTRICTIONS.includes(value as EventAgeRestriction)
    ? (value as EventAgeRestriction)
    : "ALL";
}

export function ageRestrictionLabel(value: EventAgeRestriction): string {
  return value === "ALL" ? "All ages" : value.replace("_PLUS", "+");
}

export class Event extends BaseMuseumItem {
  private _title: string;
  private _description: string;
  private _startDateTime: string;
  private _endDateTime: string;
  private _locationType: EventLocationType;
  private _ageRestriction: EventAgeRestriction;
  private _museumId: string;
  private _venueName: string;
  private _address: string;
  private _city: string;
  private _country: string;
  private _latitude: number | null;
  private _longitude: number | null;
  private _postEventDescription: string;
  private _photos: Photo[];
  private _createdAt: string;
  private _updatedAt: string;

  constructor(
    id: string,
    title: string,
    description: string,
    startDateTime: string,
    endDateTime: string,
    locationType: EventLocationType,
    museumId = "",
    venueName = "",
    address = "",
    city = "",
    country = "",
    latitude: number | null = null,
    longitude: number | null = null,
    postEventDescription = "",
    photos: Photo[] = [],
    createdAt = new Date().toISOString(),
    updatedAt = new Date().toISOString(),
    ageRestriction: EventAgeRestriction = "ALL",
  ) {
    super(id);
    this._title = title;
    this._description = description;
    this._startDateTime = startDateTime;
    this._endDateTime = endDateTime;
    this._locationType = locationType;
    this._ageRestriction = normalizeAgeRestriction(ageRestriction);
    this._museumId = museumId;
    this._venueName = venueName;
    this._address = address;
    this._city = city;
    this._country = country;
    this._latitude = latitude;
    this._longitude = longitude;
    this._postEventDescription = postEventDescription;
    this._photos = photos;
    this._createdAt = createdAt;
    this._updatedAt = updatedAt;
  }

  get title() {
    return this._title;
  }
  set title(value: string) {
    this._title = value;
  }
  get description() {
    return this._description;
  }
  set description(value: string) {
    this._description = value;
  }
  get startDateTime() {
    return this._startDateTime;
  }
  set startDateTime(value: string) {
    this._startDateTime = value;
  }
  get endDateTime() {
    return this._endDateTime;
  }
  set endDateTime(value: string) {
    this._endDateTime = value;
  }
  get locationType() {
    return this._locationType;
  }
  set locationType(value: EventLocationType) {
    this._locationType = value;
  }
  get ageRestriction() {
    return this._ageRestriction;
  }
  set ageRestriction(value: EventAgeRestriction) {
    this._ageRestriction = normalizeAgeRestriction(value);
  }
  get museumId() {
    return this._museumId;
  }
  set museumId(value: string) {
    this._museumId = value;
  }
  get venueName() {
    return this._venueName;
  }
  set venueName(value: string) {
    this._venueName = value;
  }
  get address() {
    return this._address;
  }
  set address(value: string) {
    this._address = value;
  }
  get city() {
    return this._city;
  }
  set city(value: string) {
    this._city = value;
  }
  get country() {
    return this._country;
  }
  set country(value: string) {
    this._country = value;
  }
  get latitude() {
    return this._latitude;
  }
  set latitude(value: number | null) {
    this._latitude = value;
  }
  get longitude() {
    return this._longitude;
  }
  set longitude(value: number | null) {
    this._longitude = value;
  }
  get postEventDescription() {
    return this._postEventDescription;
  }
  set postEventDescription(value: string) {
    this._postEventDescription = value;
  }
  get photos() {
    return this._photos;
  }
  set photos(value: Photo[]) {
    this._photos = value;
  }
  get createdAt() {
    return this._createdAt;
  }
  get updatedAt() {
    return this._updatedAt;
  }

  get status(): EventStatus {
    const now = Date.now();
    if (now < Date.parse(this._startDateTime)) return "PLANNED";
    if (now <= Date.parse(this._endDateTime)) return "ACTIVE";
    return "COMPLETED";
  }

  getDisplayInfo() {
    return `Event: ${this._title} (${this.status})`;
  }

  static fromJSON(value: unknown): Event {
    const item = value as Record<string, unknown>;
    const coordinate = (raw: unknown) => {
      if (raw === null || raw === undefined || raw === "") return null;
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : null;
    };
    return new Event(
      String(item.id ?? ""),
      String(item.title ?? ""),
      String(item.description ?? ""),
      String(item.startDateTime ?? ""),
      String(item.endDateTime ?? ""),
      item.locationType === "CUSTOM" ? "CUSTOM" : "MUSEUM",
      String(item.museumId ?? ""),
      String(item.venueName ?? ""),
      String(item.address ?? ""),
      String(item.city ?? ""),
      String(item.country ?? ""),
      coordinate(item.latitude),
      coordinate(item.longitude),
      String(item.postEventDescription ?? ""),
      photosFromJSON(item.photos),
      String(item.createdAt ?? new Date().toISOString()),
      String(item.updatedAt ?? new Date().toISOString()),
      normalizeAgeRestriction(item.ageRestriction),
    );
  }
}
