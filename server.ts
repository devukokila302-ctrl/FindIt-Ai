import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { and, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { db } from './src/db/index.ts';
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
} from './src/db/schema.ts';
import {
  optionalAuth,
  requireAdmin,
  requireAuth,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  askScoutAssistant,
  ensureRecoveryRecordWithSpots,
  evaluateVerificationSubmission,
  generateOrGetVerificationQuestions,
  runImageAnalysisAgent,
  runSmartMatchingAgent,
} from './src/server/agents.ts';
import { createInteractiveDemoWalletCaseForUser, ensureDemoDatabaseSeeded } from './src/server/seed.ts';
import { toPublicItemDTO } from './src/server/scoring.ts';
import {
  countPhoneDigits,
  isTwilioConfigured,
  normalizePhoneNumber,
  sendSmsMatchNotification,
} from './src/server/sms.ts';
import type { MatchCaseDTO } from './src/shared/types.ts';

const app = express();
app.use(express.json({ limit: '15mb' }));

let seededOnce = false;
let seedPromise: Promise<void> | null = null;
async function ensureSeeded() {
  if (seededOnce) return;
  if (!seedPromise) {
    seedPromise = (async () => {
      try {
        await ensureDemoDatabaseSeeded();
        seededOnce = true;
      } catch (err) {
        console.error('Seed check error:', err);
      } finally {
        seedPromise = null;
      }
    })();
  }
  await seedPromise;
}

async function buildMatchCaseDTO(
  match: typeof matches.$inferSelect,
  viewer?: typeof profiles.$inferSelect | null,
): Promise<MatchCaseDTO | null> {
  const [lostItem] = await db.select().from(items).where(eq(items.id, match.lostItemId)).limit(1);
  const [foundItem] = await db.select().from(items).where(eq(items.id, match.foundItemId)).limit(1);
  if (!lostItem || !foundItem) return null;

  const [lostReporter] = await db.select().from(profiles).where(eq(profiles.id, lostItem.reporterId)).limit(1);
  const [foundReporter] = await db.select().from(profiles).where(eq(profiles.id, foundItem.reporterId)).limit(1);
  const [lostAnalysis] = await db.select().from(itemAnalyses).where(eq(itemAnalyses.itemId, lostItem.id)).limit(1);
  const [foundAnalysis] = await db.select().from(itemAnalyses).where(eq(itemAnalyses.itemId, foundItem.id)).limit(1);

  const isLostOwner = viewer?.id === lostItem.reporterId;
  const isFinder = viewer?.id === foundItem.reporterId;
  const isAdmin = viewer?.role === 'admin';
  const viewerRoleInCase: MatchCaseDTO['viewerRoleInCase'] = isAdmin
    ? 'admin'
    : isLostOwner
      ? 'lost_owner'
      : isFinder
        ? 'finder'
        : 'observer';

  const vqRows = await db
    .select()
    .from(verificationQuestions)
    .where(eq(verificationQuestions.matchId, match.id))
    .orderBy(desc(verificationQuestions.updatedAt))
    .limit(1);

  let verification: MatchCaseDTO['verification'] = null;
  if (vqRows.length > 0) {
    const vq = vqRows[0];
    const vrRows = await db
      .select()
      .from(verificationResponses)
      .where(eq(verificationResponses.questionSetId, vq.id))
      .orderBy(desc(verificationResponses.createdAt))
      .limit(1);

    const latestVr = vrRows[0];
    verification = {
      questionSetId: vq.id,
      matchId: vq.matchId,
      claimantId: vq.claimantId,
      // Expected guidance is NEVER included in DTO!
      questions: vq.questions,
      attemptCount: vq.attemptCount,
      maxAttempts: vq.maxAttempts,
      status: vq.status,
      latestEvaluation: latestVr
        ? {
            confidence: latestVr.aiEvaluation.confidence,
            verdict: latestVr.aiEvaluation.verdict,
            reasoning: latestVr.aiEvaluation.reasoning,
            suspiciousFlags: latestVr.aiEvaluation.suspiciousFlags,
            escalatedToAdmin: latestVr.escalatedToAdmin,
            adminDecision: latestVr.adminDecision,
            adminNote: latestVr.adminNote,
            createdAt: latestVr.createdAt.toISOString(),
          }
        : null,
    };
  }

  const [recovery] = await db
    .select()
    .from(recoveryRecords)
    .where(eq(recoveryRecords.matchId, match.id))
    .limit(1);

  const timeline = await db
    .select()
    .from(caseTimelineEvents)
    .where(eq(caseTimelineEvents.matchId, match.id))
    .orderBy(desc(caseTimelineEvents.createdAt));

  return {
    id: match.id,
    caseNumber: match.caseNumber,
    aiScore: match.aiScore,
    deterministicScore: match.deterministicScore,
    compatibilityScore: match.compatibilityScore,
    matchingReasons: match.matchingReasons ?? [],
    differences: match.differences ?? [],
    scoreBreakdown: match.scoreBreakdown,
    verificationStatus: match.verificationStatus,
    recoveryStatus: match.recoveryStatus,
    caseStatus: match.caseStatus,
    adminReviewReason: match.adminReviewReason,
    isDemo: match.isDemo,
    createdAt: match.createdAt.toISOString(),
    updatedAt: match.updatedAt.toISOString(),
    lostItem: toPublicItemDTO(lostItem, lostReporter, lostAnalysis, viewer),
    foundItem: toPublicItemDTO(foundItem, foundReporter, foundAnalysis, viewer),
    verification,
    recovery: recovery
      ? {
          id: recovery.id,
          matchId: recovery.matchId,
          safeLocation: recovery.safeLocation,
          proposedTime: recovery.proposedTime,
          notes: recovery.notes,
          suggestedSpots: recovery.suggestedSpots ?? [],
          lostOwnerConfirmed: recovery.lostOwnerConfirmed,
          finderConfirmed: recovery.finderConfirmed,
          lostOwnerHandoverDone: recovery.lostOwnerHandoverDone,
          finderHandoverDone: recovery.finderHandoverDone,
          status: recovery.status,
          recoveredAt: recovery.recoveredAt ? recovery.recoveredAt.toISOString() : null,
        }
      : null,
    timeline: timeline.map((ev) => ({
      id: ev.id,
      matchId: ev.matchId,
      actorRole: ev.actorRole,
      eventType: ev.eventType,
      title: ev.title,
      description: ev.description,
      createdAt: ev.createdAt.toISOString(),
    })),
    viewerRoleInCase,
  };
}

// =============================================================================
// PUBLIC & AUTH PROFILE ENDPOINTS
// =============================================================================
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/public/stats', async (_req, res) => {
  try {
    await ensureSeeded();
    const allItems = await db.select().from(items).where(eq(items.moderationStatus, 'approved'));
    const allMatches = await db.select().from(matches);
    res.json({
      lostReports: allItems.filter((i) => i.reportType === 'lost').length,
      foundReports: allItems.filter((i) => i.reportType === 'found').length,
      potentialMatches: allMatches.length,
      pendingVerifications: allMatches.filter((m) =>
        ['pending', 'questions_ready', 'ai_passed', 'escalated'].includes(m.verificationStatus),
      ).length,
      recoveredItems: allMatches.filter((m) => m.recoveryStatus === 'recovered').length,
    });
  } catch (error) {
    console.error('Public stats failed:', error);
    res.status(500).json({ error: 'Unable to load platform statistics.' });
  }
});

