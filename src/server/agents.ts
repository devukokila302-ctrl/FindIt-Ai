import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import fs from 'node:fs/promises';
import path from 'node:path';
import { db } from '../db/index.ts';
import {
  aiWorkflowLogs,
  caseTimelineEvents,
  itemAnalyses,
  items,
  matches,
  mediaAssets,
  notifications,
  profiles,
  recoveryRecords,
  verificationQuestions,
  verificationResponses,
} from '../db/schema.ts';
import { ITEM_CATEGORIES } from '../shared/types.ts';
import { computeDeterministicMatchScore } from './scoring.ts';
import { countPhoneDigits, isTwilioConfigured, sendSmsMatchNotification } from './sms.ts';

const MODEL_NAME = 'gemini-4-hydrogen';
const FALLBACK_MODEL_NAME = 'gemini-3.5-flash-lite';
const AI_CALL_TIMEOUT_MS = 45000;
const SCOUT_CALL_TIMEOUT_MS = 22000;

function safeParseJson<T>(rawText: string | undefined): T {
  const cleaned = (rawText ?? '{}')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new Error('Gemini returned malformed JSON.');
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isQuotaOrRateLimitError(msg: string): boolean {
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
}

function isTransientOrUnavailableError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes('timed out') ||
    lower.includes('503') ||
    lower.includes('502') ||
    lower.includes('500') ||
    lower.includes('504') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset')
  );
}

function isModelUnavailableError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    isTransientOrUnavailableError(msg) ||
    lower.includes('404') ||
    lower.includes('not_found') ||
    lower.includes('not found') ||
    isQuotaOrRateLimitError(msg)
  );
}

export function formatFriendlyGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'AI request failed.');
  if (isQuotaOrRateLimitError(raw)) {
    const retryMatch = /retry in ([0-9.]+)s/i.exec(raw);
    const waitText = retryMatch ? `~${Math.ceil(Number(retryMatch[1]))} seconds` : 'about a minute';
    return `AI service rate limit reached. Please try again in ${waitText}.`;
  }
  if (isTransientOrUnavailableError(raw)) {
    return 'Scout is investigating! The AI service is busy right now—please try again in a moment.';
  }
  if (raw.includes('403') || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return 'AI service configuration is temporarily unavailable. Please check the API key in Settings > Secrets.';
  }
  if (raw.trim().startsWith('{') || raw.includes('"error":') || raw.includes('ApiError')) {
    return 'Scout is investigating! Please try again in a moment.';
  }
  return raw;
}

export async function callWithRetry<T>(
  fn: () => Promise<T>,
  label: string,
  options?: {
    fallbackFn?: () => Promise<T>;
    timeoutMs?: number;
    retryDelayMs?: number;
  },
): Promise<T> {
  const timeoutMs = options?.timeoutMs ?? AI_CALL_TIMEOUT_MS;
  const retryDelayMs = options?.retryDelayMs ?? 1200;

  try {
    return await withTimeout(fn(), timeoutMs, label);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '');

    // Retry once after a short delay on temporary 503/network/timeout errors (never immediate retry on 429)
    if (isTransientOrUnavailableError(msg) && !isQuotaOrRateLimitError(msg)) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      try {
        return await withTimeout(fn(), timeoutMs, label);
      } catch (retryErr) {
        const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr || '');
        if (options?.fallbackFn && isModelUnavailableError(retryMsg)) {
          console.warn(`[${label}] Primary model failed (${retryMsg.slice(0, 140)}). Falling back to ${FALLBACK_MODEL_NAME}.`);
          try {
            return await withTimeout(options.fallbackFn(), timeoutMs, `${label} (fallback)`);
          } catch (fallbackErr) {
            const fbMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr || '');
            if (isTransientOrUnavailableError(fbMsg) && !isQuotaOrRateLimitError(fbMsg)) {
              await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
              try {
                return await withTimeout(options.fallbackFn(), timeoutMs, `${label} (fallback retry)`);
              } catch (fbRetryErr) {
                throw new Error(formatFriendlyGeminiError(fbRetryErr));
              }
            }
            throw new Error(formatFriendlyGeminiError(fallbackErr));
          }
        }
        throw new Error(formatFriendlyGeminiError(retryErr));
      }
    }

    // If primary hit 429 or 404/NOT_FOUND, try fallback model cleanly once if provided
    if (options?.fallbackFn && isModelUnavailableError(msg)) {
      console.warn(`[${label}] Primary model unavailable (${msg.slice(0, 140)}). Falling back to ${FALLBACK_MODEL_NAME}.`);
      try {
        return await withTimeout(options.fallbackFn(), timeoutMs, `${label} (fallback)`);
      } catch (fallbackErr) {
        throw new Error(formatFriendlyGeminiError(fallbackErr));
      }
    }

    throw new Error(formatFriendlyGeminiError(err));
  }
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function loadImagePart(imageUrl: string): Promise<{ inlineData: { mimeType: string; data: string } } | null> {
  if (!imageUrl) return null;
  try {
    if (imageUrl.startsWith('/api/media/')) {
      const id = imageUrl.slice('/api/media/'.length).split('?')[0].trim();
      if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
      const rows = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id)).limit(1);
      if (!rows.length) return null;
      return {
        inlineData: {
          mimeType: rows[0].mimeType,
          data: rows[0].dataBase64,
        },
      };
    }

    if (imageUrl.startsWith('/src/assets/images/')) {
      const baseDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
      const relFile = imageUrl.slice('/src/assets/images/'.length);
      const resolvedPath = path.resolve(baseDir, relFile);
      if (!resolvedPath.startsWith(baseDir + path.sep)) return null;
      const bytes = await fs.readFile(resolvedPath);
      const ext = path.extname(resolvedPath).toLowerCase();
      const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      return {
        inlineData: {
          mimeType,
          data: bytes.toString('base64'),
        },
      };
    }
  } catch (error) {
    console.warn('Could not load image part for Gemini:', error);
  }
  return null;
}

