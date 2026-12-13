export interface PriorityScoreBreakdown {
  conditionScore: number; // max 25
  climateScore: number; // max 20
  beneficiariesScore: number; // max 15
  commandAreaScore: number; // max 15
  economicScore: number; // max 15
  readinessCostScore: number; // max 10
  totalScore: number; // 0 - 100
  priorityTier: "High" | "Medium" | "Low";
}

export interface SchemeScoringInput {
  overallCondition?: string | null;
  floodExposure?: string | null;
  droughtVulnerability?: string | null;
  beneficiaryHouseholds?: number | null;
  designCommandAreaHa?: number | null;
  economicImportance?: string | null;
  croppingIntensityPct?: number | null;
  implementationReadiness?: string | null;
  estimatedRehabCostUsd?: number | null;
}

const CONDITION_WEIGHTS: Record<string, number> = {
  Critical: 25,
  Poor: 19,
  Fair: 11,
  Good: 3,
};

const RISK_LEVEL_SCORES: Record<string, number> = {
  Extreme: 10,
  High: 7.5,
  Medium: 4.5,
  Low: 1.5,
};

const ECONOMIC_SCORES: Record<string, number> = {
  High: 12,
  Medium: 7.5,
  Low: 3.5,
};

const READINESS_SCORES: Record<string, number> = {
  High: 6,
  Medium: 4,
  Low: 2,
};

/**
 * Computes the 100-point CNI-IAMS Investment Prioritization Score:
 * - Infrastructure Condition: 25%
 * - Climate Vulnerability (Flood + Drought): 20%
 * - Number of Beneficiaries: 15%
 * - Irrigated Command Area: 15%
 * - Economic & Food Security Importance: 15%
 * - Implementation Readiness & Cost-Effectiveness: 10%
 */
export function calculateSchemePriorityScore(input: SchemeScoringInput): PriorityScoreBreakdown {
  const condition = input.overallCondition || "Fair";
  const conditionScore = CONDITION_WEIGHTS[condition] ?? 11;

  const flood = RISK_LEVEL_SCORES[input.floodExposure || "Medium"] ?? 4.5;
  const drought = RISK_LEVEL_SCORES[input.droughtVulnerability || "Medium"] ?? 4.5;
  const climateScore = Math.min(20, Number((flood + drought).toFixed(1)));

  const hh = Math.max(0, Number(input.beneficiaryHouseholds || 0));
  // Scale: >= 3,000 households = full 15 pts
  const beneficiariesScore = Number(Math.min(15, (hh / 3000) * 15).toFixed(1));

  const areaHa = Math.max(0, Number(input.designCommandAreaHa || 0));
  // Scale: >= 5,000 ha = full 15 pts
  const commandAreaScore = Number(Math.min(15, (areaHa / 5000) * 15).toFixed(1));

  const econBase = ECONOMIC_SCORES[input.economicImportance || "Medium"] ?? 7.5;
  const intensityBonus = Math.min(3, (Math.max(0, Number(input.croppingIntensityPct || 0)) / 200) * 3);
  const economicScore = Number(Math.min(15, econBase + intensityBonus).toFixed(1));

  const readinessBase = READINESS_SCORES[input.implementationReadiness || "Medium"] ?? 4;
  const costUsd = Math.max(0, Number(input.estimatedRehabCostUsd || 0));
  let costEffBonus = 2;
  if (areaHa > 0 && costUsd > 0) {
    const costPerHa = costUsd / areaHa;
    if (costPerHa <= 1200) costEffBonus = 4;
    else if (costPerHa <= 2500) costEffBonus = 3;
    else if (costPerHa <= 4500) costEffBonus = 2;
    else costEffBonus = 1;
  }
  const readinessCostScore = Number(Math.min(10, readinessBase + costEffBonus).toFixed(1));

  const totalScore = Number(
    Math.min(
      100,
      conditionScore +
        climateScore +
        beneficiariesScore +
        commandAreaScore +
        economicScore +
        readinessCostScore,
    ).toFixed(1),
  );

  let priorityTier: "High" | "Medium" | "Low" = "Low";
  if (totalScore >= 70) priorityTier = "High";
  else if (totalScore >= 40) priorityTier = "Medium";

  return {
    conditionScore,
    climateScore,
    beneficiariesScore,
    commandAreaScore,
    economicScore,
    readinessCostScore,
    totalScore,
    priorityTier,
  };
}

export interface ModuleCompletionItem {
  key: string;
  number: string;
  titleEn: string;
  titleKh: string;
  completed: boolean;
}

