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

function toFloat(val: any): number | null | undefined {
  if (val === undefined) return undefined;
  if (val === null || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

function toInt(val: any): number | null | undefined {
  if (val === undefined) return undefined;
  if (val === null || val === "") return null;
  const n = Math.round(Number(val));
  return Number.isFinite(n) ? n : undefined;
}

function cleanStr(val: any): string | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  const s = String(val).trim();
  return s === "" ? null : s;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await getActiveAuthPayload(req);
  if (!user) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const schemeId = Number(req.query.id);
  if (!Number.isFinite(schemeId)) {
    return res.status(400).json({ error: "Invalid scheme ID" });
  }

  const existing = await prisma.irrigationScheme.findUnique({
    where: { id: schemeId },
  });
  if (!existing) {
    return res.status(404).json({ error: "Irrigation scheme not found" });
  }
  if (user.role !== "admin" && user.provinceId && existing.provinceId !== user.provinceId) {
    return res.status(403).json({ error: "Forbidden for this province" });
  }

  if (req.method === "GET") {
    const full = await prisma.irrigationScheme.findUnique({
      where: { id: schemeId },
      include: {
        province: { select: { id: true, name: true, khmerName: true, code: true } },
        district: { select: { id: true, name: true, khmerName: true } },
        commune: { select: { id: true, name: true, khmerName: true } },
        waterSources: { orderBy: { id: "asc" } },
        assets: { orderBy: { id: "asc" } },
        investments: { orderBy: { id: "desc" } },
        performances: { orderBy: [{ reportingYear: "desc" }, { id: "desc" }] },
        verificationLogs: { orderBy: { createdAt: "desc" } },
      },
    });
    return res.status(200).json(full);
  }

  if (req.method === "PATCH") {
    try {
      const body = req.body || {};
      const workflowAction: string | undefined = body.workflowAction; // submit | verify | approve | return_draft
      const workflowComment: string | undefined = body.workflowComment;

      const updateData: any = {};

      // Module 01
      if (body.schemeNameKh !== undefined) updateData.schemeNameKh = cleanStr(body.schemeNameKh) ?? existing.schemeNameKh;
      if (body.schemeNameEn !== undefined) updateData.schemeNameEn = cleanStr(body.schemeNameEn) ?? existing.schemeNameEn;
      if (user.role === "admin" && body.provinceId !== undefined) {
        const pid = toInt(body.provinceId);
        if (pid) updateData.provinceId = pid;
      }
      if (body.districtId !== undefined) updateData.districtId = toInt(body.districtId);
      if (body.communeId !== undefined) updateData.communeId = toInt(body.communeId);
      if (body.managingDepartment !== undefined) updateData.managingDepartment = cleanStr(body.managingDepartment);
      if (body.pdwramName !== undefined) updateData.pdwramName = cleanStr(body.pdwramName);
      if (body.ownershipAgency !== undefined) updateData.ownershipAgency = cleanStr(body.ownershipAgency);
      if (body.operatingAgency !== undefined) updateData.operatingAgency = cleanStr(body.operatingAgency);
      if (body.scale !== undefined) updateData.scale = cleanStr(body.scale) ?? existing.scale;
      if (body.schemeType !== undefined) updateData.schemeType = cleanStr(body.schemeType) ?? existing.schemeType;
      if (body.constructionYear !== undefined) updateData.constructionYear = toInt(body.constructionYear);
      if (body.rehabilitationYear !== undefined) updateData.rehabilitationYear = toInt(body.rehabilitationYear);

      // Module 02
      if (body.latitude !== undefined) updateData.latitude = toFloat(body.latitude);
      if (body.longitude !== undefined) updateData.longitude = toFloat(body.longitude);
      if (body.elevationM !== undefined) updateData.elevationM = toFloat(body.elevationM);
      if (body.riverBasin !== undefined) updateData.riverBasin = cleanStr(body.riverBasin);
      if (body.subBasin !== undefined) updateData.subBasin = cleanStr(body.subBasin);
      if (body.commandBoundaryGeoJson !== undefined) updateData.commandBoundaryGeoJson = cleanStr(body.commandBoundaryGeoJson);
      if (body.gisNotes !== undefined) updateData.gisNotes = cleanStr(body.gisNotes);

      // Module 03 & 04 summary
      if (body.designDischargeM3s !== undefined) updateData.designDischargeM3s = toFloat(body.designDischargeM3s);
      if (body.reservoirCapacityM3 !== undefined) updateData.reservoirCapacityM3 = toFloat(body.reservoirCapacityM3);
      if (body.mainCanalLengthKm !== undefined) updateData.mainCanalLengthKm = toFloat(body.mainCanalLengthKm);
      if (body.secondaryCanalLengthKm !== undefined) updateData.secondaryCanalLengthKm = toFloat(body.secondaryCanalLengthKm);
      if (body.gatesCount !== undefined) updateData.gatesCount = toInt(body.gatesCount);
      if (body.pumpingCapacityM3s !== undefined) updateData.pumpingCapacityM3s = toFloat(body.pumpingCapacityM3s);
      if (body.drainageInfrastructure !== undefined) updateData.drainageInfrastructure = cleanStr(body.drainageInfrastructure);

      // Module 05
      if (body.designCommandAreaHa !== undefined) updateData.designCommandAreaHa = toFloat(body.designCommandAreaHa) ?? 0;
      if (body.potentialAreaHa !== undefined) updateData.potentialAreaHa = toFloat(body.potentialAreaHa) ?? 0;
      if (body.wetSeasonIrrigatedHa !== undefined) updateData.wetSeasonIrrigatedHa = toFloat(body.wetSeasonIrrigatedHa) ?? 0;
      if (body.drySeasonIrrigatedHa !== undefined) updateData.drySeasonIrrigatedHa = toFloat(body.drySeasonIrrigatedHa) ?? 0;
      if (body.actualIrrigatedHa !== undefined) updateData.actualIrrigatedHa = toFloat(body.actualIrrigatedHa) ?? 0;
      if (body.croppingIntensityPct !== undefined) updateData.croppingIntensityPct = toFloat(body.croppingIntensityPct) ?? 0;
      if (body.beneficiaryHouseholds !== undefined) updateData.beneficiaryHouseholds = toInt(body.beneficiaryHouseholds) ?? 0;
      if (body.mainCrops !== undefined) updateData.mainCrops = cleanStr(body.mainCrops);
      if (body.waterDeliveryReliability !== undefined) updateData.waterDeliveryReliability = cleanStr(body.waterDeliveryReliability) ?? existing.waterDeliveryReliability;

      // Module 06
      if (body.schemeOperator !== undefined) updateData.schemeOperator = cleanStr(body.schemeOperator);
      if (body.fwucStatus !== undefined) updateData.fwucStatus = cleanStr(body.fwucStatus) ?? existing.fwucStatus;
      if (body.fwucName !== undefined) updateData.fwucName = cleanStr(body.fwucName);
      if (body.fwucMembersCount !== undefined) updateData.fwucMembersCount = toInt(body.fwucMembersCount);
      if (body.annualOmBudgetUsd !== undefined) updateData.annualOmBudgetUsd = toFloat(body.annualOmBudgetUsd);
      if (body.annualOmBudgetKhr !== undefined) updateData.annualOmBudgetKhr = toFloat(body.annualOmBudgetKhr);
      if (body.waterFeeCollectionStatus !== undefined) updateData.waterFeeCollectionStatus = cleanStr(body.waterFeeCollectionStatus);
      if (body.maintenanceArrangements !== undefined) updateData.maintenanceArrangements = cleanStr(body.maintenanceArrangements);

      // Module 07
      if (body.overallCondition !== undefined) updateData.overallCondition = cleanStr(body.overallCondition) ?? existing.overallCondition;
      if (body.structuralDamageLevel !== undefined) updateData.structuralDamageLevel = cleanStr(body.structuralDamageLevel) ?? existing.structuralDamageLevel;
      if (body.sedimentationLevel !== undefined) updateData.sedimentationLevel = cleanStr(body.sedimentationLevel) ?? existing.sedimentationLevel;
      if (body.mechElecCondition !== undefined) updateData.mechElecCondition = cleanStr(body.mechElecCondition) ?? existing.mechElecCondition;
      if (body.safetyRequirements !== undefined) updateData.safetyRequirements = cleanStr(body.safetyRequirements);
      if (body.inspectionNotes !== undefined) updateData.inspectionNotes = cleanStr(body.inspectionNotes);
      if (body.lastInspectionDate !== undefined) {
        updateData.lastInspectionDate = body.lastInspectionDate ? new Date(body.lastInspectionDate) : null;
      }
      if (body.estimatedRehabCostUsd !== undefined) updateData.estimatedRehabCostUsd = toFloat(body.estimatedRehabCostUsd) ?? 0;

      // Module 08
      if (body.floodExposure !== undefined) updateData.floodExposure = cleanStr(body.floodExposure) ?? existing.floodExposure;
      if (body.droughtVulnerability !== undefined) updateData.droughtVulnerability = cleanStr(body.droughtVulnerability) ?? existing.droughtVulnerability;
      if (body.waterAvailabilityTrend !== undefined) updateData.waterAvailabilityTrend = cleanStr(body.waterAvailabilityTrend);
      if (body.resilienceMeasures !== undefined) updateData.resilienceMeasures = cleanStr(body.resilienceMeasures);
      if (body.emergencyPreparedness !== undefined) updateData.emergencyPreparedness = cleanStr(body.emergencyPreparedness);
      if (body.climateRiskNotes !== undefined) updateData.climateRiskNotes = cleanStr(body.climateRiskNotes);

      // Module 09 scoring inputs
      if (body.economicImportance !== undefined) updateData.economicImportance = cleanStr(body.economicImportance) ?? existing.economicImportance;
      if (body.implementationReadiness !== undefined) updateData.implementationReadiness = cleanStr(body.implementationReadiness) ?? existing.implementationReadiness;

      // Recompute priority score from merged values
      const merged = { ...existing, ...updateData };
      const scoring = calculateSchemePriorityScore(merged);
      updateData.priorityScore = scoring.totalScore;
      updateData.priorityTier = scoring.priorityTier;

      let logCreate: any = undefined;
      if (workflowAction) {
        let nextStatus = existing.dataStatus;
        let actionLabel = "Updated";
        if (workflowAction === "submit") {
          nextStatus = "Submitted";
          actionLabel = "Submitted";
          updateData.submittedAt = new Date();
        } else if (workflowAction === "verify") {
          if (user.role !== "admin") {
            return res.status(403).json({ error: "Only MOWRAM / Admin can verify schemes" });
          }
          nextStatus = "Verified";
          actionLabel = "Verified";
          updateData.verifiedAt = new Date();
        } else if (workflowAction === "approve") {
          if (user.role !== "admin") {
            return res.status(403).json({ error: "Only MOWRAM / Admin can approve schemes" });
          }
          nextStatus = "Approved";
          actionLabel = "Approved";
          updateData.approvedAt = new Date();
        } else if (workflowAction === "return_draft") {
          nextStatus = "Draft";
          actionLabel = "Returned";
        }
        updateData.dataStatus = nextStatus;
        logCreate = {
          action: actionLabel,
          fromStatus: existing.dataStatus,
          toStatus: nextStatus,
          actorName: user.username,
          actorRole: user.role,
          userId: user.isDemo ? null : user.id,
          comment: cleanStr(workflowComment) || `Status changed to ${nextStatus}`,
        };
      }

      const updated = await prisma.irrigationScheme.update({
        where: { id: schemeId },
        data: {
          ...updateData,
          ...(logCreate ? { verificationLogs: { create: logCreate } } : {}),
        },
        include: {
          province: { select: { id: true, name: true, khmerName: true, code: true } },
          district: { select: { id: true, name: true, khmerName: true } },
          commune: { select: { id: true, name: true, khmerName: true } },
          waterSources: { orderBy: { id: "asc" } },
          assets: { orderBy: { id: "asc" } },
          investments: { orderBy: { id: "desc" } },
          performances: { orderBy: [{ reportingYear: "desc" }, { id: "desc" }] },
          verificationLogs: { orderBy: { createdAt: "desc" } },
        },
      });

      return res.status(200).json(updated);
    } catch (error: any) {
      console.error("PATCH /api/irrigation-schemes/[id] error:", error);
      return res.status(500).json({ error: error?.message || "Failed to update irrigation scheme" });
    }
  }

  if (req.method === "DELETE") {
    if (user.role !== "admin" && existing.dataStatus === "Approved") {
      return res.status(403).json({ error: "Approved schemes can only be deleted by admin" });
    }
    await prisma.irrigationScheme.delete({ where: { id: schemeId } });
    return res.status(200).json({ deleted: true });
  }

  res.setHeader("Allow", ["GET", "PATCH", "DELETE"]);
  return res.status(405).json({ error: `Method ${req.method} not allowed` });
}
