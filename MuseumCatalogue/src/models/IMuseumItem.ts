// IMuseumItem.ts
// Common contract for any item stored in the museum catalogue.
// Every entity (Artwork, Artist, Exhibition) must have an id
// and be able to describe itself via getDisplayInfo().
export interface IMuseumItem {
  id: string;
  getDisplayInfo(): string;
}
