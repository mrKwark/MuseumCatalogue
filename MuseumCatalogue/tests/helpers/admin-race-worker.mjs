import "../register-typescript.mjs";
const { handleApi } = await import("../../src/lib/api.server.ts");
let prepared;
process.on("message", async (message) => {
  try {
    if (message.type === "prepare") {
      const response = await handleApi(
        new Request("http://localhost/api/admin/csrf", { headers: { cookie: message.cookie } }),
      );
      if (response.status !== 200) throw new Error("Worker preparation failed");
      prepared = { ...message, csrf: (await response.json()).csrfToken };
      process.send({ type: "ready" });
    } else if (message.type === "go") {
      const response = await handleApi(
        new Request(`http://localhost/api/admin/users/${prepared.id}/role`, {
          method: "PATCH",
          headers: {
            cookie: prepared.cookie,
            origin: "http://localhost",
            "x-csrf-token": prepared.csrf,
            "content-type": "application/json",
          },
          body: JSON.stringify({ role: "registered_user", expectedRole: "administrator" }),
        }),
      );
      process.send({ type: "result", status: response.status });
      process.disconnect();
    }
  } catch {
    process.exitCode = 1;
    process.disconnect();
  }
});
