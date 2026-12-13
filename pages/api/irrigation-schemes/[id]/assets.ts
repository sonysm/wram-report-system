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
    if (!b.assetName || !b.assetType) {
      return res.status(400).json({ error: "assetName and assetType are required" });
    }
    const existingAssets = await prisma.schemeAsset.findMany({
      where: { schemeId },
      select: { assetCode: true },
    });
    let maxIdx = existingAssets.length;
    for (const a of existingAssets) {
      const m = a.assetCode.match(/-AST-(\d+)$/);
      if (m) maxIdx = Math.max(maxIdx, parseInt(m[1], 10));
    }
    const assetCode = b.assetCode?.trim() || `${scheme.schemeCode}-AST-${String(maxIdx + 1).padStart(3, "0")}`;

    const created = await prisma.schemeAsset.create({
      data: {
        schemeId,
        assetCode,
        assetName: String(b.assetName).trim(),
        assetType: String(b.assetType),
        dimensionSpec: b.dimensionSpec ? String(b.dimensionSpec).trim() : null,
        lengthKm: b.lengthKm !== "" && b.lengthKm != null ? Number(b.lengthKm) : null,
        capacityValue: b.capacityValue !== "" && b.capacityValue != null ? Number(b.capacityValue) : null,
        capacityUnit: b.capacityUnit ? String(b.capacityUnit).trim() : null,
        quantity: b.quantity !== "" && b.quantity != null ? Math.max(1, Math.round(Number(b.quantity))) : 1,
        latitude: b.latitude !== "" && b.latitude != null ? Number(b.latitude) : null,
        longitude: b.longitude !== "" && b.longitude != null ? Number(b.longitude) : null,
        constructionYear: b.constructionYear !== "" && b.constructionYear != null ? Math.round(Number(b.constructionYear)) : null,
        condition: b.condition || "Fair",
        rehabCostUsd: b.rehabCostUsd !== "" && b.rehabCostUsd != null ? Number(b.rehabCostUsd) : 0,
        notes: b.notes ? String(b.notes).trim() : null,
      },
    });
    return res.status(201).json(created);
  }

  if (req.method === "PATCH") {
    const b = req.body || {};
    const itemId = Number(b.itemId);
    if (!Number.isFinite(itemId)) return res.status(400).json({ error: "itemId is required" });
    const updated = await prisma.schemeAsset.updateMany({
      where: { id: itemId, schemeId },
      data: {
        condition: b.condition ?? undefined,
        rehabCostUsd: b.rehabCostUsd !== undefined ? Number(b.rehabCostUsd) : undefined,
        notes: b.notes !== undefined ? b.notes : undefined,
        lastInspectionDate: b.lastInspectionDate ? new Date(b.lastInspectionDate) : undefined,
      },
    });
    return res.status(200).json(updated);
  }

  if (req.method === "DELETE") {
    const itemId = Number(req.query.itemId || req.body?.itemId);
    if (!Number.isFinite(itemId)) return res.status(400).json({ error: "itemId is required" });
    await prisma.schemeAsset.deleteMany({ where: { id: itemId, schemeId } });
    return res.status(200).json({ deleted: true });
  }

  res.setHeader("Allow", ["POST", "PATCH", "DELETE"]);
  return res.status(405).json({ error: `Method ${req.method} not allowed` });
}
