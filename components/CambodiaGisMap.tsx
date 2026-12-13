import React, { useMemo, useState } from "react";

interface GisSchemeItem {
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
  province?: { id: number; name: string; khmerName: string };
}

interface CambodiaGisMapProps {
  schemes: GisSchemeItem[];
  onSelectScheme: (schemeId: number) => void;
}

// WGS84 / EPSG:4326 bounding box for Cambodia
const MIN_LAT = 9.8;
const MAX_LAT = 14.8;
const MIN_LNG = 102.2;
const MAX_LNG = 107.8;

const SVG_W = 860;
const SVG_H = 620;
const PAD = 38;

function project(lat: number, lng: number): { x: number; y: number } {
  const x = PAD + ((lng - MIN_LNG) / (MAX_LNG - MIN_LNG)) * (SVG_W - PAD * 2);
  const y = SVG_H - PAD - ((lat - MIN_LAT) / (MAX_LAT - MIN_LAT)) * (SVG_H - PAD * 2);
  return { x, y };
}

// Simplified Cambodia national border polygon (WGS84 approximate vertices)
const CAMBODIA_BORDER: Array<[number, number]> = [
  [14.22, 102.95], [14.37, 103.5], [14.35, 104.2], [14.42, 104.85], [14.35, 105.45],
  [14.68, 106.05], [14.55, 106.75], [14.62, 107.35], [14.25, 107.58], [13.7, 107.55],
  [13.15, 107.52], [12.5, 107.58], [12.15, 107.05], [12.02, 106.55], [11.65, 106.18],
  [11.35, 105.95], [10.95, 105.85], [10.82, 105.25], [10.55, 104.85], [10.42, 104.35],
  [10.55, 103.85], [10.65, 103.45], [11.15, 103.05], [11.65, 102.92], [12.05, 102.75],
  [12.65, 102.52], [13.25, 102.35], [13.75, 102.55], [14.22, 102.95],
];

// Tonle Sap Lake approximate polygon
const TONLE_SAP: Array<[number, number]> = [
  [13.22, 103.72], [13.15, 103.95], [12.88, 104.22], [12.62, 104.45],
  [12.42, 104.38], [12.55, 104.05], [12.82, 103.82], [13.08, 103.68], [13.22, 103.72],
];

// Mekong River approximate path inside Cambodia
const MEKONG_PATH: Array<[number, number]> = [
  [14.08, 105.88], [13.52, 105.98], [12.95, 106.02], [12.48, 106.04],
  [12.0, 105.48], [11.56, 104.93], [11.15, 105.22], [10.92, 105.12],
];

// Major provincial reference labels
const PROVINCE_LABELS: Array<{ name: string; lat: number; lng: number }> = [
  { name: "Banteay Meanchey", lat: 13.65, lng: 102.98 },
  { name: "Battambang", lat: 13.08, lng: 103.18 },
  { name: "Siem Reap", lat: 13.42, lng: 103.88 },
  { name: "Kampong Thom", lat: 12.71, lng: 104.92 },
  { name: "Pursat", lat: 12.42, lng: 103.85 },
  { name: "Preah Vihear", lat: 13.85, lng: 104.98 },
  { name: "Stung Treng", lat: 13.52, lng: 106.02 },
  { name: "Ratanakiri", lat: 13.73, lng: 107.01 },
  { name: "Kratie", lat: 12.49, lng: 106.05 },
  { name: "Mondulkiri", lat: 12.55, lng: 107.18 },
  { name: "Kampong Cham", lat: 12.01, lng: 105.45 },
  { name: "Kandal / PP", lat: 11.52, lng: 104.92 },
  { name: "Prey Veng", lat: 11.48, lng: 105.35 },
  { name: "Takeo", lat: 10.98, lng: 104.78 },
  { name: "Kampot", lat: 10.65, lng: 104.18 },
  { name: "Svay Rieng", lat: 11.09, lng: 105.81 },
];

