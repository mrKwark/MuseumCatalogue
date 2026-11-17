import { GoogleSignInButton, GoogleAccountLink, GoogleOAuthNotice } from "../components/GoogleAuth";
import { hasPermission, roleLabels } from "../lib/permissions";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiError, AuthService, type AuthUser } from "../services/MuseumStorageService";
import { AuthContext, AuthRefreshContext, guestUser } from "../lib/auth";
import { LocationProvider } from "../lib/location";

import appCss from "../styles.css?url";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Museum Catalogue of Art" },
      { name: "description", content: "OOP final project — museum catalogue web app." },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

const navItems = [
  { to: "/", label: "Dashboard" },
  { to: "/museums", label: "Museums" },
  { to: "/artworks", label: "Artworks" },
  { to: "/artists", label: "Artists" },
  { to: "/exhibitions", label: "Exhibitions" },
  { to: "/events", label: "Events" },
  { to: "/about", label: "About Project" },
] as const;

function Sidebar({
  user,
  onLogout,
  onSignIn,
  onRegister,
}: {
  user: AuthUser;
  onLogout: () => void;
  onSignIn: () => void;
  onRegister: () => void;
}) {
  const isGuest = user.role === "guest";

  return (
    <aside className="w-full md:w-64 md:min-h-screen bg-sidebar text-sidebar-foreground border-b md:border-b-0 md:border-r border-sidebar-border">
      <div className="p-6">
        <h1 className="text-lg font-bold leading-tight">Museum Catalogue</h1>
        <p className="text-xs text-muted-foreground mt-1">of Art</p>
      </div>
      <nav className="px-3 pb-6 flex md:flex-col gap-1 flex-wrap">
        {navItems.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            activeOptions={{ exact: item.to === "/" }}
            className="px-3 py-2 rounded-md text-sm font-medium hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors"
            activeProps={{
              className:
                "px-3 py-2 rounded-md text-sm font-medium bg-sidebar-primary text-sidebar-primary-foreground",
            }}
          >
            {item.label}
          </Link>
        ))}
        {hasPermission(user.role, "users.read") && (
          <Link
            to="/admin/users"
            className="px-3 py-2 rounded-md text-sm font-medium hover:bg-sidebar-accent"
            activeProps={{
              className:
                "px-3 py-2 rounded-md text-sm font-medium bg-sidebar-primary text-sidebar-primary-foreground",
            }}
          >
            Administration
          </Link>
        )}
      </nav>
      <div className="mx-3 mb-6 border-t border-sidebar-border pt-4">
        {isGuest ? (
          <>
            <p className="px-3 text-sm font-semibold">Browsing as Guest</p>
            <p className="px-3 mt-1 text-xs text-muted-foreground">Public catalogue view</p>
            <button
              onClick={onSignIn}
              className="mt-3 w-full rounded-md border border-sidebar-border px-3 py-2 text-left text-sm hover:bg-sidebar-accent"
            >
              Sign in
            </button>
            <button
              onClick={onRegister}
              className="mt-2 w-full rounded-md bg-primary px-3 py-2 text-left text-sm font-medium text-primary-foreground hover:opacity-90"
            >
              Register
            </button>
          </>
        ) : (
          <>
            <p className="px-3 text-sm font-medium">{user.name}</p>
            <p className="px-3 text-xs text-muted-foreground truncate">{user.email}</p>
            <p className="px-3 mt-1 text-xs text-muted-foreground">{roleLabels[user.role]}</p>
            <GoogleAccountLink key={user.id} />
            <button
              onClick={onLogout}
              className="mt-3 w-full rounded-md border border-sidebar-border px-3 py-2 text-left text-sm hover:bg-sidebar-accent"
            >
              Sign out
            </button>
          </>
        )}
      </div>
    </aside>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const [user, setUser] = useState<AuthUser>({ id: null, name: "Guest", email: "", role: "guest" });
  const [checking, setChecking] = useState(true);
  const [authMode, setAuthMode] = useState<"signin" | "register" | null>(null);

  const authSequence = useRef(0);
  const invalidateAuth = useCallback(() => {
    authSequence.current++;
  }, []);
  const refreshAuth = useCallback(async () => {
    const sequence = ++authSequence.current;
    try {
      const next = await AuthService.me();
      if (sequence === authSequence.current) setUser(next);
    } catch (error) {
      if (sequence === authSequence.current && error instanceof ApiError && error.status === 401) {
        setUser(guestUser);
        queryClient.clear();
      }
    } finally {
      if (sequence === authSequence.current) setChecking(false);
    }
  }, [queryClient]);
  useEffect(() => {
    queryClient.clear();
  }, [queryClient, user.id, user.role]);
  useEffect(() => {
    void refreshAuth();
    const refresh = () => {
      if (document.visibilityState !== "hidden") void refreshAuth();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("museum-auth-refresh", refresh);
    document.addEventListener("visibilitychange", refresh);
    const interval = window.setInterval(refresh, 5000);
    const channel =
      typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("museum-auth") : null;
    if (channel) channel.onmessage = refresh;
    return () => {
      invalidateAuth();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("museum-auth-refresh", refresh);
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(interval);
      channel?.close();
    };
  }, [refreshAuth, invalidateAuth]);

  useEffect(() => {
    if (!user.id || typeof EventSource === "undefined") return;
    const events = new EventSource("/api/auth/changes");
    const refresh = () => {
      void refreshAuth();
    };
    events.addEventListener("permissions", refresh);
    return () => events.close();
  }, [user.id, refreshAuth]);

  if (checking)
    return (
      <div className="flex min-h-screen items-center justify-center text-muted-foreground">
        Loading…
      </div>
    );

  async function logout() {
    try {
      await AuthService.logout();
    } finally {
      authSequence.current++;
      setUser(guestUser);
      setAuthMode(null);
      queryClient.clear();
    }
  }

  return (
    <QueryClientProvider client={queryClient}>
      <AuthRefreshContext.Provider value={refreshAuth}>
        <AuthContext.Provider value={user}>
          <LocationProvider>
            <div className="flex flex-col md:flex-row min-h-screen w-full bg-background">
              <Sidebar
                user={user}
                onLogout={() => void logout()}
                onSignIn={() => setAuthMode("signin")}
                onRegister={() => setAuthMode("register")}
              />
              <main className="min-w-0 flex-1 p-6 md:p-10 max-w-6xl mx-auto w-full">
                <GoogleOAuthNotice />
                <Outlet />
              </main>
            </div>
          </LocationProvider>
          {authMode && (
            <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
              <div className="my-auto w-full max-w-md rounded-xl border border-border bg-background p-0 shadow-2xl">
                <AuthScreen
                  mode={authMode}
                  onAuthenticated={(nextUser) => {
                    authSequence.current++;
                    setUser(nextUser);
                    setAuthMode(null);
                  }}
                  onCancel={() => setAuthMode(null)}
                />
              </div>
            </div>
          )}
        </AuthContext.Provider>
      </AuthRefreshContext.Provider>
    </QueryClientProvider>
  );
}

