import type { items, itemAnalyses, profiles } from '../db/schema.ts';
import type { PublicItemDTO, ItemAnalysisDTO } from '../shared/types.ts';

type ItemRow = typeof items.$inferSelect;
type AnalysisRow = typeof itemAnalyses.$inferSelect;
type ProfileRow = typeof profiles.$inferSelect;

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2),
  );
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const COLOR_FAMILIES: string[][] = [
  ['brown', 'cognac', 'tan', 'chestnut', 'mahogany', 'chocolate', 'camel', 'leather'],
  ['black', 'charcoal', 'onyx', 'graphite', 'dark grey', 'slate'],
  ['white', 'ivory', 'cream', 'beige', 'off-white', 'silver'],
  ['blue', 'navy', 'cobalt', 'teal', 'indigo', 'sky'],
  ['red', 'crimson', 'maroon', 'burgundy', 'coral', 'rose'],
  ['green', 'olive', 'emerald', 'lime', 'mint', 'forest'],
  ['gold', 'yellow', 'amber', 'brass', 'mustard'],
];

export function computeDeterministicMatchScore(
  lostItem: ItemRow,
  foundItem: ItemRow,
  lostAnalysis?: AnalysisRow | null,
  foundAnalysis?: AnalysisRow | null,
) {
  // 1. Category (25 pts)
  let category = 0;
  if (lostItem.category.toLowerCase() === foundItem.category.toLowerCase()) {
    category = 25;
  } else if (
    ['wallets/purses', 'accessories', 'bags'].includes(lostItem.category.toLowerCase()) &&
    ['wallets/purses', 'accessories', 'bags'].includes(foundItem.category.toLowerCase())
  ) {
    category = 10;
  }

  // 2. Color (15 pts)
  let color = 0;
  const lc = `${lostItem.color} ${lostAnalysis?.primaryColor ?? ''}`.toLowerCase();
  const fc = `${foundItem.color} ${foundAnalysis?.primaryColor ?? ''}`.toLowerCase();
  if (lc && fc) {
    const lTokens = tokenize(lc);
    const fTokens = tokenize(fc);
    const directOverlap = [...lTokens].some((t) => fTokens.has(t));
    if (directOverlap) {
      color = 15;
    } else {
      const sameFamily = COLOR_FAMILIES.some(
        (fam) => fam.some((c) => lc.includes(c)) && fam.some((c) => fc.includes(c)),
      );
      if (sameFamily) color = 11;
    }
  }

  // 3. Brand (15 pts)
  let brand = 0;
  const lb = (lostItem.brand || lostAnalysis?.visibleBrand || '').trim().toLowerCase();
  const fb = (foundItem.brand || foundAnalysis?.visibleBrand || '').trim().toLowerCase();
  const unbrandedSet = new Set(['', 'none', 'unknown', 'unbranded', 'unbranded / not visible']);
  if (!unbrandedSet.has(lb) && !unbrandedSet.has(fb)) {
    if (lb === fb || lb.includes(fb) || fb.includes(lb)) {
      brand = 15;
    } else {
      brand = 0;
    }
  } else {
    brand = 7; // Neither clearly shows a conflicting brand
  }

  // 4. Location proximity (20 pts)
  let location = 0;
  if (
    lostItem.latitude != null &&
    lostItem.longitude != null &&
    foundItem.latitude != null &&
    foundItem.longitude != null
  ) {
    const dist = haversineKm(
      lostItem.latitude,
      lostItem.longitude,
      foundItem.latitude,
      foundItem.longitude,
    );
    if (dist <= 1.5) location = 20;
    else if (dist <= 5) location = 16;
    else if (dist <= 15) location = 11;
    else if (dist <= 40) location = 6;
  } else {
    const lLoc = tokenize(`${lostItem.locationText} ${lostItem.locationArea}`);
    const fLoc = tokenize(`${foundItem.locationText} ${foundItem.locationArea}`);
    const shared = [...lLoc].filter((t) => fLoc.has(t)).length;
    if (shared >= 2) location = 18;
    else if (shared === 1) location = 12;
    else location = 5;
  }

  // 5. Date/time compatibility (15 pts)
  let date = 8;
  const lostDateMs = Date.parse(lostItem.incidentDate);
  const foundDateMs = Date.parse(foundItem.incidentDate);
  if (!Number.isNaN(lostDateMs) && !Number.isNaN(foundDateMs)) {
    const diffDays = (foundDateMs - lostDateMs) / (1000 * 60 * 60 * 24);
    if (diffDays >= 0 && diffDays <= 3) date = 15;
    else if (diffDays > 3 && diffDays <= 14) date = 12;
    else if (diffDays >= -1 && diffDays < 0) date = 10; // timezone tolerance
    else if (diffDays > 14 && diffDays <= 45) date = 7;
    else if (diffDays < -2) date = 1; // found noticeably before lost
  }

  // 6. Visible features & description overlap (10 pts)
  const lFeat = tokenize(
    `${lostItem.title} ${lostItem.description} ${lostItem.visibleFeatures} ${(lostAnalysis?.distinctiveFeatures ?? []).join(' ')}`,
  );
  const fFeat = tokenize(
    `${foundItem.title} ${foundItem.description} ${foundItem.visibleFeatures} ${(foundAnalysis?.distinctiveFeatures ?? []).join(' ')}`,
  );
  const intersection = [...lFeat].filter((t) => fFeat.has(t)).length;
  const union = new Set([...lFeat, ...fFeat]).size || 1;
  const features = Math.min(10, Math.round((intersection / union) * 35));

  const total = Math.min(100, category + color + brand + location + date + features);
  return {
    total,
    breakdown: { category, color, brand, location, date, features },
  };
}

export function toAnalysisDTO(row?: AnalysisRow | null): ItemAnalysisDTO | null {
  if (!row) return null;
  return {
    id: row.id,
    itemId: row.itemId,
    objectType: row.objectType,
    detectedCategory: row.detectedCategory,
    primaryColor: row.primaryColor,
    secondaryColors: row.secondaryColors ?? [],
    visibleBrand: row.visibleBrand,
    shape: row.shape,
    distinctiveFeatures: row.distinctiveFeatures ?? [],
    confidence: row.confidence,
    rawSummary: row.rawSummary,
    modelUsed: row.modelUsed,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toPublicItemDTO(
  item: ItemRow,
  reporter?: ProfileRow | null,
  analysis?: AnalysisRow | null,
  viewer?: ProfileRow | null,
): PublicItemDTO {
  const canSeePrivate =
    viewer != null && (viewer.role === 'admin' || viewer.id === item.reporterId);

  return {
    id: item.id,
    reporterId: item.reporterId,
    reporterName: reporter?.fullName || 'Community Member',
    reportType: item.reportType as 'lost' | 'found',
    title: item.title,
    category: item.category,
    description: item.description,
    color: item.color,
    brand: item.brand,
    visibleFeatures: item.visibleFeatures,
    ...(canSeePrivate ? { privateDetails: item.privateDetails } : {}),
    locationText: item.locationText,
    locationArea: item.locationArea,
    latitude: item.latitude,
    longitude: item.longitude,
    incidentDate: item.incidentDate,
    incidentTime: item.incidentTime,
    imageUrl: item.imageUrl,
    status: item.status,
    moderationStatus: item.moderationStatus,
    moderationNotes: canSeePrivate ? item.moderationNotes : '',
    isDemo: item.isDemo,
    createdAt: item.createdAt.toISOString(),
    analysis: toAnalysisDTO(analysis),
  };
}
