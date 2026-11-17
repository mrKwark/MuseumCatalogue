import { safeImageUrl, safeWebUrl } from "../lib/safe-urls";
import { hasPermission } from "../lib/permissions";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { MuseumStorageService } from "../services/MuseumStorageService";
import type { Museum } from "../models/Museum";
import type { Artwork } from "../models/Artwork";
import type { Exhibition } from "../models/Exhibition";
import { PhotoGallery, PhotoManager } from "../components/PhotoGallery";
import { useAuth } from "../lib/auth";
import { Link } from "@tanstack/react-router";
import { buildGoogleMapsUrl, buildNavigationQuery, buildWazeUrl } from "../lib/location-links";

export const Route = createFileRoute("/museums/$museumId")({
  head: () => ({ meta: [{ title: "Museum details — Museum Catalogue" }] }),
  component: MuseumDetailsPage,
});

function MuseumDetailsPage() {
  const { museumId } = Route.useParams();
  const user = useAuth();
  const canManage = hasPermission(user.role, "catalogue.update");
  const [museum, setMuseum] = useState<Museum | null>(null);
  const [artworks, setArtworks] = useState<Artwork[]>([]);
  const [exhibitions, setExhibitions] = useState<Exhibition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const locationParts = museum
    ? [museum.address, museum.city, museum.country].filter((part) => part && part.trim().length > 0)
    : [];
  const locationSummary = locationParts.join(", ");
  const navigationQuery = museum
    ? buildNavigationQuery({
        latitude: museum.latitude,
        longitude: museum.longitude,
        fallback: locationSummary || museum.location || museum.name,
      })
    : "";
  const googleMapsUrl = museum ? buildGoogleMapsUrl(navigationQuery) : "";
  const wazeUrl = museum ? buildWazeUrl(navigationQuery, museum.latitude, museum.longitude) : "";

  useEffect(() => {
    void Promise.all([
      MuseumStorageService.getMuseums(),
      MuseumStorageService.getArtworks(),
      MuseumStorageService.getExhibitions(),
    ])
      .then(([museums, artworkItems, exhibitionItems]) => {
        const selectedMuseum = museums.find((item) => item.id === museumId) ?? null;
        setMuseum(selectedMuseum);
        setArtworks(artworkItems.filter((item) => item.museumId === museumId));
        setExhibitions(exhibitionItems.filter((item) => item.museumId === museumId));
      })
      .catch((reason) => setError((reason as Error).message))
      .finally(() => setLoading(false));
  }, [museumId]);

  if (loading) return <div className="text-muted-foreground">Loading museum details…</div>;
  if (error) return <div className="text-destructive">{error}</div>;
  if (!museum) return <div className="text-muted-foreground">Museum not found.</div>;

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h2 className="text-3xl font-bold">{museum.name}</h2>
        <p className="text-muted-foreground">{museum.location}</p>
      </header>

      {museum.image && (
        <img
          src={safeImageUrl(museum.image)}
          alt={museum.name}
          className="h-64 w-full rounded-lg object-cover border border-border"
        />
      )}

      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-lg border border-border bg-card p-5">
        <div>
          <p className="text-sm text-muted-foreground">Location</p>
          <p className="font-medium">{museum.location}</p>
        </div>
        {museum.city && (
          <div>
            <p className="text-sm text-muted-foreground">City</p>
            <p className="font-medium">{museum.city}</p>
          </div>
        )}
        {museum.country && (
          <div>
            <p className="text-sm text-muted-foreground">Country</p>
            <p className="font-medium">{museum.country}</p>
          </div>
        )}
        {museum.address && (
          <div>
            <p className="text-sm text-muted-foreground">Address</p>
            <p className="font-medium">{museum.address}</p>
          </div>
        )}
        {(museum.latitude != null || museum.longitude != null || locationSummary) && (
          <div className="md:col-span-2">
            <p className="text-sm text-muted-foreground mb-3">Directions</p>
            <div className="flex flex-col sm:flex-row flex-wrap gap-3">
              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
              >
                Open in Google Maps
              </a>
              <a
                href={wazeUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Navigate with Waze
              </a>
            </div>
          </div>
        )}
        {museum.website && (
          <div className="md:col-span-2">
            <p className="text-sm text-muted-foreground">Website</p>
            <a
              href={safeWebUrl(museum.website)}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-primary underline"
            >
              {museum.website}
            </a>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-border bg-card p-5">
        <h3 className="text-xl font-semibold mb-2">Description</h3>
        <p className="leading-relaxed text-muted-foreground">
          {museum.description || "No description available."}
        </p>
      </section>

      <section className="space-y-3">
        <h3 className="text-xl font-semibold">Photos</h3>
        <PhotoGallery photos={museum.photos} fallbackAlt={museum.name} />
        {canManage && (
          <PhotoManager
            entityType="museums"
            entityId={museum.id}
            photos={museum.photos}
            onChanged={async () => {
              const museums = await MuseumStorageService.getMuseums();
              setMuseum(museums.find((item) => item.id === museumId) ?? null);
            }}
            fallbackAlt={museum.name}
          />
        )}
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-border bg-card p-5">
          <h3 className="text-xl font-semibold mb-3">Artworks in this museum</h3>
          {artworks.length === 0 ? (
            <p className="text-muted-foreground">No artworks are linked to this museum yet.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {artworks.map((artwork) => (
                <li key={artwork.id} className="rounded-md border border-border px-3 py-2">
                  <Link
                    to="/artworks/$artworkId"
                    params={{ artworkId: artwork.id }}
                    className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {artwork.title}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-lg border border-border bg-card p-5">
          <h3 className="text-xl font-semibold mb-3">Exhibitions at this museum</h3>
          {exhibitions.length === 0 ? (
            <p className="text-muted-foreground">No exhibitions are linked to this museum yet.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {exhibitions.map((exhibition) => (
                <li key={exhibition.id} className="rounded-md border border-border px-3 py-2">
                  <Link
                    to="/exhibitions/$exhibitionId"
                    params={{ exhibitionId: exhibition.id }}
                    className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {exhibition.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
