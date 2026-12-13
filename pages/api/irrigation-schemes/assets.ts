import type { NextApiRequest, NextApiResponse } from "next";
import prisma from "../../../lib/db";
import { getActiveAuthPayload } from "../../../lib/requestAuth";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await getActiveAuthPayload(req);
  if (!user) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  if (req.method !== "GET") {
    res.setHeader("Allow", ["GET"]);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  }

  try {
    const { assetType, condition, provinceId, search } = req.query;
    const where: any = {};

    if (assetType && typeof assetType === "string" && assetType !== "ALL") {
      where.assetType = assetType;
    }
    if (condition && typeof condition === "string" && condition !== "ALL") {
      where.condition = condition;
    }
    if (search && typeof search === "string" && search.trim() !== "") {
      const q = search.trim();
      where.OR = [
        { assetCode: { contains: q, mode: "insensitive" } },
        { assetName: { contains: q, mode: "insensitive" } },
        { scheme: { schemeCode: { contains: q, mode: "insensitive" } } },
        { scheme: { schemeNameEn: { contains: q, mode: "insensitive" } } },
        { scheme: { schemeNameKh: { contains: q, mode: "insensitive" } } },
      ];
    }

    const targetProvinceId =
      user.role === "admin"
        ? provinceId && provinceId !== "all"
          ? Number(provinceId)
          : undefined
        : user.provinceId ?? undefined;

    if (targetProvinceId) {
      where.scheme = { ...(where.scheme || {}), provinceId: targetProvinceId };
    }

    const assets = await prisma.schemeAsset.findMany({
      where,
      include: {
        scheme: {
          select: {
            id: true,
            schemeCode: true,
            schemeNameKh: true,
            schemeNameEn: true,
            province: { select: { id: true, name: true, khmerName: true } },
          },
        },
      },
      orderBy: [{ assetCode: "asc" }],
    });

    return res.status(200).json(assets);
  } catch (error: any) {
    console.error("GET /api/irrigation-schemes/assets error:", error);
    return res.status(500).json({ error: error?.message || "Failed to fetch assets" });
  }
}
