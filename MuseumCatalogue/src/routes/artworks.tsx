import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Artwork } from "../models/Artwork";
import { Artist } from "../models/Artist";
import { Exhibition } from "../models/Exhibition";
import { MuseumStorageService } from "../services/MuseumStorageService";
import { ValidationService } from "../services/ValidationService";
import { useAuth } from "../lib/auth";

export const Route = createFileRoute("/artworks")({
  head: () => ({ meta: [{ title: "Artworks — Museum Catalogue" }] }),
  component: ArtworksPage,
});

type FormState = {
  id: string;
  title: string;
  artistId: string;
  category: string;
  yearCreated: string;
  estimatedValue: string;
  condition: string;
  location: string;
  exhibitionId: string;
  description: string;
};

const empty: FormState = {
  id: "", title: "", artistId: "", category: "", yearCreated: "",
  estimatedValue: "", condition: "", location: "", exhibitionId: "", description: "",
};

function ArtworksPage() {
  const user = useAuth();
  const [items, setItems] = useState<Artwork[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [exhibitions, setExhibitions] = useState<Exhibition[]>([]);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const [search, setSearch] = useState("");
  const [filterCat, setFilterCat] = useState("");

  useEffect(() => {
    void Promise.all([MuseumStorageService.getArtworks(), MuseumStorageService.getArtists(), MuseumStorageService.getExhibitions()])
      .then(([artworks, artistItems, exhibitionItems]) => { setItems(artworks); setArtists(artistItems); setExhibitions(exhibitionItems); })
      .catch((error) => setErrors([error.message]));
  }, []);

  const categories = useMemo(
    () => Array.from(new Set(items.map((a) => a.category))).filter(Boolean),
    [items],
  );

  const visible = useMemo(
    () => MuseumStorageService.searchArtworks(items, search || undefined, filterCat || undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [search, filterCat, items],
  );

  function openAdd() {
    setForm(empty);
    setEditing(null);
    setErrors([]);
    setShowForm(true);
  }

  function openEdit(a: Artwork) {
    setForm({
      id: a.id, title: a.title, artistId: a.artistId, category: a.category,
      yearCreated: String(a.yearCreated), estimatedValue: String(a.estimatedValue),
      condition: a.condition, location: a.location,
      exhibitionId: a.exhibitionId, description: a.description,
    });
    setEditing(a.id);
    setErrors([]);
    setShowForm(true);
  }

  async function save() {
    const errs = ValidationService.validateArtwork(form);
    if (errs.length) { setErrors(errs); return; }
    const artwork = new Artwork(
      editing ?? MuseumStorageService.generateId("aw"),
      form.title, form.artistId, form.category,
      Number(form.yearCreated), Number(form.estimatedValue),
      form.condition, form.location, form.exhibitionId, form.description,
    );
    try {
      if (editing) await MuseumStorageService.updateArtwork(artwork);
      else await MuseumStorageService.addArtwork(artwork);
      setItems(await MuseumStorageService.getArtworks());
      setShowForm(false);
    } catch (error) { setErrors([(error as Error).message]); }
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this artwork? This cannot be undone.")) return;
    try { await MuseumStorageService.deleteArtwork(id); setItems(await MuseumStorageService.getArtworks()); }
    catch (error) { setErrors([(error as Error).message]); }
  }

  const artistName = (id: string) => artists.find((a) => a.id === id)?.fullName ?? "—";
  const exhibitionName = (id: string) => exhibitions.find((e) => e.id === id)?.name ?? "—";

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-3xl font-bold">Artworks</h2>
        <button onClick={openAdd} className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90">
          + Add artwork
        </button>
      </header>

      <div className="flex flex-wrap gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by title..."
          className="px-3 py-2 border border-input rounded-md text-sm bg-background flex-1 min-w-[200px]"
        />
        <select
          value={filterCat}
          onChange={(e) => setFilterCat(e.target.value)}
          className="px-3 py-2 border border-input rounded-md text-sm bg-background"
        >
          <option value="">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      {showForm && (
        <div className="bg-card border border-border rounded-lg p-6 space-y-4">
          <h3 className="text-lg font-semibold">{editing ? "Edit artwork" : "New artwork"}</h3>
          {errors.length > 0 && (
            <ul className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded p-3 space-y-1">
              {errors.map((e, i) => <li key={i}>• {e}</li>)}
            </ul>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Title" value={form.title} onChange={(v) => setForm({ ...form, title: v })} />
            <SelectField label="Artist" value={form.artistId} onChange={(v) => setForm({ ...form, artistId: v })}
              options={artists.map((a) => ({ value: a.id, label: a.fullName }))} />
            <Field label="Category" value={form.category} onChange={(v) => setForm({ ...form, category: v })} />
            <Field label="Year created" value={form.yearCreated} onChange={(v) => setForm({ ...form, yearCreated: v })} type="number" />
            <Field label="Estimated value" value={form.estimatedValue} onChange={(v) => setForm({ ...form, estimatedValue: v })} type="number" />
            <Field label="Condition" value={form.condition} onChange={(v) => setForm({ ...form, condition: v })} />
            <Field label="Location" value={form.location} onChange={(v) => setForm({ ...form, location: v })} />
            <SelectField label="Exhibition" value={form.exhibitionId} onChange={(v) => setForm({ ...form, exhibitionId: v })}
              options={[{ value: "", label: "— None —" }, ...exhibitions.map((e) => ({ value: e.id, label: e.name }))]} />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Description</label>
            <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full px-3 py-2 border border-input rounded-md text-sm bg-background" rows={3} />
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowForm(false)} className="px-4 py-2 rounded-md border border-input text-sm">Cancel</button>
            <button onClick={save} className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium">Save</button>
          </div>
        </div>
      )}

      {visible.length === 0 ? (
        <p className="text-muted-foreground">No artworks match your search.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visible.map((a) => (
            <article key={a.id} className="bg-card border border-border rounded-lg p-5 space-y-2">
              <h4 className="font-semibold">{a.title}</h4>
              <p className="text-xs text-muted-foreground">{a.category} · {a.yearCreated}</p>
              <p className="text-sm">Artist: {artistName(a.artistId)}</p>
              <p className="text-sm">Exhibition: {exhibitionName(a.exhibitionId)}</p>
              <p className="text-sm">Condition: {a.condition} · {a.location}</p>
              <p className="text-sm">Value: ${a.estimatedValue.toLocaleString()}</p>
              {a.description && <p className="text-xs text-muted-foreground">{a.description}</p>}
              <div className="flex gap-2 pt-2">
                <button onClick={() => openEdit(a)} className="px-3 py-1 rounded border border-input text-xs">Edit</button>
                {user.role === "senior_curator" && <button onClick={() => remove(a.id)} className="px-3 py-1 rounded bg-destructive text-destructive-foreground text-xs">Delete</button>}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function Field({ label, value, onChange, type = "text" }: { label: string; value: string; onChange: (v: string) => void; type?: string }) {
  return (
    <div>
      <label className="block text-sm font-medium mb-1">{label}</label>
      <input type={type} value={value} onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-2 border border-input rounded-md text-sm bg-background" />
    </div>
  );
}

function SelectField({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <div>
      <label className="block text-sm font-medium mb-1">{label}</label>
      <select value={value} onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-2 border border-input rounded-md text-sm bg-background">
        <option value="">— Select —</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}
