import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About — Museum Catalogue" },
      {
        name: "description",
        content: "Architecture, curator roles and security in Museum Catalogue.",
      },
    ],
  }),
  component: About,
});

function About() {
  return (
    <div className="max-w-4xl space-y-8">
      <header>
        <h2 className="text-3xl font-bold">About Project</h2>
        <p className="mt-2 text-muted-foreground">
          A shared, role-protected catalogue for a museum's collection.
        </p>
      </header>

      <section className="space-y-3">
        <h3 className="text-xl font-semibold">Purpose</h3>
        <p className="leading-relaxed">
          Museum Catalogue was developed as a final project for the Object-Oriented Development
          module. It allows curators to manage artworks, artists and exhibitions through one
          catalogue shared by every user.
        </p>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <RoleCard
          title="Guest / Registered User"
          description="Can browse the catalogue and photos. Every new account starts as Registered User without editing permissions."
        />
        <RoleCard
          title="Curator"
          description="Can browse the complete catalogue and add or edit artworks, artists and exhibitions."
        />
        <RoleCard
          title="Senior curator"
          description="Has all curator permissions and can also permanently delete catalogue records."
        />
      </section>

      <section className="space-y-3">
        <h3 className="text-xl font-semibold">Authentication and security</h3>
        <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
          <li>Passwords are salted and hashed with Node.js scrypt.</li>
          <li>Seven-day sessions use secure random tokens stored in HttpOnly cookies.</li>
          <li>
            Catalogue browsing is public. Changes require an authenticated account with the
            appropriate permissions.
          </li>
          <li>
            Permissions are verified on the server. Registration never grants curator or
            administrator privileges.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h3 className="text-xl font-semibold">Object-oriented design</h3>
        <p className="leading-relaxed text-muted-foreground">
          The domain model demonstrates interfaces, an abstract base class, inheritance,
          encapsulation and polymorphism. Artwork, Artist and Exhibition share a common contract
          while providing their own data and display behaviour.
        </p>
      </section>

      <section className="rounded-lg border border-border bg-card p-5">
        <h3 className="font-semibold">Technology</h3>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          React, TypeScript, TanStack Start, TanStack Router, Vite, Tailwind CSS and a Node.js API
          with shared server-side persistence.
        </p>
      </section>
    </div>
  );
}

function RoleCard({ title, description }: { title: string; description: string }) {
  return (
    <article className="rounded-lg border border-border bg-card p-5">
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>
    </article>
  );
}
