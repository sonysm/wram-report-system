import React, { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ASSET_TYPES,
  CONDITION_RATINGS,
  FUNDING_SOURCES,
  PROJECT_STATUSES,
  RISK_LEVELS,
  SCHEME_SCALES,
  SCHEME_TYPES,
  WATER_SOURCE_TYPES,
  calculateSchemePriorityScore,
  evaluateSchemeModuleCompletion,
} from "../lib/irrigationScoring";
import {
  computeGisStats,
  downloadGeoJsonFile,
  parseGisFile,
  parseStoredGeoJson,
} from "../lib/gisFileParser";

const LeafletGisMap = dynamic(() => import("./LeafletGisMap"), {
  ssr: false,
  loading: () => (
    <div className="h-[300px] w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 flex items-center justify-center text-xs text-slate-500">
      Loading map preview...
    </div>
  ),
});

interface ProvinceOption {
  id: number;
  name: string;
  khmerName: string;
}

interface IrrigationSchemeModalProps {
  mode: "create" | "edit";
  schemeId?: number | null;
  provinces: ProvinceOption[];
  userRole: string;
  userProvinceId: number | null;
  authToken: string;
  onClose: () => void;
  onSaved: () => void;
}

const INPUT_CLS =
  "w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-teal-500 focus:outline-none";
const LABEL_CLS = "block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1";