async function logWorkflow(params: {
  agentName: string;
  itemId?: string | null;
  matchId?: string | null;
  actorId?: string | null;
  status: string;
  summary: string;
  metadata?: Record<string, unknown>;
}) {
  await db.insert(aiWorkflowLogs).values({
    agentName: params.agentName,
    itemId: params.itemId ?? null,
    matchId: params.matchId ?? null,
    actorId: params.actorId ?? null,
    status: params.status,
    summary: params.summary,
    metadata: params.metadata ?? {},
  });
}

function generateCaseNumber(): string {
  const year = new Date().getFullYear();
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `CASE-${year}-${suffix}`;
}

// =============================================================================
// AGENT 1: IMAGE ANALYSIS AGENT
// =============================================================================
export async function runImageAnalysisAgent(itemId: string, actorId?: string) {
  const itemRows = await db.select().from(items).where(eq(items.id, itemId)).limit(1);
  if (!itemRows.length) throw new Error('Item not found for analysis.');
  const item = itemRows[0];

  const ai = getAiClient();
  const imagePart = await loadImagePart(item.imageUrl);

  const promptText = `You are Agent 1 (Image Analysis Agent) for FindIt AI.
Inspect the uploaded item image (if provided) and the public visible item attributes below.
STRICT RULE: Report ONLY details that are visibly observable in the photograph or explicitly given in the visible metadata. NEVER invent serial numbers, unseen contents, or hidden details.

Visible Metadata:
- Title: ${item.title}
- User Category: ${item.category}
- Color: ${item.color}
- Brand: ${item.brand || 'Not specified'}
- Visible Characteristics: ${item.visibleFeatures || 'None specified'}
- Public Description: ${item.description}

Allowed categories: ${ITEM_CATEGORIES.join(', ')}`;

  const parts = imagePart ? [imagePart, { text: promptText }] : [{ text: promptText }];

  const requestConfig = {
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        objectType: { type: Type.STRING },
        detectedCategory: { type: Type.STRING },
        primaryColor: { type: Type.STRING },
        secondaryColors: { type: Type.ARRAY, items: { type: Type.STRING } },
        visibleBrand: { type: Type.STRING },
        shape: { type: Type.STRING },
        distinctiveFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
        confidence: { type: Type.INTEGER },
        rawSummary: { type: Type.STRING },
      },
      required: [
        'objectType',
        'detectedCategory',
        'primaryColor',
        'secondaryColors',
        'visibleBrand',
        'shape',
        'distinctiveFeatures',
        'confidence',
        'rawSummary',
      ],
    },
  };

  const response = await callWithRetry(
    () =>
      ai.models.generateContent({
        model: MODEL_NAME,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          ...requestConfig,
        },
      }),
    'Image Analysis Agent',
    {
      fallbackFn: () =>
        ai.models.generateContent({
          model: FALLBACK_MODEL_NAME,
          contents: { parts },
          config: requestConfig,
        }),
    },
  );

  const parsed = safeParseJson<{
    objectType: string;
    detectedCategory: string;
    primaryColor: string;
    secondaryColors: string[];
    visibleBrand: string;
    shape: string;
    distinctiveFeatures: string[];
    confidence: number;
    rawSummary: string;
  }>(response.text);

  const confidence = Math.max(0, Math.min(100, Number(parsed.confidence || 75)));
  const saved = await db
    .insert(itemAnalyses)
    .values({
      itemId: item.id,
      objectType: parsed.objectType || item.title,
      detectedCategory: parsed.detectedCategory || item.category,
      primaryColor: parsed.primaryColor || item.color,
      secondaryColors: parsed.secondaryColors ?? [],
      visibleBrand: parsed.visibleBrand || item.brand || 'Unbranded / Not visible',
      shape: parsed.shape || 'Standard silhouette',
      distinctiveFeatures: parsed.distinctiveFeatures ?? [],
      confidence,
      rawSummary: parsed.rawSummary || item.description,
      modelUsed: MODEL_NAME,
    })
    .onConflictDoUpdate({
      target: itemAnalyses.itemId,
      set: {
        objectType: parsed.objectType || item.title,
        detectedCategory: parsed.detectedCategory || item.category,
        primaryColor: parsed.primaryColor || item.color,
        secondaryColors: parsed.secondaryColors ?? [],
        visibleBrand: parsed.visibleBrand || item.brand || 'Unbranded / Not visible',
        shape: parsed.shape || 'Standard silhouette',
        distinctiveFeatures: parsed.distinctiveFeatures ?? [],
        confidence,
        rawSummary: parsed.rawSummary || item.description,
      },
    })
    .returning();

  await logWorkflow({
    agentName: 'ImageAnalysisAgent',
    itemId: item.id,
    actorId: actorId ?? item.reporterId,
    status: 'completed',
    summary: `Analysed ${item.reportType} item "${item.title}" (${confidence}% visual confidence).`,
    metadata: { hasImage: Boolean(imagePart), detectedCategory: saved[0].detectedCategory },
  });

  return saved[0];
}