function toSvgPoints(coords: Array<[number, number]>): string {
  return coords
    .map(([lat, lng]) => {
      const { x, y } = project(lat, lng);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export default function CambodiaGisMap({ schemes, onSelectScheme }: CambodiaGisMapProps) {
  const [colorMode, setColorMode] = useState<"priority" | "condition">("priority");
  const [activeId, setActiveId] = useState<number | null>(schemes[0]?.id ?? null);

  const mappedSchemes = useMemo(
    () => schemes.filter((s) => s.latitude != null && s.longitude != null),
    [schemes],
  );

  const selectedScheme = useMemo(
    () => mappedSchemes.find((s) => s.id === activeId) || mappedSchemes[0] || null,
    [mappedSchemes, activeId],
  );

  const getMarkerColor = (s: GisSchemeItem) => {
    if (colorMode === "priority") {
      if (s.priorityTier === "High") return "#ef4444";
      if (s.priorityTier === "Medium") return "#f59e0b";
      return "#10b981";
    }
    if (s.overallCondition === "Critical") return "#dc2626";
    if (s.overallCondition === "Poor") return "#f97316";
    if (s.overallCondition === "Fair") return "#eab308";
    return "#16a34a";
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              ផែនទី GIS ប្រព័ន្ធធារាសាស្ត្រជាតិ (WGS84 / EPSG:4326)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Showing {mappedSchemes.length} georeferenced schemes across Cambodia • Click any marker to inspect
            </p>
          </div>

          <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => setColorMode("priority")}
              className={`px-3 py-1.5 rounded-lg transition ${
                colorMode === "priority"
                  ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              Color by Priority
            </button>
            <button
              type="button"
              onClick={() => setColorMode("condition")}
              className={`px-3 py-1.5 rounded-lg transition ${
                colorMode === "condition"
                  ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              Color by Condition
            </button>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-sky-50/40 dark:bg-slate-950">
          <svg viewBox={`0 0 ${SVG_W} ${SVG_H}`} className="w-full h-auto block select-none">
            {/* Coordinate Graticule */}
            {[10, 11, 12, 13, 14].map((lat) => {
              const p1 = project(lat, MIN_LNG);
              const p2 = project(lat, MAX_LNG);
              return (
                <g key={`lat-${lat}`}>
                  <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeDasharray="4 4" strokeWidth="1" />
                  <text x={6} y={p1.y + 4} fontSize="10" className="fill-slate-400 dark:fill-slate-500">{lat}°N</text>
                </g>
              );
            })}
            {[103, 104, 105, 106, 107].map((lng) => {
              const p1 = project(MIN_LAT, lng);
              const p2 = project(MAX_LAT, lng);
              return (
                <g key={`lng-${lng}`}>
                  <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeDasharray="4 4" strokeWidth="1" />
                  <text x={p1.x - 14} y={SVG_H - 12} fontSize="10" className="fill-slate-400 dark:fill-slate-500">{lng}°E</text>
                </g>
              );
            })}

            {/* Cambodia National Boundary */}
            <polygon
              points={toSvgPoints(CAMBODIA_BORDER)}
              className="fill-emerald-50/80 dark:fill-slate-900 stroke-emerald-600/60 dark:stroke-teal-700"
              strokeWidth="2"
            />

            {/* Tonle Sap Lake */}
            <polygon
              points={toSvgPoints(TONLE_SAP)}
              className="fill-sky-300/60 dark:fill-sky-900/60 stroke-sky-500/70"
              strokeWidth="1.5"
            />

            {/* Mekong River */}
            <polyline
              points={toSvgPoints(MEKONG_PATH)}
              fill="none"
              className="stroke-sky-500/70 dark:stroke-sky-600/70"
              strokeWidth="3"
              strokeLinecap="round"
            />

            {/* Province Reference Labels */}
            {PROVINCE_LABELS.map((p) => {
              const { x, y } = project(p.lat, p.lng);
              return (
                <text
                  key={p.name}
                  x={x}
                  y={y}
                  textAnchor="middle"
                  fontSize="9.5"
                  className="fill-slate-400 dark:fill-slate-600 font-medium pointer-events-none"
                >
                  {p.name}
                </text>
              );
            })}

            {/* Irrigation Scheme Markers */}
            {mappedSchemes.map((s) => {
              const { x, y } = project(s.latitude!, s.longitude!);
              const isSelected = selectedScheme?.id === s.id;
              const radius = s.scale === "Large" ? 10 : s.scale === "Medium" ? 8 : 6;
              const color = getMarkerColor(s);
              return (
                <g
                  key={s.id}
                  onClick={() => setActiveId(s.id)}
                  className="cursor-pointer group"
                >
                  {isSelected && (
                    <circle cx={x} cy={y} r={radius + 7} fill={color} fillOpacity="0.22" stroke={color} strokeWidth="1.5" />
                  )}
                  <circle
                    cx={x}
                    cy={y}
                    r={radius}
                    fill={color}
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                  <text
                    x={x}
                    y={y - radius - 5}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    className="fill-slate-800 dark:fill-slate-100 pointer-events-none"
                  >
                    {s.schemeCode.replace("KHM-IRR-", "IRR-")}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Legend */}
        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
          {colorMode === "priority" ? (
            <>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-red-500"></span> High Priority (70–100 pts)</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-amber-500"></span> Medium Priority (40–69 pts)</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-emerald-500"></span> Low Priority (&lt;40 pts)</span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-red-600"></span> Critical</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-orange-500"></span> Poor</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-yellow-500"></span> Fair</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-green-600"></span> Good</span>
            </>
          )}
          <span className="ml-auto text-[11px] text-slate-400">Circle size = Scheme Scale (Large / Medium / Small)</span>
        </div>
      </div>

      {/* Right Inspector Panel */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm flex flex-col justify-between">
        {selectedScheme ? (
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center rounded-md bg-teal-50 dark:bg-teal-950 px-2.5 py-1 text-xs font-mono font-bold text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                  {selectedScheme.schemeCode}
                </span>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  selectedScheme.priorityTier === "High"
                    ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                    : selectedScheme.priorityTier === "Medium"
                    ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                    : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                }`}>
                  {selectedScheme.priorityTier} Priority ({selectedScheme.priorityScore} pts)
                </span>
              </div>
              <h4 className="mt-2 text-lg font-bold text-slate-900 dark:text-white">
                {selectedScheme.schemeNameKh}
              </h4>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {selectedScheme.schemeNameEn}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
                <div className="text-slate-500 dark:text-slate-400">Province</div>
                <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                  {selectedScheme.province?.khmerName || selectedScheme.province?.name}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
                <div className="text-slate-500 dark:text-slate-400">River Basin</div>
                <div className="font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                  {selectedScheme.riverBasin || "—"}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
                <div className="text-slate-500 dark:text-slate-400">Command Area</div>
                <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                  {selectedScheme.designCommandAreaHa.toLocaleString()} ha
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
                <div className="text-slate-500 dark:text-slate-400">Beneficiaries</div>
                <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                  {selectedScheme.beneficiaryHouseholds.toLocaleString()} HH
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
                <div className="text-slate-500 dark:text-slate-400">Condition</div>
                <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                  {selectedScheme.overallCondition}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
                <div className="text-slate-500 dark:text-slate-400">Est. Rehab Cost</div>
                <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                  ${(selectedScheme.estimatedRehabCostUsd || 0).toLocaleString()}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1">
              <div className="font-semibold text-slate-700 dark:text-slate-300">WGS84 Coordinates</div>
              <div className="font-mono text-slate-600 dark:text-slate-400">
                Lat: {selectedScheme.latitude?.toFixed(4)}° N, Lng: {selectedScheme.longitude?.toFixed(4)}° E
              </div>
            </div>
          </div>
        ) : (
          <div className="text-center py-12 text-sm text-slate-500">
            No georeferenced schemes found for the current filter.
          </div>
        )}

        {selectedScheme && (
          <button
            type="button"
            onClick={() => onSelectScheme(selectedScheme.id)}
            className="mt-6 w-full rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold py-2.5 shadow-sm transition"
          >
            Open 10-Module Scheme Profile →
          </button>
        )}
      </div>
    </div>
  );
}
