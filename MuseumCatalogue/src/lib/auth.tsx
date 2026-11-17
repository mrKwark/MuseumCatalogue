import { createContext, useContext } from "react";
import type { AuthUser } from "../services/MuseumStorageService";

export const guestUser: AuthUser = { id: null, name: "Guest", email: "", role: "guest" };
export const AuthRefreshContext = createContext<() => Promise<void>>(async () => {});
export const useAuthRefresh = () => useContext(AuthRefreshContext);

export const AuthContext = createContext<AuthUser | null>(guestUser);

export function useAuth(): AuthUser {
  return useContext(AuthContext) ?? guestUser;
}

export function notifyRoleChange() {
  window.dispatchEvent(new Event("museum-auth-refresh"));
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel("museum-auth");
    channel.postMessage("roles-changed");
    channel.close();
  }
}
