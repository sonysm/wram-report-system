import JSZip from "jszip";

export type GeoJsonGeometry =
  | { type: "Point"; coordinates: number[] }
  | { type: "MultiPoint"; coordinates: number[][] }
  | { type: "LineString"; coordinates: number[][] }
  | { type: "MultiLineString"; coordinates: number[][][] }
  | { type: "Polygon"; coordinates: number[][][] }
  | { type: "MultiPolygon"; coordinates: number[][][][] }
  | { type: "GeometryCollection"; geometries: GeoJsonGeometry[] };

export interface GeoJsonFeature {
  type: "Feature";
  geometry: GeoJsonGeometry;
  properties: Record<string, any>;
}

export interface GisFeatureSummary {
  index: number;
  name: string;
  geometryType: string;
  folder?: string;
  color?: string;
  areaHa?: number;
  lengthKm?: number;
  description?: string;
}

export interface GisBounds {
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
}

export interface GisStats {
  totalFeatures: number;
  polygonCount: number;
  lineCount: number;
  pointCount: number;
  totalAreaHa: number;
  totalLengthKm: number;
  center: { lat: number; lng: number } | null;
  bounds: GisBounds | null;
  featureSummaries: GisFeatureSummary[];
}

export interface StoredGeoJsonCollection {
  type: "FeatureCollection";
  features: GeoJsonFeature[];
  metadata?: {
    sourceFileName?: string;
    sourceFormat?: "KMZ" | "KML" | "GEOJSON";
    uploadedAt?: string;
    stats?: Omit<GisStats, "featureSummaries">;
  };
}

export interface ParsedGisFileResult {
  fileName: string;
  sourceFormat: "KMZ" | "KML" | "GEOJSON";
  collection: StoredGeoJsonCollection;
  stats: GisStats;
  kmlFilesFound?: string[];
  warnings: string[];
}

const EARTH_RADIUS_M = 6378137;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Haversine distance between two [lng, lat] points in meters.
 */
