import { RequestError } from "./request-security.server";
import { safeImageUrl, safeWebUrl } from "./safe-urls";
import { ValidationService } from "../services/ValidationService";
export function validateCatalogue(collection: string, item: Record<string, unknown>) {
  const textFields = [
    "title",
    "name",
    "fullName",
    "location",
    "country",
    "city",
    "address",
    "description",
    "website",
    "image",
    "category",
    "condition",
    "artStyle",
    "biography",
    "hall",
    "curator",
    "startDate",
    "endDate",
    "locationType",
    "venueName",
    "startDateTime",
    "endDateTime",
    "postEventDescription",
    "createdAt",
    "updatedAt",
  ];
  for (const field of textFields)
    if (
      item[field] !== undefined &&
      item[field] !== null &&
      (typeof item[field] !== "string" || String(item[field]).length > 50000)
    )
      throw new RequestError(400, `Invalid ${field}.`);
  for (const field of ["museumId", "artistId", "exhibitionId"])
    if (item[field] !== undefined && item[field] !== null && typeof item[field] !== "string")
      throw new RequestError(400, `Invalid ${field}.`);
  for (const field of ["birthYear", "yearCreated", "estimatedValue", "latitude", "longitude"])
    if (
      item[field] !== undefined &&
      item[field] !== null &&
      (typeof item[field] !== "number" || !Number.isFinite(item[field]))
    )
      throw new RequestError(400, `Invalid ${field}.`);
  if (
    (typeof item.latitude === "number" && Math.abs(item.latitude) > 90) ||
    (typeof item.longitude === "number" && Math.abs(item.longitude) > 180)
  )
    throw new RequestError(400, "Invalid coordinates.");
  const text = (key: string) => (typeof item[key] === "string" ? (item[key] as string) : "");
  let errors: string[] = [];
  if (collection === "museums" && (!text("name").trim() || !text("location").trim()))
    errors = ["Museum name and location are required."];
  if (collection === "artists")
    errors = ValidationService.validateArtist({
      fullName: text("fullName"),
      country: text("country"),
      birthYear: Number(item.birthYear),
      artStyle: text("artStyle"),
    });
  if (collection === "artworks")
    errors = ValidationService.validateArtwork({
      title: text("title"),
      artistId: text("artistId"),
      category: text("category"),
      yearCreated: Number(item.yearCreated),
      estimatedValue: Number(item.estimatedValue),
      condition: text("condition"),
      location: text("location"),
    });
  if (collection === "exhibitions") {
    errors = ValidationService.validateExhibition({
      name: text("name"),
      startDate: text("startDate"),
      endDate: text("endDate"),
      hall: text("hall"),
      curator: text("curator"),
    });
    if (
      !Number.isFinite(Date.parse(text("startDate"))) ||
      !Number.isFinite(Date.parse(text("endDate")))
    )
      errors.push("Exhibition dates must be valid.");
  }
  if (errors.length) throw new RequestError(400, errors[0]);
  if (item.website && !safeWebUrl(item.website))
    throw new RequestError(400, "Website must be an HTTP or HTTPS URL.");
  if (item.image && !safeImageUrl(item.image))
    throw new RequestError(400, "Image must be a safe URL.");
  if (item.photos !== undefined) {
    if (!Array.isArray(item.photos) || item.photos.length > 5)
      throw new RequestError(400, "At most five photos are allowed.");
    for (const photo of item.photos)
      if (
        !photo ||
        typeof photo !== "object" ||
        typeof photo.id !== "string" ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(photo.id) ||
        !safeImageUrl(photo.url) ||
        typeof photo.alt !== "string" ||
        typeof photo.createdAt !== "string" ||
        (photo.mime !== undefined &&
          !["image/png", "image/jpeg", "image/webp"].includes(photo.mime))
      )
        throw new RequestError(400, "Invalid photo metadata.");
  }
}
