import { hasPermission } from "../lib/permissions";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { ageRestrictionLabel, Event } from "../models/Event";
import { Museum } from "../models/Museum";
import { MuseumStorageService } from "../services/MuseumStorageService";
import { PhotoGallery, PhotoManager } from "../components/PhotoGallery";
import { useAuth } from "../lib/auth";
import { buildGoogleMapsUrl, buildNavigationQuery, buildWazeUrl } from "../lib/location-links";
import { Link } from "@tanstack/react-router";

export const Route = createFileRoute("/events/$eventId")({
  head: () => ({ meta: [{ title: "Event details — Museum Catalogue" }] }),
  component: EventDetailsPage,
});

function EventDetailsPage() {
  const { eventId } = Route.useParams();
  const user = useAuth();
  const canManage = hasPermission(user.role, "catalogue.update");
  const [event, setEvent] = useState<Event | null>(null);
  const [museum, setMuseum] = useState<Museum | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError("");
    try {
      const [events, museums] = await Promise.all([
        MuseumStorageService.getEvents(),
        MuseumStorageService.getMuseums(),
      ]);
      const selected = events.find((item) => item.id === eventId) ?? null;
      setEvent(selected);
      setMuseum(
        selected?.museumId ? (museums.find((item) => item.id === selected.museumId) ?? null) : null,
      );
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setLoading(false);
    }
  }, [eventId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <p className="text-muted-foreground">Loading event details...</p>;
  if (error) return <p className="text-destructive">{error}</p>;
  if (!event) return <p className="text-muted-foreground">Event not found.</p>;

  const latitude = event.locationType === "MUSEUM" ? museum?.latitude : event.latitude;
  const longitude = event.locationType === "MUSEUM" ? museum?.longitude : event.longitude;
  const locationText =
    event.locationType === "MUSEUM"
      ? (museum?.location ?? "Museum location")
      : [event.venueName, event.address, event.city, event.country].filter(Boolean).join(", ");
  const query = buildNavigationQuery({
    latitude,
    longitude,
    fallback: locationText || event.title,
  });
  const googleMapsUrl = buildGoogleMapsUrl(query);
  const wazeUrl = buildWazeUrl(query, latitude, longitude);

  return (
    <article className="space-y-6">
      <header className="space-y-2">
        <p className="text-sm font-medium text-primary">{event.status}</p>
        <h1 className="text-3xl font-bold">{event.title}</h1>
        <p className="text-sm text-muted-foreground">
          Age restriction:{" "}
          <span className="font-medium text-foreground">
            {ageRestrictionLabel(event.ageRestriction)}
          </span>
        </p>
        <p className="text-muted-foreground">
          {new Date(event.startDateTime).toLocaleString()} —{" "}
          {new Date(event.endDateTime).toLocaleString()}
        </p>
      </header>
      <section className="grid grid-cols-1 gap-4 rounded-lg border border-border bg-card p-5 md:grid-cols-2">
        <div>
          <p className="text-sm text-muted-foreground">Location</p>
          <p className="font-medium">{locationText || "Location not specified"}</p>
        </div>
        {museum && (
          <div>
            <p className="text-sm text-muted-foreground">Museum</p>
            <Link
              to="/museums/$museumId"
              params={{ museumId: museum.id }}
              className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {museum.name}
            </Link>
          </div>
        )}
        <div className="flex flex-wrap gap-3 md:col-span-2">
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noreferrer"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
          >
            Open in Google Maps
          </a>
          <a
            href={wazeUrl}
            target="_blank"
            rel="noreferrer"
            className="rounded-md border border-input px-4 py-2 text-sm font-medium"
          >
            Navigate with Waze
          </a>
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">About this event</h2>
        <p className="leading-relaxed text-muted-foreground">
          {event.description || "No description available."}
        </p>
      </section>
      {event.status === "COMPLETED" && event.postEventDescription && (
        <section className="space-y-2 rounded-lg border border-border bg-card p-5">
          <h2 className="text-xl font-semibold">After the event</h2>
          <p className="leading-relaxed text-muted-foreground">{event.postEventDescription}</p>
        </section>
      )}
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Photos</h2>
        <PhotoGallery photos={event.photos} fallbackAlt={event.title} />
        {canManage && (
          <PhotoManager
            entityType="events"
            entityId={event.id}
            photos={event.photos}
            onChanged={load}
            fallbackAlt={event.title}
          />
        )}
      </section>
    </article>
  );
}