function distanceMeters(a: number[], b: number[]): number {
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const dLat = lat2 - lat1;
  const dLng = toRad(b[0] - a[0]);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Spherical excess polygon ring area in square meters (WGS84 approximation).
 */
function ringAreaSqMeters(ring: number[][]): number {
  if (!Array.isArray(ring) || ring.length < 3) return 0;
  let total = 0;
  for (let i = 0; i < ring.length; i++) {
    const p1 = ring[i];
    const p2 = ring[(i + 1) % ring.length];
    if (!p1 || !p2 || p1.length < 2 || p2.length < 2) continue;
    total += toRad(p2[0] - p1[0]) * (2 + Math.sin(toRad(p1[1])) + Math.sin(toRad(p2[1])));
  }
  return Math.abs((total * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

function polygonAreaHa(rings: number[][][]): number {
  if (!Array.isArray(rings) || rings.length === 0) return 0;
  let area = ringAreaSqMeters(rings[0]);
  for (let i = 1; i < rings.length; i++) {
    area -= ringAreaSqMeters(rings[i]);
  }
  return Math.max(0, area) / 10000;
}

function lineLengthKm(coords: number[][]): number {
  if (!Array.isArray(coords) || coords.length < 2) return 0;
  let dist = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    if (!a || !b || a.length < 2 || b.length < 2) continue;
    dist += distanceMeters(a, b);
  }
  return dist / 1000;
}

function measureGeometry(geom: GeoJsonGeometry): {
  areaHa: number;
  lengthKm: number;
  polygons: number;
  lines: number;
  points: number;
} {
  switch (geom.type) {
    case "Point":
      return { areaHa: 0, lengthKm: 0, polygons: 0, lines: 0, points: 1 };
    case "MultiPoint":
      return { areaHa: 0, lengthKm: 0, polygons: 0, lines: 0, points: geom.coordinates.length };
    case "LineString":
      return { areaHa: 0, lengthKm: lineLengthKm(geom.coordinates), polygons: 0, lines: 1, points: 0 };
    case "MultiLineString":
      return {
        areaHa: 0,
        lengthKm: geom.coordinates.reduce((sum, line) => sum + lineLengthKm(line), 0),
        polygons: 0,
        lines: geom.coordinates.length,
        points: 0,
      };
    case "Polygon":
      return { areaHa: polygonAreaHa(geom.coordinates), lengthKm: 0, polygons: 1, lines: 0, points: 0 };
    case "MultiPolygon":
      return {
        areaHa: geom.coordinates.reduce((sum, poly) => sum + polygonAreaHa(poly), 0),
        lengthKm: 0,
        polygons: geom.coordinates.length,
        lines: 0,
        points: 0,
      };
    case "GeometryCollection": {
      return geom.geometries.reduce(
        (acc, g) => {
          const m = measureGeometry(g);
          return {
            areaHa: acc.areaHa + m.areaHa,
            lengthKm: acc.lengthKm + m.lengthKm,
            polygons: acc.polygons + m.polygons,
            lines: acc.lines + m.lines,
            points: acc.points + m.points,
          };
        },
        { areaHa: 0, lengthKm: 0, polygons: 0, lines: 0, points: 0 },
      );
    }
    default:
      return { areaHa: 0, lengthKm: 0, polygons: 0, lines: 0, points: 0 };
  }
}

function collectCoordsFromGeometry(geom: GeoJsonGeometry, out: Array<[number, number]>): void {
  const pushPt = (pt: number[]) => {
    if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
      // Sanity check WGS84 ranges
      if (Math.abs(pt[0]) <= 180 && Math.abs(pt[1]) <= 90) {
        out.push([pt[0], pt[1]]);
      }
    }
  };
  switch (geom.type) {
    case "Point":
      pushPt(geom.coordinates);
      break;
    case "MultiPoint":
    case "LineString":
      geom.coordinates.forEach(pushPt);
      break;
    case "MultiLineString":
    case "Polygon":
      geom.coordinates.forEach((ring) => ring.forEach(pushPt));
      break;
    case "MultiPolygon":
      geom.coordinates.forEach((poly) => poly.forEach((ring) => ring.forEach(pushPt)));
      break;
    case "GeometryCollection":
      geom.geometries.forEach((g) => collectCoordsFromGeometry(g, out));
      break;
  }
}

/**
 * Computes human-readable GIS summary stats from a GeoJSON FeatureCollection.
 */
export function computeGisStats(collection: StoredGeoJsonCollection): GisStats {
  let polygonCount = 0;
  let lineCount = 0;
  let pointCount = 0;
  let totalAreaHa = 0;
  let totalLengthKm = 0;
  let minLat = Infinity;
  let minLng = Infinity;
  let maxLat = -Infinity;
  let maxLng = -Infinity;

  const featureSummaries: GisFeatureSummary[] = [];

  collection.features.forEach((f, idx) => {
    if (!f || !f.geometry) return;
    const m = measureGeometry(f.geometry);
    polygonCount += m.polygons;
    lineCount += m.lines;
    pointCount += m.points;
    totalAreaHa += m.areaHa;
    totalLengthKm += m.lengthKm;

    const pts: Array<[number, number]> = [];
    collectCoordsFromGeometry(f.geometry, pts);
    for (const [lng, lat] of pts) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }

    const props = f.properties || {};
    const rawDesc = typeof props.description === "string" ? stripHtml(props.description) : undefined;
    featureSummaries.push({
      index: idx,
      name: String(props.name || props.Name || props.title || `Feature ${idx + 1}`).trim(),
      geometryType: f.geometry.type,
      folder: props.folder || undefined,
      color: props.stroke || props.fill || undefined,
      areaHa: m.areaHa > 0 ? Number(m.areaHa.toFixed(2)) : undefined,
      lengthKm: m.lengthKm > 0 ? Number(m.lengthKm.toFixed(2)) : undefined,
      description: rawDesc ? rawDesc.slice(0, 180) : undefined,
    });
  });

  const hasBounds = Number.isFinite(minLat) && Number.isFinite(minLng) && Number.isFinite(maxLat) && Number.isFinite(maxLng);
  const bounds: GisBounds | null = hasBounds ? { minLat, minLng, maxLat, maxLng } : null;
  const center = bounds
    ? {
        lat: Number(((bounds.minLat + bounds.maxLat) / 2).toFixed(6)),
        lng: Number(((bounds.minLng + bounds.maxLng) / 2).toFixed(6)),
      }
    : null;

  return {
    totalFeatures: collection.features.length,
    polygonCount,
    lineCount,
    pointCount,
    totalAreaHa: Number(totalAreaHa.toFixed(2)),
    totalLengthKm: Number(totalLengthKm.toFixed(2)),
    center,
    bounds,
    featureSummaries,
  };
}

export function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Converts KML ABGR color (aabbggrr) into { hex: '#rrggbb', opacity: 0..1 }.
 */
function parseKmlColor(kmlColor?: string | null): { hex: string; opacity: number } | null {
  if (!kmlColor) return null;
  const clean = kmlColor.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{8}$/.test(clean)) return null;
  const aa = parseInt(clean.slice(0, 2), 16);
  const bb = clean.slice(2, 4);
  const gg = clean.slice(4, 6);
  const rr = clean.slice(6, 8);
  return {
    hex: `#${rr}${gg}${bb}`.toLowerCase(),
    opacity: Number((aa / 255).toFixed(2)),
  };
}

