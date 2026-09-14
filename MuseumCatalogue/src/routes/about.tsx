import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About — Museum Catalogue" },
      { name: "description", content: "About this OOP project." },
    ],
  }),
  component: About,
});

function About() {
  return (
    <div className="space-y-6 max-w-3xl">
      <h2 className="text-3xl font-bold">About Project</h2>
      <p className="text-base leading-relaxed">
        This web application was developed as a final project for the Object-Oriented
        Development module. The system represents a museum catalogue used to manage
        artworks, artists, exhibitions and related information. The project demonstrates
        object-oriented programming concepts such as classes, interfaces, inheritance,
        encapsulation and polymorphism.
      </p>
    </div>
  );
}
