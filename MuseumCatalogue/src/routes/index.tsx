import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { MuseumStorageService } from "../services/MuseumStorageService";
import type { BaseMuseumItem } from "../models/BaseMuseumItem";
import type { Artwork } from "../models/Artwork";
import type { Artist } from "../models/Artist";
import type { Exhibition } from "../models/Exhibition";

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
  const [artworks, setArtworks] = useState<Artwork[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [exhibitions, setExhibitions] = useState<Exhibition[]>([]);

  useEffect(() => {
    void Promise.all([MuseumStorageService.getArtworks(), MuseumStorageService.getArtists(), MuseumStorageService.getExhibitions()])
      .then(([artworkItems, artistItems, exhibitionItems]) => { setArtworks(artworkItems); setArtists(artistItems); setExhibitions(exhibitionItems); });
  }, []);

  // Group artworks by category
  const byCategory = artworks.reduce<Record<string, number>>((acc, a) => {
    acc[a.category] = (acc[a.category] ?? 0) + 1;
    return acc;
  }, {});

  // Polymorphism demo: combine all items as BaseMuseumItem and call getDisplayInfo()
  const allItems: BaseMuseumItem[] = [...artworks, ...artists, ...exhibitions];
  const recent = MuseumStorageService.describeAll(allItems).slice(0, 5);

  return (
    <div className="space-y-8">
      <header>
        <h2 className="text-3xl font-bold">Dashboard</h2>
        <p className="text-muted-foreground mt-1">Overview of the museum collection.</p>
      </header>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Artworks" value={artworks.length} />
        <StatCard label="Artists" value={artists.length} />
        <StatCard label="Exhibitions" value={exhibitions.length} />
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

      <section>
        <h3 className="text-xl font-semibold mb-3">Polymorphic preview</h3>
        <p className="text-sm text-muted-foreground mb-2">
          Sample of items rendered via <code>getDisplayInfo()</code> on each subclass.
        </p>
        <ul className="space-y-1 text-sm">
          {recent.map((s, i) => (
            <li key={i} className="bg-card border border-border rounded px-3 py-2">{s}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-card border border-border rounded-lg p-6 shadow-sm">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="text-4xl font-bold mt-2">{value}</div>
    </div>
  );
}
