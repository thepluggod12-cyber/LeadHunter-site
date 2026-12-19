"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as L from "leaflet";
import { containsPoint, isMapPoint, isValidPolygon, MAX_TERRITORY_VERTICES, type MapPoint, type Territory } from "./territory-data";

type Prospect = { id: string; name: string; company: string; location: string; point?: MapPoint };
type Result = { id: string; name: string; location: string; point: MapPoint | null };
type Draft = { id: string | null; name: string; points: MapPoint[] };

export default function TerritoryHunter({
  prospects, results, territories, onChange, onDraftChange, onPlaceProspect, onFindBusinesses,
}: {
  prospects: Prospect[];
  results: Result[];
  territories: Territory[];
  onChange: (territories: Territory[]) => void;
  onDraftChange: (drafting: boolean) => void;
  onPlaceProspect: (id: string, point: MapPoint | undefined) => void;
  onFindBusinesses: () => void;
}) {
  const mapElement = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [placing, setPlacing] = useState(false);
  const [prospectId, setProspectId] = useState("");
  const [error, setError] = useState("");
  const [tileError, setTileError] = useState(false);
  const uncovered = useMemo(() => results.filter((result) =>
    result.point && !territories.some((territory) => containsPoint(territory.points, result.point!))),
  [results, territories]);

  useEffect(() => {
    if (!mapElement.current) return;
    const instance = L.map(mapElement.current, {
      maxBounds: [[-85, -180], [85, 180]],
      maxBoundsViscosity: 1,
      minZoom: 2,
      zoomAnimation: false,
    }).setView([39, -98], 4);
    map.current = instance;
    const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      noWrap: true,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    }).addTo(instance);
    tiles.on("tileerror", () => setTileError(true));
    layer.current = L.layerGroup().addTo(instance);
    const initialPoints = [
      ...prospects.flatMap((prospect) => prospect.point ? [prospect.point] : []),
      ...results.flatMap((result) => result.point ? [result.point] : []),
      ...territories.flatMap((territory) => territory.points),
    ];
    if (initialPoints.length) {
      instance.fitBounds(L.latLngBounds(initialPoints.map((point) => [point.lat, point.lon])), { padding: [30, 30], maxZoom: 12 });
    }
    return () => { instance.remove(); map.current = null; layer.current = null; };
    // The map instance is created once; separate effects update its layers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const handleClick = (event: L.LeafletMouseEvent) => {
      const point = { lat: event.latlng.lat, lon: event.latlng.lng };
      if (!isMapPoint(point)) {
        setError("Choose a location within the map's supported bounds.");
        return;
      }
      if (draft && !draft.id) {
        if (draft.points.length >= MAX_TERRITORY_VERTICES) {
          setError(`A territory can have at most ${MAX_TERRITORY_VERTICES} vertices.`);
          return;
        }
        setError("");
        setDraft((current) => current ? { ...current, points: [...current.points, point] } : current);
      } else if (placing && prospectId) {
        setError("");
        onPlaceProspect(prospectId, point);
        setPlacing(false);
      }
    };
    instance.on("click", handleClick);
    return () => { instance.off("click", handleClick); };
  }, [draft, placing, prospectId, onPlaceProspect]);

  useEffect(() => {
    const group = layer.current;
    if (!group) return;
    group.clearLayers();
    const latLngs = (points: MapPoint[]): L.LatLngExpression[] => points.map((point) => [point.lat, point.lon]);
    for (const territory of territories) {
      if (draft?.id === territory.id) continue;
      const popup = document.createElement("span");
      popup.textContent = territory.name;
      L.polygon(latLngs(territory.points), { color: "#287558", weight: 2, fillOpacity: 0.13 }).bindPopup(popup).addTo(group);
    }
    if (draft) {
      if (draft.points.length > 1) {
        const options = { color: "#7651a5", weight: 2, dashArray: "5 5" };
        (draft.points.length >= 3 ? L.polygon(latLngs(draft.points), options) : L.polyline(latLngs(draft.points), options)).addTo(group);
      }
      draft.points.forEach((point, index) => {
        const marker = L.marker([point.lat, point.lon], {
          draggable: Boolean(draft.id),
          icon: L.divIcon({ className: "territory-vertex", html: "", iconSize: [16, 16], iconAnchor: [8, 8] }),
          title: draft.id ? `Drag vertex ${index + 1}` : `Vertex ${index + 1}`,
        }).addTo(group);
        marker.on("dragend", () => {
          const position = marker.getLatLng();
          setDraft((current) => current ? {
            ...current,
            points: current.points.map((item, i) => i === index ? { lat: position.lat, lon: position.lng } : item),
          } : current);
        });
      });
    }
    const mark = (point: MapPoint, label: string, style: string) => {
      const popup = document.createElement("span");
      popup.textContent = label;
      L.marker([point.lat, point.lon], {
        icon: L.divIcon({ className: `territory-pin ${style}`, html: "", iconSize: [16, 16], iconAnchor: [8, 8] }),
        title: label,
      }).bindPopup(popup).addTo(group);
    };
    for (const prospect of prospects) {
      if (prospect.point) mark(prospect.point, `Saved prospect: ${prospect.name} — ${prospect.location}`, "prospect-pin");
    }
    const uncoveredIds = new Set(uncovered.map((result) => result.id));
    for (const result of results) {
      if (result.point) mark(result.point, `Search result: ${result.name} — ${result.location}`, uncoveredIds.has(result.id) ? "gap-pin" : "result-pin");
    }
  }, [draft, prospects, results, territories, uncovered]);

  function save() {
    if (!draft) return;
    const name = draft.name.trim();
    if (!name || !isValidPolygon(draft.points)) {
      setError(`Enter a name and draw a non-crossing shape with 3–${MAX_TERRITORY_VERTICES} distinct points. Territories cannot cross the date line.`);
      return;
    }
    const territory = { id: draft.id ?? crypto.randomUUID(), name, points: draft.points };
    onChange(draft.id ? territories.map((item) => item.id === draft.id ? territory : item) : [...territories, territory]);
    setDraft(null);
    onDraftChange(false);
    setError("");
  }

  return (
    <section className="territory-panel" aria-label="Territory Hunter">
      <div className="territory-intro">
        <p>Map saved prospects and your latest business search. Draw territories to see which returned businesses fall outside them.</p>
        <p>Coverage gaps are only unassigned results from the current search—not all businesses or a measure of market demand. Search results are not exhaustive and disappear when you leave or refresh the app.</p>
        <p>Map tiles are provided by OpenStreetMap and may be unavailable or rate-limited. The tile provider receives your IP address and the map area you view.</p>
      </div>
      <div className="territory-layout">
        <div className="territory-map-column">
          {tileError && <p className="auth-message" role="alert">Some map tiles could not load. Check your connection or try again later.</p>}
          <div className="territory-map" ref={mapElement} aria-label="Map of territories, prospects and business search results" />
          <div className="territory-legend"><span><i className="legend-prospect" /> Saved prospect</span><span><i className="legend-result" /> Search result inside a territory</span><span><i className="legend-gap" /> Search result outside all territories</span></div>
          <p className="territory-count">{results.length ? `${uncovered.length} of ${results.filter((result) => result.point).length} mapped businesses outside all territories (${results.filter((result) => !result.point).length} cannot be mapped).` : "No search results to estimate coverage yet."} <button type="button" onClick={onFindBusinesses}>Find businesses</button></p>
        </div>
        <div className="territory-controls">
          <h2>Your territories</h2>
          <p>Territories are saved to your private account workspace.</p>
          {draft ? (
            <div className="territory-editor">
              <label htmlFor="territory-name">Territory name</label>
              <input id="territory-name" value={draft.name} maxLength={100} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
              <p>{draft.id ? "Drag the purple vertices on the map to reshape this territory." : "Tap or click the map to add at least three vertices."} {draft.points.length} vertices.</p>
              {error && <p role="alert" className="auth-message">{error}</p>}
              <div className="territory-actions">
                {!draft.id && <button className="button button-secondary" disabled={!draft.points.length} onClick={() => setDraft({ ...draft, points: draft.points.slice(0, -1) })}>Undo point</button>}
                <button className="button button-primary" onClick={save}>Save territory</button>
                <button className="button button-secondary" onClick={() => { setDraft(null); onDraftChange(false); setError(""); }}>Cancel</button>
              </div>
            </div>
          ) : <button className="button button-primary" onClick={() => { setPlacing(false); setError(""); onDraftChange(true); setDraft({ id: null, name: "", points: [] }); }}>Draw territory</button>}
          <ul className="territory-list">
            {territories.map((territory) => <li key={territory.id}>
              <strong>{territory.name}</strong>
              <div className="territory-actions">
                <button className="button button-secondary" disabled={Boolean(draft)} onClick={() => { setPlacing(false); setError(""); onDraftChange(true); setDraft({ ...territory, points: territory.points.map((point) => ({ ...point })) }); }}>Edit</button>
                <button className="button button-secondary" disabled={Boolean(draft)} onClick={() => {
                  if (window.confirm(`Delete territory "${territory.name}"?`)) onChange(territories.filter((item) => item.id !== territory.id));
                }}>Delete</button>
              </div>
            </li>)}
          </ul>
          <div className="territory-placement">
            <label htmlFor="territory-prospect">Place a saved prospect</label>
            <select id="territory-prospect" value={prospectId} onChange={(event) => { setProspectId(event.target.value); setPlacing(false); }}>
              <option value="">Choose a prospect</option>
              {prospects.map((prospect) => <option key={prospect.id} value={prospect.id}>{prospect.name} — {prospect.location}{prospect.point ? "" : " (not mapped)"}</option>)}
            </select>
            <p>Saved search results retain their coordinates. For other prospects, choose one and tap its approximate location on the map; addresses are not sent to a geocoder.</p>
            <div className="territory-actions">
              <button className="button button-secondary" disabled={!prospectId || Boolean(draft)} onClick={() => setPlacing(!placing)}>{placing ? "Cancel placement" : "Place on map"}</button>
              <button className="button button-secondary" disabled={!prospects.find((prospect) => prospect.id === prospectId)?.point || Boolean(draft)} onClick={() => { onPlaceProspect(prospectId, undefined); setPlacing(false); }}>Clear pin</button>
            </div>
            {placing && <p role="status">Tap or click the map to place this prospect.</p>}
            {!draft && error && <p className="auth-message" role="alert">{error}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}