function parseKmlCoordString(text?: string | null): number[][] {
  if (!text) return [];
  const tuples = text.trim().split(/\s+/);
  const coords: number[][] = [];
  for (const t of tuples) {
    if (!t) continue;
    const parts = t.split(",").map((p) => Number(p.trim()));
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      coords.push(parts.length >= 3 && Number.isFinite(parts[2]) ? [parts[0], parts[1], parts[2]] : [parts[0], parts[1]]);
    }
  }
  return coords;
}

function ensureClosedRing(ring: number[][]): number[][] {
  if (ring.length < 3) return ring;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    return [...ring, [...first]];
  }
  return ring;
}

function getDirectChildText(el: Element, localName: string): string | undefined {
  for (let i = 0; i < el.children.length; i++) {
    const child = el.children[i];
    if (child.localName === localName) {
      return child.textContent?.trim() || undefined;
    }
  }
  return undefined;
}

function getElementsByLocalName(root: Element | Document, localName: string): Element[] {
  const all = root.getElementsByTagName("*");
  const out: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === localName) out.push(all[i]);
  }
  return out;
}

interface KmlStyleInfo {
  stroke?: string;
  strokeOpacity?: number;
  strokeWidth?: number;
  fill?: string;
  fillOpacity?: number;
  iconColor?: string;
}

function extractStyleInfo(styleEl: Element): KmlStyleInfo {
  const info: KmlStyleInfo = {};
  const lineStyle = getElementsByLocalName(styleEl, "LineStyle")[0];
  if (lineStyle) {
    const c = parseKmlColor(getDirectChildText(lineStyle, "color"));
    if (c) {
      info.stroke = c.hex;
      info.strokeOpacity = c.opacity;
    }
    const w = Number(getDirectChildText(lineStyle, "width"));
    if (Number.isFinite(w) && w > 0) info.strokeWidth = Math.min(8, Math.max(1.5, w));
  }
  const polyStyle = getElementsByLocalName(styleEl, "PolyStyle")[0];
  if (polyStyle) {
    const c = parseKmlColor(getDirectChildText(polyStyle, "color"));
    if (c) {
      info.fill = c.hex;
      info.fillOpacity = c.opacity;
    }
    const fillFlag = getDirectChildText(polyStyle, "fill");
    if (fillFlag === "0") info.fillOpacity = 0;
  }
  const iconStyle = getElementsByLocalName(styleEl, "IconStyle")[0];
  if (iconStyle) {
    const c = parseKmlColor(getDirectChildText(iconStyle, "color"));
    if (c) info.iconColor = c.hex;
  }
  return info;
}