app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const profile = req.profile!;
    res.json({
      profile: {
        id: profile.id,
        uid: profile.uid,
        email: profile.email,
        fullName: profile.fullName,
        phoneNumber: profile.phoneNumber,
        phoneHint: profile.phoneHint,
        avatarUrl: profile.avatarUrl,
        role: profile.role,
        isSuspended: profile.isSuspended,
        createdAt: profile.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('Profile fetch failed:', error);
    res.status(500).json({ error: 'Unable to load your profile right now.' });
  }
});

app.patch('/api/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim().slice(0, 80) : profile.fullName;
    const phoneHint = typeof req.body?.phoneHint === 'string' ? req.body.phoneHint.trim().slice(0, 80) : profile.phoneHint;
    let nextPhoneNumber = profile.phoneNumber;
    if (typeof req.body?.phoneNumber === 'string') {
      const normalized = normalizePhoneNumber(req.body.phoneNumber);
      if (normalized.length > 0 && countPhoneDigits(normalized) < 7) {
        res.status(400).json({ error: 'Please enter a valid phone number (at least 7 digits).' });
        return;
      }
      nextPhoneNumber = normalized;
    }
    // Notice: role is NEVER updatable from client input!
    const [updated] = await db
      .update(profiles)
      .set({
        fullName: fullName || profile.fullName,
        phoneNumber: nextPhoneNumber,
        phoneHint,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, profile.id))
      .returning();

    res.json({
      profile: {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        fullName: updated.fullName,
        phoneNumber: updated.phoneNumber,
        phoneHint: updated.phoneHint,
        avatarUrl: updated.avatarUrl,
        role: updated.role,
        isSuspended: updated.isSuspended,
        createdAt: updated.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('Profile update failed:', error);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

// =============================================================================
// MEDIA UPLOAD & SERVING (PostgreSQL persistent storage)
// =============================================================================
const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

app.post('/api/media/upload', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { dataUrl, fileName } = req.body ?? {};
    if (typeof dataUrl !== 'string') {
      res.status(400).json({ error: 'Invalid image payload.' });
      return;
    }

    const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
    if (!match) {
      res.status(400).json({ error: 'Unsupported image format. Use JPEG, PNG, or WebP.' });
      return;
    }

    const rawMime = match[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const base64 = match[2].replace(/\s+/g, '');
    if (!ALLOWED_IMAGE_MIME.has(rawMime)) {
      res.status(400).json({ error: 'Unsupported MIME type.' });
      return;
    }
    const byteSize = Buffer.byteLength(base64, 'base64');
    if (byteSize > 8 * 1024 * 1024) {
      res.status(400).json({ error: 'Image exceeds 8 MB encoded size limit.' });
      return;
    }

    const [asset] = await db
      .insert(mediaAssets)
      .values({
        ownerUid: req.profile!.uid,
        mimeType,
        dataBase64: base64,
        fileName: typeof fileName === 'string' ? fileName.slice(0, 120) : 'item-photo.jpg',
      })
      .returning();

    res.status(201).json({
      id: asset.id,
      imageUrl: `/api/media/${asset.id}`,
    });
  } catch (error) {
    console.error('Media upload failed:', error);
    res.status(500).json({ error: 'Failed to upload photograph.' });
  }
});

app.get('/api/media/:id', async (req, res) => {
  try {
    const id = req.params.id;
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      res.status(400).json({ error: 'Invalid media ID.' });
      return;
    }
    const rows = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id)).limit(1);
    if (!rows.length) {
      res.status(404).json({ error: 'Media not found.' });
      return;
    }
    const buf = Buffer.from(rows[0].dataBase64, 'base64');
    res.setHeader('Content-Type', rows[0].mimeType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(buf);
  } catch (error) {
    console.error('Serve media error:', error);
    res.status(500).json({ error: 'Failed to read media.' });
  }
});

// =============================================================================
// DASHBOARD & BROWSE ITEMS
// =============================================================================
app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const profile = req.profile!;

    const allItems = await db.select().from(items).where(eq(items.moderationStatus, 'approved'));
    const allMatches = await db.select().from(matches);
    const unreadNotifs = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, profile.id), eq(notifications.isRead, false)));

    const myItems = allItems.filter((i) => i.reporterId === profile.id);
    const myItemIds = new Set(myItems.map((i) => i.id));
    const myMatches = allMatches.filter(
      (m) => myItemIds.has(m.lostItemId) || myItemIds.has(m.foundItemId),
    );

    res.json({
      stats: {
        lostReports: allItems.filter((i) => i.reportType === 'lost').length,
        foundReports: allItems.filter((i) => i.reportType === 'found').length,
        potentialMatches: allMatches.length,
        pendingVerifications: allMatches.filter((m) =>
          ['pending', 'questions_ready', 'ai_passed', 'escalated'].includes(m.verificationStatus),
        ).length,
        recoveredItems: allMatches.filter((m) => m.recoveryStatus === 'recovered').length,
        unreadNotifications: unreadNotifs.length,
      },
      mySummary: {
        myReportsCount: myItems.length,
        myMatchesCount: myMatches.length,
        myRecoveredCount: myMatches.filter((m) => m.recoveryStatus === 'recovered').length,
      },
    });
  } catch (error) {
    console.error('Dashboard load error:', error);
    res.status(500).json({ error: 'Unable to load dashboard.' });
  }
});

app.get('/api/items', optionalAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const reportType = typeof req.query.type === 'string' ? req.query.type.trim() : '';
    const location = typeof req.query.location === 'string' ? req.query.location.trim() : '';
    const dateFrom = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const mineOnly = req.query.mine === 'true';

    const conditions = [eq(items.moderationStatus, 'approved')];
    if (mineOnly) {
      if (!req.profile) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      conditions.push(eq(items.reporterId, req.profile.id));
    }
    if (category && category !== 'All') {
      conditions.push(eq(items.category, category));
    }
    if (reportType === 'lost' || reportType === 'found') {
      conditions.push(eq(items.reportType, reportType));
    }
    if (location) {
      conditions.push(
        or(ilike(items.locationText, `%${location}%`), ilike(items.locationArea, `%${location}%`))!,
      );
    }
    if (dateFrom) {
      conditions.push(eq(items.incidentDate, dateFrom));
    }
    if (search) {
      conditions.push(
        or(
          ilike(items.title, `%${search}%`),
          ilike(items.description, `%${search}%`),
          ilike(items.brand, `%${search}%`),
          ilike(items.color, `%${search}%`),
        )!,
      );
    }

    const rows = await db
      .select()
      .from(items)
      .where(and(...conditions))
      .orderBy(desc(items.createdAt))
      .limit(60);

    const allProfiles = await db.select().from(profiles);
    const profileMap = new Map(allProfiles.map((p) => [p.id, p]));
    const allAnalyses = await db.select().from(itemAnalyses);
    const analysisMap = new Map(allAnalyses.map((a) => [a.itemId, a]));

    const result = rows.map((row) =>
      toPublicItemDTO(row, profileMap.get(row.reporterId), analysisMap.get(row.id), req.profile),
    );
    res.json({ items: result });
  } catch (error) {
    console.error('Browse items error:', error);
    res.status(500).json({ error: 'Failed to load items.' });
  }
});

