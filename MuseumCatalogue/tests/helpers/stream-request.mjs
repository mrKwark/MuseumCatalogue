// Execute a database race only when the server starts reading the request body.
export function streamRequest(request, onRead, raw = false) {
  const body = new ReadableStream(
    {
      pull(controller) {
        const data = onRead();
        controller.enqueue(new TextEncoder().encode(raw ? data : JSON.stringify(data)));
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body,
    duplex: "half",
  });
}
