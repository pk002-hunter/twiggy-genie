export interface CityMeta {
  name: string;
  lat: number;
  lng: number;
  defaultAddress: string;
  weather: { condition: string; tempC: number; vibe: string };
}

export const CITIES: Record<string, CityMeta> = {
  Bengaluru: {
    name: "Bengaluru",
    lat: 12.96801,
    lng: 77.5871,
    defaultAddress: "Indiranagar 100ft Rd, Bengaluru",
    weather: { condition: "Pleasant Drizzle", tempC: 22, vibe: "cozy rainy evening" },
  },
  Mumbai: {
    name: "Mumbai",
    lat: 19.05897,
    lng: 72.87822,
    defaultAddress: "Bandra West, Mumbai",
    weather: { condition: "Humid Coastal", tempC: 30, vibe: "warm seaside breeze" },
  },
  Delhi: {
    name: "Delhi",
    lat: 28.62248,
    lng: 77.21457,
    defaultAddress: "Connaught Place, New Delhi",
    weather: { condition: "Crisp & Cool", tempC: 19, vibe: "chilly evening" },
  },
  Hyderabad: {
    name: "Hyderabad",
    lat: 17.38923,
    lng: 78.48036,
    defaultAddress: "Jubilee Hills, Hyderabad",
    weather: { condition: "Clear & Warm", tempC: 28, vibe: "breezy night" },
  },
  Chennai: {
    name: "Chennai",
    lat: 13.06893,
    lng: 80.27467,
    defaultAddress: "T. Nagar, Chennai",
    weather: { condition: "Tropical Warm", tempC: 32, vibe: "sunny coastal" },
  },
  Pune: {
    name: "Pune",
    lat: 18.51159,
    lng: 73.87447,
    defaultAddress: "Koregaon Park, Pune",
    weather: { condition: "Mild Breeze", tempC: 24, vibe: "pleasant twilight" },
  },
};

export function normalizeCity(city?: string | null): string {
  if (!city) return "Bengaluru";
  const lower = city.trim().toLowerCase();
  const aliases: Record<string, string> = {
    bangalore: "Bengaluru",
    bengaluru: "Bengaluru",
    blr: "Bengaluru",
    mumbai: "Mumbai",
    bombay: "Mumbai",
    delhi: "Delhi",
    "new delhi": "Delhi",
    ncr: "Delhi",
    hyderabad: "Hyderabad",
    hyd: "Hyderabad",
    chennai: "Chennai",
    madras: "Chennai",
    pune: "Pune",
  };
  if (aliases[lower]) return aliases[lower];
  const matched = Object.keys(CITIES).find((c) => c.toLowerCase() === lower);
  return matched ?? "Bengaluru";
}

export function getCityMeta(city?: string | null): CityMeta {
  return CITIES[normalizeCity(city)];
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateTravelMinutes(
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number
): { distanceKm: number; travelMinutes: number } {
  const distanceKm = Math.round(haversineKm(userLat, userLng, restLat, restLng) * 10) / 10;
  const travelMinutes = Math.max(4, Math.round(distanceKm * 1.8 + 4));
  return { distanceKm, travelMinutes };
}

export function estimateDeliveryEta(
  prepMinutes: number,
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number
): { distanceKm: number; travelMinutes: number; etaMinutes: number } {
  const { distanceKm, travelMinutes } = estimateTravelMinutes(
    userLat,
    userLng,
    restLat,
    restLng
  );
  return {
    distanceKm,
    travelMinutes,
    etaMinutes: prepMinutes + travelMinutes,
  };
}
