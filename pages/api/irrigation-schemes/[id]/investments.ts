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
    if (!b.projectTitle) return res.status(400).json({ error: "projectTitle is required" });
    const created = await prisma.schemeInvestment.create({
      data: {
        schemeId,
        projectTitle: String(b.projectTitle).trim(),
        fundingSource: b.fundingSource || "National Budget",
        projectStatus: b.projectStatus || "Proposed",
        estimatedCostUsd: b.estimatedCostUsd !== "" && b.estimatedCostUsd != null ? Number(b.estimatedCostUsd) : 0,
        estimatedCostKhr: b.estimatedCostKhr !== "" && b.estimatedCostKhr != null ? Number(b.estimatedCostKhr) : null,
        exchangeRateDate: b.exchangeRateDate ? String(b.exchangeRateDate).trim() : null,
        startYear: b.startYear !== "" && b.startYear != null ? Math.round(Number(b.startYear)) : null,
        endYear: b.endYear !== "" && b.endYear != null ? Math.round(Number(b.endYear)) : null,
        readinessLevel: b.readinessLevel || "Medium",
        notes: b.notes ? String(b.notes).trim() : null,
      },
    });
    return res.status(201).json(created);
  }

  if (req.method === "DELETE") {
    const itemId = Number(req.query.itemId || req.body?.itemId);
    if (!Number.isFinite(itemId)) return res.status(400).json({ error: "itemId is required" });
    await prisma.schemeInvestment.deleteMany({ where: { id: itemId, schemeId } });
    return res.status(200).json({ deleted: true });
  }

  res.setHeader("Allow", ["POST", "DELETE"]);
  return res.status(405).json({ error: `Method ${req.method} not allowed` });
}
