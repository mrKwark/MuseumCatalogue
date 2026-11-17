import "./register-typescript.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const { GoogleSignInButton, GoogleAccountLink, GoogleOAuthNotice } =
  await import("../src/components/GoogleAuth.tsx");
const { GoogleAuthService } = await import("../src/services/GoogleAuthService.ts");

test("Google button is explicit and disabled until backend configuration has been checked", () => {
  const html = renderToStaticMarkup(React.createElement(GoogleSignInButton));
  assert.ok(html.includes("Continue with Google"));
  assert.ok(html.includes('type="button"'));
  assert.ok(html.includes('disabled=""'));
  assert.ok(!html.includes("client_secret"));
  assert.ok(!html.includes("id_token"));
  assert.equal(renderToStaticMarkup(React.createElement(GoogleAccountLink)), "");
  assert.equal(renderToStaticMarkup(React.createElement(GoogleOAuthNotice)), "");
});

test("login initiation sends no role or Google credentials and linking sends password only to backend", async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return Response.json({
      authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=test-only",
    });
  };
  try {
    await GoogleAuthService.start();
    await GoogleAuthService.start("test-existing-password");
    assert.equal(calls[0].url, "/api/auth/google/start");
    assert.deepEqual(JSON.parse(calls[0].options.body), {});
    assert.equal(calls[1].url, "/api/auth/google/link");
    assert.deepEqual(JSON.parse(calls[1].options.body), { password: "test-existing-password" });
    for (const { options } of calls) {
      assert.equal(options.method, "POST");
      assert.equal(options.headers["x-museum-oauth"], "1");
      assert.equal(options.headers["content-type"], "application/json");
    }
    assert.ok(calls.every((call) => !call.url.includes("test-existing-password")));
  } finally {
    globalThis.fetch = original;
  }
});

test("configuration status is not cached and OAuth unavailability is a controlled error", async () => {
  const original = globalThis.fetch;
  let optionsSeen;
  globalThis.fetch = async (url, options) => {
    optionsSeen = options;
    return Response.json({ enabled: false, linked: false, canLink: false });
  };
  try {
    assert.deepEqual(await GoogleAuthService.status(), {
      enabled: false,
      linked: false,
      canLink: false,
    });
    assert.equal(optionsSeen.cache, "no-store");
    globalThis.fetch = async () =>
      Response.json({ error: "Google sign-in is currently unavailable." }, { status: 503 });
    await assert.rejects(
      () => GoogleAuthService.start(),
      (error) =>
        error.status === 503 && error.message === "Google sign-in is currently unavailable.",
    );
  } finally {
    globalThis.fetch = original;
  }
});