app.post('/api/items', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const {
      reportType,
      title,
      category,
      description,
      color,
      brand,
      visibleFeatures,
      privateDetails,
      locationText,
      locationArea,
      latitude,
      longitude,
      incidentDate,
      incidentTime,
      imageUrl,
    } = req.body ?? {};

    if (reportType !== 'lost' && reportType !== 'found') {
      res.status(400).json({ error: 'Report type must be "lost" or "found".' });
      return;
    }
    if (!title?.trim() || !category?.trim() || !description?.trim() || !color?.trim() || !privateDetails?.trim() || !locationText?.trim() || !incidentDate?.trim()) {
      res.status(400).json({ error: 'Please complete all required item fields including private identifying clues.' });
      return;
    }

    const [created] = await db
      .insert(items)
      .values({
        reporterId: profile.id,
        reportType,
        title: title.trim().slice(0, 120),
        category: category.trim(),
        description: description.trim().slice(0, 1200),
        color: color.trim().slice(0, 60),
        brand: typeof brand === 'string' ? brand.trim().slice(0, 80) : '',
        visibleFeatures: typeof visibleFeatures === 'string' ? visibleFeatures.trim().slice(0, 500) : '',
        privateDetails: privateDetails.trim().slice(0, 1200),
        locationText: locationText.trim().slice(0, 200),
        locationArea: typeof locationArea === 'string' ? locationArea.trim().slice(0, 100) : '',
        latitude: typeof latitude === 'number' ? latitude : null,
        longitude: typeof longitude === 'number' ? longitude : null,
        incidentDate: incidentDate.trim().slice(0, 20),
        incidentTime: typeof incidentTime === 'string' ? incidentTime.trim().slice(0, 20) : '',
        imageUrl: typeof imageUrl === 'string' ? imageUrl.trim() : '',
        status: 'open',
        moderationStatus: 'approved',
      })
      .returning();

    let analysis = null;
    let newMatches: Array<typeof matches.$inferSelect> = [];
    const warnings: string[] = [];

    try {
      analysis = await runImageAnalysisAgent(created.id, profile.id);
    } catch (aiErr: unknown) {
      console.error('ImageAnalysisAgent error after report save:', aiErr);
      warnings.push(
        aiErr instanceof Error
          ? `Image Analysis could not complete (${aiErr.message})`
          : 'Image Analysis could not complete.',
      );
    }

    try {
      newMatches = await runSmartMatchingAgent(created.id, profile.id);
    } catch (matchErr: unknown) {
      console.error('SmartMatchingAgent error after report save:', matchErr);
      warnings.push(
        matchErr instanceof Error
          ? `Smart Matching could not complete (${matchErr.message})`
          : 'Smart Matching could not complete.',
      );
    }

    const aiWarning =
      warnings.length > 0
        ? `Your report was saved safely! However, AI processing hit an issue: ${warnings.join(' · ')}. You can retry AI analysis anytime.`
        : null;

    const [refreshedItem] = await db.select().from(items).where(eq(items.id, created.id)).limit(1);

    const matchedCases: MatchCaseDTO[] = [];
    for (const m of newMatches) {
      const dto = await buildMatchCaseDTO(m, profile);
      if (dto) matchedCases.push(dto);
    }

    res.status(201).json({
      item: toPublicItemDTO(refreshedItem || created, profile, analysis, profile),
      matchesCreated: newMatches.length,
      matchedCases,
      aiWarning,
    });
  } catch (error) {
    console.error('Create item error:', error);
    res.status(500).json({ error: 'Failed to save item report to PostgreSQL.' });
  }
});

app.post('/api/items/:id/rescan', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const itemId = req.params.id;
    const [item] = await db.select().from(items).where(eq(items.id, itemId)).limit(1);
    if (!item) {
      res.status(404).json({ error: 'Item not found.' });
      return;
    }
    if (item.reporterId !== profile.id && profile.role !== 'admin') {
      res.status(403).json({ error: 'You can only rescan your own reports.' });
      return;
    }

    let analysis = null;
    let createdMatches: Array<typeof matches.$inferSelect> = [];
    const warnings: string[] = [];

    try {
      analysis = await runImageAnalysisAgent(item.id, profile.id);
    } catch (aiErr: unknown) {
      warnings.push(
        aiErr instanceof Error
          ? `Image Analysis failed (${aiErr.message})`
          : 'Image Analysis failed.',
      );
    }

    try {
      createdMatches = await runSmartMatchingAgent(item.id, profile.id);
    } catch (matchErr: unknown) {
      warnings.push(
        matchErr instanceof Error
          ? `Smart Matching failed (${matchErr.message})`
          : 'Smart Matching failed.',
      );
    }

    if (warnings.length === 2) {
      res.status(500).json({ error: warnings.join(' · ') });
      return;
    }

    const aiWarning =
      warnings.length > 0
        ? `Partial AI scan completed: ${warnings.join(' · ')}. You can retry again.`
        : null;

    const [refreshed] = await db.select().from(items).where(eq(items.id, item.id)).limit(1);
    const matchedCases: MatchCaseDTO[] = [];
    for (const m of createdMatches) {
      const dto = await buildMatchCaseDTO(m, profile);
      if (dto) matchedCases.push(dto);
    }

    res.json({
      item: toPublicItemDTO(refreshed || item, profile, analysis, profile),
      analysis,
      matchesCreated: createdMatches.length,
      matchedCases,
      aiWarning,
    });
  } catch (error: unknown) {
    console.error('Rescan error:', error);
    const msg = error instanceof Error ? error.message : 'Rescan failed.';
    res.status(500).json({ error: msg });
  }
});

app.patch('/api/items/:id/status', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const [item] = await db.select().from(items).where(eq(items.id, req.params.id)).limit(1);
    if (!item) {
      res.status(404).json({ error: 'Item not found.' });
      return;
    }
    if (item.reporterId !== profile.id && profile.role !== 'admin') {
      res.status(403).json({ error: 'Not authorized to update this report.' });
      return;
    }
    const nextStatus = req.body?.status;
    if (!['open', 'archived'].includes(nextStatus)) {
      res.status(400).json({ error: 'Invalid status transition.' });
      return;
    }
    const [updated] = await db
      .update(items)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(eq(items.id, item.id))
      .returning();
    res.json({ item: toPublicItemDTO(updated, profile, null, profile) });
  } catch (error) {
    console.error('Update item status error:', error);
    res.status(500).json({ error: 'Failed to update report status.' });
  }
});

