import { hasPermission } from "../lib/permissions";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Artwork } from "../models/Artwork";
import { MuseumStorageService } from "../services/MuseumStorageService";
import { PhotoGallery, PhotoManager } from "../components/PhotoGallery";
import { useAuth } from "../lib/auth";
import type { Artist } from "../models/Artist";
import type { Museum } from "../models/Museum";

export const Route = createFileRoute("/artworks/$artworkId")({
  head: () => ({ meta: [{ title: "Artwork details — Museum Catalogue" }] }),
  component: ArtworkDetailsPage,
});
function ArtworkDetailsPage() {
  const { artworkId } = Route.useParams();
  const user = useAuth();
  const canManage = hasPermission(user.role, "catalogue.update");
  const [item, setItem] = useState<Artwork | null>(null);
  const [artist, setArtist] = useState<Artist | null>(null);
  const [museum, setMuseum] = useState<Museum | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const [artworks, artists, museums] = await Promise.all([
        MuseumStorageService.getArtworks(),
        MuseumStorageService.getArtists(),
        MuseumStorageService.getMuseums(),
      ]);
      const selected = artworks.find((artwork) => artwork.id === artworkId) ?? null;
      setItem(selected);
      setArtist(
        selected?.artistId
          ? (artists.find((value) => value.id === selected.artistId) ?? null)
          : null,
      );
      setMuseum(
        selected?.museumId
          ? (museums.find((value) => value.id === selected.museumId) ?? null)
          : null,
      );
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, [artworkId]);
  useEffect(() => {
    void load();
  }, [load]);
  if (error) return <p className="text-destructive">{error}</p>;
  if (!item)
    return <p className="text-muted-foreground">Loading artwork details or artwork not found.</p>;
  return (
    <article className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold">{item.title}</h1>
        <p className="text-muted-foreground">
          {item.category} · {item.yearCreated}
        </p>
      </header>
      <section>
        <div className="mb-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {artist && (
            <span>
              Artist:{" "}
              <Link
                to="/artists/$artistId"
                params={{ artistId: artist.id }}
                className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {artist.fullName}
              </Link>
            </span>
          )}
          {museum && (
            <span>
              Museum:{" "}
              <Link
                to="/museums/$museumId"
                params={{ museumId: museum.id }}
                className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {museum.name}
              </Link>
            </span>
          )}
        </div>
        <h2 className="mb-2 text-xl font-semibold">Description</h2>
        <p className="text-muted-foreground">{item.description || "No description available."}</p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Photos</h2>
        <PhotoGallery photos={item.photos} fallbackAlt={item.title} />
        {canManage && (
          <PhotoManager
            entityType="artworks"
            entityId={item.id}
            photos={item.photos}
            onChanged={load}
            fallbackAlt={item.title}
          />
        )}
      </section>
    </article>
  );
}