export function evaluateSchemeModuleCompletion(scheme: any): {
  modules: ModuleCompletionItem[];
  completedCount: number;
  totalCount: number;
  percentage: number;
} {
  const modules: ModuleCompletionItem[] = [
    {
      key: "identification",
      number: "01",
      titleEn: "Scheme Identification",
      titleKh: "អត្តសញ្ញាណប្រព័ន្ធ",
      completed: Boolean(scheme?.schemeCode && scheme?.schemeNameKh && scheme?.provinceId),
    },
    {
      key: "gis",
      number: "02",
      titleEn: "Geographical Info (GIS)",
      titleKh: "ព័ត៌មានភូមិសាស្ត្រ",
      completed: Boolean(scheme?.latitude && scheme?.longitude && scheme?.riverBasin),
    },
    {
      key: "waterSources",
      number: "03",
      titleEn: "Water Sources",
      titleKh: "ប្រភពទឹក",
      completed: Boolean(
        (Array.isArray(scheme?.waterSources) && scheme.waterSources.length > 0) ||
          scheme?.designDischargeM3s != null ||
          scheme?.reservoirCapacityM3 != null,
      ),
    },
    {
      key: "assets",
      number: "04",
      titleEn: "Infrastructure Assets",
      titleKh: "សារពើភ័ណ្ឌសំណង់",
      completed: Boolean(
        (Array.isArray(scheme?.assets) && scheme.assets.length > 0) ||
          scheme?.mainCanalLengthKm != null,
      ),
    },
    {
      key: "service",
      number: "05",
      titleEn: "Irrigation Service",
      titleKh: "សេវាកម្មស្រោចស្រព",
      completed: Boolean(
        Number(scheme?.designCommandAreaHa || 0) > 0 &&
          Number(scheme?.beneficiaryHouseholds || 0) > 0,
      ),
    },
    {
      key: "om",
      number: "06",
      titleEn: "Operation & Maintenance",
      titleKh: "ការគ្រប់គ្រង និង O&M",
      completed: Boolean(scheme?.schemeOperator || scheme?.fwucStatus),
    },
    {
      key: "condition",
      number: "07",
      titleEn: "Condition Assessment",
      titleKh: "វាយតម្លៃស្ថានភាព",
      completed: Boolean(scheme?.overallCondition && scheme?.structuralDamageLevel),
    },
    {
      key: "climate",
      number: "08",
      titleEn: "Climate & Resilience",
      titleKh: "អាកាសធាតុ និងភាពធន់",
      completed: Boolean(scheme?.floodExposure && scheme?.droughtVulnerability),
    },
    {
      key: "investment",
      number: "09",
      titleEn: "Investment & Projects",
      titleKh: "ការវិនិយោគ និងគម្រោង",
      completed: Boolean(
        (Array.isArray(scheme?.investments) && scheme.investments.length > 0) ||
          Number(scheme?.estimatedRehabCostUsd || 0) > 0,
      ),
    },
    {
      key: "monitoring",
      number: "10",
      titleEn: "Monitoring & Reporting",
      titleKh: "ការតាមដាន និងរបាយការណ៍",
      completed: Boolean(
        (Array.isArray(scheme?.performances) && scheme.performances.length > 0) ||
          (Array.isArray(scheme?.verificationLogs) && scheme.verificationLogs.length > 0),
      ),
    },
  ];

  const completedCount = modules.filter((m) => m.completed).length;
  const totalCount = modules.length;
  const percentage = Math.round((completedCount / totalCount) * 100);

  return { modules, completedCount, totalCount, percentage };
}

export const SCHEME_SCALES = ["Large", "Medium", "Small"] as const;
export const SCHEME_TYPES = ["Gravity", "Pumping", "Reservoir", "Diversion", "Multi-purpose"] as const;
export const DATA_STATUSES = ["Draft", "Submitted", "Verified", "Approved"] as const;
export const CONDITION_RATINGS = ["Good", "Fair", "Poor", "Critical"] as const;
export const RISK_LEVELS = ["Low", "Medium", "High", "Extreme"] as const;
export const ASSET_TYPES = [
  "Headworks",
  "Reservoir",
  "Main Canal",
  "Secondary Canal",
  "Gate",
  "Regulator",
  "Pumping Station",
  "Drainage Structure",
  "Spillway",
  "Other",
] as const;
export const WATER_SOURCE_TYPES = [
  "River",
  "Reservoir",
  "Diversion Weir",
  "Pumping Station",
  "Lake",
  "Groundwater",
] as const;
export const FUNDING_SOURCES = [
  "National Budget",
  "ADB",
  "World Bank",
  "AIIB",
  "JICA",
  "AFD",
  "Other",
] as const;
export const PROJECT_STATUSES = [
  "Proposed",
  "Feasibility Study",
  "Approved",
  "Ongoing",
  "Completed",
] as const;
