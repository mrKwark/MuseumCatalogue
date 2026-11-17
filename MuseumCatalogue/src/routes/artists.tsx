import { hasPermission } from "../lib/permissions";
import { createFileRoute, Link, Outlet, useLocation } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Artist } from "../models/Artist";
import { MuseumStorageService } from "../services/MuseumStorageService";
import { ValidationService } from "../services/ValidationService";
import { useAuth } from "../lib/auth";

export const Route = createFileRoute("/artists")({
  head: () => ({ meta: [{ title: "Artists — Museum Catalogue" }] }),
  component: ArtistsPage,
});

type FormState = {
  id: string;
  fullName: string;
  country: string;
  birthYear: string;
  artStyle: string;
  biography: string;
};

const empty: FormState = {
  id: "",
  fullName: "",
  country: "",
  birthYear: "",
  artStyle: "",
  biography: "",
};

function ArtistsPage() {
  const location = useLocation();
  const user = useAuth();
  const canManage = hasPermission(user.role, "catalogue.update");
  const [items, setItems] = useState<Artist[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    void MuseumStorageService.getArtists()
      .then(setItems)
      .catch((error) => setErrors([error.message]));
  }, []);

  if (location.pathname !== "/artists") return <Outlet />;

  function openAdd() {
    if (!canManage) {
      setErrors(["Please sign in as a curator to add an artist."]);
      return;
    }
    setForm(empty);
    setEditing(null);
    setErrors([]);
    setShowForm(true);
  }
  function openEdit(a: Artist) {
    if (!canManage) {
      setErrors(["Please sign in as a curator to edit an artist."]);
      return;
    }
    setForm({
      id: a.id,
      fullName: a.fullName,
      country: a.country,
      birthYear: String(a.birthYear),
      artStyle: a.artStyle,
      biography: a.biography,
    });
    setEditing(a.id);
    setErrors([]);
    setShowForm(true);
  }
  async function save() {
    if (!canManage) {
      setErrors(["Authentication required. Curators can create and edit catalogue records."]);
      return;
    }
    const errs = ValidationService.validateArtist(form);
    if (errs.length) {
      setErrors(errs);
      return;
    }
    const artist = new Artist(
      editing ?? MuseumStorageService.generateId("ar"),
      form.fullName,
      form.country,
      Number(form.birthYear),
      form.artStyle,
      form.biography,
    );
    artist.photos = editing ? (items.find((item) => item.id === editing)?.photos ?? []) : [];
    try {
      if (editing) await MuseumStorageService.updateArtist(artist);
      else await MuseumStorageService.addArtist(artist);
      setItems(await MuseumStorageService.getArtists());
      setShowForm(false);
    } catch (error) {
      setErrors([(error as Error).message]);
    }
  }
  async function remove(id: string) {
    if (!window.confirm("Delete this artist? This cannot be undone.")) return;
    try {
      await MuseumStorageService.deleteArtist(id);
      setItems(await MuseumStorageService.getArtists());
    } catch (error) {
      setErrors([(error as Error).message]);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <h2 className="text-3xl font-bold">Artists</h2>
        {canManage && (
          <button
            onClick={openAdd}
            className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90"
          >
            + Add artist
          </button>
        )}
      </header>

      {showForm && (
        <div className="bg-card border border-border rounded-lg p-6 space-y-4">
          <h3 className="text-lg font-semibold">{editing ? "Edit artist" : "New artist"}</h3>
          {errors.length > 0 && (
            <ul className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded p-3 space-y-1">
              {errors.map((e, i) => (
                <li key={i}>• {e}</li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field
              label="Full name"
              value={form.fullName}
              onChange={(v) => setForm({ ...form, fullName: v })}
            />
            <Field
              label="Country"
              value={form.country}
              onChange={(v) => setForm({ ...form, country: v })}
            />
            <Field
              label="Birth year"
              value={form.birthYear}
              onChange={(v) => setForm({ ...form, birthYear: v })}
              type="number"
            />
            <Field
              label="Art style"
              value={form.artStyle}
              onChange={(v) => setForm({ ...form, artStyle: v })}
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Biography</label>
            <textarea
              value={form.biography}
              onChange={(e) => setForm({ ...form, biography: e.target.value })}
              className="w-full px-3 py-2 border border-input rounded-md text-sm bg-background"
              rows={3}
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
              onClick={save}
              className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium"
            >
              Save
            </button>
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <p className="text-muted-foreground">No artists yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm border border-border rounded-lg overflow-hidden">
            <thead className="bg-muted text-left">
              <tr>
                <th className="px-4 py-2">Name</th>
                <th className="px-4 py-2">Country</th>
                <th className="px-4 py-2">Born</th>
                <th className="px-4 py-2">Style</th>
                <th className="px-4 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((a) => (
                <tr key={a.id} className="border-t border-border">
                  <td className="px-4 py-2 font-medium">
                    <Link
                      to="/artists/$artistId"
                      params={{ artistId: a.id }}
                      className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {a.fullName}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <Link
                      to="/artists/$artistId"
                      params={{ artistId: a.id }}
                      className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      View details
                    </Link>
                  </td>
                  <td className="px-4 py-2">{a.country}</td>
                  <td className="px-4 py-2">{a.birthYear}</td>
                  <td className="px-4 py-2">{a.artStyle}</td>
                  <td className="px-4 py-2 text-right space-x-2">
                    {canManage && (
                      <button
                        onClick={() => openEdit(a)}
                        className="px-3 py-1 rounded border border-input text-xs"
                      >
                        Edit
                      </button>
                    )}
                    {hasPermission(user.role, "catalogue.delete") && (
                      <button
                        onClick={() => remove(a.id)}
                        className="px-3 py-1 rounded bg-destructive text-destructive-foreground text-xs"
                      >
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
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
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <div>
      <label className="block text-sm font-medium mb-1">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-2 border border-input rounded-md text-sm bg-background"
      />
    </div>
  );
}
