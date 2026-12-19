import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import {
  computeGisStats,
  parseStoredGeoJson,
  type StoredGeoJsonCollection,
} from "../lib/gisFileParser";

export interface LeafletSchemeItem {
  id: number;
  schemeCode: string;
  schemeNameKh: string;
  schemeNameEn: string;
  latitude: number | null;
  longitude: number | null;
  designCommandAreaHa: number;
  actualIrrigatedHa: number;
  beneficiaryHouseholds: number;
  overallCondition: string;
  priorityScore: number;
  priorityTier: string;
  dataStatus: string;
  scale: string;
  riverBasin?: string | null;
  estimatedRehabCostUsd: number;
  commandBoundaryGeoJson?: string | null;
  province?: { id: number; name: string; khmerName: string };
}

interface LeafletGisMapProps {
  schemes?: LeafletSchemeItem[];
  selectedSchemeId?: number | null;
  onSelectScheme?: (schemeId: number) => void;
  previewLayer?: StoredGeoJsonCollection | null;
  previewLabel?: string;
  colorMode?: "priority" | "condition";
  showPolygons?: boolean;
  showLines?: boolean;
  showPoints?: boolean;
  showSchemePins?: boolean;
  heightClass?: string;
  fitTrigger?: number;
  focusSchemeId?: number | null;
  focusFeatureIndex?: number | null;
}

type BaseMapType = "satellite" | "street" | "terrain";

const TILE_LAYERS: Record<BaseMapType, { url: string; attribution: string; maxZoom: number }> = {
  satellite: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics",
    maxZoom: 19,
  },
  street: {
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 19,
  },
  terrain: {
    url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
    attribution: "Map data: &copy; OpenStreetMap, SRTM | Style: &copy; OpenTopoMap",
    maxZoom: 17,
  },
};

function getSchemeColor(s: LeafletSchemeItem, mode: "priority" | "condition"): string {
  if (mode === "priority") {
    if (s.priorityTier === "High") return "#ef4444";
    if (s.priorityTier === "Medium") return "#f59e0b";
    return "#10b981";
  }
  if (s.overallCondition === "Critical") return "#dc2626";
  if (s.overallCondition === "Poor") return "#f97316";
  if (s.overallCondition === "Fair") return "#eab308";
  return "#16a34a";
}

function escapeHtml(text: unknown): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isPolygonType(t: string): boolean {
  return t === "Polygon" || t === "MultiPolygon";
}

function isLineType(t: string): boolean {
  return t === "LineString" || t === "MultiLineString";
}

function isPointType(t: string): boolean {
  return t === "Point" || t === "MultiPoint";
}

