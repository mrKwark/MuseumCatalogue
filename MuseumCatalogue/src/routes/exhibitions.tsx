import { hasPermission } from "../lib/permissions";
import { createFileRoute, Link, Outlet, useLocation } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Exhibition } from "../models/Exhibition";
import { MuseumStorageService } from "../services/MuseumStorageService";
import { ValidationService } from "../services/ValidationService";
import { useAuth } from "../lib/auth";

export const Route = createFileRoute("/exhibitions")({
  head: () => ({ meta: [{ title: "Exhibitions — Museum Catalogue" }] }),
  component: ExhibitionsPage,
});

type FormState = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  hall: string;
  curator: string;
  museumId: string;
  description: string;
};

const empty: FormState = {
  id: "",
  name: "",
  startDate: "",
  endDate: "",
  hall: "",
  curator: "",
  museumId: "",
  description: "",
};

function ExhibitionsPage() {
  const location = useLocation();
  const user = useAuth();
  const canManage = hasPermission(user.role, "catalogue.update");
  const [items, setItems] = useState<Exhibition[]>([]);
  const [museums, setMuseums] = useState<{ id: string; name: string }[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    void Promise.all([MuseumStorageService.getExhibitions(), MuseumStorageService.getMuseums()])
      .then(([exhibitions, museumItems]) => {
        setItems(exhibitions);
        setMuseums(museumItems.map((museum) => ({ id: museum.id, name: museum.name })));
      })
      .catch((error) => setErrors([error.message]));
  }, []);

  if (location.pathname !== "/exhibitions") return <Outlet />;

  function openAdd() {
    if (!canManage) {
      setErrors(["Please sign in as a curator to add an exhibition."]);
      return;
    }
    setForm(empty);
    setEditing(null);
    setErrors([]);
    setShowForm(true);
  }
  function openEdit(e: Exhibition) {
    if (!canManage) {
      setErrors(["Please sign in as a curator to edit an exhibition."]);
      return;
    }
    setForm({
      id: e.id,
      name: e.name,
      startDate: e.startDate,
      endDate: e.endDate,
      hall: e.hall,
      curator: e.curator,
      museumId: e.museumId ?? "",
      description: e.description,
    });
    setEditing(e.id);
    setErrors([]);
    setShowForm(true);
  }
  async function save() {
    if (!canManage) {
      setErrors(["Authentication required. Curators can create and edit catalogue records."]);
      return;
    }
    const errs = ValidationService.validateExhibition(form);
    if (errs.length) {
      setErrors(errs);
      return;
    }
    const ex = new Exhibition(
      editing ?? MuseumStorageService.generateId("ex"),
      form.name,
      form.startDate,
      form.endDate,
      form.hall,
      form.curator,
      form.museumId,
      form.description,
    );
    ex.photos = editing ? (items.find((item) => item.id === editing)?.photos ?? []) : [];
    try {
      if (editing) await MuseumStorageService.updateExhibition(ex);
      else await MuseumStorageService.addExhibition(ex);
      setItems(await MuseumStorageService.getExhibitions());
      setShowForm(false);
    } catch (error) {
      setErrors([(error as Error).message]);
    }
  }
  async function remove(id: string) {
    if (!window.confirm("Delete this exhibition? This cannot be undone.")) return;
    try {
      await MuseumStorageService.deleteExhibition(id);
      setItems(await MuseumStorageService.getExhibitions());
    } catch (error) {
      setErrors([(error as Error).message]);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <h2 className="text-3xl font-bold">Exhibitions</h2>
        {canManage && (
          <button
            onClick={openAdd}
            className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90"
          >
            + Add exhibition
          </button>
        )}
      </header>

      {showForm && (
        <div className="bg-card border border-border rounded-lg p-6 space-y-4">
          <h3 className="text-lg font-semibold">
            {editing ? "Edit exhibition" : "New exhibition"}
          </h3>
          {errors.length > 0 && (
            <ul className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded p-3 space-y-1">
              {errors.map((e, i) => (
                <li key={i}>• {e}</li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
            <Field label="Hall" value={form.hall} onChange={(v) => setForm({ ...form, hall: v })} />
            <Field
              label="Start date"
              value={form.startDate}
              onChange={(v) => setForm({ ...form, startDate: v })}
              type="date"
            />
            <Field
              label="End date"
              value={form.endDate}
              onChange={(v) => setForm({ ...form, endDate: v })}
              type="date"
            />
            <Field
              label="Curator"
              value={form.curator}
              onChange={(v) => setForm({ ...form, curator: v })}
            />
            <SelectField
              label="Museum"
              value={form.museumId}
              onChange={(v) => setForm({ ...form, museumId: v })}
              options={[
                { value: "", label: "Museum not specified" },
                ...museums.map((m) => ({ value: m.id, label: m.name })),
              ]}
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Description</label>
            <textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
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
        <p className="text-muted-foreground">No exhibitions yet.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((e) => (
            <article
              key={e.id}
              className="group relative bg-card border border-border rounded-lg p-5 space-y-2 transition-colors hover:border-primary/50"
            >
              <Link
                to="/exhibitions/$exhibitionId"
                params={{ exhibitionId: e.id }}
                aria-label={`Open ${e.name}`}
                className="absolute inset-0 z-10 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <h4 className="relative z-10 font-semibold text-primary underline">{e.name}</h4>
              <span className="relative z-10 text-xs text-primary underline">View details</span>
              <p className="text-xs text-muted-foreground">
                {e.hall} · curated by {e.curator}
              </p>
              <p className="text-sm">
                Museum: {museums.find((m) => m.id === e.museumId)?.name ?? "Museum not specified"}
              </p>
              <p className="text-sm">
                {e.startDate} → {e.endDate}
              </p>
              {e.description && <p className="text-xs text-muted-foreground">{e.description}</p>}
              <div className="relative z-20 flex gap-2 pt-2">
                {canManage && (
                  <button
                    onClick={() => openEdit(e)}
                    className="px-3 py-1 rounded border border-input text-xs"
                  >
                    Edit
                  </button>
                )}
                {hasPermission(user.role, "catalogue.delete") && (
                  <button
                    onClick={() => remove(e.id)}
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

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div>
      <label className="block text-sm font-medium mb-1">{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-2 border border-input rounded-md text-sm bg-background"
      >
        <option value="">— Select —</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
