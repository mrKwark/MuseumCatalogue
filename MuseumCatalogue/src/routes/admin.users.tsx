import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "../lib/auth";
import { hasPermission } from "../lib/permissions";
import { AdminUsersPanel } from "../components/AdminUsersPanel";
export const Route = createFileRoute("/admin/users")({
  head: () => ({
    meta: [
      { title: "Administration — Museum Catalogue" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminUsersPage,
});
export function AdminUsersPage() {
  const user = useAuth();
  if (!hasPermission(user.role, "users.read"))
    return (
      <section className="rounded-lg border border-border bg-card p-6" role="alert">
        <h2 className="text-xl font-semibold">Access denied</h2>
        <p className="mt-2 text-muted-foreground">
          Administrator access is required to view this page.
        </p>
      </section>
    );
  return <AdminUsersPanel key={user.id} />;
}