// =============================================================================
// MATCHES, CASE FILES, VERIFICATION & RECOVERY
// =============================================================================
app.get('/api/matches', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const profile = req.profile!;
    const scope = req.query.scope === 'all' ? 'all' : 'mine';

    const allMatches = await db.select().from(matches).orderBy(desc(matches.updatedAt)).limit(50);
    const myItems = await db.select({ id: items.id }).from(items).where(eq(items.reporterId, profile.id));
    const myItemIds = new Set(myItems.map((i) => i.id));

    const filtered =
      scope === 'all' && profile.role === 'admin'
        ? allMatches
        : allMatches.filter((m) => myItemIds.has(m.lostItemId) || myItemIds.has(m.foundItemId) || m.isDemo);

    const dtos: MatchCaseDTO[] = [];
    for (const m of filtered) {
      const dto = await buildMatchCaseDTO(m, profile);
      if (dto) dtos.push(dto);
    }

    res.json({ matches: dtos });
  } catch (error) {
    console.error('Fetch matches error:', error);
    res.status(500).json({ error: 'Failed to load matches.' });
  }
});

app.get('/api/cases/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const [match] = await db.select().from(matches).where(eq(matches.id, req.params.id)).limit(1);
    if (!match) {
      res.status(404).json({ error: 'Case file not found.' });
      return;
    }
    const dto = await buildMatchCaseDTO(match, profile);
    if (!dto) {
      res.status(404).json({ error: 'Case items not found.' });
      return;
    }
    if (dto.viewerRoleInCase === 'observer' && !match.isDemo) {
      res.status(403).json({ error: 'You are not authorized to inspect this private case file.' });
      return;
    }
    res.json({ caseFile: dto });
  } catch (error) {
    console.error('Get case error:', error);
    res.status(500).json({ error: 'Failed to load case file.' });
  }
});

// Claim a found item directly from Browse Items by linking an existing or quick lost claim
app.post('/api/items/:foundId/claim', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const [foundItem] = await db.select().from(items).where(eq(items.id, req.params.foundId)).limit(1);
    if (!foundItem || foundItem.reportType !== 'found') {
      res.status(404).json({ error: 'Found item not found.' });
      return;
    }
    if (foundItem.reporterId === profile.id) {
      res.status(400).json({ error: 'You cannot claim an item you reported as found.' });
      return;
    }

    const { lostItemId, claimNote } = req.body ?? {};
    let lostItem;
    if (typeof lostItemId === 'string' && lostItemId) {
      const rows = await db
        .select()
        .from(items)
        .where(and(eq(items.id, lostItemId), eq(items.reporterId, profile.id), eq(items.reportType, 'lost')))
        .limit(1);
      lostItem = rows[0];
    }

    if (!lostItem) {
      if (typeof claimNote !== 'string' || claimNote.trim().length < 10) {
        res.status(400).json({ error: 'Select one of your lost reports or describe your private identifying clue (10+ characters).' });
        return;
      }
      const [createdLost] = await db
        .insert(items)
        .values({
          reporterId: profile.id,
          reportType: 'lost',
          title: `${foundItem.title} (Owner Claim)`,
          category: foundItem.category,
          description: `Claim filed for found item "${foundItem.title}".`,
          color: foundItem.color,
          brand: foundItem.brand,
          visibleFeatures: foundItem.visibleFeatures,
          privateDetails: claimNote.trim().slice(0, 1200),
          locationText: foundItem.locationText,
          locationArea: foundItem.locationArea,
          incidentDate: foundItem.incidentDate,
          status: 'matched',
          moderationStatus: 'approved',
        })
        .returning();
      lostItem = createdLost;
    }

    const existing = await db
      .select()
      .from(matches)
      .where(and(eq(matches.lostItemId, lostItem.id), eq(matches.foundItemId, foundItem.id)))
      .limit(1);

    if (existing.length > 0) {
      const dto = await buildMatchCaseDTO(existing[0], profile);
      res.json({ caseFile: dto });
      return;
    }

    const [createdMatch] = await db
      .insert(matches)
      .values({
        lostItemId: lostItem.id,
        foundItemId: foundItem.id,
        caseNumber: `CASE-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
        aiScore: 75,
        deterministicScore: 72,
        compatibilityScore: 74,
        matchingReasons: ['Claimant initiated ownership claim against this found item'],
        differences: ['Pending full private verification check'],
        scoreBreakdown: { category: 25, color: 12, brand: 10, location: 12, date: 10, features: 5 },
        verificationStatus: 'pending',
        recoveryStatus: 'not_started',
        caseStatus: 'verification_required',
      })
      .returning();

    await db.insert(caseTimelineEvents).values({
      matchId: createdMatch.id,
      actorId: profile.id,
      actorRole: 'claimant',
      eventType: 'claim_opened',
      title: `Ownership claim opened (${createdMatch.caseNumber})`,
      description: 'Claimant requested private verification questions to prove ownership.',
    });

    await db.insert(notifications).values([
      {
        userId: foundItem.reporterId,
        matchId: createdMatch.id,
        itemId: foundItem.id,
        type: 'match_found',
        title: `Someone claimed "${foundItem.title}" (74% match — ${createdMatch.caseNumber})`,
        message: `An owner opened a verification case for your found item report (74% match, ${createdMatch.caseNumber}).`,
      },
      {
        userId: profile.id,
        matchId: createdMatch.id,
        itemId: lostItem.id,
        type: 'match_found',
        title: `Verification case opened (74% match — ${createdMatch.caseNumber})`,
        message: `Your claim against "${foundItem.title}" is open at 74% compatibility (${createdMatch.caseNumber}). View the match to answer ownership questions.`,
      },
    ]);

    const dto = await buildMatchCaseDTO(createdMatch, profile);
    res.status(201).json({ caseFile: dto });
  } catch (error) {
    console.error('Claim item error:', error);
    res.status(500).json({ error: 'Unable to open ownership claim.' });
  }
});

// Report that an existing LOST item from Browse Items has been FOUND and notify the lost-item owner immediately
app.post('/api/items/:lostId/found-report', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const [lostItem] = await db.select().from(items).where(eq(items.id, req.params.lostId)).limit(1);
    if (!lostItem || lostItem.reportType !== 'lost') {
      res.status(404).json({ error: 'Lost item report not found.' });
      return;
    }

    const foundLocation = typeof req.body?.foundLocation === 'string' ? req.body.foundLocation.trim() : '';
    const foundNote = typeof req.body?.foundNote === 'string' ? req.body.foundNote.trim() : '';
    const privateClue = typeof req.body?.privateClue === 'string' ? req.body.privateClue.trim() : '';

    if (foundLocation.length < 2 || privateClue.length < 5) {
      res.status(400).json({
        error: 'Please enter where you found the item and a private identifying detail for ownership verification.',
      });
      return;
    }

    const [createdFound] = await db
      .insert(items)
      .values({
        reporterId: profile.id,
        reportType: 'found',
        title: `${lostItem.title} (Found)`,
        category: lostItem.category,
        description: foundNote.slice(0, 1200) || `Reported found matching "${lostItem.title}".`,
        color: lostItem.color,
        brand: lostItem.brand,
        visibleFeatures: lostItem.visibleFeatures,
        privateDetails: privateClue.slice(0, 1200),
        locationText: foundLocation.slice(0, 200),
        locationArea: lostItem.locationArea,
        incidentDate: new Date().toISOString().slice(0, 10),
        incidentTime: new Date().toTimeString().slice(0, 5),
        imageUrl: lostItem.imageUrl,
        status: 'matched',
        moderationStatus: 'approved',
      })
      .returning();

    await db
      .update(items)
      .set({ status: 'matched', updatedAt: new Date() })
      .where(eq(items.id, lostItem.id));

    const caseNumber = `CASE-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const reasons = [
      `Finder directly linked this recovery report to lost item "${lostItem.title}"`,
      `Found at ${foundLocation}`,
    ];

    const [createdMatch] = await db
      .insert(matches)
      .values({
        lostItemId: lostItem.id,
        foundItemId: createdFound.id,
        caseNumber,
        aiScore: 95,
        deterministicScore: 90,
        compatibilityScore: 93,
        matchingReasons: reasons,
        differences: [],
        scoreBreakdown: { category: 25, color: 15, brand: 15, location: 15, date: 15, features: 8 },
        verificationStatus: 'pending',
        recoveryStatus: 'not_started',
        caseStatus: 'verification_required',
      })
      .returning();

    await db.insert(caseTimelineEvents).values({
      matchId: createdMatch.id,
      actorId: profile.id,
      actorRole: 'finder',
      eventType: 'match_created',
      title: `Finder reported item found (${caseNumber})`,
      description: `Found at ${foundLocation}. Owner notified to complete private ownership verification.`,
    });

    // 1. Always persist in-app notifications for BOTH lost-item and found-item reporters first
    await db.insert(notifications).values([
      {
        userId: lostItem.reporterId,
        matchId: createdMatch.id,
        itemId: lostItem.id,
        type: 'match_found',
        title: `Good news! "${lostItem.title}" may be found (93% match)`,
        message: `Reported found near ${foundLocation} with a 93% match (${caseNumber}). View the match to verify ownership and arrange pickup.`,
      },
      {
        userId: profile.id,
        matchId: createdMatch.id,
        itemId: createdFound.id,
        type: 'match_found',
        title: `Match recorded (93% match — ${caseNumber})`,
        message: `We alerted the lost-item reporter for "${lostItem.title}" (93% match, ${caseNumber}). View the match to track verification.`,
      },
    ]);

    // 2. Optionally dispatch Twilio SMS to the LOST item's reporter if Twilio credentials are configured
    if (isTwilioConfigured()) {
      const [lostOwner] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.id, lostItem.reporterId))
        .limit(1);

      if (lostOwner && countPhoneDigits(lostOwner.phoneNumber) >= 7) {
        try {
          const smsRes = await sendSmsMatchNotification({
            phoneNumber: lostOwner.phoneNumber,
            recipientName: lostOwner.fullName,
            caseNumber,
            compatibilityScore: 93,
            lostTitle: lostItem.title,
            foundTitle: createdFound.title,
          });
          if (!smsRes.sent && !smsRes.skipped) {
            console.error(`[FindIt AI] Twilio SMS failed for ${caseNumber}:`, smsRes.reason);
          }
        } catch (smsErr) {
          console.error(`[FindIt AI] Twilio SMS exception for ${caseNumber}:`, smsErr);
        }
      }
    }

    const dto = await buildMatchCaseDTO(createdMatch, profile);
    res.status(201).json({ caseFile: dto });
  } catch (error) {
    console.error('Found report from lost item error:', error);
    res.status(500).json({ error: 'Unable to submit found report for this item.' });
  }
});