function extractKmlGeometry(el: Element): GeoJsonGeometry[] {
  const geometries: GeoJsonGeometry[] = [];

  const handleNode = (node: Element) => {
    const tag = node.localName;
    if (tag === "Point") {
      const coordEl = getElementsByLocalName(node, "coordinates")[0];
      const pts = parseKmlCoordString(coordEl?.textContent);
      if (pts.length > 0) geometries.push({ type: "Point", coordinates: pts[0] });
    } else if (tag === "LineString" || tag === "LinearRing") {
      const coordEl = getElementsByLocalName(node, "coordinates")[0];
      const pts = parseKmlCoordString(coordEl?.textContent);
      if (pts.length >= 2) geometries.push({ type: "LineString", coordinates: pts });
    } else if (tag === "Track") {
      const coordEls = getElementsByLocalName(node, "coord");
      const pts: number[][] = [];
      for (const c of coordEls) {
        const parts = (c.textContent || "").trim().split(/\s+/).map(Number);
        if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
          pts.push(parts.length >= 3 && Number.isFinite(parts[2]) ? [parts[0], parts[1], parts[2]] : [parts[0], parts[1]]);
        }
      }
      if (pts.length >= 2) geometries.push({ type: "LineString", coordinates: pts });
    } else if (tag === "Polygon") {
      const rings: number[][][] = [];
      const outer = getElementsByLocalName(node, "outerBoundaryIs")[0];
      if (outer) {
        const c = getElementsByLocalName(outer, "coordinates")[0];
        const ring = ensureClosedRing(parseKmlCoordString(c?.textContent));
        if (ring.length >= 4) rings.push(ring);
      }
      if (rings.length > 0) {
        const inners = getElementsByLocalName(node, "innerBoundaryIs");
        for (const inner of inners) {
          const c = getElementsByLocalName(inner, "coordinates")[0];
          const ring = ensureClosedRing(parseKmlCoordString(c?.textContent));
          if (ring.length >= 4) rings.push(ring);
        }
        geometries.push({ type: "Polygon", coordinates: rings });
      }
    } else if (tag === "MultiGeometry" || tag === "MultiTrack") {
      for (let i = 0; i < node.children.length; i++) {
        handleNode(node.children[i]);
      }
    }
  };

  for (let i = 0; i < el.children.length; i++) {
    handleNode(el.children[i]);
  }
  return geometries;
}

