import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuthRefresh, notifyRoleChange } from "../lib/auth";
import { roleLabels, userRoles, type UserRole } from "../lib/permissions";
import type { AdminPage, AdminUser, RoleAudit } from "../lib/admin-types";
import { AdminService } from "../services/AdminService";
import { ApiError } from "../services/MuseumStorageService";

const field = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
const button =
  "rounded-md border border-input px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed";
function displayDate(value: string | null) {
  if (!value || Number.isNaN(Date.parse(value))) return "Not available";
  return new Date(value).toLocaleString("en-GB");
}
export function RoleChangeConfirmation({
  user,
  role,
  busy,
  onConfirm,
  onCancel,
}: {
  user: AdminUser;
  role: UserRole;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="role-confirm-title"
      aria-describedby="role-confirm-description"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      className="m-auto w-[calc(100%_-_2rem)] max-w-md rounded-xl border border-border bg-card p-6 text-card-foreground shadow-xl backdrop:bg-black/50"
    >
      <h2 id="role-confirm-title" className="text-lg font-semibold">
        Confirm role change
      </h2>
      <p id="role-confirm-description" className="mt-3 break-words text-sm text-muted-foreground">
        Change {user.name} ({user.email}) from {roleLabels[user.role]} to {roleLabels[role]}? Their
        permissions will change immediately.
      </p>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button type="button" className={button} disabled={busy} onClick={onCancel} autoFocus>
          Cancel
        </button>
        <button
          type="button"
          className={`${button} bg-primary text-primary-foreground hover:opacity-90`}
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? "Saving…" : "Confirm change"}
        </button>
      </div>
    </dialog>
  );
}
export function UsersTable({
  users,
  onChange,
}: {
  users: AdminUser[];
  onChange: (user: AdminUser, role: UserRole) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[760px] text-left text-sm">
        <caption className="sr-only">Registered users and role actions</caption>
        <thead className="bg-muted text-muted-foreground">
          <tr>
            {["ID", "Name", "Email", "Role", "Registration Date", "Actions"].map((label) => (
              <th key={label} scope="col" className="px-4 py-3 font-medium">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <UserRow key={`${user.id}:${user.role}`} user={user} onChange={onChange} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
function UserRow({
  user,
  onChange,
}: {
  user: AdminUser;
  onChange: (user: AdminUser, role: UserRole) => void;
}) {
  const [role, setRole] = useState(user.role);
  return (
    <tr className="border-t border-border align-top">
      <td className="max-w-40 break-all px-4 py-3 font-mono text-xs">{user.id}</td>
      <td className="max-w-48 break-words px-4 py-3">{user.name}</td>
      <td className="max-w-60 break-all px-4 py-3">{user.email}</td>
      <td className="px-4 py-3">
        <span className="rounded bg-muted px-2 py-1 text-xs whitespace-nowrap">
          {roleLabels[user.role]}
        </span>
      </td>
      <td className="px-4 py-3">{displayDate(user.createdAt)}</td>
      <td className="px-4 py-3">
        <div className="flex flex-col gap-2">
          <select
            className={field}
            aria-label={`New role for ${user.email}`}
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
          >
            {userRoles.map((value) => (
              <option key={value} value={value}>
                {roleLabels[value]}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={button}
            disabled={role === user.role}
            onClick={() => onChange(user, role)}
          >
            Change role
          </button>
        </div>
      </td>
    </tr>
  );
}
function Pagination({
  page,
  pageCount,
  total,
  busy,
  onPage,
}: {
  page: number;
  pageCount: number;
  total: number;
  busy: boolean;
  onPage: (page: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-muted-foreground">
        {total} results · Page {page} of {pageCount}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className={button}
          disabled={busy || page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          className={button}
          disabled={busy || page >= pageCount}
          onClick={() => onPage(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
export function AdminUsersPanel() {
  const refreshAuth = useAuthRefresh();
  const [tab, setTab] = useState<"users" | "audit">("users");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  const [sort, setSort] = useState("createdAt");
  const [direction, setDirection] = useState("desc");
  const [pageSize, setPageSize] = useState(20);
  const [page, setPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [users, setUsers] = useState<AdminPage<AdminUser> | null>(null);
  const [audit, setAudit] = useState<AdminPage<RoleAudit> | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState<{ user: AdminUser; role: UserRole } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    setUsers(null);
    setAudit(null);
    const operation =
      tab === "users"
        ? AdminService.users(
            new URLSearchParams({
              q: query,
              role,
              sort,
              direction,
              page: String(page),
              pageSize: String(pageSize),
            }),
            controller.signal,
          ).then((value) => {
            if (!controller.signal.aborted) setUsers(value);
          })
        : AdminService.audit(auditPage, controller.signal).then((value) => {
            if (!controller.signal.aborted) setAudit(value);
          });
    void operation
      .catch((reason) => {
        if (controller.signal.aborted) return;
        setLoadError(reason instanceof Error ? reason.message : "The request failed.");
        if (reason instanceof ApiError && [401, 403].includes(reason.status)) void refreshAuth();
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [tab, query, role, sort, direction, page, pageSize, auditPage, revision, refreshAuth]);
  function submitSearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setQuery(search.trim());
    setRevision((value) => value + 1);
  }
  async function confirm() {
    if (!pending || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await AdminService.changeRole(pending.user, pending.role);
      setPending(null);
      setNotice("Role updated successfully.");
      notifyRoleChange();
      await refreshAuth();
      setRevision((value) => value + 1);
    } catch (reason) {
      setPending(null);
      setError(reason instanceof Error ? reason.message : "Role change failed.");
      if (reason instanceof ApiError && [401, 403].includes(reason.status)) await refreshAuth();
      // Refresh stale role selections after a conflict without silently retrying.
      if (reason instanceof ApiError && reason.status === 409) setRevision((value) => value + 1);
    } finally {
      setSaving(false);
    }
  }
  const result = tab === "users" ? users : audit;
  return (
    <section className="space-y-6 min-w-0" aria-labelledby="admin-title">
      <header>
        <h2 id="admin-title" className="text-3xl font-bold">
          Administration
        </h2>
        <p className="mt-2 text-muted-foreground">Manage users, permissions and role history.</p>
      </header>
      <div className="flex flex-wrap gap-2" aria-label="Administration sections">
        <button
          type="button"
          className={`${button} ${tab === "users" ? "bg-primary text-primary-foreground" : ""}`}
          aria-pressed={tab === "users"}
          onClick={() => setTab("users")}
        >
          Users
        </button>
        <button
          type="button"
          className={`${button} ${tab === "audit" ? "bg-primary text-primary-foreground" : ""}`}
          aria-pressed={tab === "audit"}
          onClick={() => setTab("audit")}
        >
          Audit Log
        </button>
        <button
          type="button"
          className={`${button} ml-auto`}
          disabled={loading || saving}
          onClick={() => {
            setRevision((value) => value + 1);
            void refreshAuth();
          }}
        >
          Refresh
        </button>
      </div>
      {tab === "users" && (
        <form
          onSubmit={submitSearch}
          className="grid gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          <label className="text-sm sm:col-span-2 lg:col-span-2">
            Search by name or email
            <input
              className={`${field} mt-1`}
              type="search"
              value={search}
              maxLength={200}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <button type="submit" className={`${button} self-end bg-primary text-primary-foreground`}>
            Search
          </button>
          <label className="text-sm">
            Role
            <select
              className={`${field} mt-1`}
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All roles</option>
              {userRoles.map((value) => (
                <option key={value} value={value}>
                  {roleLabels[value]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Sort by
            <select
              className={`${field} mt-1`}
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
            >
              {[
                ["id", "ID"],
                ["name", "Name"],
                ["email", "Email"],
                ["role", "Role"],
                ["createdAt", "Registration Date"],
              ].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">
              Order
              <select
                className={`${field} mt-1`}
                value={direction}
                onChange={(e) => {
                  setDirection(e.target.value);
                  setPage(1);
                }}
              >
                <option value="asc">Ascending</option>
                <option value="desc">Descending</option>
              </select>
            </label>
            <label className="text-sm">
              Page size
              <select
                className={`${field} mt-1`}
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
              >
                {[10, 20, 50, 100].map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </form>
      )}
      {notice && (
        <p role="status" className="rounded-lg border border-border bg-muted p-3 text-sm">
          {notice}
        </p>
      )}
      {(error || loadError) && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          {error || loadError}
        </p>
      )}
      {loading && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading…
        </p>
      )}
      {users && tab === "users" && (
        <UsersTable
          users={users.items}
          onChange={(user, nextRole) => {
            setNotice("");
            setError("");
            setPending({ user, role: nextRole });
          }}
        />
      )}
      {audit && tab === "audit" && (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[700px] text-left text-sm">
            <caption className="sr-only">Role change audit log</caption>
            <thead className="bg-muted text-muted-foreground">
              <tr>
                {["Administrator ID", "User ID", "Previous Role", "New Role", "Date and Time"].map(
                  (label) => (
                    <th scope="col" key={label} className="px-4 py-3">
                      {label}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {audit.items.map((entry) => (
                <tr key={entry.id} className="border-t border-border">
                  <td className="max-w-48 break-all px-4 py-3 font-mono text-xs">
                    {entry.actorUserId ?? "CLI / unavailable"}
                  </td>
                  <td className="max-w-48 break-all px-4 py-3 font-mono text-xs">
                    {entry.targetUserId ?? "Unavailable"}
                  </td>
                  <td className="px-4 py-3">
                    {entry.previousRole ? roleLabels[entry.previousRole] : "Not available"}
                  </td>
                  <td className="px-4 py-3">
                    {entry.newRole ? roleLabels[entry.newRole] : "Not available"}
                  </td>
                  <td className="px-4 py-3">{displayDate(entry.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {result && !loading && result.total === 0 && (
        <p className="text-sm text-muted-foreground">
          {tab === "users" ? "No users match your search." : "No role changes recorded."}
        </p>
      )}
      {result && (
        <Pagination
          page={result.page}
          pageCount={result.pageCount}
          total={result.total}
          busy={loading || saving}
          onPage={tab === "users" ? setPage : setAuditPage}
        />
      )}
      {pending && (
        <RoleChangeConfirmation
          user={pending.user}
          role={pending.role}
          busy={saving}
          onConfirm={() => void confirm()}
          onCancel={() => setPending(null)}
        />
      )}
    </section>
  );
}
