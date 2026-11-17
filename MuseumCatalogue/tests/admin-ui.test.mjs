import "./register-typescript.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const { AuthContext } = await import("../src/lib/auth.tsx");
const { AdminUsersPage } = await import("../src/routes/admin.users.tsx");
const { UsersTable, RoleChangeConfirmation } =
  await import("../src/components/AdminUsersPanel.tsx");
const { AdminService } = await import("../src/services/AdminService.ts");
const user = {
  id: "safe-id",
  name: "<script>alert(1)</script>",
  email: "user@example.test",
  role: "registered_user",
  createdAt: "2026-01-01",
  passwordHash: "must-not-render",
  token: "secret-token",
};

test("admin route denies all four other roles and renders English administration controls only for Administrator", () => {
  for (const role of ["guest", "registered_user", "curator", "senior_curator", "administrator"]) {
    const html = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: { ...user, role } },
        React.createElement(AdminUsersPage),
      ),
    );
    if (role === "administrator") {
      for (const label of [
        "Administration",
        "Audit Log",
        "Search by name or email",
        "Sort by",
        "Page size",
      ])
        assert.ok(html.includes(label), label);
      assert.ok(!html.includes("Access denied"));
    } else {
      assert.ok(html.includes("Access denied"));
      assert.ok(!html.includes("Search by name or email"));
    }
  }
});

test("users table renders required columns, safe text, all role choices and a mobile overflow container", () => {
  const html = renderToStaticMarkup(
    React.createElement(UsersTable, {
      users: [user],
      onChange: () => {
        throw new Error("Rendering must not change a role");
      },
    }),
  );
  for (const label of [
    "ID",
    "Name",
    "Email",
    "Role",
    "Registration Date",
    "Actions",
    "Registered User",
    "Curator",
    "Senior Curator",
    "Administrator",
  ])
    assert.ok(html.includes(label), label);
  assert.ok(html.includes("overflow-x-auto"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("disabled"));
  assert.ok(!html.includes("must-not-render"));
  assert.ok(!html.includes("secret-token"));
  for (const createdAt of [null, "invalid"]) {
    assert.ok(
      renderToStaticMarkup(
        React.createElement(UsersTable, { users: [{ ...user, createdAt }], onChange: () => {} }),
      ).includes("Not available"),
    );
  }
});

test("confirmation dialog identifies the user, previous/new roles and explicit confirm/cancel actions", () => {
  const html = renderToStaticMarkup(
    React.createElement(RoleChangeConfirmation, {
      user,
      role: "administrator",
      busy: false,
      onConfirm: () => {},
      onCancel: () => {},
    }),
  );
  for (const label of [
    "Confirm role change",
    "Confirm change",
    "Cancel",
    "Registered User",
    "Administrator",
    "aria-describedby",
  ])
    assert.ok(html.includes(label), label);
  assert.ok(!html.includes("must-not-render"));
  assert.ok(!html.includes("<script>"));
  const busy = renderToStaticMarkup(
    React.createElement(RoleChangeConfirmation, {
      user,
      role: "curator",
      busy: true,
      onConfirm: () => {},
      onCancel: () => {},
    }),
  );
  assert.ok(busy.includes("Saving…"));
  assert.equal((busy.match(/ disabled=""/g) || []).length, 2);
});

test("frontend role change obtains a fresh session-bound CSRF token and sends only role plus expectedRole", async () => {
  const original = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return Response.json(
      requests.length === 1 ? { csrfToken: "test-csrf" } : { user: { ...user, role: "curator" } },
    );
  };
  try {
    const result = await AdminService.changeRole({ ...user, id: "user/with space" }, "curator");
    assert.equal(result.user.role, "curator");
    assert.equal(requests.length, 2);
    assert.equal(requests[0].url, "/api/admin/csrf");
    assert.equal(requests[0].options.cache, "no-store");
    assert.equal(requests[1].url, "/api/admin/users/user%2Fwith%20space/role");
    assert.equal(requests[1].options.method, "PATCH");
    assert.equal(requests[1].options.headers["x-csrf-token"], "test-csrf");
    assert.equal(requests[1].options.headers["content-type"], "application/json");
    assert.deepEqual(JSON.parse(requests[1].options.body), {
      role: "curator",
      expectedRole: "registered_user",
    });
    assert.ok(!requests[1].options.body.includes("must-not-render"));
  } finally {
    globalThis.fetch = original;
  }
});

test("frontend does not issue a role mutation if CSRF authorization fails", async () => {
  const original = globalThis.fetch;
  let count = 0;
  globalThis.fetch = async () => {
    count++;
    return Response.json({ error: "Insufficient permissions." }, { status: 403 });
  };
  try {
    await assert.rejects(
      () => AdminService.changeRole(user, "administrator"),
      (error) => error.status === 403,
    );
    assert.equal(count, 1);
  } finally {
    globalThis.fetch = original;
  }
});