app.post('/api/cases/:id/verification/start', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const [match] = await db.select().from(matches).where(eq(matches.id, req.params.id)).limit(1);
    if (!match) {
      res.status(404).json({ error: 'Case not found.' });
      return;
    }
    const [lostItem] = await db.select().from(items).where(eq(items.id, match.lostItemId)).limit(1);
    if (!lostItem || (lostItem.reporterId !== profile.id && profile.role !== 'admin')) {
      res.status(403).json({ error: 'Only the lost-item reporter can answer ownership verification questions.' });
      return;
    }

    await generateOrGetVerificationQuestions(match.id, profile.id);
    const updatedDto = await buildMatchCaseDTO(match, profile);
    res.json({ caseFile: updatedDto });
  } catch (error: unknown) {
    console.error('Start verification error:', error);
    const raw = error instanceof Error ? error.message : '';
    const isTechnical =
      !raw ||
      raw.trim().startsWith('{') ||
      raw.includes('ApiError') ||
      raw.includes('503') ||
      raw.includes('UNAVAILABLE');
    res.status(isTechnical ? 503 : 500).json({
      error: isTechnical
        ? 'Scout is preparing your verification clues—the AI service is temporarily busy. Please try again in a moment.'
        : raw,
    });
  }
});

app.post('/api/cases/:id/verification/submit', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const answers = req.body?.answers;
    if (!Array.isArray(answers) || answers.length === 0) {
      res.status(400).json({ error: 'Please answer all verification questions.' });
      return;
    }

    const [match] = await db.select().from(matches).where(eq(matches.id, req.params.id)).limit(1);
    if (!match) {
      res.status(404).json({ error: 'Case not found.' });
      return;
    }
    const [lostItem] = await db.select().from(items).where(eq(items.id, match.lostItemId)).limit(1);
    if (!lostItem || (lostItem.reporterId !== profile.id && profile.role !== 'admin')) {
      res.status(403).json({ error: 'Only the lost-item reporter can submit verification answers.' });
      return;
    }

    await evaluateVerificationSubmission(match.id, profile.id, answers);
    const [refreshedMatch] = await db.select().from(matches).where(eq(matches.id, match.id)).limit(1);
    const dto = await buildMatchCaseDTO(refreshedMatch, profile);
    res.json({ caseFile: dto });
  } catch (error: unknown) {
    console.error('Submit verification error:', error);
    const raw = error instanceof Error ? error.message : '';
    const isTechnical =
      !raw ||
      raw.trim().startsWith('{') ||
      raw.includes('ApiError') ||
      raw.includes('503') ||
      raw.includes('UNAVAILABLE');
    res.status(isTechnical ? 503 : 400).json({
      error: isTechnical
        ? 'Verification check is temporarily busy—your attempt was not used. Please try submitting again in a moment.'
        : raw,
    });
  }
});

