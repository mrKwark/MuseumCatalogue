/**
 * ValidationService
 * Centralized validation helpers that return user-friendly error messages.
 * Each method returns an array of error strings — empty array means "valid".
 */
export class ValidationService {
  static validateArtwork(data: {
    title: string;
    artistId: string;
    category: string;
    yearCreated: number | string;
    estimatedValue: number | string;
    condition: string;
    location: string;
  }): string[] {
    const errors: string[] = [];
    if (!data.title?.trim()) errors.push("Title is required.");
    if (!data.artistId?.trim()) errors.push("Artist is required.");
    if (!data.category?.trim()) errors.push("Category is required.");
    if (!data.condition?.trim()) errors.push("Condition is required.");
    if (!data.location?.trim()) errors.push("Location is required.");

    const year = Number(data.yearCreated);
    if (!Number.isFinite(year) || year <= 0) {
      errors.push("Year created must be a valid number.");
    }

    const value = Number(data.estimatedValue);
    if (!Number.isFinite(value) || value <= 0) {
      errors.push("Estimated value must be a positive number.");
    }
    return errors;
  }

  static validateArtist(data: {
    fullName: string;
    country: string;
    birthYear: number | string;
    artStyle: string;
  }): string[] {
    const errors: string[] = [];
    if (!data.fullName?.trim()) errors.push("Full name is required.");
    if (!data.country?.trim()) errors.push("Country is required.");
    if (!data.artStyle?.trim()) errors.push("Art style is required.");

    const year = Number(data.birthYear);
    if (!Number.isFinite(year) || year <= 0) {
      errors.push("Birth year must be a valid number.");
    }
    return errors;
  }

  static validateExhibition(data: {
    name: string;
    startDate: string;
    endDate: string;
    hall: string;
    curator: string;
  }): string[] {
    const errors: string[] = [];
    if (!data.name?.trim()) errors.push("Name is required.");
    if (!data.hall?.trim()) errors.push("Hall is required.");
    if (!data.curator?.trim()) errors.push("Curator is required.");
    if (!data.startDate) errors.push("Start date is required.");
    if (!data.endDate) errors.push("End date is required.");

    if (data.startDate && data.endDate) {
      const s = new Date(data.startDate).getTime();
      const e = new Date(data.endDate).getTime();
      if (Number.isFinite(s) && Number.isFinite(e) && e < s) {
        errors.push("End date cannot be earlier than start date.");
      }
    }
    return errors;
  }
}