// =============================================================================
// AGENT 2: SMART MATCHING AGENT
// =============================================================================
export async function runSmartMatchingAgent(itemId: string, actorId?: string) {
  const sourceRows = await db.select().from(items).where(eq(items.id, itemId)).limit(1);
  if (!sourceRows.length) throw new Error('Source item not found.');
  const sourceItem = sourceRows[0];
  if (sourceItem.moderationStatus === 'removed') return [];

  const oppositeType = sourceItem.reportType === 'lost' ? 'found' : 'lost';
  const rawCandidates = await db
    .select()
    .from(items)
    .where(
      and(
        eq(items.reportType, oppositeType),
        ne(items.id, sourceItem.id),
        ne(items.status, 'recovered'),
        ne(items.status, 'archived'),
        eq(items.moderationStatus, 'approved'),
      ),
    )
    .orderBy(desc(items.createdAt))
    .limit(40);

  if (!rawCandidates.length) {
    await logWorkflow({
      agentName: 'SmartMatchingAgent',
      itemId: sourceItem.id,
      actorId: actorId ?? sourceItem.reporterId,
      status: 'completed',
      summary: `Scanned ${oppositeType} reports for "${sourceItem.title}"; no eligible candidates found yet.`,
    });
    return [];
  }

  // Filter out pairs that already have an existing match before ranking top candidates
  const existingPairRows = await db
    .select({ lostItemId: matches.lostItemId, foundItemId: matches.foundItemId })
    .from(matches)
    .where(
      sourceItem.reportType === 'lost'
        ? eq(matches.lostItemId, sourceItem.id)
        : eq(matches.foundItemId, sourceItem.id),
    );
  const alreadyMatchedOppositeIds = new Set(
    existingPairRows.map((m) => (sourceItem.reportType === 'lost' ? m.foundItemId : m.lostItemId)),
  );
  const candidates = rawCandidates.filter((c) => !alreadyMatchedOppositeIds.has(c.id));

  if (!candidates.length) {
    await logWorkflow({
      agentName: 'SmartMatchingAgent',
      itemId: sourceItem.id,
      actorId: actorId ?? sourceItem.reporterId,
      status: 'completed',
      summary: `All ${oppositeType} candidates for "${sourceItem.title}" are already matched.`,
    });
    return [];
  }

  const analysesList = await db.select().from(itemAnalyses);
  const analysisMap = new Map(analysesList.map((a) => [a.itemId, a]));

  // Rank candidates deterministically first, prioritizing open (unmatched) reports and non-demo items
  const scoredEntries = candidates
    .map((candidate) => {
      const lost = sourceItem.reportType === 'lost' ? sourceItem : candidate;
      const found = sourceItem.reportType === 'found' ? sourceItem : candidate;
      const det = computeDeterministicMatchScore(
        lost,
        found,
        analysisMap.get(lost.id),
        analysisMap.get(found.id),
      );
      const priorityBonus =
        (candidate.status === 'open' ? 8 : 0) +
        (candidate.isDemo === sourceItem.isDemo ? 12 : 0);
      return { candidate, lost, found, det, rankScore: det.total + priorityBonus };
    })
    .sort((a, b) => b.rankScore - a.rankScore);

  const primaryFiltered = scoredEntries.filter(
    (entry) => entry.det.total >= 25 || entry.lost.category === entry.found.category,
  );
  const ranked = primaryFiltered.slice(0, 4);

  if (!ranked.length) {
    await logWorkflow({
      agentName: 'SmartMatchingAgent',
      itemId: sourceItem.id,
      actorId: actorId ?? sourceItem.reporterId,
      status: 'completed',
      summary: `Scanned ${candidates.length} candidate(s) for "${sourceItem.title}"; none shared enough category or signal similarity to trigger AI comparison.`,
    });
    return [];
  }

  const ai = getAiClient();
  const sourceImg = await loadImagePart(sourceItem.imageUrl);
  const sourceAnalysis = analysisMap.get(sourceItem.id);
  const candidateImages = await Promise.all(
    ranked.map((entry) => loadImagePart(entry.candidate.imageUrl)),
  );

  // Batch all ranked candidates into ONE single Gemini request to stay well within Free Tier RPM limits
  const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
  if (sourceImg) {
    parts.push({ text: `SOURCE ${sourceItem.reportType.toUpperCase()} ITEM PHOTOGRAPH:` });
    parts.push(sourceImg);
  }
  candidateImages.forEach((img, idx) => {
    if (img) {
      parts.push({ text: `CANDIDATE #${idx + 1} (${ranked[idx].candidate.id}) PHOTOGRAPH:` });
      parts.push(img);
    }
  });

  const candidateSummaries = ranked
    .map((entry, idx) => {
      const c = entry.candidate;
      const cAnalysis = analysisMap.get(c.id);
      return `CANDIDATE #${idx + 1} (candidateId="${c.id}"):
- Type: ${c.reportType.toUpperCase()} | Title: ${c.title}
- Category: ${c.category} | Color: ${c.color} | Brand: ${c.brand || 'Not listed'}
- Visible Features: ${c.visibleFeatures || 'None'}
- Description: ${c.description}
- Location: ${c.locationText}${c.locationArea ? ` (${c.locationArea})` : ''}
- Date/Time: ${c.incidentDate} ${c.incidentTime}
- Image Attached: ${candidateImages[idx] ? `Yes (CANDIDATE #${idx + 1} PHOTOGRAPH)` : 'No'}
- Visual AI Findings: ${
        cAnalysis
          ? `${cAnalysis.objectType}; Color: ${cAnalysis.primaryColor}; Brand: ${cAnalysis.visibleBrand}; Features: ${cAnalysis.distinctiveFeatures.join(', ')}; Summary: ${cAnalysis.rawSummary}`
          : 'Not yet analyzed'
      }
- Deterministic Signal Score: ${entry.det.total}/100`;
    })
    .join('\n\n');

  const batchPrompt = `You are Agent 2 (Smart Matching Agent) for FindIt AI.
Compare the SOURCE ${sourceItem.reportType.toUpperCase()} ITEM against each listed ${oppositeType.toUpperCase()} CANDIDATE (including attached photographs if present, descriptions, colours, brands, visible characteristics, locations, and dates).

Rules:
- Carefully compare photographs visually when attached (shape, material, texture, colour, logo/brand markings, wear, accessories).
- Output an evaluation object for EVERY candidate using its exact candidateId.
- Output an honest, well-calibrated aiScore (0 to 100) reflecting real similarity. Do NOT inflate unrelated items, and do NOT reject clear matches because of minor lighting or wording differences.
- Set shouldCreateMatch=true whenever there is a plausible investigative lead (typically aiScore >= 45).
- List specific matchingReasons grounded in the images and metadata, plus any differences.
- Remember: A compatibility score is an investigative lead, NEVER proof of ownership. Do not mention or assume private details.

SOURCE ${sourceItem.reportType.toUpperCase()} REPORT:
- Title: ${sourceItem.title}
- Category: ${sourceItem.category} | Color: ${sourceItem.color} | Brand: ${sourceItem.brand || 'Not listed'}
- Visible Features: ${sourceItem.visibleFeatures || 'None'}
- Description: ${sourceItem.description}
- Location: ${sourceItem.locationText}${sourceItem.locationArea ? ` (${sourceItem.locationArea})` : ''}
- Date/Time: ${sourceItem.incidentDate} ${sourceItem.incidentTime}
- Image Attached: ${sourceImg ? `Yes (SOURCE ${sourceItem.reportType.toUpperCase()} ITEM PHOTOGRAPH)` : 'No'}
- Visual AI Findings: ${
    sourceAnalysis
      ? `${sourceAnalysis.objectType}; Color: ${sourceAnalysis.primaryColor}; Brand: ${sourceAnalysis.visibleBrand}; Features: ${sourceAnalysis.distinctiveFeatures.join(', ')}; Summary: ${sourceAnalysis.rawSummary}`
      : 'Not yet analyzed'
  }

CANDIDATES TO EVALUATE:
${candidateSummaries}`;

  parts.push({ text: batchPrompt });

  let evalList: Array<{
    candidateId: string;
    aiScore: number;
    shouldCreateMatch: boolean;
    matchingReasons: string[];
    differences: string[];
  }> = [];

  try {
    const matchRequestConfig = {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          evaluations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                candidateId: { type: Type.STRING },
                aiScore: { type: Type.INTEGER },
                shouldCreateMatch: { type: Type.BOOLEAN },
                matchingReasons: { type: Type.ARRAY, items: { type: Type.STRING } },
                differences: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: [
                'candidateId',
                'aiScore',
                'shouldCreateMatch',
                'matchingReasons',
                'differences',
              ],
            },
          },
        },
        required: ['evaluations'],
      },
    };

    const response = await callWithRetry(
      () =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: { parts },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            ...matchRequestConfig,
          },
        }),
      'Smart Matching Agent',
      {
        fallbackFn: () =>
          ai.models.generateContent({
            model: FALLBACK_MODEL_NAME,
            contents: { parts },
            config: matchRequestConfig,
          }),
      },
    );

    const parsedBatch = safeParseJson<{
      evaluations?: Array<{
        candidateId: string;
        aiScore: number;
        shouldCreateMatch: boolean;
        matchingReasons: string[];
        differences: string[];
      }>;
    }>(response.text);
    evalList = Array.isArray(parsedBatch.evaluations) ? parsedBatch.evaluations : [];
  } catch (err) {
    const friendlyMsg = formatFriendlyGeminiError(err);
    console.error('SmartMatchingAgent candidate evaluation failed:', err);
    await logWorkflow({
      agentName: 'SmartMatchingAgent',
      itemId: sourceItem.id,
      actorId: actorId ?? sourceItem.reporterId,
      status: 'failed',
      summary: `Matching failed for "${sourceItem.title}": ${friendlyMsg}`,
    });
    throw new Error(friendlyMsg);
  }

  const evalByCandidateId = new Map(evalList.map((e) => [e.candidateId, e]));
  const createdMatches: Array<typeof matches.$inferSelect> = [];

  for (const entry of ranked) {
    const evalData = evalByCandidateId.get(entry.candidate.id);
    if (!evalData) continue;

    const aiScore = Math.max(0, Math.min(100, Math.round(Number(evalData.aiScore || 0))));
    const combinedScore = Math.max(
      0,
      Math.min(100, Math.round(entry.det.total * 0.35 + aiScore * 0.65)),
    );

    const qualifies =
      (Boolean(evalData.shouldCreateMatch) && combinedScore >= 40) || aiScore >= 65;

    if (!qualifies) {
      continue;
    }

    const matchingReasons =
      Array.isArray(evalData.matchingReasons) && evalData.matchingReasons.length > 0
        ? evalData.matchingReasons.filter((r) => typeof r === 'string' && r.trim().length > 0)
        : [
            `Gemini Smart Matching Agent identified ${aiScore}% visual & metadata alignment between ${entry.lost.category} reports.`,
          ];

    const differences = Array.isArray(evalData.differences)
      ? evalData.differences.filter((d) => typeof d === 'string' && d.trim().length > 0)
      : [];

    const caseNumber = generateCaseNumber();
    const inserted = await db
      .insert(matches)
      .values({
        lostItemId: entry.lost.id,
        foundItemId: entry.found.id,
        caseNumber,
        aiScore,
        deterministicScore: entry.det.total,
        compatibilityScore: combinedScore,
        matchingReasons,
        differences,
        scoreBreakdown: entry.det.breakdown,
        verificationStatus: 'pending',
        recoveryStatus: 'not_started',
        caseStatus: 'verification_required',
        isDemo: entry.lost.isDemo || entry.found.isDemo,
      })
      .onConflictDoNothing()
      .returning();

    if (!inserted.length) continue;
    const match = inserted[0];
    createdMatches.push(match);

    await db
      .update(items)
      .set({ status: 'matched', updatedAt: new Date() })
      .where(eq(items.id, entry.lost.id));
    await db
      .update(items)
      .set({ status: 'matched', updatedAt: new Date() })
      .where(eq(items.id, entry.found.id));

    const timelineRows: Array<{
      matchId: string;
      actorRole: string;
      eventType: string;
      title: string;
      description: string;
    }> = [
      {
        matchId: match.id,
        actorRole: 'agent',
        eventType: 'match_created',
        title: `Case ${match.caseNumber} opened (${combinedScore}% compatibility)`,
        description: `Smart Matching Agent paired Lost "${entry.lost.title}" with Found "${entry.found.title}". ${matchingReasons[0] || ''} Compatibility scores are leads only—ownership verification is required.`,
      },
    ];

    if (sourceAnalysis) {
      timelineRows.push({
        matchId: match.id,
        actorRole: 'agent',
        eventType: 'image_analyzed',
        title: `Visual evidence analysed (${sourceAnalysis.confidence}% confidence)`,
        description: sourceAnalysis.rawSummary,
      });
    }

    await db.insert(caseTimelineEvents).values(timelineRows);

    // 1. Always create and save in-app notifications for BOTH lost-item and found-item reporters first
    await db.insert(notifications).values([
      {
        userId: entry.lost.reporterId,
        matchId: match.id,
        itemId: entry.lost.id,
        type: 'match_found',
        title: `Potential match found (${combinedScore}% match)!`,
        message: `Your lost "${entry.lost.title}" matched "${entry.found.title}" at ${combinedScore}% compatibility (${match.caseNumber}). View the match to verify ownership.`,
      },
      {
        userId: entry.found.reporterId,
        matchId: match.id,
        itemId: entry.found.id,
        type: 'match_found',
        title: `Possible owner match (${combinedScore}% match) for "${entry.found.title}"`,
        message: `Case ${match.caseNumber} paired your found item with lost report "${entry.lost.title}" at ${combinedScore}% compatibility. View the match for status updates.`,
      },
    ]);

    // 2. Optionally dispatch Twilio SMS to the LOST item reporter if Twilio credentials are configured
    let smsResult: { sent: boolean; skipped?: boolean; provider: 'twilio'; reason?: string; sid?: string } = {
      sent: false,
      skipped: true,
      provider: 'twilio',
      reason: 'Twilio SMS not configured yet (optional).',
    };

    if (isTwilioConfigured()) {
      const [lostProfile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.id, entry.lost.reporterId))
        .limit(1);

      try {
        if (lostProfile && countPhoneDigits(lostProfile.phoneNumber) >= 7) {
          smsResult = await sendSmsMatchNotification({
            phoneNumber: lostProfile.phoneNumber,
            recipientName: lostProfile.fullName,
            caseNumber: match.caseNumber,
            compatibilityScore: combinedScore,
            lostTitle: entry.lost.title,
            foundTitle: entry.found.title,
          });
          if (!smsResult.sent && !smsResult.skipped) {
            console.error(
              `[FindIt AI] Twilio SMS notification failed for ${match.caseNumber}:`,
              smsResult.reason,
            );
          }
        } else {
          smsResult = {
            sent: false,
            skipped: true,
            provider: 'twilio',
            reason: 'Lost-item reporter has no valid phone number registered.',
          };
        }
      } catch (smsErr) {
        const reason = smsErr instanceof Error ? smsErr.message : 'Unexpected Twilio SMS error.';
        console.error(`[FindIt AI] Twilio SMS exception for ${match.caseNumber}:`, smsErr);
        smsResult = { sent: false, provider: 'twilio', reason };
      }
    }

    await logWorkflow({
      agentName: 'SmartMatchingAgent',
      itemId: sourceItem.id,
      matchId: match.id,
      actorId: actorId ?? sourceItem.reporterId,
      status: 'matched',
      summary: `Created ${match.caseNumber} with ${combinedScore}% compatibility (AI ${aiScore}%, Signal ${entry.det.total}%). Notified lost & found reporters.`,
      metadata: {
        compatibilityScore: combinedScore,
        aiScore,
        deterministicScore: entry.det.total,
        smsResult,
      },
    });
  }

  if (createdMatches.length === 0) {
    await logWorkflow({
      agentName: 'SmartMatchingAgent',
      itemId: sourceItem.id,
      actorId: actorId ?? sourceItem.reporterId,
      status: 'completed',
      summary: `Compared "${sourceItem.title}" against ${ranked.length} candidate(s); no matches met compatibility threshold.`,
    });
  }

  return createdMatches;
}

// =============================================================================
// AGENT 3: OWNERSHIP VERIFICATION AGENT
// =============================================================================
export async function generateOrGetVerificationQuestions(matchId: string, claimantId: string) {
  const existing = await db
    .select()
    .from(verificationQuestions)
    .where(and(eq(verificationQuestions.matchId, matchId), eq(verificationQuestions.claimantId, claimantId)))
    .limit(1);

  if (existing.length > 0) {
    return existing[0];
  }

  const matchRows = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
  if (!matchRows.length) throw new Error('Case match not found.');
  const match = matchRows[0];

  const [lostItem] = await db.select().from(items).where(eq(items.id, match.lostItemId)).limit(1);
  const [foundItem] = await db.select().from(items).where(eq(items.id, match.foundItemId)).limit(1);
  if (!lostItem || !foundItem) throw new Error('Linked items not found.');

  const ai = getAiClient();
  const prompt = `You are Agent 3 (Ownership Verification Agent) for FindIt AI.
Generate 3 concise, specific ownership verification questions based on the PRIVATE identifying characteristics supplied by the original reporter(s), WITHOUT giving away or hinting at the expected answers in the question text!

Item Title: ${foundItem.title} (${foundItem.category})
Found Item Private Identifying Details: ${foundItem.privateDetails}
Lost Item Private Identifying Details: ${lostItem.privateDetails}
Public Visible Features (do NOT ask about things already visible in public photos unless paired with hidden detail): ${foundItem.visibleFeatures}

Rules:
- Questions must test non-public knowledge (e.g., hidden contents, scratches on inside, card names/last digits, personal photo, keychain charm, initials inside).
- Never reveal expected answers in the prompt.
- For each question, also output an internal "expectedSummary" for server-side grading only.`;

  const verificationRequestConfig = {
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              prompt: { type: Type.STRING },
              clueType: { type: Type.STRING },
              expectedSummary: { type: Type.STRING },
            },
            required: ['id', 'prompt', 'clueType', 'expectedSummary'],
          },
        },
      },
      required: ['items'],
    },
  };

  let parsed: {
    items: Array<{ id: string; prompt: string; clueType: string; expectedSummary: string }>;
  };

  try {
    const response = await callWithRetry(
      () =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            ...verificationRequestConfig,
          },
        }),
      'Verification Question Generator',
      {
        timeoutMs: SCOUT_CALL_TIMEOUT_MS,
        retryDelayMs: 900,
        fallbackFn: () =>
          ai.models.generateContent({
            model: FALLBACK_MODEL_NAME,
            contents: prompt,
            config: verificationRequestConfig,
          }),
      },
    );

    parsed = safeParseJson<{
      items: Array<{ id: string; prompt: string; clueType: string; expectedSummary: string }>;
    }>(response.text);
  } catch (err) {
    console.error('Verification Question Generator failed:', err);
    try {
      await logWorkflow({
        agentName: 'OwnershipVerificationAgent',
        matchId,
        actorId: claimantId,
        status: 'failed',
        summary: `Verification question generation paused due to temporary AI unavailability (${match.caseNumber}).`,
      });
    } catch {
      // Non-blocking audit log
    }
    throw new Error('Scout is preparing your verification clues—the AI service is temporarily busy. Please try again in a moment.');
  }

  const normalized = (parsed.items || []).slice(0, 3).map((q, idx) => ({
    id: q.id || `q_${idx + 1}`,
    prompt: q.prompt,
    clueType: q.clueType || 'private_detail',
    expectedSummary: q.expectedSummary,
  }));

  if (!normalized.length) {
    throw new Error('Could not generate verification questions from item clues.');
  }

  const inserted = await db
    .insert(verificationQuestions)
    .values({
      matchId,
      claimantId,
      questions: normalized.map(({ id, prompt, clueType }) => ({ id, prompt, clueType })),
      expectedGuidance: normalized.map(({ id, expectedSummary }) => ({ id, expectedSummary })),
      attemptCount: 0,
      maxAttempts: 3,
      status: 'open',
    })
    .returning();

  await db
    .update(matches)
    .set({
      verificationStatus: 'questions_ready',
      updatedAt: new Date(),
    })
    .where(eq(matches.id, matchId));

  await db.insert(caseTimelineEvents).values({
    matchId,
    actorId: claimantId,
    actorRole: 'agent',
    eventType: 'verification_started',
    title: 'Verification questions prepared',
    description: 'Ownership Verification Agent generated 3 private-clue questions without exposing reporter secrets.',
  });

  await logWorkflow({
    agentName: 'OwnershipVerificationAgent',
    matchId,
    actorId: claimantId,
    status: 'questions_generated',
    summary: `Generated ${normalized.length} private verification questions for case ${match.caseNumber}.`,
  });

  return inserted[0];
}

export async function evaluateVerificationSubmission(
  matchId: string,
  claimantId: string,
  answers: Array<{ questionId: string; answer: string }>,
) {
  const [questionSet] = await db
    .select()
    .from(verificationQuestions)
    .where(and(eq(verificationQuestions.matchId, matchId), eq(verificationQuestions.claimantId, claimantId)))
    .limit(1);

  if (!questionSet) throw new Error('Verification questions not initialized yet.');
  if (questionSet.attemptCount >= questionSet.maxAttempts) {
    throw new Error('Maximum verification attempts reached. This case has been escalated for administrator review.');
  }

  const [match] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
  if (!match) throw new Error('Case not found.');
  const [lostItem] = await db.select().from(items).where(eq(items.id, match.lostItemId)).limit(1);
  const [foundItem] = await db.select().from(items).where(eq(items.id, match.foundItemId)).limit(1);

  const ai = getAiClient();
  const prompt = `You are Agent 3 (Ownership Verification Agent) evaluating a claimant's ownership responses.
Compare the claimant's answers against the confidential expected guidance and private item details.
CRITICAL POLICY:
- Be fair to genuine human memory differences (e.g., "blue transit card" vs "Metro blue pass"), while catching clear mismatches, vague guesses, or suspicious fabrication.
- NEVER reveal exact expected answers in your public reasoning summary; summarize confidence level and whether details align or diverge.
- Flag any suspicious patterns (e.g., refusal to answer, guessing generic brands, contradictions).

Questions & Expected Guidance:
${questionSet.questions
  .map((q) => {
    const guide = questionSet.expectedGuidance.find((g) => g.id === q.id);
    const ans = answers.find((a) => a.questionId === q.id);
    return `Q (${q.id}): ${q.prompt}\nConfidential Expected Clue: ${guide?.expectedSummary ?? 'N/A'}\nClaimant Answer: ${ans?.answer ?? '(No answer)'}`;
  })
  .join('\n\n')}

Found Item Private Details: ${foundItem?.privateDetails || ''}
Lost Item Private Details: ${lostItem?.privateDetails || ''}`;

  const evalRequestConfig = {
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        confidence: { type: Type.INTEGER },
        verdict: { type: Type.STRING, enum: ['likely_match', 'unclear', 'mismatch'] },
        reasoning: { type: Type.STRING },
        suspiciousFlags: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['confidence', 'verdict', 'reasoning', 'suspiciousFlags'],
    },
  };

  let evaluation: {
    confidence: number;
    verdict: 'likely_match' | 'unclear' | 'mismatch';
    reasoning: string;
    suspiciousFlags: string[];
  };

  try {
    const response = await callWithRetry(
      () =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            ...evalRequestConfig,
          },
        }),
      'Verification Evaluation Agent',
      {
        timeoutMs: SCOUT_CALL_TIMEOUT_MS,
        retryDelayMs: 900,
        fallbackFn: () =>
          ai.models.generateContent({
            model: FALLBACK_MODEL_NAME,
            contents: prompt,
            config: evalRequestConfig,
          }),
      },
    );

    evaluation = safeParseJson<{
      confidence: number;
      verdict: 'likely_match' | 'unclear' | 'mismatch';
      reasoning: string;
      suspiciousFlags: string[];
    }>(response.text);
  } catch (err) {
    console.error('Verification Evaluation Agent failed:', err);
    try {
      await logWorkflow({
        agentName: 'OwnershipVerificationAgent',
        matchId,
        actorId: claimantId,
        status: 'failed',
        summary: `Verification evaluation paused due to temporary AI unavailability (${match.caseNumber}).`,
      });
    } catch {
      // Non-blocking audit log
    }
    throw new Error('Verification check is temporarily busy—your attempt was not used. Please try submitting again in a moment.');
  }

  const confidence = Math.max(0, Math.min(100, Number(evaluation.confidence || 0)));
  const newAttempts = questionSet.attemptCount + 1;
  const shouldEscalate =
    evaluation.verdict !== 'likely_match' ||
    (evaluation.suspiciousFlags?.length ?? 0) > 0 ||
    newAttempts >= questionSet.maxAttempts;

  const nextQStatus = shouldEscalate
    ? newAttempts >= questionSet.maxAttempts && evaluation.verdict !== 'likely_match'
      ? 'locked'
      : 'escalated'
    : 'evaluated';

  await db
    .update(verificationQuestions)
    .set({
      attemptCount: newAttempts,
      status: nextQStatus,
      updatedAt: new Date(),
    })
    .where(eq(verificationQuestions.id, questionSet.id));

  const [savedResponse] = await db
    .insert(verificationResponses)
    .values({
      questionSetId: questionSet.id,
      matchId,
      claimantId,
      answers,
      aiEvaluation: {
        confidence,
        verdict: evaluation.verdict,
        reasoning: evaluation.reasoning,
        suspiciousFlags: evaluation.suspiciousFlags ?? [],
      },
      escalatedToAdmin: shouldEscalate,
      adminDecision: 'pending',
    })
    .returning();

  // AI NEVER independently certifies ownership -> either 'ai_passed' (pending finder/admin confirmation) or 'escalated' (admin review)
  const nextVerificationStatus = evaluation.verdict === 'likely_match' && !shouldEscalate ? 'ai_passed' : 'escalated';

  await db
    .update(matches)
    .set({
      verificationStatus: nextVerificationStatus,
      caseStatus: 'under_admin_review',
      updatedAt: new Date(),
    })
    .where(eq(matches.id, matchId));

  await db.insert(caseTimelineEvents).values({
    matchId,
    actorId: claimantId,
    actorRole: 'agent',
    eventType: 'verification_evaluated',
    title:
      nextVerificationStatus === 'ai_passed'
        ? `Verification clues aligned (${confidence}% AI confidence)`
        : 'Verification escalated for Administrator Review',
    description:
      nextVerificationStatus === 'ai_passed'
        ? 'AI pre-check found strong alignment with private clues. Final sign-off from the finder or administrator is required before handover.'
        : `Responses marked "${evaluation.verdict}" (Attempt ${newAttempts}/${questionSet.maxAttempts}) and routed to Administrator review.`,
  });

  // Notify finder & admins
  if (foundItem) {
    await db.insert(notifications).values({
      userId: foundItem.reporterId,
      matchId,
      itemId: foundItem.id,
      type: 'verification_submitted',
      title: `Verification submitted for ${match.caseNumber}`,
      message:
        nextVerificationStatus === 'ai_passed'
          ? `A claimant passed AI private-clue checks (${confidence}%). Please review and confirm or let an admin verify.`
          : `A claim for ${match.caseNumber} was escalated to Admin Review.`,
    });
  }

  const admins = await db.select().from(profiles).where(eq(profiles.role, 'admin'));
  if (admins.length > 0) {
    await db.insert(notifications).values(
      admins.map((admin) => ({
        userId: admin.id,
        matchId,
        type: 'admin_review_needed',
        title: `Verification review needed: ${match.caseNumber}`,
        message: `Ownership verification verdict: ${evaluation.verdict} (${confidence}% confidence).`,
      })),
    );
  }

  await logWorkflow({
    agentName: 'OwnershipVerificationAgent',
    matchId,
    actorId: claimantId,
    status: nextVerificationStatus,
    summary: `Evaluated attempt ${newAttempts}/${questionSet.maxAttempts} for ${match.caseNumber}: ${evaluation.verdict} (${confidence}%).`,
  });

  return {
    response: savedResponse,
    verificationStatus: nextVerificationStatus,
  };
}

// =============================================================================
// AGENT 4: RECOVERY COORDINATION AGENT
// =============================================================================
export async function ensureRecoveryRecordWithSpots(matchId: string) {
  const existing = await db
    .select()
    .from(recoveryRecords)
    .where(eq(recoveryRecords.matchId, matchId))
    .limit(1);
  if (existing.length > 0) return existing[0];

  const [match] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
  if (!match) throw new Error('Case not found.');
  const [lostItem] = await db.select().from(items).where(eq(items.id, match.lostItemId)).limit(1);
  const [foundItem] = await db.select().from(items).where(eq(items.id, match.foundItemId)).limit(1);

  let suggestedSpots = [
    'Central Station Lost & Found / Security Desk (Well-lit public counter)',
    'Main Public Library Information Desk during daytime hours',
    'Local Community Police Precinct Safe-Exchange Lobby',
  ];

  try {
    const ai = getAiClient();
    const spotsPrompt = `You are Agent 4 (Recovery Coordination Agent). Suggest 3 safe, public, well-lit handover locations suitable for returning a ${foundItem?.category || 'personal item'} near these approximate areas: "${lostItem?.locationText || ''}" and "${foundItem?.locationText || ''}". NEVER suggest private homes or include personal contact info.`;
    const spotsRequestConfig = {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          spots: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['spots'],
      },
    };
    const response = await callWithRetry(
      () =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: spotsPrompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            ...spotsRequestConfig,
          },
        }),
      'Recovery Coordination Agent',
      {
        timeoutMs: SCOUT_CALL_TIMEOUT_MS,
        retryDelayMs: 900,
        fallbackFn: () =>
          ai.models.generateContent({
            model: FALLBACK_MODEL_NAME,
            contents: spotsPrompt,
            config: spotsRequestConfig,
          }),
      },
    );
    const parsed = safeParseJson<{ spots?: string[] }>(response.text);
    if (parsed.spots && parsed.spots.length > 0) {
      suggestedSpots = parsed.spots.slice(0, 3);
    }
  } catch (err) {
    console.warn('Gemini safe spot suggestion fallback used:', err);
  }

  const [created] = await db
    .insert(recoveryRecords)
    .values({
      matchId,
      suggestedSpots,
      status: 'pending_proposal',
    })
    .onConflictDoNothing()
    .returning();

  if (created) {
    await logWorkflow({
      agentName: 'RecoveryCoordinationAgent',
      matchId,
      status: 'initialized',
      summary: `Prepared safe public handover suggestions for ${match.caseNumber}.`,
    });
    return created;
  }

  const [fallback] = await db
    .select()
    .from(recoveryRecords)
    .where(eq(recoveryRecords.matchId, matchId))
    .limit(1);
  return fallback;
}

// =============================================================================
// ASK SCOUT ASSISTANT
// =============================================================================
export interface ScoutChatTurn {
  role: 'user' | 'scout';
  text: string;
}

export async function askScoutAssistant(
  question: string,
  profile: typeof profiles.$inferSelect | null,
  history: ScoutChatTurn[] = [],
) {
  let contextSummary = 'User is browsing publicly as a guest (not signed in).';

  if (profile) {
    const userItems = await db
      .select({
        id: items.id,
        title: items.title,
        reportType: items.reportType,
        category: items.category,
        status: items.status,
        locationText: items.locationText,
        incidentDate: items.incidentDate,
      })
      .from(items)
      .where(eq(items.reporterId, profile.id))
      .orderBy(desc(items.createdAt))
      .limit(10);

    const userItemIds = new Set(userItems.map((i) => i.id));
    const allMatches = await db.select().from(matches).orderBy(desc(matches.updatedAt)).limit(30);
    const userMatches = allMatches
      .filter((m) => userItemIds.has(m.lostItemId) || userItemIds.has(m.foundItemId))
      .map((m) => ({
        caseNumber: m.caseNumber,
        compatibilityScore: m.compatibilityScore,
        verificationStatus: m.verificationStatus,
        recoveryStatus: m.recoveryStatus,
        caseStatus: m.caseStatus,
      }));

    const unreadNotifs = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.userId, profile.id), eq(notifications.isRead, false)));

    contextSummary = `Signed-in user: ${profile.fullName} (Role: ${profile.role})
Unread notifications: ${unreadNotifs.length}
User's Reports (${userItems.length}): ${JSON.stringify(userItems)}
User's Active Cases (${userMatches.length}): ${JSON.stringify(userMatches)}`;
  }

  const systemInstruction = `You are Scout, the friendly, cute detective robot mascot of FindIt AI.
Tone: Warm, encouraging, sharp, concise, and trustworthy.
Rules:
1. Answer questions about reporting lost/found items, how compatibility scores work (0-100 lead combining deterministic signals + Gemini visual reasoning, never proof of ownership), private verification questions (3 attempts max, never auto-certified without finder/admin sign-off), case files, and safe public handover recovery.
2. You may reference ONLY the authorized user summary provided below. NEVER reveal private details of other users or claim any action succeeded in the database unless the user sees it confirmed in the UI.
3. Keep answers crisp (2-4 short sentences or clear steps).

Authorized Context:
${contextSummary}`;

  // Build multi-turn conversation contents preserving history
  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  for (const turn of history.slice(-12)) {
    const cleanText = turn.text?.trim();
    if (!cleanText) continue;
    const mappedRole = turn.role === 'user' ? 'user' : 'model';
    // Merge adjacent same-role turns if needed so Gemini receives clean alternating turns
    const prev = contents[contents.length - 1];
    if (prev && prev.role === mappedRole) {
      prev.parts.push({ text: cleanText });
    } else {
      contents.push({ role: mappedRole, parts: [{ text: cleanText }] });
    }
  }
  const lastTurn = contents[contents.length - 1];
  if (lastTurn && lastTurn.role === 'user' && lastTurn.parts.some((p) => p.text === question.trim())) {
    // Already appended by caller history
  } else if (lastTurn && lastTurn.role === 'user') {
    lastTurn.parts.push({ text: question });
  } else {
    contents.push({ role: 'user', parts: [{ text: question }] });
  }

  try {
    const ai = getAiClient();
    const response = await callWithRetry(
      () =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction,
          },
        }),
      'Ask Scout Assistant',
      {
        timeoutMs: SCOUT_CALL_TIMEOUT_MS,
        retryDelayMs: 900,
        fallbackFn: () =>
          ai.models.generateContent({
            model: FALLBACK_MODEL_NAME,
            contents,
            config: {
              systemInstruction,
            },
          }),
      },
    );

    const answer = response.text?.trim();
    if (!answer) {
      throw new Error('Empty response from Scout AI model.');
    }

    await logWorkflow({
      agentName: 'AskScoutAssistant',
      actorId: profile?.id ?? null,
      status: 'answered',
      summary: `Answered Scout assistant query (${question.slice(0, 60)}...).`,
    });

    return answer;
  } catch (err) {
    console.error('Ask Scout Assistant Gemini failure:', err);
    try {
      await logWorkflow({
        agentName: 'AskScoutAssistant',
        actorId: profile?.id ?? null,
        status: 'failed',
        summary: `Ask Scout query paused due to temporary AI unavailability (${question.slice(0, 50)}).`,
      });
    } catch {
      // Non-blocking audit log
    }
    throw new Error('Scout is investigating! Please try again in a moment.');
  }
}
