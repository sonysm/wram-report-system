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
    const { sourceType, sourceName, catchmentName, designDischarge, storageCapacity, reliability, notes } = req.body || {};
    if (!sourceName || !sourceType) {
      return res.status(400).json({ error: "sourceType and sourceName are required" });
    }
    const created = await prisma.schemeWaterSource.create({
      data: {
        schemeId,
        sourceType: String(sourceType),
        sourceName: String(sourceName).trim(),
        catchmentName: catchmentName ? String(catchmentName).trim() : null,
        designDischarge: designDischarge !== "" && designDischarge != null ? Number(designDischarge) : null,
        storageCapacity: storageCapacity !== "" && storageCapacity != null ? Number(storageCapacity) : null,
        reliability: reliability || "Seasonal",
        notes: notes ? String(notes).trim() : null,
      },
    });
    return res.status(201).json(created);
  }

  if (req.method === "DELETE") {
    const itemId = Number(req.query.itemId || req.body?.itemId);
    if (!Number.isFinite(itemId)) return res.status(400).json({ error: "itemId is required" });
    await prisma.schemeWaterSource.deleteMany({ where: { id: itemId, schemeId } });
    return res.status(200).json({ deleted: true });
  }

  res.setHeader("Allow", ["POST", "DELETE"]);
  return res.status(405).json({ error: `Method ${req.method} not allowed` });
}
