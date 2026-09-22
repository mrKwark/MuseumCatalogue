import { createContext, useContext } from "react";
import type { AuthUser } from "../services/MuseumStorageService";

export const AuthContext = createContext<AuthUser | null>(null);

export function useAuth(): AuthUser {
  const user = useContext(AuthContext);
  if (!user) throw new Error("useAuth must be used inside an authenticated application");
  return user;
}
