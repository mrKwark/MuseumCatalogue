import { api } from "./MuseumStorageService";
import type { AdminPage, AdminUser, RoleAudit } from "../lib/admin-types";
import type { UserRole } from "../lib/permissions";
export const AdminService = {
  users(params: URLSearchParams, signal?: AbortSignal) {
    return api<AdminPage<AdminUser>>(`/admin/users?${params}`, { signal, cache: "no-store" });
  },
  audit(page: number, signal?: AbortSignal) {
    return api<AdminPage<RoleAudit>>(`/admin/audit?page=${page}&pageSize=20`, {
      signal,
      cache: "no-store",
    });
  },
  async changeRole(user: AdminUser, role: UserRole) {
    const { csrfToken } = await api<{ csrfToken: string }>("/admin/csrf", { cache: "no-store" });
    return api<{ user: AdminUser }>(`/admin/users/${encodeURIComponent(user.id)}/role`, {
      method: "PATCH",
      headers: { "x-csrf-token": csrfToken },
      body: JSON.stringify({ role, expectedRole: user.role }),
    });
  },
};
