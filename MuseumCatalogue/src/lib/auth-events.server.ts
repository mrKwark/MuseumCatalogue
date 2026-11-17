import { requireUser } from "./auth.server";
const listeners = new Map<string, Set<() => void>>();

// Only a generic refresh notification is sent, never role/session/user data.
export function publishRoleChange(userId: string) {
  for (const notify of listeners.get(userId) ?? []) notify();
}
export async function authEvents(request: Request) {
  const user = await requireUser(request);
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const notify = () => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode("event: permissions\ndata: refresh\n\n"));
        } catch {
          cleanup();
        }
      };
      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        listeners.get(user.id)?.delete(notify);
        if (!listeners.get(user.id)?.size) listeners.delete(user.id);
        request.signal.removeEventListener("abort", abort);
      };
      const abort = () => {
        cleanup();
        try {
          controller.close();
        } catch {
          /* Already closed. */
        }
      };
      if (!listeners.has(user.id)) listeners.set(user.id, new Set());
      listeners.get(user.id)!.add(notify);
      const heartbeat = setInterval(() => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(": heartbeat\n\n"));
          } catch {
            cleanup();
          }
        }
      }, 15000);
      heartbeat.unref?.();
      request.signal.addEventListener("abort", abort, { once: true });
      if (request.signal.aborted) abort();
      else notify();
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    },
  });
}
