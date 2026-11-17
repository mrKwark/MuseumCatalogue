export const userRoles = ["registered_user", "curator", "senior_curator", "administrator"] as const;
export type UserRole = (typeof userRoles)[number];
export type AuthRole = "guest" | UserRole;
export const permissions = [
  "catalogue.read",
  "catalogue.create",
  "catalogue.update",
  "catalogue.delete",
  "photos.upload",
  "photos.delete",
  "users.read",
  "users.roles.manage",
] as const;
export type Permission = (typeof permissions)[number];
const reader: readonly Permission[] = ["catalogue.read"];
const curator: readonly Permission[] = [
  ...reader,
  "catalogue.create",
  "catalogue.update",
  "photos.upload",
  "photos.delete",
];
const senior: readonly Permission[] = [...curator, "catalogue.delete"];
const grants: Readonly<Record<AuthRole, readonly Permission[]>> = {
  guest: reader,
  registered_user: reader,
  curator,
  senior_curator: senior,
  administrator: [...senior, "users.read", "users.roles.manage"],
};
export const roleLabels: Record<AuthRole, string> = {
  guest: "Guest",
  registered_user: "Registered User",
  curator: "Curator",
  senior_curator: "Senior Curator",
  administrator: "Administrator",
};

// Unknown roles and permissions fail closed, including at runtime API boundaries.
export function hasPermission(role: unknown, permission: Permission): boolean {
  return (
    typeof role === "string" &&
    Object.hasOwn(grants, role) &&
    grants[role as AuthRole].includes(permission)
  );
}
