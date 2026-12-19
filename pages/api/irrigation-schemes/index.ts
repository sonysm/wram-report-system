import type { NextApiRequest, NextApiResponse } from "next";
import prisma from "../../../lib/db";
import { getActiveAuthPayload } from "../../../lib/requestAuth";
import { calculateSchemePriorityScore } from "../../../lib/irrigationScoring";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "10mb",
    },
  },
};

function toFloat(val: any, fallback: number | null = null): number | null {
  if (val === undefined || val === null || val === "") return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function toInt(val: any, fallback: number | null = null): number | null {
  if (val === undefined || val === null || val === "") return fallback;
  const n = Math.round(Number(val));
  return Number.isFinite(n) ? n : fallback;
}

function cleanStr(val: any): string | null {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s === "" ? null : s;
}

async function generateNextSchemeCode(): Promise<string> {
  const latest = await prisma.irrigationScheme.findFirst({
    orderBy: { id: "desc" },
    select: { id: true, schemeCode: true },
  });
  let nextNum = (latest?.id ?? 0) + 1;
  if (latest?.schemeCode) {
    const match = latest.schemeCode.match(/KHM-IRR-(\d+)/);
    if (match) {
      nextNum = Math.max(nextNum, parseInt(match[1], 10) + 1);
    }
  }
  return `KHM-IRR-${String(nextNum).padStart(6, "0")}`;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await getActiveAuthPayload(req);
  if (!user) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  if (req.method === "GET") {
    try {
      const { provinceId, status, condition, priorityTier, scale, search } = req.query;

      let targetProvinceId: number | undefined;
      if (user.role === "admin") {
        if (provinceId && provinceId !== "all") {
          targetProvinceId = Number(provinceId);
        }
      } else {
        if (provinceId && provinceId !== "all" && Number(provinceId) === user.provinceId) {
          targetProvinceId = Number(provinceId);
        } else if (user.provinceId) {
          targetProvinceId = user.provinceId;
        }
      }

      const where: any = {};
      if (targetProvinceId) where.provinceId = targetProvinceId;
      if (status && typeof status === "string" && status !== "ALL") where.dataStatus = status;
      if (condition && typeof condition === "string" && condition !== "ALL") where.overallCondition = condition;
      if (priorityTier && typeof priorityTier === "string" && priorityTier !== "ALL") where.priorityTier = priorityTier;
      if (scale && typeof scale === "string" && scale !== "ALL") where.scale = scale;

      if (search && typeof search === "string" && search.trim() !== "") {
        const q = search.trim();
        where.OR = [
          { schemeCode: { contains: q, mode: "insensitive" } },
          { schemeNameKh: { contains: q, mode: "insensitive" } },
          { schemeNameEn: { contains: q, mode: "insensitive" } },
          { riverBasin: { contains: q, mode: "insensitive" } },
          { pdwramName: { contains: q, mode: "insensitive" } },
        ];
      }

      const schemes = await prisma.irrigationScheme.findMany({
        where,
        include: {
          province: { select: { id: true, name: true, khmerName: true, code: true, sortOrder: true } },
          district: { select: { id: true, name: true, khmerName: true } },
          commune: { select: { id: true, name: true, khmerName: true } },
          waterSources: { select: { id: true, sourceType: true, sourceName: true, reliability: true } },
          assets: { select: { id: true, assetCode: true, assetType: true, condition: true, rehabCostUsd: true } },
          investments: { select: { id: true, projectTitle: true, fundingSource: true, projectStatus: true, estimatedCostUsd: true } },
          performances: { select: { id: true, reportingYear: true, season: true, actualIrrigatedHa: true } },
          verificationLogs: { select: { id: true, action: true, toStatus: true, createdAt: true } },
        },
        orderBy: [{ priorityScore: "desc" }, { updatedAt: "desc" }],
      });

      return res.status(200).json(schemes);
    } catch (error: any) {
      console.error("GET /api/irrigation-schemes error:", error);
      return res.status(500).json({ error: error?.message || "Failed to fetch irrigation schemes" });
    }
  }

  if (req.method === "POST") {
    try {
      const body = req.body || {};
      const provinceId = user.role === "admin" ? toInt(body.provinceId) : user.provinceId ?? toInt(body.provinceId);

      if (!provinceId) {
        return res.status(400).json({ error: "Province is required" });
      }
      if (!cleanStr(body.schemeNameKh) && !cleanStr(body.schemeNameEn)) {
        return res.status(400).json({ error: "Scheme name (Khmer or English) is required" });
      }

      const schemeCode = cleanStr(body.schemeCode) || (await generateNextSchemeCode());

      const scoring = calculateSchemePriorityScore({
        overallCondition: body.overallCondition || "Fair",
        floodExposure: body.floodExposure || "Medium",
        droughtVulnerability: body.droughtVulnerability || "Medium",
        beneficiaryHouseholds: toInt(body.beneficiaryHouseholds, 0),
        designCommandAreaHa: toFloat(body.designCommandAreaHa, 0),
        economicImportance: body.economicImportance || "Medium",
        croppingIntensityPct: toFloat(body.croppingIntensityPct, 0),
        implementationReadiness: body.implementationReadiness || "Medium",
        estimatedRehabCostUsd: toFloat(body.estimatedRehabCostUsd, 0),
      });

      const created = await prisma.irrigationScheme.create({
        data: {
          schemeCode,
          schemeNameKh: cleanStr(body.schemeNameKh) || cleanStr(body.schemeNameEn) || "ប្រព័ន្ធធារាសាស្ត្រថ្មី",
          schemeNameEn: cleanStr(body.schemeNameEn) || cleanStr(body.schemeNameKh) || "New Irrigation Scheme",
          provinceId,
          districtId: toInt(body.districtId),
          communeId: toInt(body.communeId),
          managingDepartment: cleanStr(body.managingDepartment),
          pdwramName: cleanStr(body.pdwramName),
          ownershipAgency: cleanStr(body.ownershipAgency) || "MOWRAM",
          operatingAgency: cleanStr(body.operatingAgency) || "PDWRAM",
          scale: cleanStr(body.scale) || "Medium",
          schemeType: cleanStr(body.schemeType) || "Gravity",
          constructionYear: toInt(body.constructionYear),
          rehabilitationYear: toInt(body.rehabilitationYear),
          dataStatus: "Draft",

          latitude: toFloat(body.latitude),
          longitude: toFloat(body.longitude),
          elevationM: toFloat(body.elevationM),
          riverBasin: cleanStr(body.riverBasin),
          subBasin: cleanStr(body.subBasin),
          commandBoundaryGeoJson: cleanStr(body.commandBoundaryGeoJson),
          gisNotes: cleanStr(body.gisNotes),

          designDischargeM3s: toFloat(body.designDischargeM3s),
          reservoirCapacityM3: toFloat(body.reservoirCapacityM3),
          mainCanalLengthKm: toFloat(body.mainCanalLengthKm),
          secondaryCanalLengthKm: toFloat(body.secondaryCanalLengthKm),
          gatesCount: toInt(body.gatesCount),
          pumpingCapacityM3s: toFloat(body.pumpingCapacityM3s),
          drainageInfrastructure: cleanStr(body.drainageInfrastructure),

          designCommandAreaHa: toFloat(body.designCommandAreaHa, 0) ?? 0,
          potentialAreaHa: toFloat(body.potentialAreaHa, 0) ?? 0,
          wetSeasonIrrigatedHa: toFloat(body.wetSeasonIrrigatedHa, 0) ?? 0,
          drySeasonIrrigatedHa: toFloat(body.drySeasonIrrigatedHa, 0) ?? 0,
          actualIrrigatedHa: toFloat(body.actualIrrigatedHa, 0) ?? 0,
          croppingIntensityPct: toFloat(body.croppingIntensityPct, 0) ?? 0,
          beneficiaryHouseholds: toInt(body.beneficiaryHouseholds, 0) ?? 0,
          mainCrops: cleanStr(body.mainCrops),
          waterDeliveryReliability: cleanStr(body.waterDeliveryReliability) || "Medium",

          schemeOperator: cleanStr(body.schemeOperator),
          fwucStatus: cleanStr(body.fwucStatus) || "Not Established",
          fwucName: cleanStr(body.fwucName),
          fwucMembersCount: toInt(body.fwucMembersCount),
          annualOmBudgetUsd: toFloat(body.annualOmBudgetUsd),
          annualOmBudgetKhr: toFloat(body.annualOmBudgetKhr),
          waterFeeCollectionStatus: cleanStr(body.waterFeeCollectionStatus),
          maintenanceArrangements: cleanStr(body.maintenanceArrangements),

          overallCondition: cleanStr(body.overallCondition) || "Fair",
          structuralDamageLevel: cleanStr(body.structuralDamageLevel) || "Moderate",
          sedimentationLevel: cleanStr(body.sedimentationLevel) || "Moderate",
          mechElecCondition: cleanStr(body.mechElecCondition) || "Fair",
          safetyRequirements: cleanStr(body.safetyRequirements),
          inspectionNotes: cleanStr(body.inspectionNotes),
          estimatedRehabCostUsd: toFloat(body.estimatedRehabCostUsd, 0) ?? 0,

          floodExposure: cleanStr(body.floodExposure) || "Medium",
          droughtVulnerability: cleanStr(body.droughtVulnerability) || "Medium",
          waterAvailabilityTrend: cleanStr(body.waterAvailabilityTrend),
          resilienceMeasures: cleanStr(body.resilienceMeasures),
          emergencyPreparedness: cleanStr(body.emergencyPreparedness),
          climateRiskNotes: cleanStr(body.climateRiskNotes),

          economicImportance: cleanStr(body.economicImportance) || "Medium",
          implementationReadiness: cleanStr(body.implementationReadiness) || "Medium",
          priorityScore: scoring.totalScore,
          priorityTier: scoring.priorityTier,
          userId: user.isDemo ? null : user.id,

          verificationLogs: {
            create: {
              action: "Created",
              fromStatus: null,
              toStatus: "Draft",
              actorName: user.username,
              actorRole: user.role,
              userId: user.isDemo ? null : user.id,
              comment: "Initial scheme registration",
            },
          },
        },
        include: {
          province: { select: { id: true, name: true, khmerName: true, code: true } },
          district: { select: { id: true, name: true, khmerName: true } },
          commune: { select: { id: true, name: true, khmerName: true } },
          waterSources: true,
          assets: true,
          investments: true,
          performances: true,
          verificationLogs: true,
        },
      });

      return res.status(201).json(created);
    } catch (error: any) {
      console.error("POST /api/irrigation-schemes error:", error);
      return res.status(500).json({ error: error?.message || "Failed to create irrigation scheme" });
    }
  }

  res.setHeader("Allow", ["GET", "POST"]);
  return res.status(405).json({ error: `Method ${req.method} not allowed` });
}