// Finder peer-confirmation (when AI passed, finder can confirm or escalate; OR on demo case, allow step-through)
app.post('/api/cases/:id/verification/finder-confirm', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 400) : '';

    const [match] = await db.select().from(matches).where(eq(matches.id, req.params.id)).limit(1);
    if (!match) {
      res.status(404).json({ error: 'Case not found.' });
      return;
    }
    const [lostItem] = await db.select().from(items).where(eq(items.id, match.lostItemId)).limit(1);
    const [foundItem] = await db.select().from(items).where(eq(items.id, match.foundItemId)).limit(1);
    if (!lostItem || !foundItem) {
      res.status(404).json({ error: 'Case items not found.' });
      return;
    }

    const isFinderOrAdmin = profile.id === foundItem.reporterId || profile.role === 'admin';
    const isDemoOwnerStep = match.isDemo && profile.id === lostItem.reporterId && match.verificationStatus === 'ai_passed';

    if (!isFinderOrAdmin && !isDemoOwnerStep) {
      res.status(403).json({ error: 'Only the finder or an administrator can confirm this claim.' });
      return;
    }
    if (match.verificationStatus !== 'ai_passed' && profile.role !== 'admin') {
      res.status(400).json({ error: 'Escalated or unverified claims require Administrator approval.' });
      return;
    }

    if (decision === 'approve') {
      await db
        .update(matches)
        .set({
          verificationStatus: 'approved',
          recoveryStatus: 'coordinating',
          caseStatus: 'ready_for_handover',
          adminReviewReason: note || 'Ownership clues verified and confirmed.',
          updatedAt: new Date(),
        })
        .where(eq(matches.id, match.id));

      await ensureRecoveryRecordWithSpots(match.id);

      await db.insert(caseTimelineEvents).values({
        matchId: match.id,
        actorId: profile.id,
        actorRole: isDemoOwnerStep ? 'finder' : profile.role,
        eventType: 'verification_approved',
        title: 'Ownership verified & Recovery Coordination unlocked',
        description: note || 'Verification approved. Both parties can now coordinate a safe public handover.',
      });

      await db.insert(notifications).values({
        userId: lostItem.reporterId,
        matchId: match.id,
        type: 'verification_approved',
        title: `Ownership verified for ${match.caseNumber}!`,
        message: 'Safe public handover coordination is now unlocked in your Case File.',
      });
    } else {
      await db
        .update(matches)
        .set({
          verificationStatus: 'escalated',
          caseStatus: 'under_admin_review',
          adminReviewReason: note || 'Finder disputed claim; escalated to Admin Review.',
          updatedAt: new Date(),
        })
        .where(eq(matches.id, match.id));

      await db.insert(caseTimelineEvents).values({
        matchId: match.id,
        actorId: profile.id,
        actorRole: 'finder',
        eventType: 'verification_disputed',
        title: 'Claim escalated to Administrator Review',
        description: note || 'Finder requested administrator inspection.',
      });
    }

    const [updated] = await db.select().from(matches).where(eq(matches.id, match.id)).limit(1);
    const dto = await buildMatchCaseDTO(updated, profile);
    res.json({ caseFile: dto });
  } catch (error) {
    console.error('Finder confirm error:', error);
    res.status(500).json({ error: 'Failed to update verification confirmation.' });
  }
});

app.post('/api/cases/:id/recovery/propose', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { safeLocation, proposedTime, notes } = req.body ?? {};
    if (!safeLocation?.trim() || !proposedTime?.trim()) {
      res.status(400).json({ error: 'Please specify a safe public location and proposed time.' });
      return;
    }

    const [match] = await db.select().from(matches).where(eq(matches.id, req.params.id)).limit(1);
    if (!match || match.verificationStatus !== 'approved') {
      res.status(400).json({ error: 'Ownership verification must be approved before coordinating handover.' });
      return;
    }

    const [lostItem] = await db.select().from(items).where(eq(items.id, match.lostItemId)).limit(1);
    const [foundItem] = await db.select().from(items).where(eq(items.id, match.foundItemId)).limit(1);
    const isLostOwner = lostItem?.reporterId === profile.id;
    const isFinder = foundItem?.reporterId === profile.id;
    if (!isLostOwner && !isFinder && profile.role !== 'admin') {
      res.status(403).json({ error: 'Not authorized to coordinate handover for this case.' });
      return;
    }

    await ensureRecoveryRecordWithSpots(match.id);

    await db
      .update(recoveryRecords)
      .set({
        proposedBy: profile.id,
        safeLocation: safeLocation.trim().slice(0, 240),
        proposedTime: proposedTime.trim().slice(0, 120),
        notes: typeof notes === 'string' ? notes.trim().slice(0, 400) : '',
        lostOwnerConfirmed: isLostOwner,
        finderConfirmed: isFinder,
        status: 'proposed',
        updatedAt: new Date(),
      })
      .where(eq(recoveryRecords.matchId, match.id));

    await db
      .update(matches)
      .set({ recoveryStatus: 'scheduled', updatedAt: new Date() })
      .where(eq(matches.id, match.id));

    await db.insert(caseTimelineEvents).values({
      matchId: match.id,
      actorId: profile.id,
      actorRole: isLostOwner ? 'lost_owner' : 'finder',
      eventType: 'handover_proposed',
      title: `Handover proposed at ${safeLocation.trim()}`,
      description: `Scheduled for ${proposedTime.trim()} (public location only; personal contact details kept private).`,
    });

    const otherUserId = isLostOwner ? foundItem?.reporterId : lostItem?.reporterId;
    if (otherUserId) {
      await db.insert(notifications).values({
        userId: otherUserId,
        matchId: match.id,
        type: 'handover_proposed',
        title: `Handover proposed for ${match.caseNumber}`,
        message: `Safe public spot: ${safeLocation.trim()} at ${proposedTime.trim()}. Review and confirm in Case Files.`,
      });
    }

    const [updated] = await db.select().from(matches).where(eq(matches.id, match.id)).limit(1);
    res.json({ caseFile: await buildMatchCaseDTO(updated, profile) });
  } catch (error) {
    console.error('Propose handover error:', error);
    res.status(500).json({ error: 'Failed to save handover proposal.' });
  }
});