export default function IrrigationSchemeModal({
  mode,
  schemeId,
  provinces,
  userRole,
  userProvinceId,
  authToken,
  onClose,
  onSaved,
}: IrrigationSchemeModalProps) {
  const [activeModule, setActiveModule] = useState<string>("identification");
  const [loading, setLoading] = useState(mode === "edit");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [parsingGis, setParsingGis] = useState(false);
  const [gisFitTrigger, setGisFitTrigger] = useState(0);
  const gisInputRef = useRef<HTMLInputElement | null>(null);

  const [form, setForm] = useState<any>({
    schemeCode: "",
    schemeNameKh: "",
    schemeNameEn: "",
    provinceId: userProvinceId || provinces[0]?.id || "",
    managingDepartment: "Department of Irrigated Agriculture",
    pdwramName: "",
    ownershipAgency: "MOWRAM",
    operatingAgency: "PDWRAM",
    scale: "Medium",
    schemeType: "Gravity",
    constructionYear: "",
    rehabilitationYear: "",
    dataStatus: "Draft",

    latitude: "",
    longitude: "",
    elevationM: "",
    riverBasin: "",
    subBasin: "",
    commandBoundaryGeoJson: "",
    gisNotes: "",

    designDischargeM3s: "",
    reservoirCapacityM3: "",
    mainCanalLengthKm: "",
    secondaryCanalLengthKm: "",
    gatesCount: "",
    pumpingCapacityM3s: "",
    drainageInfrastructure: "",

    designCommandAreaHa: 0,
    potentialAreaHa: 0,
    wetSeasonIrrigatedHa: 0,
    drySeasonIrrigatedHa: 0,
    actualIrrigatedHa: 0,
    croppingIntensityPct: 100,
    beneficiaryHouseholds: 0,
    mainCrops: "Wet-season Rice, Dry-season Rice",
    waterDeliveryReliability: "Medium",

    schemeOperator: "PDWRAM",
    fwucStatus: "Not Established",
    fwucName: "",
    fwucMembersCount: "",
    annualOmBudgetUsd: "",
    annualOmBudgetKhr: "",
    waterFeeCollectionStatus: "Partial",
    maintenanceArrangements: "",

    overallCondition: "Fair",
    structuralDamageLevel: "Moderate",
    sedimentationLevel: "Moderate",
    mechElecCondition: "Fair",
    safetyRequirements: "",
    inspectionNotes: "",
    estimatedRehabCostUsd: 0,

    floodExposure: "Medium",
    droughtVulnerability: "Medium",
    waterAvailabilityTrend: "Seasonal Deficit",
    resilienceMeasures: "",
    emergencyPreparedness: "Partial",
    climateRiskNotes: "",

    economicImportance: "Medium",
    implementationReadiness: "Medium",

    waterSources: [],
    assets: [],
    investments: [],
    performances: [],
    verificationLogs: [],
  });

  // Child quick-add forms
  const [newWs, setNewWs] = useState({ sourceType: "River", sourceName: "", catchmentName: "", designDischarge: "", storageCapacity: "", reliability: "Seasonal" });
  const [newAsset, setNewAsset] = useState({ assetName: "", assetType: "Gate", dimensionSpec: "", lengthKm: "", capacityValue: "", capacityUnit: "m3/s", quantity: 1, condition: "Fair", rehabCostUsd: 0 });
  const [newInv, setNewInv] = useState({ projectTitle: "", fundingSource: "National Budget", projectStatus: "Proposed", estimatedCostUsd: 0, startYear: 2027, endYear: 2028, readinessLevel: "Medium" });
  const [newPerf, setNewPerf] = useState({ reportingYear: 2025, season: "Wet", actualIrrigatedHa: 0, waterDeliveredM3: "", irrigationEfficiency: 60, agriculturalProdTons: "", beneficiaryHouseholds: "" });

  const loadScheme = async (id: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/irrigation-schemes/${id}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load scheme");
      setForm({
        ...data,
        constructionYear: data.constructionYear ?? "",
        rehabilitationYear: data.rehabilitationYear ?? "",
        latitude: data.latitude ?? "",
        longitude: data.longitude ?? "",
        elevationM: data.elevationM ?? "",
        designDischargeM3s: data.designDischargeM3s ?? "",
        reservoirCapacityM3: data.reservoirCapacityM3 ?? "",
        mainCanalLengthKm: data.mainCanalLengthKm ?? "",
        secondaryCanalLengthKm: data.secondaryCanalLengthKm ?? "",
        gatesCount: data.gatesCount ?? "",
        pumpingCapacityM3s: data.pumpingCapacityM3s ?? "",
        fwucMembersCount: data.fwucMembersCount ?? "",
        annualOmBudgetUsd: data.annualOmBudgetUsd ?? "",
        annualOmBudgetKhr: data.annualOmBudgetKhr ?? "",
      });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (mode === "edit" && schemeId) {
      void loadScheme(schemeId);
    }
  }, [mode, schemeId]);

  const livePriority = useMemo(() => calculateSchemePriorityScore(form), [form]);
  const completion = useMemo(() => evaluateSchemeModuleCompletion(form), [form]);
  const storedGis = useMemo(() => {
    const fc = parseStoredGeoJson(form.commandBoundaryGeoJson);
    if (!fc) return null;
    return { fc, stats: computeGisStats(fc) };
  }, [form.commandBoundaryGeoJson]);

  const handleUploadGisInModal = async (file: File | null | undefined) => {
    if (!file) return;
    setParsingGis(true);
    setError(null);
    setNotice(null);
    try {
      const result = await parseGisFile(file);
      setForm((prev: any) => ({
        ...prev,
        commandBoundaryGeoJson: JSON.stringify(result.collection),
        latitude: result.stats.center ? result.stats.center.lat : prev.latitude,
        longitude: result.stats.center ? result.stats.center.lng : prev.longitude,
        gisNotes:
          prev.gisNotes && String(prev.gisNotes).trim() !== ""
            ? prev.gisNotes
            : `Imported from ${result.fileName} (${result.sourceFormat}). Features: ${result.stats.totalFeatures}, Area: ${result.stats.totalAreaHa} ha, Length: ${result.stats.totalLengthKm} km.`,
      }));
      setGisFitTrigger((n) => n + 1);
      setNotice(
        `Loaded "${result.fileName}" (${result.stats.totalFeatures} features, ${result.stats.totalAreaHa.toLocaleString()} ha, ${result.stats.totalLengthKm.toLocaleString()} km). Click "Save Changes" to store permanently.`,
      );
    } catch (err: any) {
      setError(err?.message || "Failed to parse GIS file.");
    } finally {
      setParsingGis(false);
    }
  };

  const updateField = (key: string, value: any) => {
    setForm((prev: any) => ({ ...prev, [key]: value }));
  };

  const handleSaveScheme = async (workflowAction?: string) => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const url = mode === "create" ? "/api/irrigation-schemes" : `/api/irrigation-schemes/${schemeId}`;
      const method = mode === "create" ? "POST" : "PATCH";
      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          ...form,
          ...(workflowAction ? { workflowAction } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save scheme");

      onSaved();
      if (mode === "create") {
        onClose();
      } else {
        setForm((prev: any) => ({ ...prev, ...data }));
        setNotice(workflowAction ? `Workflow updated (${data.dataStatus})` : "Saved scheme changes");
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleAddChild = async (endpoint: string, payload: any, resetFn: () => void) => {
    if (!schemeId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/irrigation-schemes/${schemeId}/${endpoint}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to add ${endpoint}`);
      resetFn();
      await loadScheme(schemeId);
      onSaved();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteChild = async (endpoint: string, itemId: number) => {
    if (!schemeId) return;
    try {
      const res = await fetch(`/api/irrigation-schemes/${schemeId}/${endpoint}?itemId=${itemId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) throw new Error("Delete failed");
      await loadScheme(schemeId);
      onSaved();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-6">
      <div className="relative flex flex-col w-full max-w-6xl max-h-[92vh] rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-6 py-4 bg-slate-50/70 dark:bg-slate-900">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-teal-600 px-2.5 py-0.5 text-xs font-mono font-bold text-white">
                {mode === "create" ? "NEW SCHEME" : form.schemeCode || "KHM-IRR-..."}
              </span>
              {mode === "edit" && (
                <span className="rounded-full bg-slate-200 dark:bg-slate-800 px-2.5 py-0.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                  {form.dataStatus}
                </span>
              )}
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                livePriority.priorityTier === "High"
                  ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                  : livePriority.priorityTier === "Medium"
                  ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                  : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
              }`}>
                Priority: {livePriority.totalScore} pts ({livePriority.priorityTier})
              </span>
            </div>
            <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
              {mode === "create"
                ? "ចុះបញ្ជីប្រព័ន្ធធារាសាស្ត្រថ្មី (Register Irrigation Scheme)"
                : `${form.schemeNameKh || ""} ${form.schemeNameEn ? `• ${form.schemeNameEn}` : ""}`}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {mode === "edit" && (
              <div className="hidden sm:flex items-center gap-2 mr-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Profile Completion:</span>
                <span className="font-bold text-teal-600 dark:text-teal-400">
                  {completion.completedCount}/{completion.totalCount} ({completion.percentage}%)
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Close ✕
            </button>
          </div>
        </div>

        {/* Body */}
        {loading ? (
          <div className="flex-1 flex items-center justify-center p-12 text-sm text-slate-500">
            Loading 10-module scheme profile...
          </div>
        ) : (
          <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
            {/* Left 10-Module Sidebar */}
            <aside className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-3 overflow-x-auto md:overflow-y-auto flex md:flex-col gap-1.5">
              {completion.modules.map((m) => {
                const active = activeModule === m.key;
                const disabledInCreate = mode === "create" && ["waterSources", "assets", "investment", "monitoring"].includes(m.key);
                return (
                  <button
                    key={m.key}
                    type="button"
                    disabled={disabledInCreate}
                    onClick={() => setActiveModule(m.key)}
                    className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition shrink-0 ${
                      active
                        ? "bg-teal-600 text-white shadow-xs"
                        : disabledInCreate
                        ? "opacity-40 cursor-not-allowed text-slate-400"
                        : "text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`font-mono text-[11px] ${active ? "text-teal-100" : "text-slate-400"}`}>
                        {m.number}
                      </span>
                      <div className="truncate">
                        <div className="truncate">{m.titleEn}</div>
                        <div className={`text-[10px] truncate ${active ? "text-teal-100" : "text-slate-400"}`}>
                          {m.titleKh}
                        </div>
                      </div>
                    </div>
                    {m.completed && (
                      <span className={`text-[11px] ${active ? "text-white" : "text-emerald-500"}`}>✓</span>
                    )}
                  </button>
                );
              })}
            </aside>

            {/* Right Module Form Area */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/50 dark:border-red-900 px-4 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}
              {notice && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 dark:border-emerald-900 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  {notice}
                </div>
              )}

              {/* MODULE 01: IDENTIFICATION */}
              {activeModule === "identification" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className={LABEL_CLS}>National Scheme ID</label>
                    <input
                      className={INPUT_CLS}
                      value={form.schemeCode}
                      onChange={(e) => updateField("schemeCode", e.target.value)}
                      placeholder="Auto-generated (KHM-IRR-XXXXXX)"
                      disabled={mode === "edit"}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Official Khmer Name *</label>
                    <input
                      className={INPUT_CLS}
                      value={form.schemeNameKh}
                      onChange={(e) => updateField("schemeNameKh", e.target.value)}
                      placeholder="ប្រព័ន្ធធារាសាស្ត្រ..."
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Official English Name *</label>
                    <input
                      className={INPUT_CLS}
                      value={form.schemeNameEn}
                      onChange={(e) => updateField("schemeNameEn", e.target.value)}
                      placeholder="Scheme Name (English)"
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Province *</label>
                    <select
                      className={INPUT_CLS}
                      value={form.provinceId}
                      disabled={userRole !== "admin" && Boolean(userProvinceId)}
                      onChange={(e) => updateField("provinceId", Number(e.target.value))}
                    >
                      {provinces.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.khmerName} ({p.name})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Scheme Scale</label>
                    <select className={INPUT_CLS} value={form.scale} onChange={(e) => updateField("scale", e.target.value)}>
                      {SCHEME_SCALES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Scheme Type</label>
                    <select className={INPUT_CLS} value={form.schemeType} onChange={(e) => updateField("schemeType", e.target.value)}>
                      {SCHEME_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Managing Department</label>
                    <input className={INPUT_CLS} value={form.managingDepartment || ""} onChange={(e) => updateField("managingDepartment", e.target.value)} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Responsible PDWRAM</label>
                    <input className={INPUT_CLS} value={form.pdwramName || ""} onChange={(e) => updateField("pdwramName", e.target.value)} placeholder="e.g. PDWRAM Battambang" />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Ownership / Operating Agency</label>
                    <input className={INPUT_CLS} value={form.operatingAgency || ""} onChange={(e) => updateField("operatingAgency", e.target.value)} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Construction Year</label>
                    <input type="number" className={INPUT_CLS} value={form.constructionYear} onChange={(e) => updateField("constructionYear", e.target.value)} placeholder="e.g. 1995" />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Last Rehabilitation Year</label>
                    <input type="number" className={INPUT_CLS} value={form.rehabilitationYear} onChange={(e) => updateField("rehabilitationYear", e.target.value)} placeholder="e.g. 2018" />
                  </div>
                </div>
              )}

              {/* MODULE 02: GIS */}
              {activeModule === "gis" && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <label className={LABEL_CLS}>Latitude (WGS84 / EPSG:4326)</label>
                      <input type="number" step="0.0001" className={INPUT_CLS} value={form.latitude} onChange={(e) => updateField("latitude", e.target.value)} placeholder="e.g. 12.9120" />
                    </div>
                    <div>
                      <label className={LABEL_CLS}>Longitude (WGS84 / EPSG:4326)</label>
                      <input type="number" step="0.0001" className={INPUT_CLS} value={form.longitude} onChange={(e) => updateField("longitude", e.target.value)} placeholder="e.g. 103.1850" />
                    </div>
                    <div>
                      <label className={LABEL_CLS}>Elevation (m)</label>
                      <input type="number" className={INPUT_CLS} value={form.elevationM} onChange={(e) => updateField("elevationM", e.target.value)} />
                    </div>
                    <div>
                      <label className={LABEL_CLS}>River Basin</label>
                      <input className={INPUT_CLS} value={form.riverBasin || ""} onChange={(e) => updateField("riverBasin", e.target.value)} placeholder="e.g. Sangker River Basin" />
                    </div>
                    <div>
                      <label className={LABEL_CLS}>Sub-Basin</label>
                      <input className={INPUT_CLS} value={form.subBasin || ""} onChange={(e) => updateField("subBasin", e.target.value)} />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3">
                      <label className={LABEL_CLS}>Spatial / GIS Notes</label>
                      <textarea rows={2} className={INPUT_CLS} value={form.gisNotes || ""} onChange={(e) => updateField("gisNotes", e.target.value)} placeholder="GIS layer reference, canal alignment notes, or boundary polygon metadata..." />
                    </div>
                  </div>

                  {/* KMZ / KML / GeoJSON Upload & Live Preview */}
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/30">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                          GIS Boundary File (.kmz / .kml / .geojson)
                        </h4>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Upload a Google Earth file to draw this scheme&apos;s boundaries, canals, and gates automatically and auto-fill center coordinates.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          ref={gisInputRef}
                          type="file"
                          accept=".kmz,.kml,.geojson,.json"
                          className="hidden"
                          onChange={(e) => {
                            void handleUploadGisInModal(e.target.files?.[0]);
                            e.target.value = "";
                          }}
                        />
                        <button
                          type="button"
                          disabled={parsingGis}
                          onClick={() => gisInputRef.current?.click()}
                          className="rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-bold px-3.5 py-2"
                        >
                          {parsingGis ? "Reading..." : storedGis ? "Replace GIS File" : "Upload KMZ / KML / GeoJSON"}
                        </button>
                        {storedGis && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                downloadGeoJsonFile(
                                  storedGis.fc,
                                  `${form.schemeCode || "scheme"}-${form.schemeNameEn || "boundary"}`,
                                )
                              }
                              className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              Download .geojson
                            </button>
                            <button
                              type="button"
                              onClick={() => updateField("commandBoundaryGeoJson", "")}
                              className="rounded-xl border border-red-200 dark:border-red-900 px-3 py-2 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              Remove
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {storedGis ? (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          {storedGis.fc.metadata?.sourceFileName && (
                            <span className="rounded bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300 px-2 py-0.5">
                              {storedGis.fc.metadata.sourceFileName}
                            </span>
                          )}
                          <span>Areas: <b>{storedGis.stats.polygonCount}</b></span>
                          <span>Lines: <b>{storedGis.stats.lineCount}</b></span>
                          <span>Points: <b>{storedGis.stats.pointCount}</b></span>
                          <span>Total Area: <b>{storedGis.stats.totalAreaHa.toLocaleString()} ha</b></span>
                          <span>Total Length: <b>{storedGis.stats.totalLengthKm.toLocaleString()} km</b></span>
                        </div>
                        <LeafletGisMap
                          previewLayer={storedGis.fc}
                          previewLabel={form.schemeNameEn || form.schemeNameKh}
                          heightClass="h-[300px]"
                          showSchemePins={false}
                          fitTrigger={gisFitTrigger}
                        />
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 py-8 text-center text-xs text-slate-500">
                        No GIS boundary file uploaded yet for this scheme. Click <b>Upload KMZ / KML / GeoJSON</b> above to attach and preview one.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* MODULE 03: WATER SOURCES */}
              {activeModule === "waterSources" && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={LABEL_CLS}>Design Discharge (m³/s)</label>
                      <input type="number" step="0.1" className={INPUT_CLS} value={form.designDischargeM3s} onChange={(e) => updateField("designDischargeM3s", e.target.value)} />
                    </div>
                    <div>
                      <label className={LABEL_CLS}>Total Reservoir Storage Capacity (m³)</label>
                      <input type="number" className={INPUT_CLS} value={form.reservoirCapacityM3} onChange={(e) => updateField("reservoirCapacityM3", e.target.value)} />
                    </div>
                  </div>

                  {mode === "edit" && (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Linked Water Sources</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                        <select className={INPUT_CLS} value={newWs.sourceType} onChange={(e) => setNewWs({ ...newWs, sourceType: e.target.value })}>
                          {WATER_SOURCE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                        <input className={INPUT_CLS} placeholder="Source Name *" value={newWs.sourceName} onChange={(e) => setNewWs({ ...newWs, sourceName: e.target.value })} />
                        <input className={INPUT_CLS} placeholder="Catchment" value={newWs.catchmentName} onChange={(e) => setNewWs({ ...newWs, catchmentName: e.target.value })} />
                        <select className={INPUT_CLS} value={newWs.reliability} onChange={(e) => setNewWs({ ...newWs, reliability: e.target.value })}>
                          <option value="Year-round">Year-round</option>
                          <option value="Seasonal">Seasonal</option>
                          <option value="Intermittent">Intermittent</option>
                          <option value="Scarce">Scarce</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            handleAddChild("water-sources", newWs, () =>
                              setNewWs({ sourceType: "River", sourceName: "", catchmentName: "", designDischarge: "", storageCapacity: "", reliability: "Seasonal" }),
                            )
                          }
                          className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold px-3 py-2"
                        >
                          + Add Source
                        </button>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {(form.waterSources || []).map((ws: any) => (
                          <div key={ws.id} className="flex items-center justify-between py-2 text-xs">
                            <div>
                              <span className="font-bold text-slate-900 dark:text-white">{ws.sourceName}</span>
                              <span className="ml-2 text-slate-500">({ws.sourceType} • {ws.reliability})</span>
                              {ws.catchmentName && <span className="ml-2 text-slate-400">Catchment: {ws.catchmentName}</span>}
                            </div>
                            <button type="button" onClick={() => handleDeleteChild("water-sources", ws.id)} className="text-red-500 hover:underline">Remove</button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* MODULE 04: INFRASTRUCTURE ASSETS */}
              {activeModule === "assets" && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className={LABEL_CLS}>Main Canal Length (km)</label>
                      <input type="number" step="0.1" className={INPUT_CLS} value={form.mainCanalLengthKm} onChange={(e) => updateField("mainCanalLengthKm", e.target.value)} />
                    </div>
                    <div>
                      <label className={LABEL_CLS}>Secondary Canal Length (km)</label>
                      <input type="number" step="0.1" className={INPUT_CLS} value={form.secondaryCanalLengthKm} onChange={(e) => updateField("secondaryCanalLengthKm", e.target.value)} />
                    </div>
                    <div>
                      <label className={LABEL_CLS}>Total Gates & Regulators</label>
                      <input type="number" className={INPUT_CLS} value={form.gatesCount} onChange={(e) => updateField("gatesCount", e.target.value)} />
                    </div>
                    <div>
                      <label className={LABEL_CLS}>Pumping Capacity (m³/s)</label>
                      <input type="number" step="0.1" className={INPUT_CLS} value={form.pumpingCapacityM3s} onChange={(e) => updateField("pumpingCapacityM3s", e.target.value)} />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={LABEL_CLS}>Drainage Infrastructure</label>
                      <input className={INPUT_CLS} value={form.drainageInfrastructure || ""} onChange={(e) => updateField("drainageInfrastructure", e.target.value)} />
                    </div>
                  </div>

                  {mode === "edit" && (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Individual Physical Assets (Linked to {form.schemeCode})
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
                        <input className={`${INPUT_CLS} sm:col-span-2`} placeholder="Asset Name *" value={newAsset.assetName} onChange={(e) => setNewAsset({ ...newAsset, assetName: e.target.value })} />
                        <select className={INPUT_CLS} value={newAsset.assetType} onChange={(e) => setNewAsset({ ...newAsset, assetType: e.target.value })}>
                          {ASSET_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                        <select className={INPUT_CLS} value={newAsset.condition} onChange={(e) => setNewAsset({ ...newAsset, condition: e.target.value })}>
                          {CONDITION_RATINGS.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                        <input type="number" className={INPUT_CLS} placeholder="Rehab USD" value={newAsset.rehabCostUsd} onChange={(e) => setNewAsset({ ...newAsset, rehabCostUsd: Number(e.target.value) })} />
                        <button
                          type="button"
                          onClick={() =>
                            handleAddChild("assets", newAsset, () =>
                              setNewAsset({ assetName: "", assetType: "Gate", dimensionSpec: "", lengthKm: "", capacityValue: "", capacityUnit: "m3/s", quantity: 1, condition: "Fair", rehabCostUsd: 0 }),
                            )
                          }
                          className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold px-3 py-2"
                        >
                          + Register Asset
                        </button>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {(form.assets || []).map((a: any) => (
                          <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                            <div>
                              <span className="font-mono font-bold text-teal-600 dark:text-teal-400 mr-2">{a.assetCode}</span>
                              <span className="font-semibold text-slate-900 dark:text-white">{a.assetName}</span>
                              <span className="ml-2 text-slate-500">[{a.assetType}] • {a.condition} • ${(a.rehabCostUsd || 0).toLocaleString()}</span>
                            </div>
                            <button type="button" onClick={() => handleDeleteChild("assets", a.id)} className="text-red-500 hover:underline">Delete</button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* MODULE 05: IRRIGATION SERVICE */}
              {activeModule === "service" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className={LABEL_CLS}>Design Command Area (ha)</label>
                    <input type="number" className={INPUT_CLS} value={form.designCommandAreaHa} onChange={(e) => updateField("designCommandAreaHa", Number(e.target.value))} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Potential Irrigable Area (ha)</label>
                    <input type="number" className={INPUT_CLS} value={form.potentialAreaHa} onChange={(e) => updateField("potentialAreaHa", Number(e.target.value))} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Actual Irrigated Area (ha)</label>
                    <input type="number" className={INPUT_CLS} value={form.actualIrrigatedHa} onChange={(e) => updateField("actualIrrigatedHa", Number(e.target.value))} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Wet-Season Irrigated Area (ha)</label>
                    <input type="number" className={INPUT_CLS} value={form.wetSeasonIrrigatedHa} onChange={(e) => updateField("wetSeasonIrrigatedHa", Number(e.target.value))} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Dry-Season Irrigated Area (ha)</label>
                    <input type="number" className={INPUT_CLS} value={form.drySeasonIrrigatedHa} onChange={(e) => updateField("drySeasonIrrigatedHa", Number(e.target.value))} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Cropping Intensity (%)</label>
                    <input type="number" className={INPUT_CLS} value={form.croppingIntensityPct} onChange={(e) => updateField("croppingIntensityPct", Number(e.target.value))} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Beneficiary Households</label>
                    <input type="number" className={INPUT_CLS} value={form.beneficiaryHouseholds} onChange={(e) => updateField("beneficiaryHouseholds", Number(e.target.value))} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Water Delivery Reliability</label>
                    <select className={INPUT_CLS} value={form.waterDeliveryReliability} onChange={(e) => updateField("waterDeliveryReliability", e.target.value)}>
                      <option value="High">High</option>
                      <option value="Medium">Medium</option>
                      <option value="Low">Low</option>
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Main Crops</label>
                    <input className={INPUT_CLS} value={form.mainCrops || ""} onChange={(e) => updateField("mainCrops", e.target.value)} />
                  </div>
                </div>
              )}

              {/* MODULE 06: O&M & FWUC */}
              {activeModule === "om" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className={LABEL_CLS}>Scheme Operator</label>
                    <input className={INPUT_CLS} value={form.schemeOperator || ""} onChange={(e) => updateField("schemeOperator", e.target.value)} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>FWUC Status</label>
                    <select className={INPUT_CLS} value={form.fwucStatus} onChange={(e) => updateField("fwucStatus", e.target.value)}>
                      <option value="Established & Active">Established & Active</option>
                      <option value="Established - Inactive">Established - Inactive</option>
                      <option value="In Progress">In Progress</option>
                      <option value="Not Established">Not Established</option>
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>FWUC Name</label>
                    <input className={INPUT_CLS} value={form.fwucName || ""} onChange={(e) => updateField("fwucName", e.target.value)} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>FWUC Members Count</label>
                    <input type="number" className={INPUT_CLS} value={form.fwucMembersCount} onChange={(e) => updateField("fwucMembersCount", e.target.value)} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Annual O&M Budget (USD)</label>
                    <input type="number" className={INPUT_CLS} value={form.annualOmBudgetUsd} onChange={(e) => updateField("annualOmBudgetUsd", e.target.value)} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Water Fee Collection Status</label>
                    <select className={INPUT_CLS} value={form.waterFeeCollectionStatus || "Partial"} onChange={(e) => updateField("waterFeeCollectionStatus", e.target.value)}>
                      <option value="Active">Active</option>
                      <option value="Partial">Partial</option>
                      <option value="None">None</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className={LABEL_CLS}>Maintenance Arrangements</label>
                    <textarea rows={3} className={INPUT_CLS} value={form.maintenanceArrangements || ""} onChange={(e) => updateField("maintenanceArrangements", e.target.value)} />
                  </div>
                </div>
              )}

              {/* MODULE 07: CONDITION ASSESSMENT */}
              {activeModule === "condition" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className={LABEL_CLS}>Overall Physical Condition</label>
                    <select className={INPUT_CLS} value={form.overallCondition} onChange={(e) => updateField("overallCondition", e.target.value)}>
                      {CONDITION_RATINGS.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Structural Damage Level</label>
                    <select className={INPUT_CLS} value={form.structuralDamageLevel} onChange={(e) => updateField("structuralDamageLevel", e.target.value)}>
                      <option value="None">None</option>
                      <option value="Minor">Minor</option>
                      <option value="Moderate">Moderate</option>
                      <option value="Severe">Severe</option>
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Sedimentation & Canal Blockage</label>
                    <select className={INPUT_CLS} value={form.sedimentationLevel} onChange={(e) => updateField("sedimentationLevel", e.target.value)}>
                      <option value="Low">Low</option>
                      <option value="Moderate">Moderate</option>
                      <option value="High">High</option>
                      <option value="Blocked">Blocked</option>
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Mechanical & Electrical Condition</label>
                    <select className={INPUT_CLS} value={form.mechElecCondition} onChange={(e) => updateField("mechElecCondition", e.target.value)}>
                      {CONDITION_RATINGS.map((c) => <option key={c} value={c}>{c}</option>)}
                      <option value="N/A">N/A</option>
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Estimated Rehabilitation Cost (USD)</label>
                    <input type="number" className={INPUT_CLS} value={form.estimatedRehabCostUsd} onChange={(e) => updateField("estimatedRehabCostUsd", Number(e.target.value))} />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className={LABEL_CLS}>Safety & Maintenance Requirements</label>
                    <textarea rows={2} className={INPUT_CLS} value={form.safetyRequirements || ""} onChange={(e) => updateField("safetyRequirements", e.target.value)} />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className={LABEL_CLS}>Engineering Inspection Notes</label>
                    <textarea rows={2} className={INPUT_CLS} value={form.inspectionNotes || ""} onChange={(e) => updateField("inspectionNotes", e.target.value)} />
                  </div>
                </div>
              )}

              {/* MODULE 08: CLIMATE & RESILIENCE */}
              {activeModule === "climate" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className={LABEL_CLS}>Flood Exposure</label>
                    <select className={INPUT_CLS} value={form.floodExposure} onChange={(e) => updateField("floodExposure", e.target.value)}>
                      {RISK_LEVELS.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Drought Vulnerability</label>
                    <select className={INPUT_CLS} value={form.droughtVulnerability} onChange={(e) => updateField("droughtVulnerability", e.target.value)}>
                      {RISK_LEVELS.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Water Availability Trend</label>
                    <select className={INPUT_CLS} value={form.waterAvailabilityTrend || "Seasonal Deficit"} onChange={(e) => updateField("waterAvailabilityTrend", e.target.value)}>
                      <option value="Stable">Stable</option>
                      <option value="Seasonal Deficit">Seasonal Deficit</option>
                      <option value="Declining">Declining</option>
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Emergency Preparedness</label>
                    <select className={INPUT_CLS} value={form.emergencyPreparedness || "Partial"} onChange={(e) => updateField("emergencyPreparedness", e.target.value)}>
                      <option value="Yes">Yes</option>
                      <option value="Partial">Partial</option>
                      <option value="No">No</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className={LABEL_CLS}>Resilience Measures in Place</label>
                    <input className={INPUT_CLS} value={form.resilienceMeasures || ""} onChange={(e) => updateField("resilienceMeasures", e.target.value)} />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className={LABEL_CLS}>Climate Risk Notes</label>
                    <textarea rows={3} className={INPUT_CLS} value={form.climateRiskNotes || ""} onChange={(e) => updateField("climateRiskNotes", e.target.value)} />
                  </div>
                </div>
              )}

              {/* MODULE 09: INVESTMENT & PROJECTS */}
              {activeModule === "investment" && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={LABEL_CLS}>Economic & Food Security Importance</label>
                      <select className={INPUT_CLS} value={form.economicImportance} onChange={(e) => updateField("economicImportance", e.target.value)}>
                        <option value="High">High</option>
                        <option value="Medium">Medium</option>
                        <option value="Low">Low</option>
                      </select>
                    </div>
                    <div>
                      <label className={LABEL_CLS}>Implementation Readiness</label>
                      <select className={INPUT_CLS} value={form.implementationReadiness} onChange={(e) => updateField("implementationReadiness", e.target.value)}>
                        <option value="High">High</option>
                        <option value="Medium">Medium</option>
                        <option value="Low">Low</option>
                      </select>
                    </div>
                  </div>

                  {/* Live Score Breakdown */}
                  <div className="rounded-2xl border border-teal-200 dark:border-teal-900 bg-teal-50/40 dark:bg-teal-950/20 p-4">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        National Investment Priority Score Breakdown (100 Points)
                      </span>
                      <span className="text-sm font-extrabold text-teal-700 dark:text-teal-300">
                        {livePriority.totalScore} / 100 ({livePriority.priorityTier})
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                      <div>Condition (25%): <strong>{livePriority.conditionScore}</strong></div>
                      <div>Climate Risk (20%): <strong>{livePriority.climateScore}</strong></div>
                      <div>Beneficiaries (15%): <strong>{livePriority.beneficiariesScore}</strong></div>
                      <div>Command Area (15%): <strong>{livePriority.commandAreaScore}</strong></div>
                      <div>Economic/Food (15%): <strong>{livePriority.economicScore}</strong></div>
                      <div>Readiness/Cost (10%): <strong>{livePriority.readinessCostScore}</strong></div>
                    </div>
                  </div>

                  {mode === "edit" && (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Investment & Rehabilitation Pipeline</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                        <input className={`${INPUT_CLS} sm:col-span-2`} placeholder="Project Title *" value={newInv.projectTitle} onChange={(e) => setNewInv({ ...newInv, projectTitle: e.target.value })} />
                        <select className={INPUT_CLS} value={newInv.fundingSource} onChange={(e) => setNewInv({ ...newInv, fundingSource: e.target.value })}>
                          {FUNDING_SOURCES.map((f) => <option key={f} value={f}>{f}</option>)}
                        </select>
                        <input type="number" className={INPUT_CLS} placeholder="Cost USD" value={newInv.estimatedCostUsd} onChange={(e) => setNewInv({ ...newInv, estimatedCostUsd: Number(e.target.value) })} />
                        <button
                          type="button"
                          onClick={() =>
                            handleAddChild("investments", newInv, () =>
                              setNewInv({ projectTitle: "", fundingSource: "National Budget", projectStatus: "Proposed", estimatedCostUsd: 0, startYear: 2027, endYear: 2028, readinessLevel: "Medium" }),
                            )
                          }
                          className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold px-3 py-2"
                        >
                          + Add Project
                        </button>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {(form.investments || []).map((inv: any) => (
                          <div key={inv.id} className="flex items-center justify-between py-2 text-xs">
                            <div>
                              <span className="font-bold text-slate-900 dark:text-white">{inv.projectTitle}</span>
                              <span className="ml-2 text-slate-500">{inv.fundingSource} • {inv.projectStatus} • ${(inv.estimatedCostUsd || 0).toLocaleString()}</span>
                            </div>
                            <button type="button" onClick={() => handleDeleteChild("investments", inv.id)} className="text-red-500 hover:underline">Remove</button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* MODULE 10: MONITORING & REPORTING */}
              {activeModule === "monitoring" && mode === "edit" && (
                <div className="space-y-5">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Seasonal & Annual Performance Records</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                      <input type="number" className={INPUT_CLS} placeholder="Year" value={newPerf.reportingYear} onChange={(e) => setNewPerf({ ...newPerf, reportingYear: Number(e.target.value) })} />
                      <select className={INPUT_CLS} value={newPerf.season} onChange={(e) => setNewPerf({ ...newPerf, season: e.target.value })}>
                        <option value="Wet">Wet Season</option>
                        <option value="Dry">Dry Season</option>
                        <option value="Annual">Annual</option>
                      </select>
                      <input type="number" className={INPUT_CLS} placeholder="Irrigated (ha)" value={newPerf.actualIrrigatedHa} onChange={(e) => setNewPerf({ ...newPerf, actualIrrigatedHa: Number(e.target.value) })} />
                      <input type="number" className={INPUT_CLS} placeholder="Efficiency %" value={newPerf.irrigationEfficiency} onChange={(e) => setNewPerf({ ...newPerf, irrigationEfficiency: Number(e.target.value) })} />
                      <input type="number" className={INPUT_CLS} placeholder="Prod (tons)" value={newPerf.agriculturalProdTons} onChange={(e) => setNewPerf({ ...newPerf, agriculturalProdTons: e.target.value })} />
                      <button
                        type="button"
                        onClick={() =>
                          handleAddChild("performance", newPerf, () =>
                            setNewPerf({ reportingYear: 2025, season: "Wet", actualIrrigatedHa: 0, waterDeliveredM3: "", irrigationEfficiency: 60, agriculturalProdTons: "", beneficiaryHouseholds: "" }),
                          )
                        }
                        className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold px-3 py-2"
                      >
                        + Add Record
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(form.performances || []).map((p: any) => (
                        <div key={p.id} className="flex items-center justify-between py-2 text-xs">
                          <div>
                            <span className="font-bold text-slate-900 dark:text-white">{p.reportingYear} ({p.season})</span>
                            <span className="ml-2 text-slate-500">
                              Irrigated: {p.actualIrrigatedHa?.toLocaleString()} ha • Efficiency: {p.irrigationEfficiency ?? "—"}%
                              {p.agriculturalProdTons ? ` • Prod: ${p.agriculturalProdTons.toLocaleString()} t` : ""}
                            </span>
                          </div>
                          <button type="button" onClick={() => handleDeleteChild("performance", p.id)} className="text-red-500 hover:underline">Remove</button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Verification & Audit History */}
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Verification & Audit History</h4>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto">
                      {(form.verificationLogs || []).map((log: any) => (
                        <div key={log.id} className="py-2 text-xs flex items-center justify-between gap-2">
                          <div>
                            <span className="font-bold text-slate-800 dark:text-slate-200">{log.action}</span>
                            <span className="ml-2 text-slate-500">({log.fromStatus || "New"} → {log.toStatus}) by {log.actorName} [{log.actorRole}]</span>
                            {log.comment && <div className="text-[11px] text-slate-400">{log.comment}</div>}
                          </div>
                          <span className="text-[11px] text-slate-400 shrink-0">
                            {new Date(log.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 px-6 py-3.5 bg-slate-50/70 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-2">
            {mode === "edit" && form.dataStatus === "Draft" && (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveScheme("submit")}
                className="rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold px-3.5 py-2"
              >
                Submit for Technical Review
              </button>
            )}
            {mode === "edit" && userRole === "admin" && form.dataStatus === "Submitted" && (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveScheme("verify")}
                className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold px-3.5 py-2"
              >
                Technical Verify
              </button>
            )}
            {mode === "edit" && userRole === "admin" && (form.dataStatus === "Verified" || form.dataStatus === "Submitted") && (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveScheme("approve")}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3.5 py-2"
              >
                MOWRAM Approve
              </button>
            )}
            {mode === "edit" && form.dataStatus !== "Draft" && (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveScheme("return_draft")}
                className="rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Return to Draft
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || loading}
              onClick={() => handleSaveScheme()}
              className="rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-semibold px-5 py-2 shadow-xs"
            >
              {saving ? "Saving..." : mode === "create" ? "Register Scheme" : "Save Changes"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
