import { hasPermission } from "../lib/permissions";
import { createFileRoute, Link, Outlet, useLocation } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  ageRestrictionLabel,
  EVENT_AGE_RESTRICTIONS,
  Event,
  type EventAgeRestriction,
} from "../models/Event";
import { MuseumStorageService } from "../services/MuseumStorageService";
import { useAuth } from "../lib/auth";
import { PhotoManager } from "../components/PhotoGallery";

export const Route = createFileRoute("/events")({
  head: () => ({ meta: [{ title: "Events — Museum Catalogue" }] }),
  component: EventsPage,
});

type FormState = {
  id: string;
  title: string;
  description: string;
  startDateTime: string;
  endDateTime: string;
  locationType: "MUSEUM" | "CUSTOM";
  museumId: string;
  venueName: string;
  address: string;
  city: string;
  country: string;
  postEventDescription: string;
  ageRestriction: EventAgeRestriction;
};

const empty: FormState = {
  id: "",
  title: "",
  description: "",
  startDateTime: "",
  endDateTime: "",
  locationType: "MUSEUM",
  museumId: "",
  venueName: "",
  address: "",
  city: "",
  country: "",
  postEventDescription: "",
  ageRestriction: "ALL",
};

function EventsPage() {
  const location = useLocation();
  const user = useAuth();
  const canManage = hasPermission(user.role, "catalogue.update");
  const [items, setItems] = useState<Event[]>([]);
  const [museums, setMuseums] = useState<{ id: string; name: string }[]>([]);
  const [form, setForm] = useState<FormState>(empty);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  async function reload() {
    setItems(await MuseumStorageService.getEvents());
  }
  useEffect(() => {
    void Promise.all([MuseumStorageService.getEvents(), MuseumStorageService.getMuseums()])
      .then(([events, museumItems]) => {
        setItems(events);
        setMuseums(museumItems.map((museum) => ({ id: museum.id, name: museum.name })));
      })
      .catch((error) => setErrors([error.message]));
  }, []);

  const groups = useMemo(
    () => ({
      PLANNED: items
        .filter((item) => item.status === "PLANNED")
        .sort((a, b) => Date.parse(a.startDateTime) - Date.parse(b.startDateTime)),
      ACTIVE: items.filter((item) => item.status === "ACTIVE"),
      COMPLETED: items
        .filter((item) => item.status === "COMPLETED")
        .sort((a, b) => Date.parse(b.endDateTime) - Date.parse(a.endDateTime)),
    }),
    [items],
  );

  if (location.pathname !== "/events") return <Outlet />;

  function openAdd() {
    setForm({ ...empty });
    setEditing(null);
    setErrors([]);
    setShowForm(true);
  }
  function openEdit(item: Event) {
    setForm({
      id: item.id,
      title: item.title,
      description: item.description,
      startDateTime: item.startDateTime.slice(0, 16),
      endDateTime: item.endDateTime.slice(0, 16),
      locationType: item.locationType,
      museumId: item.museumId,
      venueName: item.venueName,
      address: item.address,
      city: item.city,
      country: item.country,
      postEventDescription: item.postEventDescription,
      ageRestriction: item.ageRestriction,
    });
    setEditing(item.id);
    setErrors([]);
    setShowForm(true);
  }
  async function save() {
    if (!canManage) {
      setErrors(["Curator access is required."]);
      return;
    }
    if (!form.title.trim() || !form.startDateTime || !form.endDateTime) {
      setErrors(["Title, start date-time, and end date-time are required."]);
      return;
    }
    if (Date.parse(form.endDateTime) < Date.parse(form.startDateTime)) {
      setErrors(["End date-time must be after the start date-time."]);
      return;
    }
    if (form.locationType === "MUSEUM" && !form.museumId) {
      setErrors(["Select a museum for a museum event."]);
      return;
    }
    const item = new Event(
      editing ?? MuseumStorageService.generateId("ev"),
      form.title,
      form.description,
      new Date(form.startDateTime).toISOString(),
      new Date(form.endDateTime).toISOString(),
      form.locationType,
      form.museumId,
      form.venueName,
      form.address,
      form.city,
      form.country,
      null,
      null,
      form.postEventDescription,
      editing ? (items.find((event) => event.id === editing)?.photos ?? []) : [],
      new Date().toISOString(),
      new Date().toISOString(),
      form.ageRestriction,
    );
    try {
      if (editing) await MuseumStorageService.updateEvent(item);
      else await MuseumStorageService.addEvent(item);
      await reload();
      setShowForm(false);
    } catch (error) {
      setErrors([(error as Error).message]);
    }
  }
  async function remove(id: string) {
    if (!hasPermission(user.role, "catalogue.delete")) {
      setErrors(["Only a senior curator can delete events."]);
      return;
    }
    if (!window.confirm("Delete this event? This cannot be undone.")) return;
    try {
      await MuseumStorageService.deleteEvent(id);
      await reload();
    } catch (error) {
      setErrors([(error as Error).message]);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Events</h1>
          <p className="text-muted-foreground">Public museum events and event history.</p>
        </div>
        {canManage && (
          <button
            onClick={openAdd}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
          >
            + Add event
          </button>
        )}
      </header>
      {showForm && (
        <div className="space-y-4 rounded-lg border border-border bg-card p-6">
          <h2 className="text-lg font-semibold">{editing ? "Edit event" : "New event"}</h2>
          {errors.length > 0 && (
            <ul className="space-y-1 rounded border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field
              label="Title"
              value={form.title}
              onChange={(value) => setForm({ ...form, title: value })}
            />
            <Field
              label="Start date and time"
              type="datetime-local"
              value={form.startDateTime}
              onChange={(value) => setForm({ ...form, startDateTime: value })}
            />
            <Field
              label="End date and time"
              type="datetime-local"
              value={form.endDateTime}
              onChange={(value) => setForm({ ...form, endDateTime: value })}
            />
            <label className="text-sm font-medium">
              Location type
              <select
                value={form.locationType}
                onChange={(event) =>
                  setForm({
                    ...form,
                    locationType: event.target.value as FormState["locationType"],
                  })
                }
                className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 font-normal"
              >
                <option value="MUSEUM">Museum</option>
                <option value="CUSTOM">Custom location</option>
              </select>
            </label>
            <label className="text-sm font-medium">
              Age restriction
              <select
                value={form.ageRestriction}
                onChange={(event) =>
                  setForm({
                    ...form,
                    ageRestriction: event.target.value as EventAgeRestriction,
                  })
                }
                className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 font-normal"
              >
                {EVENT_AGE_RESTRICTIONS.map((restriction) => (
                  <option key={restriction} value={restriction}>
                    {ageRestrictionLabel(restriction)}
                  </option>
                ))}
              </select>
            </label>
            {form.locationType === "MUSEUM" ? (
              <label className="text-sm font-medium">
                Museum
                <select
                  value={form.museumId}
                  onChange={(event) => setForm({ ...form, museumId: event.target.value })}
                  className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 font-normal"
                >
                  <option value="">Select museum</option>
                  {museums.map((museum) => (
                    <option key={museum.id} value={museum.id}>
                      {museum.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <Field
                  label="Venue name"
                  value={form.venueName}
                  onChange={(value) => setForm({ ...form, venueName: value })}
                />
                <Field
                  label="Address"
                  value={form.address}
                  onChange={(value) => setForm({ ...form, address: value })}
                />
                <Field
                  label="City"
                  value={form.city}
                  onChange={(value) => setForm({ ...form, city: value })}
                />
                <Field
                  label="Country"
                  value={form.country}
                  onChange={(value) => setForm({ ...form, country: value })}
                />
              </>
            )}
          </div>
          <TextField
            label="Description"
            value={form.description}
            onChange={(value) => setForm({ ...form, description: value })}
          />
          {editing && (
            <TextField
              label="Post-event description"
              value={form.postEventDescription}
              onChange={(value) => setForm({ ...form, postEventDescription: value })}
            />
          )}
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setShowForm(false)}
              className="rounded-md border border-input px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              onClick={() => void save()}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            >
              Save
            </button>
          </div>
        </div>
      )}
      {errors.length > 0 && !showForm && <p className="text-sm text-destructive">{errors[0]}</p>}
      {(["PLANNED", "ACTIVE", "COMPLETED"] as const).map((status) => (
        <section key={status} className="space-y-3">
          <h2 className="text-xl font-semibold">
            {status === "PLANNED"
              ? "Upcoming / Planned"
              : status === "ACTIVE"
                ? "Active"
                : "Past / Completed"}
          </h2>
          {groups[status].length === 0 ? (
            <p className="text-sm text-muted-foreground">No events in this section.</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {groups[status].map((item) => (
                <article
                  key={item.id}
                  className="group relative space-y-3 rounded-lg border border-border bg-card p-5 transition-colors hover:border-primary/50"
                >
                  <Link
                    to="/events/$eventId"
                    params={{ eventId: item.id }}
                    aria-label={`Open ${item.title}`}
                    className="absolute inset-0 z-10 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="relative z-10 text-lg font-semibold text-primary underline">
                      {item.title}
                    </h3>
                    <span className="rounded-full border border-border px-2 py-1 text-xs">
                      {item.status === "PLANNED"
                        ? "Planned"
                        : item.status === "ACTIVE"
                          ? "Active"
                          : "Completed"}
                    </span>
                    <span className="rounded-full border border-border px-2 py-1 text-xs">
                      {ageRestrictionLabel(item.ageRestriction)}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {new Date(item.startDateTime).toLocaleString()} —{" "}
                    {new Date(item.endDateTime).toLocaleString()}
                  </p>
                  <p className="relative z-20 text-sm">
                    {item.locationType === "MUSEUM"
                      ? (() => {
                          const museum = museums.find((value) => value.id === item.museumId);
                          return museum ? (
                            <Link
                              to="/museums/$museumId"
                              params={{ museumId: museum.id }}
                              className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {museum.name}
                            </Link>
                          ) : (
                            "Museum"
                          );
                        })()
                      : [item.venueName, item.city, item.country].filter(Boolean).join(", ")}
                  </p>
                  {item.description && (
                    <p className="text-sm text-muted-foreground">{item.description}</p>
                  )}
                  <div className="relative z-20 flex flex-wrap gap-2">
                    <span className="rounded border border-input px-3 py-1 text-xs">
                      View details
                    </span>
                    {canManage && (
                      <button
                        onClick={() => openEdit(item)}
                        className="rounded border border-input px-3 py-1 text-xs"
                      >
                        Edit
                      </button>
                    )}
                    {hasPermission(user.role, "catalogue.delete") && (
                      <button
                        onClick={() => void remove(item.id)}
                        className="rounded bg-destructive px-3 py-1 text-xs text-destructive-foreground"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                  {editing === item.id && (
                    <PhotoManager
                      entityType="events"
                      entityId={item.id}
                      photos={item.photos}
                      onChanged={reload}
                      fallbackAlt={item.title}
                    />
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
}) {
  return (
    <label className="text-sm font-medium">
      {label}
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 font-normal"
      />
    </label>
  );
}
function TextField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 font-normal"
      />
    </label>
  );
}
