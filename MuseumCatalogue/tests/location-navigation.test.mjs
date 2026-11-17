import "./register-typescript.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
const { haversineDistance, formatDistance } = await import("../src/lib/location.tsx");
const { buildNavigationQuery, buildGoogleMapsUrl, buildWazeUrl } =
  await import("../src/lib/location-links.ts");
const { ValidationService } = await import("../src/services/ValidationService.ts");
test("distance math covers coincident points, antipodes and a known city pair", () => {
  assert.equal(haversineDistance(48.8606, 2.3376, 48.8606, 2.3376), 0);
  assert.ok(Math.abs(haversineDistance(0, 0, 0, 180) - 20015.0868) < 0.01);
  const distance = haversineDistance(48.8566, 2.3522, 51.5074, -0.1278);
  assert.ok(distance > 340 && distance < 350);
});
test("distance formatting keeps meters, short kilometers and long kilometers readable", () => {
  assert.equal(formatDistance(0), "0 m");
  assert.equal(formatDistance(0.123), "123 m");
  assert.equal(formatDistance(1.234), "1.2 km");
  assert.equal(formatDistance(123.4), "123 km");
});
test("Maps and Waze support zero coordinates and escaped address fallback", () => {
  assert.equal(buildNavigationQuery({ latitude: 0, longitude: 0, fallback: "unknown" }), "0,0");
  const fallback = "Rīga & Paris #1";
  assert.equal(buildNavigationQuery({ latitude: null, longitude: null, fallback }), fallback);
  assert.equal(new URL(buildGoogleMapsUrl(fallback)).searchParams.get("query"), fallback);
  assert.equal(new URL(buildWazeUrl(fallback)).searchParams.get("q"), fallback);
  assert.equal(new URL(buildWazeUrl("ignored", 0, 0)).searchParams.get("ll"), "0,0");
});
test("existing frontend domain validation matches mandatory fields and positive values", () => {
  assert.ok(
    ValidationService.validateArtwork({
      title: "",
      artistId: "",
      category: "",
      yearCreated: 0,
      estimatedValue: -1,
      condition: "",
      location: "",
    }).length >= 7,
  );
  assert.deepEqual(
    ValidationService.validateArtist({
      fullName: "Artist",
      country: "Latvia",
      birthYear: 1900,
      artStyle: "Modern",
    }),
    [],
  );
  assert.ok(
    ValidationService.validateExhibition({
      name: "Event",
      startDate: "2026-03-02",
      endDate: "2026-03-01",
      hall: "A",
      curator: "Name",
    }).some((error) => error.includes("earlier")),
  );
});

test("security headers preserve multiple cookies, redirect status and stricter OAuth referrer policy", async () => {
  const { withSecurityHeaders } = await import("../src/lib/security-headers.server.ts");
  const headers = new Headers({ location: "/", "referrer-policy": "no-referrer" });
  headers.append("set-cookie", "first=test; HttpOnly");
  headers.append("set-cookie", "second=test; HttpOnly");
  const response = withSecurityHeaders(new Response(null, { status: 303, headers }));
  assert.equal(response.status, 303);
  assert.equal(response.headers.getSetCookie().length, 2);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.ok(response.headers.get("content-security-policy").includes("frame-ancestors 'self'"));
});