function parseKmlXmlToFeatures(xmlText: string, warnings: string[], defaultFolder?: string): GeoJsonFeature[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, "text/xml");
  const parseError = doc.getElementsByTagName("parsererror")[0];
  if (parseError) {
    warnings.push("KML XML parsing warning — file may be partially malformed.");
  }

  // Collect shared Styles and StyleMaps
  const styleMap = new Map<string, KmlStyleInfo>();
  for (const styleEl of getElementsByLocalName(doc, "Style")) {
    const id = styleEl.getAttribute("id");
    if (id) styleMap.set(`#${id}`, extractStyleInfo(styleEl));
  }
  for (const smEl of getElementsByLocalName(doc, "StyleMap")) {
    const id = smEl.getAttribute("id");
    if (!id) continue;
    const pairs = getElementsByLocalName(smEl, "Pair");
    let chosenUrl: string | undefined;
    for (const pair of pairs) {
      const key = getDirectChildText(pair, "key");
      const url = getDirectChildText(pair, "styleUrl");
      if (key === "normal" && url) {
        chosenUrl = url;
        break;
      }
      if (!chosenUrl && url) chosenUrl = url;
    }
    if (chosenUrl && styleMap.has(chosenUrl)) {
      styleMap.set(`#${id}`, styleMap.get(chosenUrl)!);
    }
  }

  const features: GeoJsonFeature[] = [];

  const visitContainer = (node: Element, folderPath: string[]) => {
    const tag = node.localName;
    if (tag === "Document" || tag === "Folder") {
      const name = getDirectChildText(node, "name");
      const nextPath = name && tag === "Folder" ? [...folderPath, name] : folderPath;
      for (let i = 0; i < node.children.length; i++) {
        visitContainer(node.children[i], nextPath);
      }
      return;
    }

    if (tag === "Placemark") {
      const name = getDirectChildText(node, "name") || "Unnamed Feature";
      const description = getDirectChildText(node, "description");
      const styleUrl = getDirectChildText(node, "styleUrl");
      const inlineStyleEl = node.children
        ? Array.from(node.children).find((c) => c.localName === "Style")
        : undefined;

      const resolvedStyle: KmlStyleInfo = {
        ...(styleUrl ? styleMap.get(styleUrl) || {} : {}),
        ...(inlineStyleEl ? extractStyleInfo(inlineStyleEl) : {}),
      };

      // Extract ExtendedData / SimpleData key-values
      const extraProps: Record<string, string> = {};
      for (const dataEl of getElementsByLocalName(node, "Data")) {
        const key = dataEl.getAttribute("name");
        const val = getDirectChildText(dataEl, "value");
        if (key && val) extraProps[key] = val;
      }
      for (const sdEl of getElementsByLocalName(node, "SimpleData")) {
        const key = sdEl.getAttribute("name");
        const val = sdEl.textContent?.trim();
        if (key && val) extraProps[key] = val;
      }

      const geoms = extractKmlGeometry(node);
      if (geoms.length === 0) return;

      const baseProps: Record<string, any> = {
        name,
        ...(description ? { description: stripHtml(description) } : {}),
        ...(folderPath.length > 0 ? { folder: folderPath.join(" / ") } : defaultFolder ? { folder: defaultFolder } : {}),
        ...resolvedStyle,
        ...extraProps,
      };

      geoms.forEach((geometry) => {
        features.push({
          type: "Feature",
          geometry,
          properties: baseProps,
        });
      });
    }
  };

  if (doc.documentElement) {
    visitContainer(doc.documentElement, []);
  }

  return features;
}

function normalizeGeoJsonInput(parsed: any): GeoJsonFeature[] {
  if (!parsed || typeof parsed !== "object") return [];
  if (parsed.type === "FeatureCollection" && Array.isArray(parsed.features)) {
    return parsed.features.filter((f: any) => f && f.type === "Feature" && f.geometry);
  }
  if (parsed.type === "Feature" && parsed.geometry) {
    return [{ type: "Feature", geometry: parsed.geometry, properties: parsed.properties || {} }];
  }
  if (
    ["Point", "MultiPoint", "LineString", "MultiLineString", "Polygon", "MultiPolygon", "GeometryCollection"].includes(
      parsed.type,
    )
  ) {
    return [{ type: "Feature", geometry: parsed, properties: {} }];
  }
  return [];
}

/**
 * Main entry point: parses a user-uploaded .kmz, .kml, or .geojson/.json File
 * completely in the browser and returns normalized GeoJSON + stats.
 */
