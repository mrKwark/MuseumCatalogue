import { createContext, useContext } from "react";
import type { AuthUser } from "../services/MuseumStorageService";

export const guestUser: AuthUser = { id: null, name: "Guest", email: "", role: "guest" };
export const AuthContext = createContext<AuthUser | null>(guestUser);

export function useAuth(): AuthUser {
  return useContext(AuthContext) ?? guestUser;
}