app.post('/api/cases/:id/recovery/confirm', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const action = req.body?.action === 'complete_handover' ? 'complete_handover' : 'agree_plan';
    const [match] = await db.select().from(matches).where(eq(matches.id, req.params.id)).limit(1);
    if (!match || match.verificationStatus !== 'approved') {
      res.status(400).json({ error: 'Case must be verified first.' });
      return;
    }

    const [lostItem] = await db.select().from(items).where(eq(items.id, match.lostItemId)).limit(1);
    const [foundItem] = await db.select().from(items).where(eq(items.id, match.foundItemId)).limit(1);
    const isLostOwner = lostItem?.reporterId === profile.id;
    const isFinder = foundItem?.reporterId === profile.id;
    const isDemoOwner = match.isDemo && isLostOwner;

    if (!isLostOwner && !isFinder && profile.role !== 'admin') {
      res.status(403).json({ error: 'Unauthorized for recovery confirmation.' });
      return;
    }

    const rec = await ensureRecoveryRecordWithSpots(match.id);
    const simulatePartnerDemo = Boolean(req.body?.simulatePartnerDemo) && isDemoOwner;

    if (action === 'agree_plan') {
      const nextOwnerConf = rec.lostOwnerConfirmed || isLostOwner;
      const nextFinderConf = rec.finderConfirmed || isFinder || simulatePartnerDemo;
      await db
        .update(recoveryRecords)
        .set({
          lostOwnerConfirmed: nextOwnerConf,
          finderConfirmed: nextFinderConf,
          status: nextOwnerConf && nextFinderConf ? 'agreed' : 'proposed',
          updatedAt: new Date(),
        })
        .where(eq(recoveryRecords.id, rec.id));

      await db.insert(caseTimelineEvents).values({
        matchId: match.id,
        actorId: profile.id,
        actorRole: isLostOwner ? 'lost_owner' : 'finder',
        eventType: 'handover_agreed',
        title: nextOwnerConf && nextFinderConf ? 'Both parties confirmed handover spot & time' : 'Handover plan confirmed by one party',
        description: `Meetup at ${rec.safeLocation} (${rec.proposedTime}).`,
      });
    } else {
      const nextOwnerDone = rec.lostOwnerHandoverDone || isLostOwner;
      const nextFinderDone = rec.finderHandoverDone || isFinder || simulatePartnerDemo;
      const bothDone = nextOwnerDone && nextFinderDone;

      await db
        .update(recoveryRecords)
        .set({
          lostOwnerConfirmed: true,
          finderConfirmed: rec.finderConfirmed || isFinder || simulatePartnerDemo,
          lostOwnerHandoverDone: nextOwnerDone,
          finderHandoverDone: nextFinderDone,
          status: bothDone ? 'recovered' : 'agreed',
          recoveredAt: bothDone ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(recoveryRecords.id, rec.id));

      await db
        .update(matches)
        .set({
          recoveryStatus: bothDone ? 'recovered' : 'confirmed_partial',
          caseStatus: bothDone ? 'closed_recovered' : 'ready_for_handover',
          updatedAt: new Date(),
        })
        .where(eq(matches.id, match.id));

      if (bothDone) {
        if (lostItem) {
          await db.update(items).set({ status: 'recovered', updatedAt: new Date() }).where(eq(items.id, lostItem.id));
        }
        if (foundItem) {
          await db.update(items).set({ status: 'recovered', updatedAt: new Date() }).where(eq(items.id, foundItem.id));
        }

        await db.insert(caseTimelineEvents).values({
          matchId: match.id,
          actorId: profile.id,
          actorRole: 'system',
          eventType: 'case_closed',
          title: 'Case Closed — Item Successfully Recovered!',
          description: 'Both owner and finder confirmed the safe handover. Case marked recovered.',
        });

        if (lostItem && foundItem) {
          await db.insert(notifications).values([
            {
              userId: lostItem.reporterId,
              matchId: match.id,
              type: 'recovered',
              title: `Case ${match.caseNumber} closed: Item recovered!`,
              message: 'Scout says: Case closed! Another belonging back where it belongs!',
            },
            {
              userId: foundItem.reporterId,
              matchId: match.id,
              type: 'recovered',
              title: `Case ${match.caseNumber} closed: Thank you!`,
              message: 'The item handover was confirmed by both parties.',
            },
          ]);
        }
      } else {
        await db.insert(caseTimelineEvents).values({
          matchId: match.id,
          actorId: profile.id,
          actorRole: isLostOwner ? 'lost_owner' : 'finder',
          eventType: 'handover_partial',
          title: 'Handover receipt recorded (awaiting other party)',
          description: 'Item is only marked recovered once both parties confirm receipt.',
        });
      }
    }

    const [updated] = await db.select().from(matches).where(eq(matches.id, match.id)).limit(1);
    res.json({ caseFile: await buildMatchCaseDTO(updated, profile) });
  } catch (error) {
    console.error('Confirm recovery error:', error);
    res.status(500).json({ error: 'Failed to confirm handover.' });
  }
});

// =============================================================================
// NOTIFICATIONS & ASK SCOUT & DEMO LAUNCHER
// =============================================================================
app.get('/api/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.profile!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    const matchIds = Array.from(
      new Set(rows.map((n) => n.matchId).filter((id): id is string => Boolean(id))),
    );
    const matchMap = new Map<
      string,
      { compatibilityScore: number; caseNumber: string; lostItemId: string; foundItemId: string }
    >();
    const itemMap = new Map<string, typeof items.$inferSelect>();

    if (matchIds.length > 0) {
      const matchRows = await db
        .select({
          id: matches.id,
          compatibilityScore: matches.compatibilityScore,
          caseNumber: matches.caseNumber,
          lostItemId: matches.lostItemId,
          foundItemId: matches.foundItemId,
        })
        .from(matches)
        .where(inArray(matches.id, matchIds));

      const linkedItemIds = new Set<string>();
      for (const m of matchRows) {
        matchMap.set(m.id, {
          compatibilityScore: m.compatibilityScore,
          caseNumber: m.caseNumber,
          lostItemId: m.lostItemId,
          foundItemId: m.foundItemId,
        });
        linkedItemIds.add(m.lostItemId);
        linkedItemIds.add(m.foundItemId);
      }

      if (linkedItemIds.size > 0) {
        const linkedItems = await db
          .select()
          .from(items)
          .where(inArray(items.id, Array.from(linkedItemIds)));
        for (const it of linkedItems) {
          itemMap.set(it.id, it);
        }
      }
    }

    res.json({
      notifications: rows.map((n) => {
        const linked = n.matchId ? matchMap.get(n.matchId) : undefined;
        let counterpart: typeof items.$inferSelect | undefined;
        if (linked) {
          const lostIt = itemMap.get(linked.lostItemId);
          const foundIt = itemMap.get(linked.foundItemId);
          if (n.itemId && n.itemId === linked.lostItemId) {
            counterpart = foundIt;
          } else if (n.itemId && n.itemId === linked.foundItemId) {
            counterpart = lostIt;
          } else if (lostIt && lostIt.reporterId === req.profile!.id) {
            counterpart = foundIt;
          } else {
            counterpart = lostIt;
          }
        }

        return {
          id: n.id,
          matchId: n.matchId,
          itemId: n.itemId,
          type: n.type,
          title: n.title,
          message: n.message,
          matchUrl: n.matchId ? `/?match=${n.matchId}` : null,
          compatibilityScore: linked ? linked.compatibilityScore : null,
          caseNumber: linked ? linked.caseNumber : null,
          matchedItem: counterpart
            ? {
                id: counterpart.id,
                title: counterpart.title,
                reportType: counterpart.reportType as 'lost' | 'found',
                category: counterpart.category,
                color: counterpart.color,
                locationText: counterpart.locationText,
                incidentDate: counterpart.incidentDate,
                imageUrl: counterpart.imageUrl,
              }
            : null,
          isRead: n.isRead,
          createdAt: n.createdAt.toISOString(),
        };
      }),
    });
  } catch (error) {
    console.error('Notifications error:', error);
    res.status(500).json({ error: 'Failed to load notifications.' });
  }
});

app.patch('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, req.params.id), eq(notifications.userId, req.profile!.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to mark notification read.' });
  }
});

app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, req.profile!.id));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to mark notifications read.' });
  }
});

app.post('/api/scout/chat', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: 'Please ask Scout a question.' });
      return;
    }

    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const history = rawHistory
      .filter(
        (m: unknown): m is { role: 'user' | 'scout'; text: string } =>
          Boolean(m) &&
          typeof m === 'object' &&
          ((m as { role?: unknown }).role === 'user' || (m as { role?: unknown }).role === 'scout') &&
          typeof (m as { text?: unknown }).text === 'string' &&
          (m as { text: string }).text.trim().length > 0,
      )
      .slice(-12)
      .map((m: { role: 'user' | 'scout'; text: string }) => ({
        role: m.role,
        text: m.text.trim().slice(0, 1200),
      }));

    const answer = await askScoutAssistant(question.slice(0, 800), req.profile ?? null, history);
    res.json({ answer });
  } catch (error: unknown) {
    console.error('Ask Scout error:', error);
    res.status(503).json({
      error: 'Scout is investigating! Please try again in a moment.',
    });
  }
});