export async function parseGisFile(file: File): Promise<ParsedGisFileResult> {
  const fileName = file.name;
  const lower = fileName.toLowerCase();
  const warnings: string[] = [];

  if (lower.endsWith(".kmz")) {
    const buffer = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buffer);
    const kmlEntries = Object.keys(zip.files).filter(
      (name) => !zip.files[name].dir && name.toLowerCase().endsWith(".kml"),
    );
    if (kmlEntries.length === 0) {
      throw new Error("No .kml map data found inside this .kmz file.");
    }

    // Put doc.kml first if present
    kmlEntries.sort((a, b) => {
      const aDoc = a.toLowerCase().endsWith("doc.kml") ? 0 : 1;
      const bDoc = b.toLowerCase().endsWith("doc.kml") ? 0 : 1;
      return aDoc - bDoc;
    });

    const allFeatures: GeoJsonFeature[] = [];
    for (const entryName of kmlEntries) {
      const xmlText = await zip.files[entryName].async("string");
      const folderHint = kmlEntries.length > 1 ? entryName.replace(/\.kml$/i, "") : undefined;
      allFeatures.push(...parseKmlXmlToFeatures(xmlText, warnings, folderHint));
    }

    if (allFeatures.length === 0) {
      throw new Error("This .kmz file opened successfully, but contains no drawable points, lines, or polygons.");
    }

    const collection: StoredGeoJsonCollection = {
      type: "FeatureCollection",
      features: allFeatures,
    };
    const stats = computeGisStats(collection);
    collection.metadata = {
      sourceFileName: fileName,
      sourceFormat: "KMZ",
      uploadedAt: new Date().toISOString(),
      stats: {
        totalFeatures: stats.totalFeatures,
        polygonCount: stats.polygonCount,
        lineCount: stats.lineCount,
        pointCount: stats.pointCount,
        totalAreaHa: stats.totalAreaHa,
        totalLengthKm: stats.totalLengthKm,
        center: stats.center,
        bounds: stats.bounds,
      },
    };

    return {
      fileName,
      sourceFormat: "KMZ",
      collection,
      stats,
      kmlFilesFound: kmlEntries,
      warnings,
    };
  }

  if (lower.endsWith(".kml")) {
    const xmlText = await file.text();
    const features = parseKmlXmlToFeatures(xmlText, warnings);
    if (features.length === 0) {
      throw new Error("This .kml file contains no drawable points, lines, or polygons.");
    }
    const collection: StoredGeoJsonCollection = {
      type: "FeatureCollection",
      features,
    };
    const stats = computeGisStats(collection);
    collection.metadata = {
      sourceFileName: fileName,
      sourceFormat: "KML",
      uploadedAt: new Date().toISOString(),
      stats: {
        totalFeatures: stats.totalFeatures,
        polygonCount: stats.polygonCount,
        lineCount: stats.lineCount,
        pointCount: stats.pointCount,
        totalAreaHa: stats.totalAreaHa,
        totalLengthKm: stats.totalLengthKm,
        center: stats.center,
        bounds: stats.bounds,
      },
    };
    return { fileName, sourceFormat: "KML", collection, stats, warnings };
  }

  if (lower.endsWith(".geojson") || lower.endsWith(".json")) {
    const text = await file.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error("Invalid JSON/GeoJSON file format.");
    }
    const features = normalizeGeoJsonInput(json);
    if (features.length === 0) {
      throw new Error("No valid GeoJSON features found in this file.");
    }
    const collection: StoredGeoJsonCollection = {
      type: "FeatureCollection",
      features,
    };
    const stats = computeGisStats(collection);
    collection.metadata = {
      sourceFileName: fileName,
      sourceFormat: "GEOJSON",
      uploadedAt: new Date().toISOString(),
      stats: {
        totalFeatures: stats.totalFeatures,
        polygonCount: stats.polygonCount,
        lineCount: stats.lineCount,
        pointCount: stats.pointCount,
        totalAreaHa: stats.totalAreaHa,
        totalLengthKm: stats.totalLengthKm,
        center: stats.center,
        bounds: stats.bounds,
      },
    };
    return { fileName, sourceFormat: "GEOJSON", collection, stats, warnings };
  }

  throw new Error("Unsupported file format. Please upload a .kmz, .kml, or .geojson file.");
}

/**
 * Safely parses a stored commandBoundaryGeoJson string from the database.
 */
export function parseStoredGeoJson(raw?: string | null): StoredGeoJsonCollection | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    const features = normalizeGeoJsonInput(parsed);
    if (features.length === 0) return null;
    return {
      type: "FeatureCollection",
      features,
      metadata: parsed.metadata,
    };
  } catch {
    return null;
  }
}

/**
 * Triggers a browser download of a GeoJSON FeatureCollection for QGIS / Google Earth Pro / backup.
 */
export function downloadGeoJsonFile(collection: StoredGeoJsonCollection, filename: string): void {
  const safeName = filename.toLowerCase().endsWith(".geojson") ? filename : `${filename}.geojson`;
  const blob = new Blob([JSON.stringify(collection, null, 2)], { type: "application/geo+json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Suggests a readable scheme name from a GIS filename like "Ang Trapeang Tmar.kmz".
 */
export function suggestNameFromFilename(fileName: string): string {
  return fileName
    .replace(/\.(kmz|kml|geojson|json)$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