export default function LeafletGisMap({
  schemes = [],
  selectedSchemeId = null,
  onSelectScheme,
  previewLayer = null,
  previewLabel,
  colorMode = "priority",
  showPolygons = true,
  showLines = true,
  showPoints = true,
  showSchemePins = true,
  heightClass = "h-[540px]",
  fitTrigger = 0,
  focusSchemeId = null,
  focusFeatureIndex = null,
}: LeafletGisMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const schemePinsGroupRef = useRef<L.LayerGroup | null>(null);
  const storedShapesGroupRef = useRef<L.LayerGroup | null>(null);
  const previewGroupRef = useRef<L.LayerGroup | null>(null);
  const previewFeatureLayersRef = useRef<Map<number, L.Layer>>(new Map());
  const schemeBoundsRef = useRef<Map<number, L.LatLngBounds>>(new Map());

  const [baseMap, setBaseMap] = useState<BaseMapType>("satellite");

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [12.5657, 104.991], // Cambodia center
      zoom: 7,
      zoomControl: true,
    });

    const cfg = TILE_LAYERS.satellite;
    baseLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
    }).addTo(map);

    storedShapesGroupRef.current = L.layerGroup().addTo(map);
    previewGroupRef.current = L.layerGroup().addTo(map);
    schemePinsGroupRef.current = L.layerGroup().addTo(map);

    mapRef.current = map;

    // Fix sizing when rendered inside tabs/modals
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      baseLayerRef.current = null;
      schemePinsGroupRef.current = null;
      storedShapesGroupRef.current = null;
      previewGroupRef.current = null;
    };
  }, []);

  // Switch base map tiles (Satellite / Street / Terrain)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
    }
    const cfg = TILE_LAYERS[baseMap];
    baseLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
    }).addTo(map);
    baseLayerRef.current.bringToBack();
  }, [baseMap]);

  // Render stored scheme GIS boundaries & markers
  useEffect(() => {
    const map = mapRef.current;
    const pinsGroup = schemePinsGroupRef.current;
    const shapesGroup = storedShapesGroupRef.current;
    if (!map || !pinsGroup || !shapesGroup) return;

    pinsGroup.clearLayers();
    shapesGroup.clearLayers();
    schemeBoundsRef.current.clear();

    schemes.forEach((s) => {
      const markerColor = getSchemeColor(s, colorMode);
      const isSelected = selectedSchemeId === s.id;

      // 1. Draw stored GeoJSON shapes (from previously uploaded KMZ/KML/GeoJSON)
      const stored = parseStoredGeoJson(s.commandBoundaryGeoJson);
      if (stored && stored.features.length > 0) {
        const layer = L.geoJSON(stored as any, {
          filter: (feature: any) => {
            const t = feature?.geometry?.type || "";
            if (isPolygonType(t)) return showPolygons;
            if (isLineType(t)) return showLines;
            if (isPointType(t)) return showPoints;
            return true;
          },
          style: (feature: any) => {
            const props = feature?.properties || {};
            const t = feature?.geometry?.type || "";
            const stroke = props.stroke || markerColor;
            const fill = props.fill || markerColor;
            if (isLineType(t)) {
              return {
                color: stroke,
                weight: Math.max(isSelected ? 4 : 3, props.strokeWidth || 3),
                opacity: 0.92,
              };
            }
            return {
              color: stroke,
              weight: isSelected ? 3 : 2,
              opacity: 0.95,
              fillColor: fill,
              fillOpacity: isSelected ? 0.38 : 0.24,
            };
          },
          pointToLayer: (feature: any, latlng: L.LatLng) => {
            const props = feature?.properties || {};
            return L.circleMarker(latlng, {
              radius: 5,
              color: "#ffffff",
              weight: 1.5,
              fillColor: props.iconColor || props.stroke || markerColor,
              fillOpacity: 0.95,
            });
          },
          onEachFeature: (feature: any, lyr: L.Layer) => {
            const props = feature?.properties || {};
            const name = escapeHtml(props.name || s.schemeNameEn);
            const desc = props.description ? `<div style="margin-top:4px;font-size:11px;opacity:0.85;">${escapeHtml(props.description)}</div>` : "";
            const folder = props.folder ? `<div style="font-size:10px;opacity:0.65;">Folder: ${escapeHtml(props.folder)}</div>` : "";
            (lyr as any).bindPopup(
              `<div style="min-width:180px;">
                <div style="font-size:10px;font-weight:700;color:#0d9488;">${escapeHtml(s.schemeCode)} • Stored GIS</div>
                <div style="font-size:13px;font-weight:700;margin-top:2px;">${name}</div>
                ${folder}
                ${desc}
                <div style="margin-top:4px;font-size:11px;">Scheme: ${escapeHtml(s.schemeNameKh)}</div>
              </div>`,
            );
            lyr.on("click", () => {
              if (onSelectScheme) onSelectScheme(s.id);
            });
          },
        }).addTo(shapesGroup);

        try {
          const b = layer.getBounds();
          if (b.isValid()) {
            schemeBoundsRef.current.set(s.id, b);
          }
        } catch {
          // ignore empty bounds
        }
      }

      // 2. Draw scheme center pin
      if (showSchemePins && s.latitude != null && s.longitude != null) {
        const radius = s.scale === "Large" ? 10 : s.scale === "Medium" ? 8 : 6.5;
        const marker = L.circleMarker([s.latitude, s.longitude], {
          radius: isSelected ? radius + 3 : radius,
          color: "#ffffff",
          weight: isSelected ? 3 : 2,
          fillColor: markerColor,
          fillOpacity: 0.92,
        }).addTo(pinsGroup);

        const hasGis = Boolean(stored && stored.features.length > 0);
        marker.bindTooltip(`${s.schemeCode}: ${s.schemeNameEn}${hasGis ? " (GIS)" : ""}`, {
          direction: "top",
          offset: [0, -8],
        });

        marker.bindPopup(
          `<div style="min-width:190px;">
            <div style="font-size:11px;font-weight:700;color:#0d9488;">${escapeHtml(s.schemeCode)}</div>
            <div style="font-size:13px;font-weight:700;">${escapeHtml(s.schemeNameKh)}</div>
            <div style="font-size:12px;opacity:0.8;">${escapeHtml(s.schemeNameEn)}</div>
            <div style="margin-top:6px;font-size:11px;">
              Area: <b>${(s.designCommandAreaHa || 0).toLocaleString()} ha</b><br/>
              Condition: <b>${escapeHtml(s.overallCondition)}</b> • Priority: <b>${s.priorityScore} (${escapeHtml(s.priorityTier)})</b>
              ${hasGis ? `<br/><span style="color:#0d9488;font-weight:700;">✓ Has saved GIS boundary</span>` : ""}
            </div>
          </div>`,
        );

        marker.on("click", () => {
          if (onSelectScheme) onSelectScheme(s.id);
        });
      }
    });
  }, [schemes, selectedSchemeId, colorMode, showPolygons, showLines, showPoints, showSchemePins, onSelectScheme]);

  // Render uploaded preview layer (e.g. Ang Trapeang Tmar.kmz) and auto-fit to it
  useEffect(() => {
    const map = mapRef.current;
    const previewGroup = previewGroupRef.current;
    if (!map || !previewGroup) return;

    previewGroup.clearLayers();
    previewFeatureLayersRef.current.clear();

    if (!previewLayer || !previewLayer.features || previewLayer.features.length === 0) return;

    const stats = computeGisStats(previewLayer);

    previewLayer.features.forEach((feature, idx) => {
      const t = feature?.geometry?.type || "";
      if (isPolygonType(t) && !showPolygons) return;
      if (isLineType(t) && !showLines) return;
      if (isPointType(t) && !showPoints) return;

      const props = feature.properties || {};
      const summary = stats.featureSummaries[idx];
      const defaultStroke = isLineType(t) ? "#38bdf8" : "#00e5ff";
      const defaultFill = "#06b6d4";
      const isFocused = focusFeatureIndex === idx;

      const singleLayer = L.geoJSON(feature as any, {
        style: () => {
          if (isLineType(t)) {
            return {
              color: isFocused ? "#facc15" : props.stroke || defaultStroke,
              weight: isFocused ? 6 : Math.max(3, props.strokeWidth || 3.5),
              opacity: 0.98,
            };
          }
          return {
            color: isFocused ? "#facc15" : props.stroke || defaultStroke,
            weight: isFocused ? 4 : 2.5,
            opacity: 0.98,
            fillColor: isFocused ? "#facc15" : props.fill || defaultFill,
            fillOpacity: isFocused ? 0.42 : Math.max(0.18, Math.min(0.45, props.fillOpacity ?? 0.28)),
          };
        },
        pointToLayer: (_f: any, latlng: L.LatLng) =>
          L.circleMarker(latlng, {
            radius: isFocused ? 9 : 6.5,
            color: "#ffffff",
            weight: 2,
            fillColor: isFocused ? "#facc15" : props.iconColor || "#f97316",
            fillOpacity: 0.98,
          }),
        onEachFeature: (_f: any, lyr: L.Layer) => {
          const name = escapeHtml(props.name || previewLabel || `Feature ${idx + 1}`);
          const folder = props.folder ? `<div style="font-size:10px;opacity:0.7;">Folder: ${escapeHtml(props.folder)}</div>` : "";
          const metricLine = summary?.areaHa
            ? `<div>Area: <b>${summary.areaHa.toLocaleString()} ha</b></div>`
            : summary?.lengthKm
            ? `<div>Length: <b>${summary.lengthKm.toLocaleString()} km</b></div>`
            : "";
          const desc = props.description
            ? `<div style="margin-top:4px;font-size:11px;opacity:0.85;">${escapeHtml(props.description)}</div>`
            : "";

          (lyr as any).bindPopup(
            `<div style="min-width:190px;">
              <div style="font-size:10px;font-weight:700;color:#0284c7;">Uploaded GIS • ${escapeHtml(t)}</div>
              <div style="font-size:13px;font-weight:700;margin-top:2px;">${name}</div>
              ${folder}
              <div style="margin-top:4px;font-size:11px;">${metricLine}</div>
              ${desc}
            </div>`,
          );

          if (isFocused) {
            setTimeout(() => {
              try {
                (lyr as any).openPopup?.();
              } catch {
                // ignore
              }
            }, 200);
          }
        },
      }).addTo(previewGroup);

      previewFeatureLayersRef.current.set(idx, singleLayer);
    });

    // Fit map directly to the preview layer when loaded or triggered
    if (stats.bounds) {
      const bounds = L.latLngBounds(
        [stats.bounds.minLat, stats.bounds.minLng],
        [stats.bounds.maxLat, stats.bounds.maxLng],
      );
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
      }
    }
  }, [previewLayer, previewLabel, showPolygons, showLines, showPoints, focusFeatureIndex, fitTrigger]);

  // Zoom directly to a focused feature inside the preview layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map || focusFeatureIndex == null) return;
    const lyr = previewFeatureLayersRef.current.get(focusFeatureIndex) as any;
    if (!lyr) return;
    try {
      const b = lyr.getBounds?.();
      if (b && b.isValid()) {
        map.fitBounds(b, { padding: [50, 50], maxZoom: 17 });
      }
    } catch {
      // ignore
    }
  }, [focusFeatureIndex]);

  // Zoom to a selected scheme's stored boundary when requested
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusSchemeId) return;
    const b = schemeBoundsRef.current.get(focusSchemeId);
    if (b && b.isValid()) {
      map.fitBounds(b, { padding: [45, 45], maxZoom: 15 });
      return;
    }
    const target = schemes.find((s) => s.id === focusSchemeId);
    if (target && target.latitude != null && target.longitude != null) {
      map.setView([target.latitude, target.longitude], 13);
    }
  }, [focusSchemeId, schemes]);

  const handleResetCambodia = () => {
    mapRef.current?.setView([12.5657, 104.991], 7);
  };

  return (
    <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900">
      <div ref={containerRef} className={`w-full ${heightClass}`} />

      {/* Top-right Base Map Switcher */}
      <div className="absolute top-3 right-3 z-[400] flex flex-wrap items-center gap-1 rounded-xl bg-white/95 dark:bg-slate-900/95 p-1 shadow-md border border-slate-200 dark:border-slate-700 backdrop-blur-xs">
        {(
          [
            { id: "satellite", label: "Satellite" },
            { id: "street", label: "Street" },
            { id: "terrain", label: "Terrain" },
          ] as const
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setBaseMap(opt.id)}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
              baseMap === opt.id
                ? "bg-teal-600 text-white shadow-xs"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            {opt.label}
          </button>
        ))}
        <button
          type="button"
          onClick={handleResetCambodia}
          title="Zoom out to Cambodia"
          className="rounded-lg px-2 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border-l border-slate-200 dark:border-slate-700 ml-0.5 pl-2"
        >
          🇰🇭 All
        </button>
      </div>
    </div>
  );
}
