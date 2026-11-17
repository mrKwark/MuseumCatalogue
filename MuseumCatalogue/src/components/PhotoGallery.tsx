import { safeImageUrl } from "../lib/safe-urls";
import { useAuth } from "../lib/auth";
import { hasPermission } from "../lib/permissions";
import { useEffect, useState } from "react";
import type { Photo } from "../models/Photo";
import { MuseumStorageService } from "../services/MuseumStorageService";

export function PhotoGallery({ photos, fallbackAlt }: { photos: Photo[]; fallbackAlt: string }) {
  const [selected, setSelected] = useState<Photo | null>(null);
  useEffect(() => {
    if (!selected) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [selected]);
  if (photos.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-border p-6 text-sm text-muted-foreground">
        No photos available.
      </div>
    );
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {photos.map((photo) => (
          <button
            key={photo.id}
            type="button"
            onClick={() => setSelected(photo)}
            className="overflow-hidden rounded-md border border-border bg-muted text-left"
          >
            <img
              src={safeImageUrl(photo.url)}
              alt={photo.alt || fallbackAlt}
              className="aspect-[4/3] w-full object-cover transition-transform hover:scale-105"
            />
          </button>
        ))}
      </div>
      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photo preview"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setSelected(null)}
        >
          <img
            src={safeImageUrl(selected.url)}
            alt={selected.alt || fallbackAlt}
            className="max-h-[90vh] max-w-full rounded-lg object-contain"
          />
        </div>
      )}
    </>
  );
}

export function PhotoManager({
  entityType,
  entityId,
  photos,
  onChanged,
  fallbackAlt,
}: {
  entityType: "museums" | "artworks" | "artists" | "exhibitions" | "events";
  entityId: string;
  photos: Photo[];
  onChanged: () => Promise<void>;
  fallbackAlt: string;
}) {
  const user = useAuth();
  const canUpload = hasPermission(user.role, "photos.upload");
  const canDelete = hasPermission(user.role, "photos.delete");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [previews, setPreviews] = useState<string[]>([]);
  async function upload(files: FileList | null) {
    if (!canUpload || !files?.length) return;
    setError("");
    const previewUrls = Array.from(files).map((file) => URL.createObjectURL(file));
    setPreviews(previewUrls);
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        await MuseumStorageService.uploadPhoto(entityType, entityId, file, `${fallbackAlt} photo`);
      }
      await onChanged();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      previewUrls.forEach((url) => URL.revokeObjectURL(url));
      setPreviews([]);
      setBusy(false);
    }
  }
  async function remove(photo: Photo) {
    if (!canDelete) return;
    setError("");
    try {
      await MuseumStorageService.deletePhoto(photo.id);
      await onChanged();
    } catch (reason) {
      setError((reason as Error).message);
    }
  }
  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">Photos ({photos.length}/5)</h3>
        {canUpload && (
          <label className="cursor-pointer rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
            {busy ? "Uploading..." : "Add photos"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="sr-only"
              disabled={busy || photos.length >= 5}
              onChange={(event) => void upload(event.target.files)}
            />
          </label>
        )}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {previews.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {previews.map((url) => (
            <img
              key={url}
              src={url}
              alt={`${fallbackAlt} upload preview`}
              className="aspect-[4/3] w-full rounded-md border border-border object-cover"
            />
          ))}
        </div>
      )}
      <PhotoGallery photos={photos} fallbackAlt={fallbackAlt} />
      {canDelete && photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {photos.map((photo) => (
            <button
              key={photo.id}
              type="button"
              onClick={() => void remove(photo)}
              className="rounded border border-destructive/40 px-2 py-1 text-xs text-destructive"
            >
              Remove photo
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
