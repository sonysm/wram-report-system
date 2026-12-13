import type { NextApiRequest, NextApiResponse } from "next";
import prisma from "../../../../lib/db";
import { getActiveAuthPayload } from "../../../../lib/requestAuth";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await getActiveAuthPayload(req);
  if (!user) return res.status(401).json({ error: "Unauthorized" });

  const schemeId = Number(req.query.id);
  if (!Number.isFinite(schemeId)) return res.status(400).json({ error: "Invalid scheme ID" });

  const scheme = await prisma.irrigationScheme.findUnique({ where: { id: schemeId } });
  if (!scheme) return res.status(404).json({ error: "Scheme not found" });
  if (user.role !== "admin" && user.provinceId && scheme.provinceId !== user.provinceId) {
    return res.status(403).json({ error: "Forbidden" });
  }

  if (req.method === "POST") {
    const b = req.body || {};
    if (!b.reportingYear || !b.season) {
      return res.status(400).json({ error: "reportingYear and season are required" });
    }
    const created = await prisma.schemePerformance.create({
      data: {
        schemeId,
        reportingYear: Math.round(Number(b.reportingYear)),
        season: String(b.season),
        actualIrrigatedHa: b.actualIrrigatedHa !== "" && b.actualIrrigatedHa != null ? Number(b.actualIrrigatedHa) : 0,
        waterDeliveredM3: b.waterDeliveredM3 !== "" && b.waterDeliveredM3 != null ? Number(b.waterDeliveredM3) : null,
        irrigationEfficiency: b.irrigationEfficiency !== "" && b.irrigationEfficiency != null ? Number(b.irrigationEfficiency) : null,
        agriculturalProdTons: b.agriculturalProdTons !== "" && b.agriculturalProdTons != null ? Number(b.agriculturalProdTons) : null,
        beneficiaryHouseholds: b.beneficiaryHouseholds !== "" && b.beneficiaryHouseholds != null ? Math.round(Number(b.beneficiaryHouseholds)) : null,
        notes: b.notes ? String(b.notes).trim() : null,
      },
    });
    return res.status(201).json(created);
  }

  if (req.method === "DELETE") {
    const itemId = Number(req.query.itemId || req.body?.itemId);
    if (!Number.isFinite(itemId)) return res.status(400).json({ error: "itemId is required" });
    await prisma.schemePerformance.deleteMany({ where: { id: itemId, schemeId } });
    return res.status(200).json({ deleted: true });
  }

  res.setHeader("Allow", ["POST", "DELETE"]);
  return res.status(405).json({ error: `Method ${req.method} not allowed` });
}
