import { hasPermission } from "../lib/permissions";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Exhibition } from "../models/Exhibition";
import { MuseumStorageService } from "../services/MuseumStorageService";
import { PhotoGallery, PhotoManager } from "../components/PhotoGallery";
import { useAuth } from "../lib/auth";
import type { Museum } from "../models/Museum";

export const Route = createFileRoute("/exhibitions/$exhibitionId")({
  head: () => ({ meta: [{ title: "Exhibition details — Museum Catalogue" }] }),
  component: ExhibitionDetailsPage,
});
function ExhibitionDetailsPage() {
  const { exhibitionId } = Route.useParams();
  const user = useAuth();
  const canManage = hasPermission(user.role, "catalogue.update");
  const [item, setItem] = useState<Exhibition | null>(null);
  const [museum, setMuseum] = useState<Museum | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const [exhibitions, museums] = await Promise.all([
        MuseumStorageService.getExhibitions(),
        MuseumStorageService.getMuseums(),
      ]);
      const selected = exhibitions.find((exhibition) => exhibition.id === exhibitionId) ?? null;
      setItem(selected);
      setMuseum(
        selected?.museumId
          ? (museums.find((value) => value.id === selected.museumId) ?? null)
          : null,
      );
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, [exhibitionId]);
  useEffect(() => {
    void load();
  }, [load]);
  if (error) return <p className="text-destructive">{error}</p>;
  if (!item)
    return (
      <p className="text-muted-foreground">Loading exhibition details or exhibition not found.</p>
    );
  return (
    <article className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold">{item.name}</h1>
        <p className="text-muted-foreground">
          {item.startDate} — {item.endDate}
        </p>
      </header>
      <section>
        {museum && (
          <p className="mb-3 text-sm">
            Museum:{" "}
            <Link
              to="/museums/$museumId"
              params={{ museumId: museum.id }}
              className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {museum.name}
            </Link>
          </p>
        )}
        <h2 className="mb-2 text-xl font-semibold">Description</h2>
        <p className="text-muted-foreground">{item.description || "No description available."}</p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Photos</h2>
        <PhotoGallery photos={item.photos} fallbackAlt={item.name} />
        {canManage && (
          <PhotoManager
            entityType="exhibitions"
            entityId={item.id}
            photos={item.photos}
            onChanged={load}
            fallbackAlt={item.name}
          />
        )}
      </section>
    </article>
  );
}