app.post('/api/demo/launch-wallet-journey', requireAuth, async (req: AuthRequest, res) => {
  try {
    const match = await createInteractiveDemoWalletCaseForUser(req.profile!.id);
    const dto = await buildMatchCaseDTO(match, req.profile!);
    res.status(201).json({ caseFile: dto });
  } catch (error) {
    console.error('Launch demo wallet journey error:', error);
    res.status(500).json({ error: 'Failed to create interactive wallet demo case.' });
  }
});

// =============================================================================
// ADMIN PORTAL ENDPOINTS (Strictly enforced by requireAuth + requireAdmin)
// =============================================================================
app.get('/api/admin/overview', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const allProfiles = await db.select().from(profiles).orderBy(desc(profiles.createdAt));
    const allItems = await db.select().from(items).orderBy(desc(items.createdAt));
    const allMatches = await db.select().from(matches).orderBy(desc(matches.updatedAt));
    const logs = await db.select().from(aiWorkflowLogs).orderBy(desc(aiWorkflowLogs.createdAt)).limit(60);
    const analyses = await db.select().from(itemAnalyses);

    const profileMap = new Map(allProfiles.map((p) => [p.id, p]));
    const analysisMap = new Map(analyses.map((a) => [a.itemId, a]));

    const matchDtos: MatchCaseDTO[] = [];
    for (const m of allMatches) {
      const dto = await buildMatchCaseDTO(m, req.profile!);
      if (dto) matchDtos.push(dto);
    }

    res.json({
      users: allProfiles.map((p) => ({
        id: p.id,
        uid: p.uid,
        email: p.email,
        fullName: p.fullName,
        phoneNumber: p.phoneNumber,
        phoneHint: p.phoneHint,
        avatarUrl: p.avatarUrl,
        role: p.role,
        isSuspended: p.isSuspended,
        createdAt: p.createdAt.toISOString(),
      })),
      items: allItems.map((i) =>
        toPublicItemDTO(i, profileMap.get(i.reporterId), analysisMap.get(i.id), req.profile!),
      ),
      matches: matchDtos,
      logs: logs.map((l) => ({
        id: l.id,
        agentName: l.agentName,
        itemId: l.itemId,
        matchId: l.matchId,
        status: l.status,
        summary: l.summary,
        createdAt: l.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Admin overview error:', error);
    res.status(500).json({ error: 'Failed to load admin overview.' });
  }
});

app.patch('/api/admin/users/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const targetId = req.params.id;
    const { isSuspended } = req.body ?? {};
    if (targetId === req.profile!.id && isSuspended === true) {
      res.status(400).json({ error: 'Administrators cannot suspend their own account.' });
      return;
    }
    const [updated] = await db
      .update(profiles)
      .set({ isSuspended: Boolean(isSuspended), updatedAt: new Date() })
      .where(eq(profiles.id, targetId))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: updated });
  } catch (error) {
    console.error('Admin user update error:', error);
    res.status(500).json({ error: 'Failed to update user.' });
  }
});

app.patch('/api/admin/items/:id/moderate', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { moderationStatus, moderationNotes } = req.body ?? {};
    if (!['approved', 'flagged', 'removed'].includes(moderationStatus)) {
      res.status(400).json({ error: 'Invalid moderation status.' });
      return;
    }
    const [updated] = await db
      .update(items)
      .set({
        moderationStatus,
        moderationNotes: typeof moderationNotes === 'string' ? moderationNotes.slice(0, 400) : '',
        updatedAt: new Date(),
      })
      .where(eq(items.id, req.params.id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    res.json({ item: toPublicItemDTO(updated, null, null, req.profile!) });
  } catch (error) {
    console.error('Admin moderate item error:', error);
    res.status(500).json({ error: 'Failed to moderate report.' });
  }
});

app.post('/api/admin/cases/:id/review', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const adminProfile = req.profile!;
    const decision = req.body?.decision === 'reject' ? 'rejected' : 'approved';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!reason) {
      res.status(400).json({ error: 'Please provide an administrative review reason.' });
      return;
    }

    const [match] = await db.select().from(matches).where(eq(matches.id, req.params.id)).limit(1);
    if (!match) {
      res.status(404).json({ error: 'Case not found.' });
      return;
    }

    const [lostItem] = await db.select().from(items).where(eq(items.id, match.lostItemId)).limit(1);
    const [foundItem] = await db.select().from(items).where(eq(items.id, match.foundItemId)).limit(1);

    await db
      .update(verificationResponses)
      .set({ adminDecision: decision, adminNote: reason })
      .where(eq(verificationResponses.matchId, match.id));

    await db
      .update(verificationQuestions)
      .set({ status: decision, updatedAt: new Date() })
      .where(eq(verificationQuestions.matchId, match.id));

    if (decision === 'approved') {
      await db
        .update(matches)
        .set({
          verificationStatus: 'approved',
          recoveryStatus: 'coordinating',
          caseStatus: 'ready_for_handover',
          adminReviewReason: reason,
          reviewedBy: adminProfile.id,
          updatedAt: new Date(),
        })
        .where(eq(matches.id, match.id));

      await ensureRecoveryRecordWithSpots(match.id);
    } else {
      await db
        .update(matches)
        .set({
          verificationStatus: 'rejected',
          caseStatus: 'closed_dismissed',
          adminReviewReason: reason,
          reviewedBy: adminProfile.id,
          updatedAt: new Date(),
        })
        .where(eq(matches.id, match.id));
    }

    await db.insert(caseTimelineEvents).values({
      matchId: match.id,
      actorId: adminProfile.id,
      actorRole: 'admin',
      eventType: `admin_${decision}`,
      title: `Administrator ${decision} ownership verification`,
      description: reason,
    });

    if (lostItem && foundItem) {
      await db.insert(notifications).values([
        {
          userId: lostItem.reporterId,
          matchId: match.id,
          type: `admin_${decision}`,
          title: `Admin decision on ${match.caseNumber}: ${decision.toUpperCase()}`,
          message: reason,
        },
        {
          userId: foundItem.reporterId,
          matchId: match.id,
          type: `admin_${decision}`,
          title: `Admin decision on ${match.caseNumber}: ${decision.toUpperCase()}`,
          message: reason,
        },
      ]);
    }

    const [updated] = await db.select().from(matches).where(eq(matches.id, match.id)).limit(1);
    res.json({ caseFile: await buildMatchCaseDTO(updated, adminProfile) });
  } catch (error) {
    console.error('Admin review case error:', error);
    res.status(500).json({ error: 'Failed to submit administrator review.' });
  }
});

// =============================================================================
// API 404 & JSON ERROR HANDLER (Never fall through to Vite HTML on /api/*)
// =============================================================================
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!req.path.startsWith('/api')) {
    next(err);
    return;
  }
  const status =
    typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
      ? (err as { status: number }).status
      : 500;
  const message =
    err instanceof Error ? err.message : 'Unexpected server error while processing API request.';
  console.error('API error middleware caught:', err);
  res.status(status).json({ error: message });
});

// =============================================================================
// VITE DEV MIDDLEWARE / STATIC PRODUCTION DIST
// =============================================================================
const PORT = 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FindIt AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
