import { safeImageUrl, safeWebUrl } from "../lib/safe-urls";
import { hasPermission } from "../lib/permissions";
import { createFileRoute, Outlet, useLocation } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Museum } from "../models/Museum";
import { MuseumStorageService } from "../services/MuseumStorageService";
import { useAuth } from "../lib/auth";
import { formatDistance, haversineDistance, useLocationState } from "../lib/location";
import { Link } from "@tanstack/react-router";

export const Route = createFileRoute("/museums")({
  head: () => ({ meta: [{ title: "Museums — Museum Catalogue" }] }),
  component: MuseumsPage,
});

type FormState = {
  id: string;
  name: string;
  location: string;
  description: string;
  country: string;
  city: string;
  address: string;
  website: string;
  image: string;
};

const empty: FormState = {
  id: "",
  name: "",
  location: "",
  description: "",
  country: "",
  city: "",
  address: "",
  website: "",
  image: "",
};

function MuseumsPage() {
  const user = useAuth();
  const location = useLocation();
  const canManage = hasPermission(user.role, "catalogue.update");
  const [items, setItems] = useState<Museum[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(empty);
  const [errors, setErrors] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const {
    location: userLocation,
    state: locationState,
    message: locationMessage,
    requestLocation,
  } = useLocationState();

  useEffect(() => {
    void MuseumStorageService.getMuseums()
      .then(setItems)
      .catch((error) => setErrors([error.message]));
  }, []);

  const nearby = useMemo(() => {
    if (!userLocation) return [];
    return items
      .map((museum) => {
        if (museum.latitude == null || museum.longitude == null) return null;
        return {
          museum,
          distance: haversineDistance(
            userLocation.latitude,
            userLocation.longitude,
            museum.latitude,
            museum.longitude,
          ),
        };
      })
      .filter((item): item is { museum: Museum; distance: number } => item !== null)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 5);
  }, [items, userLocation]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (term)
      return items.filter((museum) =>
        [museum.name, museum.location, museum.country, museum.city]
          .join(" ")
          .toLowerCase()
          .includes(term),
      );
    if (userLocation) return nearby.map((item) => item.museum);
    return items;
  }, [items, nearby, search, userLocation]);
  const distanceByMuseumId = new Map(nearby.map((item) => [item.museum.id, item.distance]));

  if (location.pathname !== "/museums") {
    return <Outlet />;
  }

  function openAdd() {
    if (!canManage) {
      setErrors(["Please sign in as a curator to add a museum."]);
      return;
    }
    setForm(empty);
    setEditing(null);
    setErrors([]);
    setShowForm(true);
  }

  function openEdit(museum: Museum) {
    if (!canManage) {
      setErrors(["Please sign in as a curator to edit a museum."]);
      return;
    }
    setForm({
      id: museum.id,
      name: museum.name,
      location: museum.location,
      description: museum.description,
      country: museum.country,
      city: museum.city,
      address: museum.address,
      website: museum.website,
      image: museum.image,
    });
    setEditing(museum.id);
    setErrors([]);
    setShowForm(true);
  }

  async function save() {
    if (!canManage) {
      setErrors(["Authentication required. Curators can create and edit catalogue records."]);
      return;
    }
    if (!form.name.trim() || !form.location.trim()) {
      setErrors(["Museum name and location are required."]);
      return;
    }

    const museum = new Museum(
      editing ?? MuseumStorageService.generateId("mu"),
      form.name,
      form.location,
      form.description,
      form.country,
      form.city,
      form.address,
      form.website,
      form.image,
      editing ? (undefined as never) : new Date().toISOString(),
      new Date().toISOString(),
    );
    museum.photos = editing ? (items.find((item) => item.id === editing)?.photos ?? []) : [];

    try {
      if (editing) await MuseumStorageService.updateMuseum(museum);
      else await MuseumStorageService.addMuseum(museum);
      setItems(await MuseumStorageService.getMuseums());
      setShowForm(false);
    } catch (error) {
      setErrors([(error as Error).message]);
    }
  }

  async function remove(id: string) {
    if (!hasPermission(user.role, "catalogue.delete")) {
      setErrors(["Only a senior curator can delete museums."]);
      return;
    }
    if (!window.confirm("Delete this museum? This cannot be undone.")) return;
    try {
      await MuseumStorageService.deleteMuseum(id);
      setItems(await MuseumStorageService.getMuseums());
    } catch (error) {
      setErrors([(error as Error).message]);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-3xl font-bold">Museums</h2>
        {canManage && (
          <button
            onClick={openAdd}
            className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90"
          >
            + Add museum
          </button>
        )}
      </header>

      <div className="flex flex-wrap gap-3">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search museums..."
          className="px-3 py-2 border border-input rounded-md text-sm bg-background flex-1 min-w-[220px]"
        />
      </div>
      {locationMessage && (
        <p role="status" className="text-sm text-muted-foreground">
          {locationMessage}
        </p>
      )}
      {!userLocation && locationState !== "loading" && (
        <button
          type="button"
          onClick={requestLocation}
          className="text-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Use my location to show nearby museums
        </button>
      )}
      {userLocation && !search.trim() && (
        <p className="text-sm text-muted-foreground">Showing the 5 nearest museums.</p>
      )}
      {locationState === "loading" && (
        <p role="status" className="text-sm text-muted-foreground">
          Getting your location...
        </p>
      )}

      {showForm && (
        <div className="bg-card border border-border rounded-lg p-6 space-y-4">
          <h3 className="text-lg font-semibold">{editing ? "Edit museum" : "New museum"}</h3>
          {errors.length > 0 && (
            <ul className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded p-3 space-y-1">
              {errors.map((error, index) => (
                <li key={index}>• {error}</li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field
              label="Name"
              value={form.name}
              onChange={(value) => setForm({ ...form, name: value })}
            />
            <Field
              label="Location"
              value={form.location}
              onChange={(value) => setForm({ ...form, location: value })}
            />
            <Field
              label="Country"
              value={form.country}
              onChange={(value) => setForm({ ...form, country: value })}
            />
            <Field
              label="City"
              value={form.city}
              onChange={(value) => setForm({ ...form, city: value })}
            />
            <Field
              label="Address"
              value={form.address}
              onChange={(value) => setForm({ ...form, address: value })}
            />
            <Field
              label="Website"
              value={form.website}
              onChange={(value) => setForm({ ...form, website: value })}
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Description</label>
            <textarea
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              rows={4}
              className="w-full px-3 py-2 border border-input rounded-md text-sm bg-background"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Image URL</label>
            <input
              value={form.image}
              onChange={(event) => setForm({ ...form, image: event.target.value })}
              className="w-full px-3 py-2 border border-input rounded-md text-sm bg-background"
            />
          </div>
          <div className="flex gap-2 justify-end">
            <button
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-md border border-input text-sm"
            >
              Cancel
            </button>
            <button
              onClick={() => void save()}
              className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium"
            >
              Save
            </button>
          </div>
        </div>
      )}

      {visible.length === 0 ? (
        <p className="text-muted-foreground">No museums match your search.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visible.map((museum) => (
            <article
              key={museum.id}
              className="group relative bg-card border border-border rounded-lg p-5 space-y-3 transition-colors hover:border-primary/50"
            >
              <Link
                to="/museums/$museumId"
                params={{ museumId: museum.id }}
                aria-label={`Open ${museum.name}`}
                className="absolute inset-0 z-10 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {museum.image && (
                <img
                  src={safeImageUrl(museum.image)}
                  alt={museum.name}
                  className="h-40 w-full rounded-md object-cover"
                />
              )}
              <div>
                <h3 className="text-xl font-semibold">{museum.name}</h3>
                <p className="text-sm text-muted-foreground">
                  {museum.location}
                  {distanceByMuseumId.has(museum.id) &&
                    ` · ${formatDistance(distanceByMuseumId.get(museum.id) ?? 0)}`}
                </p>
              </div>
              <p className="text-sm text-muted-foreground">
                {museum.description || "No description available."}
              </p>
              <div className="text-sm space-y-1">
                {museum.city && (
                  <p>
                    <span className="font-medium">City:</span> {museum.city}
                  </p>
                )}
                {museum.country && (
                  <p>
                    <span className="font-medium">Country:</span> {museum.country}
                  </p>
                )}
                {museum.address && (
                  <p>
                    <span className="font-medium">Address:</span> {museum.address}
                  </p>
                )}
                {museum.website && (
                  <a
                    href={safeWebUrl(museum.website)}
                    target="_blank"
                    rel="noreferrer"
                    className="relative z-20 text-primary underline inline-block"
                  >
                    Visit website
                  </a>
                )}
              </div>
              <div className="relative z-20 flex gap-2 pt-2">
                <span className="px-3 py-1 rounded border border-input text-xs">View details</span>
                {canManage && (
                  <button
                    onClick={() => openEdit(museum)}
                    className="px-3 py-1 rounded border border-input text-xs"
                  >
                    Edit
                  </button>
                )}
                {hasPermission(user.role, "catalogue.delete") && (
                  <button
                    onClick={() => remove(museum.id)}
                    className="px-3 py-1 rounded bg-destructive text-destructive-foreground text-xs"
                  >
                    Delete
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label className="block text-sm font-medium mb-1">{label}</label>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full px-3 py-2 border border-input rounded-md text-sm bg-background"
      />
    </div>
  );
}
