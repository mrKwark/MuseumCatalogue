import type { UserRole } from "./permissions";
export type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string | null;
};
export type RoleAudit = {
  id: string;
  actorUserId: string | null;
  targetUserId: string | null;
  action: string;
  previousRole: UserRole | null;
  newRole: UserRole | null;
  createdAt: string;
};
export type AdminPage<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
};
