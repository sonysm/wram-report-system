import React, { useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { getStoredToken, fetchSessionUser, type SessionUser } from "../lib/session";
import {
  ASSET_TYPES,
  CONDITION_RATINGS,
  DATA_STATUSES,
  SCHEME_SCALES,
  calculateSchemePriorityScore,
  evaluateSchemeModuleCompletion,
} from "../lib/irrigationScoring";
import CambodiaGisMap from "./CambodiaGisMap";
import IrrigationSchemeModal from "./IrrigationSchemeModal";

interface ProvinceOption {
  id: number;
  name: string;
  khmerName: string;
}

type ActiveTab = "dashboard" | "registry" | "gis" | "assets" | "prioritization";

export default function IrrigationInventoryFeature() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [authToken, setAuthToken] = useState<string>("");
  const [provinces, setProvinces] = useState<ProvinceOption[]>([]);
  const [schemes, setSchemes] = useState<any[]>([]);
  const [assets, setAssets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [provinceFilter, setProvinceFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [conditionFilter, setConditionFilter] = useState<string>("ALL");
  const [priorityFilter, setPriorityFilter] = useState<string>("ALL");
  const [scaleFilter, setScaleFilter] = useState<string>("ALL");
  const [assetTypeFilter, setAssetTypeFilter] = useState<string>("ALL");

  // Modal state
  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [selectedSchemeId, setSelectedSchemeId] = useState<number | null>(null);

  const loadData = useCallback(async (token: string) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (provinceFilter !== "all") params.set("provinceId", provinceFilter);
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (conditionFilter !== "ALL") params.set("condition", conditionFilter);
      if (priorityFilter !== "ALL") params.set("priorityTier", priorityFilter);
      if (scaleFilter !== "ALL") params.set("scale", scaleFilter);
      if (search.trim()) params.set("search", search.trim());

      const assetParams = new URLSearchParams();
      if (provinceFilter !== "all") assetParams.set("provinceId", provinceFilter);
      if (assetTypeFilter !== "ALL") assetParams.set("assetType", assetTypeFilter);
      if (conditionFilter !== "ALL") assetParams.set("condition", conditionFilter);
      if (search.trim()) assetParams.set("search", search.trim());

      const [provRes, schemesRes, assetsRes] = await Promise.all([
        fetch("/api/provinces"),
        fetch(`/api/irrigation-schemes?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`/api/irrigation-schemes/assets?${assetParams.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      if (provRes.ok) {
        const pData = await provRes.json();
        setProvinces(Array.isArray(pData) ? pData : []);
      }

      const sData = await schemesRes.json();
      if (!schemesRes.ok) throw new Error(sData.error || "Failed to load schemes");
      setSchemes(Array.isArray(sData) ? sData : []);

      if (assetsRes.ok) {
        const aData = await assetsRes.json();
        setAssets(Array.isArray(aData) ? aData : []);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [provinceFilter, statusFilter, conditionFilter, priorityFilter, scaleFilter, assetTypeFilter, search]);

  useEffect(() => {
    const init = async () => {
      const token = getStoredToken();
      if (!token) return;
      setAuthToken(token);
      const user = await fetchSessionUser(token);
      setSessionUser(user);
      if (user?.role !== "admin" && user?.provinceId) {
        setProvinceFilter(String(user.provinceId));
      }
      await loadData(token);
    };
    void init();
  }, [loadData]);

  // Dashboard aggregations
  const kpis = useMemo(() => {
    const totalSchemes = schemes.length;
    const totalCommandHa = schemes.reduce((acc, s) => acc + (s.designCommandAreaHa || 0), 0);
    const totalActualHa = schemes.reduce((acc, s) => acc + (s.actualIrrigatedHa || 0), 0);
    const totalHouseholds = schemes.reduce((acc, s) => acc + (s.beneficiaryHouseholds || 0), 0);
    const totalRehabUsd = schemes.reduce((acc, s) => acc + (s.estimatedRehabCostUsd || 0), 0);
    const highPriorityCount = schemes.filter((s) => s.priorityTier === "High").length;
    const criticalPoorCount = schemes.filter((s) => s.overallCondition === "Critical" || s.overallCondition === "Poor").length;
    const approvedCount = schemes.filter((s) => s.dataStatus === "Approved").length;
    const coveragePct = totalCommandHa > 0 ? Math.round((totalActualHa / totalCommandHa) * 100) : 0;

    return {
      totalSchemes,
      totalCommandHa,
      totalActualHa,
      totalHouseholds,
      totalRehabUsd,
      highPriorityCount,
      criticalPoorCount,
      approvedCount,
      coveragePct,
      totalAssets: assets.length,
    };
  }, [schemes, assets]);

  const provinceSummary = useMemo(() => {
    const map = new Map<string, { name: string; count: number; commandHa: number; actualHa: number; rehabUsd: number }>();
    for (const s of schemes) {
      const key = s.province?.khmerName || s.province?.name || "Unknown";
      const cur = map.get(key) || { name: key, count: 0, commandHa: 0, actualHa: 0, rehabUsd: 0 };
      cur.count += 1;
      cur.commandHa += s.designCommandAreaHa || 0;
      cur.actualHa += s.actualIrrigatedHa || 0;
      cur.rehabUsd += s.estimatedRehabCostUsd || 0;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.commandHa - a.commandHa);
  }, [schemes]);

  const handleExportExcel = () => {
    const schemeRows = schemes.map((s) => {
      const comp = evaluateSchemeModuleCompletion(s);
      return {
        "Scheme ID": s.schemeCode,
        "Khmer Name": s.schemeNameKh,
        "English Name": s.schemeNameEn,
        Province: s.province?.name || "",
        Scale: s.scale,
        Type: s.schemeType,
        "Data Status": s.dataStatus,
        "River Basin": s.riverBasin || "",
        Latitude: s.latitude ?? "",
        Longitude: s.longitude ?? "",
        "Command Area (ha)": s.designCommandAreaHa,
        "Wet Irrigated (ha)": s.wetSeasonIrrigatedHa,
        "Dry Irrigated (ha)": s.drySeasonIrrigatedHa,
        "Actual Irrigated (ha)": s.actualIrrigatedHa,
        "Beneficiary Households": s.beneficiaryHouseholds,
        "FWUC Status": s.fwucStatus,
        "Overall Condition": s.overallCondition,
        "Flood Exposure": s.floodExposure,
        "Drought Vulnerability": s.droughtVulnerability,
        "Est. Rehab Cost (USD)": s.estimatedRehabCostUsd,
        "Priority Score": s.priorityScore,
        "Priority Tier": s.priorityTier,
        "Profile Completion (%)": comp.percentage,
      };
    });

    const assetRows = assets.map((a) => ({
      "Asset ID": a.assetCode,
      "Scheme ID": a.scheme?.schemeCode || "",
      "Scheme Name": a.scheme?.schemeNameEn || "",
      Province: a.scheme?.province?.name || "",
      "Asset Name": a.assetName,
      "Asset Type": a.assetType,
      Specification: a.dimensionSpec || "",
      Quantity: a.quantity,
      Condition: a.condition,
      "Est. Rehab Cost (USD)": a.rehabCostUsd,
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(schemeRows), "Irrigation Schemes");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(assetRows), "Physical Assets");
    XLSX.writeFile(wb, `CNI-IAMS-National-Inventory-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const openCreateModal = () => {
    setSelectedSchemeId(null);
    setModalMode("create");
  };

  const openEditModal = (id: number) => {
    setSelectedSchemeId(id);
    setModalMode("edit");
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-3xl border border-teal-200/80 dark:border-teal-900/60 bg-gradient-to-r from-teal-700 via-teal-600 to-cyan-700 p-6 text-white shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold tracking-wide uppercase mb-2">
              <span>MOWRAM • CNI-IAMS v3.0</span>
              <span>•</span>
              <span>10-Module National Standard</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              ប្រព័ន្ធសារពើភ័ណ្ឌ និងគ្រប់គ្រងទ្រព្យសកម្មធារាសាស្ត្រជាតិ
            </h1>
            <p className="mt-1 text-sm text-teal-50/90">
              Cambodia National Irrigation Scheme Inventory &amp; Asset Management System — Unified Scheme ID (KHM-IRR), Asset Register, GIS &amp; Investment Prioritization
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleExportExcel}
              className="rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 px-4 py-2.5 text-xs font-bold text-white transition"
            >
              Export Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="rounded-xl bg-white text-teal-800 hover:bg-teal-50 px-4 py-2.5 text-xs font-extrabold shadow-sm transition"
            >
              + Register New Scheme
            </button>
          </div>
        </div>

        {/* 5 Interconnected Modules Navigation */}
        <div className="mt-5 flex flex-wrap gap-2">
          {[
            { id: "dashboard", label: "1. National Dashboard" },
            { id: "registry", label: "2. Scheme Registry (10 Modules)" },
            { id: "gis", label: "3. Interactive GIS Map" },
            { id: "assets", label: "4. Infrastructure Asset Register" },
            { id: "prioritization", label: "5. Investment Prioritization" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as ActiveTab)}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                activeTab === tab.id
                  ? "bg-white text-teal-800 shadow-sm"
                  : "bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Global Filter Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ID (KHM-IRR), name, basin..."
            className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-teal-500 focus:outline-none"
          />

          <select
            value={provinceFilter}
            disabled={sessionUser?.role !== "admin" && Boolean(sessionUser?.provinceId)}
            onChange={(e) => setProvinceFilter(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
          >
            <option value="all">All Provinces</option>
            {provinces.map((p) => (
              <option key={p.id} value={p.id}>
                {p.khmerName} ({p.name})
              </option>
            ))}
          </select>

          <select
            value={conditionFilter}
            onChange={(e) => setConditionFilter(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
          >
            <option value="ALL">All Conditions</option>
            {CONDITION_RATINGS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
          >
            <option value="ALL">All Priority Tiers</option>
            <option value="High">High Priority (70–100)</option>
            <option value="Medium">Medium Priority (40–69)</option>
            <option value="Low">Low Priority (&lt;40)</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
          >
            <option value="ALL">All Verification Status</option>
            {DATA_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/50 dark:border-red-900 p-4 text-xs font-semibold text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* TAB 1: NATIONAL DASHBOARD */}
      {activeTab === "dashboard" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Registered Schemes</div>
              <div className="mt-1 text-3xl font-extrabold text-slate-900 dark:text-white">{kpis.totalSchemes}</div>
              <div className="mt-2 text-xs text-teal-600 dark:text-teal-400 font-semibold">
                {kpis.approvedCount} MOWRAM Approved • {kpis.totalAssets} Physical Assets
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Design Command Area</div>
              <div className="mt-1 text-3xl font-extrabold text-slate-900 dark:text-white">
                {kpis.totalCommandHa.toLocaleString()} <span className="text-base font-bold text-slate-400">ha</span>
              </div>
              <div className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                Actual Irrigated: <strong>{kpis.totalActualHa.toLocaleString()} ha</strong> ({kpis.coveragePct}%)
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Beneficiary Households</div>
              <div className="mt-1 text-3xl font-extrabold text-slate-900 dark:text-white">
                {kpis.totalHouseholds.toLocaleString()}
              </div>
              <div className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                Poor / Critical Condition: <strong className="text-orange-600">{kpis.criticalPoorCount} schemes</strong>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Est. Rehabilitation Need</div>
              <div className="mt-1 text-3xl font-extrabold text-red-600 dark:text-red-400">
                ${(kpis.totalRehabUsd / 1000000).toFixed(2)}M
              </div>
              <div className="mt-2 text-xs text-red-600 dark:text-red-400 font-semibold">
                {kpis.highPriorityCount} High-Priority Schemes (70–100 pts)
              </div>
            </div>
          </div>

          {/* Provincial Distribution & Condition Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
                Provincial Command Area &amp; Rehabilitation Needs
              </h3>
              <div className="space-y-3">
                {provinceSummary.map((p) => {
                  const pct = kpis.totalCommandHa > 0 ? Math.round((p.commandHa / kpis.totalCommandHa) * 100) : 0;
                  return (
                    <div key={p.name} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {p.name} ({p.count} {p.count === 1 ? "scheme" : "schemes"})
                        </span>
                        <span className="text-slate-600 dark:text-slate-400">
                          {p.commandHa.toLocaleString()} ha • Rehab: ${(p.rehabUsd / 1000000).toFixed(2)}M
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full rounded-full bg-teal-600" style={{ width: `${Math.max(4, pct)}%` }} />
                      </div>
                    </div>
                  );
                })}
                {provinceSummary.length === 0 && (
                  <p className="text-xs text-slate-500">No schemes match the selected filters.</p>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Data Governance &amp; Condition Breakdown
              </h3>
              <div className="space-y-2 text-xs">
                <div className="font-semibold text-slate-500 uppercase tracking-wider text-[11px]">Verification Workflow</div>
                {DATA_STATUSES.map((st) => {
                  const count = schemes.filter((s) => s.dataStatus === st).length;
                  return (
                    <div key={st} className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                      <span className="text-slate-700 dark:text-slate-300">{st}</span>
                      <span className="font-bold text-slate-900 dark:text-white">{count}</span>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-2 text-xs pt-2">
                <div className="font-semibold text-slate-500 uppercase tracking-wider text-[11px]">Infrastructure Condition</div>
                {CONDITION_RATINGS.map((c) => {
                  const count = schemes.filter((s) => s.overallCondition === c).length;
                  return (
                    <div key={c} className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                      <span className="text-slate-700 dark:text-slate-300">{c}</span>
                      <span className="font-bold text-slate-900 dark:text-white">{count}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SCHEME REGISTRY (10 MODULES) */}
      {activeTab === "registry" && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Master Scheme Registry ({schemes.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click any scheme to open its 10-module profile, manage physical assets, or advance verification status
              </p>
            </div>
            <select
              value={scaleFilter}
              onChange={(e) => setScaleFilter(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs"
            >
              <option value="ALL">All Scales</option>
              {SCHEME_SCALES.map((sc) => <option key={sc} value={sc}>{sc}</option>)}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Scheme ID</th>
                  <th className="px-4 py-3">Name (KH / EN)</th>
                  <th className="px-4 py-3">Province</th>
                  <th className="px-4 py-3">Command / Actual (ha)</th>
                  <th className="px-4 py-3">Condition</th>
                  <th className="px-4 py-3">10-Module</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loading ? (
                  <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-500">Loading schemes...</td></tr>
                ) : schemes.length === 0 ? (
                  <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-500">No irrigation schemes found.</td></tr>
                ) : (
                  schemes.map((s) => {
                    const comp = evaluateSchemeModuleCompletion(s);
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition">
                        <td className="px-4 py-3 font-mono font-bold text-teal-700 dark:text-teal-400 whitespace-nowrap">
                          {s.schemeCode}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900 dark:text-white">{s.schemeNameKh}</div>
                          <div className="text-slate-500 dark:text-slate-400">{s.schemeNameEn}</div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {s.province?.khmerName || s.province?.name}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {(s.designCommandAreaHa || 0).toLocaleString()} ha
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Actual: {(s.actualIrrigatedHa || 0).toLocaleString()} ha
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            s.overallCondition === "Critical"
                              ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                              : s.overallCondition === "Poor"
                              ? "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300"
                              : s.overallCondition === "Fair"
                              ? "bg-yellow-100 text-yellow-800 dark:bg-yellow-950 dark:text-yellow-300"
                              : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                          }`}>
                            {s.overallCondition}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                              <div className="h-full bg-teal-600" style={{ width: `${comp.percentage}%` }} />
                            </div>
                            <span className="font-semibold text-slate-700 dark:text-slate-300">{comp.percentage}%</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`font-bold ${
                            s.priorityTier === "High"
                              ? "text-red-600 dark:text-red-400"
                              : s.priorityTier === "Medium"
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-emerald-600 dark:text-emerald-400"
                          }`}>
                            {s.priorityScore} ({s.priorityTier})
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-semibold text-slate-700 dark:text-slate-300">
                            {s.dataStatus}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditModal(s.id)}
                            className="rounded-lg bg-teal-50 hover:bg-teal-100 dark:bg-teal-950 dark:hover:bg-teal-900 text-teal-700 dark:text-teal-300 px-3 py-1.5 font-semibold transition"
                          >
                            Open Profile
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: INTERACTIVE GIS MAP */}
      {activeTab === "gis" && (
        <CambodiaGisMap
          schemes={schemes}
          onSelectScheme={openEditModal}
          authToken={authToken}
          onSchemesUpdated={() => authToken && void loadData(authToken)}
        />
      )}

      {/* TAB 4: INFRASTRUCTURE ASSET REGISTER */}
      {activeTab === "assets" && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                National Infrastructure Asset Register ({assets.length} structures)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Individual headworks, reservoirs, canals, gates, regulators, and pumping stations linked to parent Scheme IDs
              </p>
            </div>
            <select
              value={assetTypeFilter}
              onChange={(e) => setAssetTypeFilter(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs"
            >
              <option value="ALL">All Asset Types</option>
              {ASSET_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Asset ID</th>
                  <th className="px-4 py-3">Asset Name</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Parent Scheme</th>
                  <th className="px-4 py-3">Province</th>
                  <th className="px-4 py-3">Condition</th>
                  <th className="px-4 py-3 text-right">Est. Rehab (USD)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {assets.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono font-bold text-teal-700 dark:text-teal-400 whitespace-nowrap">
                      {a.assetCode}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-white">{a.assetName}</div>
                      {a.dimensionSpec && <div className="text-[11px] text-slate-500">{a.dimensionSpec}</div>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{a.assetType}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => a.scheme?.id && openEditModal(a.scheme.id)}
                        className="text-left hover:underline text-teal-600 dark:text-teal-400 font-semibold"
                      >
                        {a.scheme?.schemeCode} • {a.scheme?.schemeNameEn}
                      </button>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{a.scheme?.province?.khmerName || a.scheme?.province?.name}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        a.condition === "Critical"
                          ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                          : a.condition === "Poor"
                          ? "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300"
                          : a.condition === "Fair"
                          ? "bg-yellow-100 text-yellow-800 dark:bg-yellow-950 dark:text-yellow-300"
                          : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                      }`}>
                        {a.condition}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold whitespace-nowrap">
                      ${(a.rehabCostUsd || 0).toLocaleString()}
                    </td>
                  </tr>
                ))}
                {assets.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">No physical assets found.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: INVESTMENT PRIORITIZATION */}
      {activeTab === "prioritization" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-3">
            <div>
              <strong>MOWRAM / MEF Weighted Scoring Methodology (100 pts):</strong>{" "}
              Condition (25%) • Climate Vulnerability (20%) • Beneficiaries (15%) • Command Area (15%) • Economic/Food Security (15%) • Readiness &amp; Cost-Effectiveness (10%)
            </div>
            <div className="flex items-center gap-3 font-bold">
              <span className="text-red-600">High: 70–100</span>
              <span className="text-amber-600">Medium: 40–69</span>
              <span className="text-emerald-600">Low: &lt;40</span>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 uppercase text-[11px]">
                  <tr>
                    <th className="px-4 py-3">Rank</th>
                    <th className="px-4 py-3">Scheme</th>
                    <th className="px-4 py-3 text-center">Cond (25)</th>
                    <th className="px-4 py-3 text-center">Clim (20)</th>
                    <th className="px-4 py-3 text-center">Ben (15)</th>
                    <th className="px-4 py-3 text-center">Area (15)</th>
                    <th className="px-4 py-3 text-center">Econ (15)</th>
                    <th className="px-4 py-3 text-center">Ready (10)</th>
                    <th className="px-4 py-3 text-right">Total Score</th>
                    <th className="px-4 py-3 text-right">Est. Rehab (USD)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {[...schemes]
                    .sort((a, b) => (b.priorityScore || 0) - (a.priorityScore || 0))
                    .map((s, idx) => {
                      const b = calculateSchemePriorityScore(s);
                      return (
                        <tr
                          key={s.id}
                          onClick={() => openEditModal(s.id)}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer"
                        >
                          <td className="px-4 py-3 font-extrabold text-slate-500">#{idx + 1}</td>
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-900 dark:text-white">
                              <span className="font-mono text-teal-600 dark:text-teal-400 mr-1.5">{s.schemeCode}</span>
                              {s.schemeNameEn}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {s.province?.khmerName || s.province?.name} • {s.designCommandAreaHa?.toLocaleString()} ha • {s.beneficiaryHouseholds?.toLocaleString()} HH
                            </div>
                          </td>
                          <td className="px-4 py-3 text-center">{b.conditionScore}</td>
                          <td className="px-4 py-3 text-center">{b.climateScore}</td>
                          <td className="px-4 py-3 text-center">{b.beneficiariesScore}</td>
                          <td className="px-4 py-3 text-center">{b.commandAreaScore}</td>
                          <td className="px-4 py-3 text-center">{b.economicScore}</td>
                          <td className="px-4 py-3 text-center">{b.readinessCostScore}</td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-extrabold ${
                              b.priorityTier === "High"
                                ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                                : b.priorityTier === "Medium"
                                ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                                : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                            }`}>
                              {b.totalScore} • {b.priorityTier}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-bold whitespace-nowrap">
                            ${(s.estimatedRehabCostUsd || 0).toLocaleString()}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Register / 10-Module Editor Modal */}
      {modalMode && authToken && (
        <IrrigationSchemeModal
          mode={modalMode}
          schemeId={selectedSchemeId}
          provinces={provinces}
          userRole={sessionUser?.role || "user"}
          userProvinceId={sessionUser?.provinceId ?? null}
          authToken={authToken}
          onClose={() => setModalMode(null)}
          onSaved={() => void loadData(authToken)}
        />
      )}
    </div>
  );
}
