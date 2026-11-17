import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { MuseumStorageService } from "../services/MuseumStorageService";
import type { Artwork } from "../models/Artwork";
import type { Artist } from "../models/Artist";
import type { Exhibition } from "../models/Exhibition";
import type { Museum } from "../models/Museum";
import type { Event } from "../models/Event";
import { ageRestrictionLabel } from "../models/Event";
import {
  formatDistance,
  haversineDistance,
  useLocationState,
  type UserLocation,
} from "../lib/location";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Dashboard — Museum Catalogue" },
      { name: "description", content: "Overview of museum collection." },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const [error, setError] = useState("");
  const [museums, setMuseums] = useState<Museum[]>([]);
  const [artworks, setArtworks] = useState<Artwork[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [exhibitions, setExhibitions] = useState<Exhibition[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const {
    location: userLocation,
    state: locationState,
    message: locationMessage,
    requestLocation,
  } = useLocationState();

  useEffect(() => {
    void Promise.all([
      MuseumStorageService.getMuseums(),
      MuseumStorageService.getArtworks(),
      MuseumStorageService.getArtists(),
      MuseumStorageService.getExhibitions(),
      MuseumStorageService.getEvents(),
    ])
      .then(([museumItems, artworkItems, artistItems, exhibitionItems, eventItems]) => {
        setMuseums(museumItems);
        setArtworks(artworkItems);
        setArtists(artistItems);
        setExhibitions(exhibitionItems);
        setEvents(eventItems);
      })
      .catch((reason) =>
        setError(reason instanceof Error ? reason.message : "The dashboard could not be loaded."),
      );
  }, []);

  // Group artworks by category
  const byCategory = artworks.reduce<Record<string, number>>(
    (acc, a) => {
      acc[a.category] = (acc[a.category] ?? 0) + 1;
      return acc;
    },
    Object.create(null) as Record<string, number>,
  );

  const nearbyMuseums = userLocation
    ? museums
        .map((museum) => withDistance(museum, museum.latitude, museum.longitude, userLocation))
        .filter((item): item is NearbyMuseum => item !== null)
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 5)
    : [];
  const museumById = new Map(museums.map((museum) => [museum.id, museum]));
  const nearbyEvents = userLocation
    ? events
        .filter((event) => event.status === "ACTIVE" || event.status === "PLANNED")
        .map((event) => {
          const museum = event.museumId ? museumById.get(event.museumId) : undefined;
          const latitude = event.locationType === "MUSEUM" ? museum?.latitude : event.latitude;
          const longitude = event.locationType === "MUSEUM" ? museum?.longitude : event.longitude;
          return withDistance(event, latitude, longitude, userLocation, museum);
        })
        .filter((item): item is NearbyEvent => item !== null)
        .sort((a, b) => {
          const statusPriority = (status: Event["status"]) => (status === "ACTIVE" ? 0 : 1);
          return (
            statusPriority(a.event.status) - statusPriority(b.event.status) ||
            Date.parse(a.event.startDateTime) - Date.parse(b.event.startDateTime) ||
            a.distance - b.distance
          );
        })
        .slice(0, 5)
    : [];

  return (
    <div className="space-y-8">
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <header>
        <h2 className="text-3xl font-bold">Dashboard</h2>
        <p className="text-muted-foreground mt-1">Overview of the museum collection.</p>
      </header>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-5">
        <StatCard to="/museums" label="Museums" value={museums.length} />
        <StatCard to="/artworks" label="Artworks" value={artworks.length} />
        <StatCard to="/artists" label="Artists" value={artists.length} />
        <StatCard to="/exhibitions" label="Exhibitions" value={exhibitions.length} />
        <StatCard to="/events" label="Events" value={events.length} />
      </section>

      <section>
        <h3 className="text-xl font-semibold mb-3">Artworks by category</h3>
        {Object.keys(byCategory).length === 0 ? (
          <p className="text-muted-foreground">No artworks yet.</p>
        ) : (
          <ul className="space-y-2">
            {Object.entries(byCategory).map(([cat, n]) => (
              <li key={cat} className="flex items-center gap-3">
                <span className="w-32 font-medium">{cat}</span>
                <div className="flex-1 h-3 bg-secondary rounded">
                  <div
                    className="h-3 bg-primary rounded"
                    style={{ width: `${Math.min(100, (n / artworks.length) * 100)}%` }}
                  />
                </div>
                <span className="w-8 text-right text-sm">{n}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-4" aria-labelledby="nearby-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 id="nearby-heading" className="text-xl font-semibold">
              Nearby Museums &amp; Events
            </h3>
            <p className="text-sm text-muted-foreground">
              Discover current and upcoming places near you.
            </p>
          </div>
          <button
            type="button"
            onClick={requestLocation}
            disabled={locationState === "loading"}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-70"
          >
            {locationState === "loading" ? "Getting your location..." : "Use my location"}
          </button>
        </div>

        {locationMessage && (
          <p role="status" className="text-sm text-muted-foreground">
            {locationMessage}
          </p>
        )}
        {locationState === "idle" && (
          <p className="text-sm text-muted-foreground">
            Allow location access to see approximate distances to nearby catalogue entries.
          </p>
        )}
        {locationState === "ready" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <NearbyMuseums museums={nearbyMuseums} />
            <NearbyEvents events={nearbyEvents} />
          </div>
        )}
      </section>
    </div>
  );
}

type NearbyMuseum = { museum: Museum; distance: number };
type NearbyEvent = { event: Event; distance: number; museum?: Museum };

function withDistance<T extends Museum | Event>(
  entity: T,
  latitude: number | null | undefined,
  longitude: number | null | undefined,
  userLocation: UserLocation,
  museum?: Museum,
): (T extends Museum ? NearbyMuseum : NearbyEvent) | null {
  if (latitude == null || longitude == null) return null;
  const distance = haversineDistance(
    userLocation.latitude,
    userLocation.longitude,
    latitude,
    longitude,
  );
  return (
    "name" in entity ? { museum: entity, distance } : { event: entity, distance, museum }
  ) as T extends Museum ? NearbyMuseum : NearbyEvent;
}

function NearbyMuseums({ museums }: { museums: NearbyMuseum[] }) {
  return (
    <div className="space-y-3">
      <h4 className="font-semibold">Museums near you</h4>
      {museums.length === 0 ? (
        <p className="text-sm text-muted-foreground">No nearby museums found.</p>
      ) : (
        <div className="grid gap-3">
          {museums.map(({ museum, distance }) => (
            <article
              key={museum.id}
              className="relative rounded-lg border border-border bg-card p-4"
            >
              <Link
                to="/museums/$museumId"
                params={{ museumId: museum.id }}
                aria-label={`Open ${museum.name}`}
                className="absolute inset-0 z-10 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <div className="flex items-start justify-between gap-3">
                <h5 className="relative z-10 font-medium text-primary underline-offset-4 group-hover:underline">
                  {museum.name}
                </h5>
                <span className="shrink-0 text-sm text-muted-foreground">
                  {formatDistance(distance)}
                </span>
              </div>
              <p className="relative z-10 mt-1 text-sm text-muted-foreground">
                {[museum.city, museum.country].filter(Boolean).join(", ") || museum.location}
              </p>
              <span className="relative z-10 mt-3 inline-block text-sm text-primary underline">
                View details
              </span>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function NearbyEvents({ events }: { events: NearbyEvent[] }) {
  return (
    <div className="space-y-3">
      <h4 className="font-semibold">Events near you</h4>
      {events.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No upcoming events with location data were found.
        </p>
      ) : (
        <div className="grid gap-3">
          {events.map(({ event, distance, museum }) => (
            <article
              key={event.id}
              className="relative rounded-lg border border-border bg-card p-4"
            >
              <Link
                to="/events/$eventId"
                params={{ eventId: event.id }}
                aria-label={`Open ${event.title}`}
                className="absolute inset-0 z-10 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h5 className="relative z-10 font-medium text-primary underline">
                    {event.title}
                  </h5>
                  <p className="text-xs font-medium text-primary">
                    {event.status === "ACTIVE" ? "Active" : "Planned"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {ageRestrictionLabel(event.ageRestriction)}
                  </p>
                </div>
                <span className="shrink-0 text-sm text-muted-foreground">
                  {formatDistance(distance)}
                </span>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                {new Date(event.startDateTime).toLocaleString()} —{" "}
                {new Date(event.endDateTime).toLocaleString()}
              </p>
              <p className="text-sm text-muted-foreground">
                {(museum?.name ??
                  [event.venueName, event.city, event.country].filter(Boolean).join(", ")) ||
                  "Location available on event details"}
              </p>
              <span className="relative z-10 mt-3 inline-block text-sm text-primary underline">
                View event
              </span>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function StatCard({
  to,
  label,
  value,
}: {
  to: "/museums" | "/artworks" | "/artists" | "/exhibitions" | "/events";
  label: string;
  value: number;
}) {
  return (
    <Link
      to={to}
      className="group cursor-pointer rounded-lg border border-border bg-card p-6 shadow-sm transition-colors hover:border-primary/50 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="text-4xl font-bold mt-2">{value}</div>
    </Link>
  );
}
