type BusinessCategory = "Any business" | "Restaurants & cafes" | "Retail stores" | "Professional services" | "Healthcare" | "Hotels & lodging" | "Education" | "Home services";
type BusinessProfile = { coverage: "local" | "nationwide"; country: string; origin: string; distance: number; unit: "miles" | "kilometers"; resultLimit: number };
type BusinessResult = { id: string; name: string; category: string; location: string; website: string; point: { lat: number; lon: number } | null };
let lastPhotonRequest = 0;
const maximumSearchRadiusKm = 5000;
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function isMapPoint(point: {lat: number; lon: number}) { return Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180; }

export function parseSearch(value: unknown): { category: BusinessCategory; profile: BusinessProfile } | null {
  if (!isRecord(value) || typeof value.category !== "string" ||
      !Object.hasOwn(businessTagFilters, value.category) || !isRecord(value.profile)) return null;
  const profile = value.profile;
  if ((profile.coverage !== "local" && profile.coverage !== "nationwide") ||
      typeof profile.country !== "string" || !profile.country.trim() || profile.country.length > 100 ||
      typeof profile.origin !== "string" || profile.origin.length > 100 ||
      (profile.coverage === "local" && !profile.origin.trim()) ||
      (profile.unit !== "miles" && profile.unit !== "kilometers") ||
      typeof profile.distance !== "number" || ![5, 10, 15, 20, 25, 30].includes(profile.distance) ||
      typeof profile.resultLimit !== "number" || ![5, 10, 15, 20, 25, 30].includes(profile.resultLimit)) return null;
  return { category: value.category as BusinessCategory, profile: {
    coverage: profile.coverage, country: profile.country.trim(), origin: profile.origin.trim(),
    distance: profile.distance, unit: profile.unit, resultLimit: profile.resultLimit,
  } };
}

const businessTagFilters: Record<BusinessCategory, string[]> = {
  "Any business": [
    "shop",
    "office",
    "craft",
    "amenity:restaurant",
    "amenity:cafe",
    "amenity:fast_food",
    "amenity:bank",
    "amenity:pharmacy",
    "amenity:clinic",
    "amenity:hospital",
    "amenity:school",
    "amenity:college",
    "amenity:university",
    "tourism:hotel",
    "tourism:guest_house",
    "tourism:hostel",
    "tourism:motel",
  ],
  "Restaurants & cafes": [
    "amenity:restaurant",
    "amenity:cafe",
    "amenity:fast_food",
    "amenity:bar",
    "amenity:pub",
    "amenity:food_court",
  ],
  "Retail stores": ["shop"],
  "Professional services": ["office", "craft"],
  Healthcare: [
    "amenity:hospital",
    "amenity:clinic",
    "amenity:doctors",
    "amenity:dentist",
    "amenity:pharmacy",
    "healthcare",
  ],
  "Hotels & lodging": [
    "tourism:hotel",
    "tourism:guest_house",
    "tourism:hostel",
    "tourism:motel",
  ],
  Education: [
    "amenity:school",
    "amenity:college",
    "amenity:university",
    "amenity:kindergarten",
  ],
  "Home services": ["craft"],
};
const countrywideTagFilters: Record<BusinessCategory, string[]> = {
  "Any business": [
    "shop",
    "office",
    "craft",
    "amenity.restaurant",
    "amenity.cafe",
    "amenity.fast_food",
    "amenity.bar",
    "amenity.pub",
    "amenity.food_court",
    "amenity.bank",
    "amenity.pharmacy",
    "amenity.clinic",
    "amenity.hospital",
    "amenity.doctors",
    "amenity.dentist",
    "amenity.school",
    "amenity.college",
    "amenity.university",
    "amenity.kindergarten",
    "tourism.hotel",
    "tourism.guest_house",
    "tourism.hostel",
    "tourism.motel",
  ],
  "Restaurants & cafes": [
    "amenity.restaurant",
    "amenity.cafe",
    "amenity.fast_food",
    "amenity.bar",
    "amenity.pub",
    "amenity.food_court",
  ],
  "Retail stores": ["shop"],
  "Professional services": ["office", "craft"],
  Healthcare: [
    "healthcare",
    "amenity.hospital",
    "amenity.clinic",
    "amenity.doctors",
    "amenity.dentist",
    "amenity.pharmacy",
  ],
  "Hotels & lodging": [
    "tourism.hotel",
    "tourism.guest_house",
    "tourism.hostel",
    "tourism.motel",
  ],
  Education: [
    "amenity.school",
    "amenity.college",
    "amenity.university",
    "amenity.kindergarten",
  ],
  "Home services": ["craft"],
};

