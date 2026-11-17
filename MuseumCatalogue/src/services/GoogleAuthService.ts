import { api } from "./MuseumStorageService";
export type GoogleAuthStatus = { enabled: boolean; linked: boolean; canLink: boolean };
export const GoogleAuthService = {
  status(signal?: AbortSignal) {
    return api<GoogleAuthStatus>("/auth/google/status", { signal, cache: "no-store" });
  },
  async start(password?: string) {
    const { authorizationUrl } = await api<{ authorizationUrl: string }>(
      password === undefined ? "/auth/google/start" : "/auth/google/link",
      {
        method: "POST",
        headers: { "x-museum-oauth": "1" },
        body: JSON.stringify(password === undefined ? {} : { password }),
      },
    );
    return authorizationUrl;
  },
};
