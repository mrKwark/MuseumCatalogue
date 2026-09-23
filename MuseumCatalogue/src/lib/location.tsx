import { createContext, useContext, useState, type ReactNode } from "react";

export type UserLocation = {
  latitude: number;
  longitude: number;
  accuracy: number;
};

type LocationState = "idle" | "loading" | "ready" | "error";
type LocationContextValue = {
  location: UserLocation | null;
  state: LocationState;
  message: string;
  requestLocation: () => void;
};

const LocationContext = createContext<LocationContextValue | null>(null);

export function LocationProvider({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState<UserLocation | null>(null);
  const [state, setState] = useState<LocationState>("idle");
  const [message, setMessage] = useState("");

  function requestLocation() {
    if (!navigator.geolocation) {
      setState("error");
      setMessage("Geolocation is not supported by this browser.");
      return;
    }

    setState("loading");
    setMessage("");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        });
        setState("ready");
      },
      (error) => {
        console.warn("Geolocation failed", { code: error.code, message: error.message });
        setState("error");
        setMessage(
          error.code === error.PERMISSION_DENIED
            ? "Location permission was denied. You can still browse the full catalogue."
            : error.code === error.POSITION_UNAVAILABLE
              ? "Your location could not be determined. You can still browse the full catalogue."
              : error.code === error.TIMEOUT
                ? "Location request timed out. Please try again."
                : "Your location could not be determined. You can still browse the full catalogue.",
        );
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 },
    );
  }

  return (
    <LocationContext.Provider value={{ location, state, message, requestLocation }}>
      {children}
    </LocationContext.Provider>
  );
}

export function useLocationState() {
  const context = useContext(LocationContext);
  if (!context) throw new Error("useLocationState must be used inside LocationProvider");
  return context;
}

export function haversineDistance(
  latitude1: number,
  longitude1: number,
  latitude2: number,
  longitude2: number,
) {
  const earthRadiusKm = 6371;
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const latitudeDelta = toRadians(latitude2 - latitude1);
  const longitudeDelta = toRadians(longitude2 - longitude1);
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(latitude1)) *
      Math.cos(toRadians(latitude2)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDistance(distanceKm: number) {
  if (distanceKm < 1) return `${Math.round(distanceKm * 1000)} m`;
  return `${distanceKm.toFixed(distanceKm < 10 ? 1 : 0)} km`;
}
