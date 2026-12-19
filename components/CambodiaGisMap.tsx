import React, { useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  computeGisStats,
  downloadGeoJsonFile,
  parseGisFile,
  parseStoredGeoJson,
  suggestNameFromFilename,
  type ParsedGisFileResult,
} from "../lib/gisFileParser";
import type { LeafletSchemeItem } from "./LeafletGisMap";

const LeafletGisMap = dynamic(() => import("./LeafletGisMap"), {
  ssr: false,
  loading: () => (
    <div className="h-[540px] w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 flex items-center justify-center text-sm text-slate-500">
      Loading interactive GIS map...
    </div>
  ),
});

interface CambodiaGisMapProps {
  schemes: LeafletSchemeItem[];
  onSelectScheme: (schemeId: number) => void;
  authToken?: string;
  onSchemesUpdated?: () => void;
}

export default function CambodiaGisMap({
  schemes,
  onSelectScheme,
  authToken,
  onSchemesUpdated,
}: CambodiaGisMapProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [colorMode, setColorMode] = useState<"priority" | "condition">("priority");
  const [activeId, setActiveId] = useState<number | null>(schemes[0]?.id ?? null);
  const [focusSchemeId, setFocusSchemeId] = useState<number | null>(null);

  // Layer toggles
  const [showPolygons, setShowPolygons] = useState(true);
  const [showLines, setShowLines] = useState(true);
  const [showPoints, setShowPoints] = useState(true);
  const [showSchemePins, setShowSchemePins] = useState(true);

  // Uploaded GIS file preview state
  const [isDragging, setIsDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [parsedPreview, setParsedPreview] = useState<ParsedGisFileResult | null>(null);
  const [targetSchemeId, setTargetSchemeId] = useState<number | "">("");
  const [updateCenterCoords, setUpdateCenterCoords] = useState(true);
  const [savingToScheme, setSavingToScheme] = useState(false);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [focusFeatureIndex, setFocusFeatureIndex] = useState<number | null>(null);

  const selectedScheme = useMemo(
    () => schemes.find((s) => s.id === activeId) || schemes[0] || null,
    [schemes, activeId],
  );

  const selectedStoredGis = useMemo(() => {
    if (!selectedScheme?.commandBoundaryGeoJson) return null;
    const fc = parseStoredGeoJson(selectedScheme.commandBoundaryGeoJson);
    if (!fc) return null;
    return { fc, stats: computeGisStats(fc) };
  }, [selectedScheme]);

  const schemesWithGisCount = useMemo(
    () => schemes.filter((s) => Boolean(parseStoredGeoJson(s.commandBoundaryGeoJson))).length,
    [schemes],
  );

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    setParsing(true);
    setUploadError(null);
    setUploadSuccess(null);
    setFocusFeatureIndex(null);

    try {
      const result = await parseGisFile(file);
      setParsedPreview(result);
      setFitTrigger((n) => n + 1);

      // Try to smart-match an existing scheme by name (e.g. "Ang Trapeang Tmar.kmz" -> "Trapeang Thmar")
      const cleanName = suggestNameFromFilename(file.name).toLowerCase();
      const tokens = cleanName.split(" ").filter((t) => t.length >= 4 && !["ang", "scheme", "map", "area", "irrigation"].includes(t));
      const matched = schemes.find((s) => {
        const hay = `${s.schemeNameEn} ${s.schemeNameKh}`.toLowerCase();
        return hay.includes(cleanName) || tokens.some((tok) => hay.includes(tok.slice(0, 4)));
      });
      if (matched) {
        setTargetSchemeId(matched.id);
      } else if (selectedScheme) {
        setTargetSchemeId(selectedScheme.id);
      } else {
        setTargetSchemeId("");
      }

      setUploadSuccess(
        `Loaded "${file.name}" — drew ${result.stats.totalFeatures} features (${result.stats.polygonCount} areas, ${result.stats.lineCount} lines, ${result.stats.pointCount} points).`,
      );
    } catch (err: any) {
      setUploadError(err?.message || "Could not read this GIS file.");
    } finally {
      setParsing(false);
    }
  };

  const handleSaveToScheme = async () => {
    if (!parsedPreview || !targetSchemeId || !authToken) return;
    setSavingToScheme(true);
    setUploadError(null);
    setUploadSuccess(null);

    try {
      const payload: Record<string, any> = {
        commandBoundaryGeoJson: JSON.stringify(parsedPreview.collection),
        gisNotes: `Imported from ${parsedPreview.fileName} (${parsedPreview.sourceFormat}) on ${new Date().toISOString().slice(0, 10)}. Features: ${parsedPreview.stats.totalFeatures}, Area: ${parsedPreview.stats.totalAreaHa} ha, Length: ${parsedPreview.stats.totalLengthKm} km.`,
      };

      if (updateCenterCoords && parsedPreview.stats.center) {
        payload.latitude = parsedPreview.stats.center.lat;
        payload.longitude = parsedPreview.stats.center.lng;
      }

      const res = await fetch(`/api/irrigation-schemes/${targetSchemeId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save GIS file to scheme");

      const schemeName = data.schemeNameEn || data.schemeNameKh || `Scheme #${targetSchemeId}`;
      setActiveId(Number(targetSchemeId));
      setFocusSchemeId(Number(targetSchemeId));
      setParsedPreview(null);
      setFocusFeatureIndex(null);
      setUploadSuccess(`Saved "${parsedPreview.fileName}" permanently to ${schemeName} (${data.schemeCode})!`);
      if (onSchemesUpdated) onSchemesUpdated();
    } catch (err: any) {
      setUploadError(err?.message || "Failed to save GIS data.");
    } finally {
      setSavingToScheme(false);
    }
  };

  const handleDownloadSchemeGeoJson = () => {
    if (!selectedScheme || !selectedStoredGis) return;
    downloadGeoJsonFile(selectedStoredGis.fc, `${selectedScheme.schemeCode}-${selectedScheme.schemeNameEn}`);
  };

  const handleMapSelectScheme = (id: number) => {
    setActiveId(id);
  };

  return (
    <div className="space-y-4">
      {/* Friendly GIS File Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const dropped = e.dataTransfer.files?.[0];
          void handleFile(dropped);
        }}
        className={`rounded-2xl border-2 border-dashed p-4 sm:p-5 transition ${
          isDragging
            ? "border-teal-500 bg-teal-50/70 dark:bg-teal-950/40"
            : "border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300 font-extrabold text-sm">
              GIS
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Upload &amp; Draw GIS File (.kmz / .kml / .geojson)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Drag &amp; drop a Google Earth file like <span className="font-semibold text-slate-700 dark:text-slate-300">Ang Trapeang Tmar.kmz</span> — the system automatically extracts areas, canals, and pins and draws them directly on the Satellite map.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".kmz,.kml,.geojson,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                void handleFile(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              disabled={parsing}
              onClick={() => fileInputRef.current?.click()}
              className="rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-bold px-4 py-2.5 shadow-xs transition"
            >
              {parsing ? "Reading file..." : "Upload KMZ / KML / GeoJSON"}
            </button>
            {parsedPreview && (
              <button
                type="button"
                onClick={() => {
                  setParsedPreview(null);
                  setFocusFeatureIndex(null);
                }}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Clear Preview
              </button>
            )}
          </div>
        </div>

        {uploadError && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/50 dark:border-red-900 px-3.5 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
            {uploadError}
          </div>
        )}
        {uploadSuccess && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 dark:border-emerald-900 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {uploadSuccess}
          </div>
        )}

        {/* Save-to-Scheme Action Bar when previewing an uploaded file */}
        {parsedPreview && (
          <div className="mt-4 rounded-xl border border-sky-200 dark:border-sky-900/70 bg-sky-50/70 dark:bg-sky-950/30 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-sky-900 dark:text-sky-200">
                Previewing: {parsedPreview.fileName}{" "}
                <span className="ml-1 rounded bg-sky-200/80 dark:bg-sky-900 px-1.5 py-0.5 text-[10px] font-mono">
                  {parsedPreview.sourceFormat}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                <span>Areas: <b>{parsedPreview.stats.polygonCount}</b></span>
                <span>Lines: <b>{parsedPreview.stats.lineCount}</b></span>
                <span>Points: <b>{parsedPreview.stats.pointCount}</b></span>
                {parsedPreview.stats.totalAreaHa > 0 && (
                  <span>Total Area: <b>{parsedPreview.stats.totalAreaHa.toLocaleString()} ha</b></span>
                )}
                {parsedPreview.stats.totalLengthKm > 0 && (
                  <span>Total Length: <b>{parsedPreview.stats.totalLengthKm.toLocaleString()} km</b></span>
                )}
              </div>
            </div>

            {authToken && (
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={targetSchemeId}
                  onChange={(e) => setTargetSchemeId(e.target.value ? Number(e.target.value) : "")}
                  className="flex-1 min-w-[220px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                >
                  <option value="">-- Choose scheme to save this GIS map --</option>
                  {schemes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.schemeCode} — {s.schemeNameKh} ({s.schemeNameEn})
                    </option>
                  ))}
                </select>

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={updateCenterCoords}
                    onChange={(e) => setUpdateCenterCoords(e.target.checked)}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  <span>Update Lat/Lng center</span>
                </label>

                <button
                  type="button"
                  disabled={!targetSchemeId || savingToScheme}
                  onClick={handleSaveToScheme}
                  className="rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold px-4 py-2 transition"
                >
                  {savingToScheme ? "Saving..." : "Save to Scheme"}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    downloadGeoJsonFile(parsedPreview.collection, suggestNameFromFilename(parsedPreview.fileName))
                  }
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  Download .geojson
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Map + Inspector Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                ផែនទី GIS ប្រព័ន្ធធារាសាស្ត្រជាតិ (Interactive Satellite &amp; GIS Map)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {schemes.length} schemes • {schemesWithGisCount} with saved GIS boundaries • Switch between Satellite / Street / Terrain
              </p>
            </div>

            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-semibold">
              <button
                type="button"
                onClick={() => setColorMode("priority")}
                className={`px-3 py-1.5 rounded-lg transition ${
                  colorMode === "priority"
                    ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                By Priority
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
                By Condition
              </button>
            </div>
          </div>

          <LeafletGisMap
            schemes={schemes}
            selectedSchemeId={activeId}
            onSelectScheme={handleMapSelectScheme}
            previewLayer={parsedPreview?.collection || null}
            previewLabel={parsedPreview?.fileName}
            colorMode={colorMode}
            showPolygons={showPolygons}
            showLines={showLines}
            showPoints={showPoints}
            showSchemePins={showSchemePins}
            fitTrigger={fitTrigger}
            focusSchemeId={focusSchemeId}
            focusFeatureIndex={focusFeatureIndex}
          />

          {/* Layer Visibility Toggles & Legend */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
            <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={showPolygons} onChange={(e) => setShowPolygons(e.target.checked)} className="rounded text-teal-600" />
                <span>Areas (Polygons)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={showLines} onChange={(e) => setShowLines(e.target.checked)} className="rounded text-teal-600" />
                <span>Canals / Dikes (Lines)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={showPoints} onChange={(e) => setShowPoints(e.target.checked)} className="rounded text-teal-600" />
                <span>Structures (Points)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={showSchemePins} onChange={(e) => setShowSchemePins(e.target.checked)} className="rounded text-teal-600" />
                <span>Scheme Pins</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              {colorMode === "priority" ? (
                <>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-red-500"></span> High</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-amber-500"></span> Medium</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500"></span> Low</span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-red-600"></span> Critical</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-orange-500"></span> Poor</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-yellow-500"></span> Fair</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-green-600"></span> Good</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Inspector Panel: Uploaded File Features OR Selected Scheme */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm flex flex-col justify-between gap-4">
          {parsedPreview ? (
            <div className="space-y-3 overflow-hidden flex flex-col flex-1">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-md bg-sky-100 dark:bg-sky-950 px-2 py-0.5 text-[11px] font-bold text-sky-700 dark:text-sky-300">
                    UPLOADED {parsedPreview.sourceFormat}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFocusFeatureIndex(null);
                      setFitTrigger((n) => n + 1);
                    }}
                    className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                  >
                    Fit All
                  </button>
                </div>
                <h4 className="mt-1.5 text-base font-bold text-slate-900 dark:text-white break-words">
                  {parsedPreview.fileName}
                </h4>
                {parsedPreview.stats.center && (
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    Center: {parsedPreview.stats.center.lat.toFixed(5)}°N, {parsedPreview.stats.center.lng.toFixed(5)}°E
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-2.5">
                  <div className="text-slate-500 text-[11px]">Calculated Area</div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {parsedPreview.stats.totalAreaHa.toLocaleString()} ha
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-2.5">
                  <div className="text-slate-500 text-[11px]">Calculated Length</div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {parsedPreview.stats.totalLengthKm.toLocaleString()} km
                  </div>
                </div>
              </div>

              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 pt-1">
                Features Inside File ({parsedPreview.stats.featureSummaries.length})
              </div>
              <div className="flex-1 max-h-[300px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 pr-1">
                {parsedPreview.stats.featureSummaries.map((f) => (
                  <button
                    key={f.index}
                    type="button"
                    onClick={() => setFocusFeatureIndex(f.index)}
                    className={`w-full text-left py-2 px-2 rounded-lg transition text-xs ${
                      focusFeatureIndex === f.index
                        ? "bg-amber-50 dark:bg-amber-950/40"
                        : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white truncate">{f.name}</span>
                      <span className="shrink-0 text-[10px] font-mono text-slate-400">{f.geometryType}</span>
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px] text-slate-500 mt-0.5">
                      {f.folder && <span>{f.folder}</span>}
                      {f.areaHa && <span className="text-teal-600 dark:text-teal-400 font-semibold">{f.areaHa} ha</span>}
                      {f.lengthKm && <span className="text-sky-600 dark:text-sky-400 font-semibold">{f.lengthKm} km</span>}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : selectedScheme ? (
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
                    {selectedScheme.priorityTier} ({selectedScheme.priorityScore} pts)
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

              {/* Stored GIS Boundary Status */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Saved GIS Boundary</span>
                  {selectedStoredGis ? (
                    <span className="rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-bold">
                      Available
                    </span>
                  ) : (
                    <span className="rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 px-2 py-0.5 text-[10px] font-bold">
                      Not uploaded
                    </span>
                  )}
                </div>
                {selectedStoredGis ? (
                  <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                    <div>
                      {selectedStoredGis.stats.totalFeatures} features • {selectedStoredGis.stats.totalAreaHa.toLocaleString()} ha • {selectedStoredGis.stats.totalLengthKm.toLocaleString()} km
                    </div>
                    {selectedStoredGis.fc.metadata?.sourceFileName && (
                      <div className="truncate">File: {selectedStoredGis.fc.metadata.sourceFileName}</div>
                    )}
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setFocusSchemeId(selectedScheme.id)}
                        className="rounded-lg bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300 px-2.5 py-1 font-semibold hover:bg-teal-100"
                      >
                        Zoom to Boundary
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadSchemeGeoJson}
                        className="rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2.5 py-1 font-semibold hover:bg-slate-200"
                      >
                        Download .geojson
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500">
                    Upload a <b>.kmz</b>, <b>.kml</b>, or <b>.geojson</b> file above (or in Module 02) to draw this scheme&apos;s exact boundary.
                  </div>
                )}
              </div>

              {selectedScheme.latitude != null && selectedScheme.longitude != null && (
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  WGS84: {selectedScheme.latitude.toFixed(5)}° N, {selectedScheme.longitude.toFixed(5)}° E
                </div>
              )}
            </div>
          ) : (
            <div className="text-center py-12 text-sm text-slate-500">
              No schemes found for the current filter.
            </div>
          )}

          {selectedScheme && !parsedPreview && (
            <button
              type="button"
              onClick={() => onSelectScheme(selectedScheme.id)}
              className="w-full rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold py-2.5 shadow-sm transition"
            >
              Open 10-Module Scheme Profile →
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
