export type MapPoint = { lat: number; lon: number };
export type Territory = { id: string; name: string; points: MapPoint[] };
export const MAX_TERRITORY_VERTICES = 100;

export function isMapPoint(value: unknown): value is MapPoint {
  if (!value || typeof value !== "object") return false;
  const point = value as Record<string, unknown>;
  return typeof point.lat === "number" && Number.isFinite(point.lat) && Math.abs(point.lat) <= 85 &&
    typeof point.lon === "number" && Number.isFinite(point.lon) && Math.abs(point.lon) <= 180;
}

function cross(a: MapPoint, b: MapPoint, c: MapPoint) {
  return (b.lon - a.lon) * (c.lat - a.lat) - (b.lat - a.lat) * (c.lon - a.lon);
}

function onSegment(a: MapPoint, b: MapPoint, p: MapPoint) {
  return Math.abs(cross(a, b, p)) < 1e-10 &&
    p.lon >= Math.min(a.lon, b.lon) - 1e-10 && p.lon <= Math.max(a.lon, b.lon) + 1e-10 &&
    p.lat >= Math.min(a.lat, b.lat) - 1e-10 && p.lat <= Math.max(a.lat, b.lat) + 1e-10;
}

function intersects(a: MapPoint, b: MapPoint, c: MapPoint, d: MapPoint) {
  const abC = cross(a, b, c);
  const abD = cross(a, b, d);
  const cdA = cross(c, d, a);
  const cdB = cross(c, d, b);
  return ((abC > 0 && abD < 0) || (abC < 0 && abD > 0)) &&
    ((cdA > 0 && cdB < 0) || (cdA < 0 && cdB > 0)) ||
    onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b);
}

export function isValidPolygon(points: MapPoint[]) {
  if (points.length < 3 || points.length > MAX_TERRITORY_VERTICES || !points.every(isMapPoint)) return false;
  if (Math.max(...points.map((point) => point.lon)) - Math.min(...points.map((point) => point.lon)) > 180) return false;
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (a.lat === b.lat && a.lon === b.lon) return false;
    area += a.lon * b.lat - b.lon * a.lat;
    for (let j = i + 1; j < points.length; j++) {
      if (j === i + 1 || (i === 0 && j === points.length - 1)) continue;
      if (intersects(a, b, points[j], points[(j + 1) % points.length])) return false;
    }
  }
  return Math.abs(area) > 1e-10;
}

export function isTerritory(value: unknown): value is Territory {
  if (!value || typeof value !== "object") return false;
  const territory = value as Record<string, unknown>;
  return typeof territory.id === "string" && territory.id.length > 0 &&
    typeof territory.name === "string" && territory.name.trim().length > 0 &&
    Array.isArray(territory.points) && territory.points.every(isMapPoint) && isValidPolygon(territory.points);
}

export function containsPoint(points: MapPoint[], point: MapPoint) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[j];
    const b = points[i];
    if (onSegment(a, b, point)) return true;
    if ((a.lat > point.lat) !== (b.lat > point.lat) &&
      point.lon < (b.lon - a.lon) * (point.lat - a.lat) / (b.lat - a.lat) + a.lon) inside = !inside;
  }
  return inside;
}
