import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../lib/auth";
import { GoogleAuthService, type GoogleAuthStatus } from "../services/GoogleAuthService";

const button =
  "w-full rounded-md border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed";
function navigateToGoogle(url: string) {
  if (new URL(url).origin !== "https://accounts.google.com")
    throw new Error("Google sign-in could not be started.");
  window.location.assign(url);
}
export function GoogleSignInButton({ disabled = false }: { disabled?: boolean }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void GoogleAuthService.status(controller.signal)
      .then((status) => {
        if (!controller.signal.aborted) setEnabled(status.enabled);
      })
      .catch(() => {
        if (!controller.signal.aborted) setEnabled(false);
      });
    return () => controller.abort();
  }, []);
  async function start() {
    setBusy(true);
    setError("");
    try {
      navigateToGoogle(await GoogleAuthService.start());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Google sign-in failed.");
      setBusy(false);
    }
  }
  return (
    <div className="mt-5 space-y-2 border-t border-border pt-5">
      <button
        type="button"
        className={button}
        disabled={!enabled || busy || disabled}
        onClick={() => void start()}
      >
        {busy ? "Connecting to Google…" : "Continue with Google"}
      </button>
      {enabled === false && (
        <p className="text-xs text-muted-foreground">
          Google sign-in is currently unavailable. You can use email and password.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
export function GoogleAccountLink() {
  const user = useAuth();
  const [status, setStatus] = useState<GoogleAuthStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    void GoogleAuthService.status(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setStatus(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus(null);
      });
    return () => controller.abort();
  }, [user.id]);
  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, [open]);
  function close() {
    if (!busy) {
      setOpen(false);
      setPassword("");
      setError("");
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const confirmation = password;
    setPassword("");
    try {
      navigateToGoogle(await GoogleAuthService.start(confirmation));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Google linking failed.");
      setBusy(false);
    }
  }
  if (!status?.enabled) return null;
  if (status.linked)
    return <p className="mt-3 px-3 text-xs text-muted-foreground">Google connected</p>;
  if (!status.canLink) return null;
  return (
    <>
      <button type="button" className={`${button} mt-3 text-left`} onClick={() => setOpen(true)}>
        Link Google account
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="m-auto w-[calc(100%_-_2rem)] max-w-md rounded-xl border border-border bg-card p-6 text-card-foreground shadow-xl backdrop:bg-black/50"
          aria-labelledby="google-link-title"
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
        >
          <h2 id="google-link-title" className="text-lg font-semibold">
            Link Google account
          </h2>
          <p className="mt-3 break-words text-sm text-muted-foreground">
            Confirm the password for {user.email}, then choose your Google account. Your catalogue
            role will stay unchanged.
          </p>
          <form onSubmit={(event) => void submit(event)} className="mt-4 space-y-4">
            <label className="block text-sm">
              Current password
              <input
                type="password"
                required
                maxLength={1024}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2"
              />
            </label>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" disabled={busy} className={`${button} w-auto`} onClick={close}>
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className={`${button} w-auto bg-primary text-primary-foreground`}
              >
                {busy ? "Connecting…" : "Confirm and continue"}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </>
  );
}
export function GoogleOAuthNotice() {
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("google");
    if (!code) return;
    const messages: Record<string, string> = {
      linked: "Your Google account is now linked. Your catalogue role has not changed.",
      account_exists:
        "An account with this email already exists. Sign in with email and password, then use Link Google account.",
      google_denied: "Google sign-in was cancelled. You can try again or use email and password.",
      unavailable: "Google sign-in is currently unavailable. You can use email and password.",
      invalid_identity: "Google identity could not be verified. Please start Google sign-in again.",
      invalid_attempt: "Google sign-in could not be verified. Please start again in this browser.",
      attempt_expired: "Google sign-in expired. Please start again.",
      link_expired:
        "Account linking expired or your session changed. Sign in again and restart linking.",
      google_already_linked:
        "This Google account is linked to another catalogue user. No accounts were changed.",
      already_linked: "Your account already has Google linked.",
      rate_limited: "Too many sign-in requests. Please wait a minute and try again.",
      google_failed:
        "Google sign-in could not be completed. Please try again or use email and password.",
    };
    setMessage(Object.hasOwn(messages, code) ? messages[code] : messages.google_failed);
    setSuccess(code === "linked");
    url.searchParams.delete("google");
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, []);
  if (!message) return null;
  return (
    <div
      role={success ? "status" : "alert"}
      className={`mb-6 rounded-lg border p-4 text-sm ${success ? "border-border bg-muted" : "border-destructive/30 bg-destructive/10"}`}
    >
      <p>{message}</p>
      <button type="button" className="mt-2 text-xs underline" onClick={() => setMessage("")}>
        Dismiss
      </button>
    </div>
  );
}