function AuthScreen({
  mode,
  onAuthenticated,
  onCancel,
}: {
  mode: "signin" | "register";
  onAuthenticated: (user: AuthUser) => void;
  onCancel?: () => void;
}) {
  const [registering, setRegistering] = useState(mode === "register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRegistering(mode === "register");
    setError("");
  }, [mode]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      onAuthenticated(
        registering
          ? await AuthService.register(name, email, password)
          : await AuthService.login(email, password),
      );
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="bg-background px-4 py-6 flex items-center justify-center">
      <section className="w-full max-w-md rounded-xl border border-border bg-card p-8 shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Museum Catalogue</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {registering
                ? "Create a Registered User account with read-only catalogue access."
                : "Sign in to your Museum Catalogue account."}
            </p>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md border border-input px-2 py-1 text-xs"
            >
              Close
            </button>
          )}
        </div>
        <div className="mt-6 grid grid-cols-2 rounded-lg bg-muted p-1">
          <button
            type="button"
            onClick={() => {
              setRegistering(false);
              setError("");
            }}
            className={`rounded-md px-3 py-2 text-sm ${!registering ? "bg-background shadow-sm" : ""}`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setRegistering(true);
              setError("");
            }}
            className={`rounded-md px-3 py-2 text-sm ${registering ? "bg-background shadow-sm" : ""}`}
          >
            Register
          </button>
        </div>
        <form onSubmit={submit} className="mt-6 space-y-4">
          {registering && (
            <AuthField
              label="Name"
              value={name}
              onChange={setName}
              autoComplete="name"
              minLength={2}
              maxLength={200}
            />
          )}
          <AuthField
            label="Email"
            value={email}
            onChange={setEmail}
            type="email"
            autoComplete="email"
            maxLength={registering ? 254 : undefined}
          />
          <AuthField
            label="Password"
            value={password}
            onChange={setPassword}
            type="password"
            autoComplete={registering ? "new-password" : "current-password"}
            minLength={registering ? 8 : undefined}
            maxLength={registering ? 1024 : undefined}
          />
          {registering && (
            <p className="text-xs text-muted-foreground">
              Use 8–1024 characters. New accounts cannot edit the catalogue.
            </p>
          )}
          {error && (
            <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <button
            disabled={busy}
            className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
          >
            {busy ? "Please wait…" : registering ? "Create account" : "Sign in"}
          </button>
        </form>
        <GoogleSignInButton disabled={busy} />
      </section>
    </main>
  );
}

function AuthField({
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
  minLength,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete: string;
  minLength?: number;
  maxLength?: number;
}) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <input
        required
        minLength={minLength}
        maxLength={maxLength}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 font-normal"
      />
    </label>
  );
}