function publicWebsite(value: string | undefined) {
  if (!value) return "";
  try {
    const url = new URL(value.startsWith("http") ? value : `https://${value}`);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

function photonPoint(feature: Record<string, unknown>) {
  if (!isRecord(feature.geometry) || !Array.isArray(feature.geometry.coordinates)) return null;
  const [longitude, latitude] = feature.geometry.coordinates;
  if (
    typeof latitude !== "number" ||
    typeof longitude !== "number" ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    return null;
  }
  return { lat: latitude, lon: longitude };
}

function photonLocation(properties: Record<string, unknown>, place: string, point: { lat: number; lon: number }) {
  const street = [properties.housenumber, properties.street]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(" ");
  const locality = [
    street,
    properties.district,
    properties.city,
    properties.state,
    properties.postcode,
  ].filter((part): part is string => typeof part === "string" && part.trim().length > 0);
  if (locality.length > 0) return [...new Set(locality)].join(", ");
  return `${point.lat.toFixed(4)}, ${point.lon.toFixed(4)} · near ${place}`;
}

function osmCategory(tags: Record<string, string>, fallback: string) {
  const tag = ["shop", "office", "craft", "amenity", "healthcare", "tourism"]
    .find((key) => tags[key]);
  return tag && tags[tag]
    ? tags[tag].replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase())
    : fallback;
}

async function fetchPhotonFeatures(url: URL, signal: AbortSignal, purpose: string) {
  const wait = Math.max(0, 1000 - (Date.now() - lastPhotonRequest));
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  if (signal.aborted) throw new DOMException("Search canceled", "AbortError");
  lastPhotonRequest = Date.now();
  let response: Response;
  try {
    response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error(`The public ${purpose} service is unavailable right now. Please try again later.`);
  }
  if (response.status === 429) {
    throw new Error("The public search service is rate limiting requests. Wait a moment before trying again.");
  }
  if (response.status === 503 || response.status === 504) {
    throw new Error("The public search service is busy. Try again later.");
  }
  if (!response.ok) {
    console.error(`Public ${purpose} service returned HTTP ${response.status}.`);
    throw new Error(`The public ${purpose} service returned an error. Please try again later.`);
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error(`The public ${purpose} service returned an invalid response.`);
  }
  if (!isRecord(data) || !Array.isArray(data.features)) {
    throw new Error(`The public ${purpose} service returned an unexpected response.`);
  }
  return data.features.filter(isRecord);
}

export async function findOSMBusinesses(
  category: BusinessCategory,
  profile: BusinessProfile,
  signal: AbortSignal,
) {
  const location = profile.coverage === "local"
    ? `${profile.origin}, ${profile.country}`
    : profile.country;
  const geocodeUrl = new URL("https://photon.komoot.io/api/");
  geocodeUrl.searchParams.set("q", location);
  geocodeUrl.searchParams.set("limit", "1");
  geocodeUrl.searchParams.set("layer", profile.coverage === "local" ? "city" : "country");
  let geocoded = await fetchPhotonFeatures(geocodeUrl, signal, "location search");
  let firstResult = geocoded.find((feature) => photonPoint(feature) !== null);
  if (!firstResult && profile.coverage === "local") {
    geocodeUrl.searchParams.delete("layer");
    geocoded = await fetchPhotonFeatures(geocodeUrl, signal, "location search");
    firstResult = geocoded.find((feature) =>
      photonPoint(feature) !== null &&
      isRecord(feature.properties) &&
      (feature.properties.osm_key === "place" || typeof feature.properties.postcode === "string"),
    );
  }
  if (!firstResult || !isRecord(firstResult.properties)) {
    return { place: location, businesses: [] as BusinessResult[] };
  }
  const countryCode = typeof firstResult.properties.countrycode === "string"
    ? firstResult.properties.countrycode.toLowerCase()
    : "";
  if (!countryCode) {
    throw new Error("The location service could not verify the country. Try a more specific location.");
  }
  const point = photonPoint(firstResult);
  if (!point) return { place: location, businesses: [] as BusinessResult[] };
  const placeParts = [
    firstResult.properties.name,
    firstResult.properties.state,
    firstResult.properties.country,
  ].filter((part): part is string => typeof part === "string" && part.trim().length > 0);
  const place = [...new Set(placeParts)].join(", ") || location;
  let features: Record<string, unknown>[];
  if (profile.coverage === "local") {
    const nearbyUrl = new URL("https://photon.komoot.io/reverse");
    nearbyUrl.searchParams.set("lat", String(point.lat));
    nearbyUrl.searchParams.set("lon", String(point.lon));
    const radiusKm = profile.distance * (profile.unit === "miles" ? 1.60934 : 1);
    nearbyUrl.searchParams.set("radius", String(Math.min(radiusKm, maximumSearchRadiusKm)));
    nearbyUrl.searchParams.set("limit", String(profile.resultLimit));
    for (const tag of businessTagFilters[category]) {
      nearbyUrl.searchParams.append("osm_tag", tag);
    }
    features = await fetchPhotonFeatures(nearbyUrl, signal, "business search");
  } else {
    const nationwideUrl = new URL("https://photon.komoot.io/api/");
    nationwideUrl.searchParams.set("countrycode", countryCode);
    nationwideUrl.searchParams.set("limit", String(profile.resultLimit));
    nationwideUrl.searchParams.set(
      "include",
      countrywideTagFilters[category].map((tag) => `osm.${tag}`).join(","),
    );
    features = await fetchPhotonFeatures(nationwideUrl, signal, "nationwide business search");
  }
  const businesses = features.flatMap((feature): BusinessResult[] => {
    if (
      !isRecord(feature.properties) ||
      typeof feature.properties.osm_type !== "string" ||
      (typeof feature.properties.osm_id !== "number" && typeof feature.properties.osm_id !== "string")
    ) {
      return [];
    }
    const properties = feature.properties;
    if (
      typeof properties.countrycode !== "string" ||
      properties.countrycode.toLowerCase() !== countryCode
    ) {
      return [];
    }
    if (typeof properties.name !== "string" || !properties.name.trim()) return [];
    const businessPoint = photonPoint(feature);
    if (!businessPoint) return [];
    const extra = isRecord(properties.extra) ? properties.extra : {};
    const tags = Object.fromEntries(
      Object.entries(extra).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
    );
    if (typeof properties.osm_key === "string" && typeof properties.osm_value === "string") {
      tags[properties.osm_key] = properties.osm_value;
    }
    const website = typeof properties.website === "string"
      ? properties.website
      : typeof extra.website === "string"
        ? extra.website
        : "";
    return [{
      id: `${properties.osm_type}/${properties.osm_id}`,
      name: properties.name.trim(),
      category: osmCategory(tags, category),
      location: photonLocation(properties, place, businessPoint),
      website: publicWebsite(website),
      point: isMapPoint(businessPoint) ? businessPoint : null,
    }];
  });
  return {
    place,
    businesses: [...new Map(businesses.map((business) => [business.id, business])).values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, profile.resultLimit),
  };
}
