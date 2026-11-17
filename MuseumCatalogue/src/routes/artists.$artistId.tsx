import { hasPermission } from "../lib/permissions";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Artist } from "../models/Artist";
import { MuseumStorageService } from "../services/MuseumStorageService";
import { PhotoGallery, PhotoManager } from "../components/PhotoGallery";
import { useAuth } from "../lib/auth";

export const Route = createFileRoute("/artists/$artistId")({
  head: () => ({ meta: [{ title: "Artist details — Museum Catalogue" }] }),
  component: ArtistDetailsPage,
});
function ArtistDetailsPage() {
  const { artistId } = Route.useParams();
  const user = useAuth();
  const canManage = hasPermission(user.role, "catalogue.update");
  const [item, setItem] = useState<Artist | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      setItem(
        (await MuseumStorageService.getArtists()).find((artist) => artist.id === artistId) ?? null,
      );
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, [artistId]);
  useEffect(() => {
    void load();
  }, [load]);
  if (error) return <p className="text-destructive">{error}</p>;
  if (!item)
    return <p className="text-muted-foreground">Loading artist details or artist not found.</p>;
  return (
    <article className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold">{item.fullName}</h1>
        <p className="text-muted-foreground">
          {item.country} · born {item.birthYear}
        </p>
      </header>
      <section>
        <h2 className="mb-2 text-xl font-semibold">Biography</h2>
        <p className="text-muted-foreground">{item.biography || "No biography available."}</p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Photos</h2>
        <PhotoGallery photos={item.photos} fallbackAlt={item.fullName} />
        {canManage && (
          <PhotoManager
            entityType="artists"
            entityId={item.id}
            photos={item.photos}
            onChanged={load}
            fallbackAlt={item.fullName}
          />
        )}
      </section>
    </article>
  );
}
