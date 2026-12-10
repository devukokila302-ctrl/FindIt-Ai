import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const profiles = pgTable(
  'profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    fullName: text('full_name').notNull().default('Community Detective'),
    phoneNumber: text('phone_number').notNull().default(''),
    phoneHint: text('phone_hint').notNull().default(''),
    avatarUrl: text('avatar_url').notNull().default(''),
    role: text('role').notNull().default('user'), // 'user' | 'admin'
    isSuspended: boolean('is_suspended').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('profiles_email_idx').on(table.email),
    index('profiles_role_idx').on(table.role),
  ],
);

export const mediaAssets = pgTable('media_assets', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  mimeType: text('mime_type').notNull(),
  dataBase64: text('data_base64').notNull(),
  fileName: text('file_name').notNull().default('upload.jpg'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const items = pgTable(
  'items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reporterId: uuid('reporter_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    reportType: text('report_type').notNull(), // 'lost' | 'found'
    title: text('title').notNull(),
    category: text('category').notNull(),
    description: text('description').notNull(),
    color: text('color').notNull(),
    brand: text('brand').notNull().default(''),
    visibleFeatures: text('visible_features').notNull().default(''),
    privateDetails: text('private_details').notNull(),
    locationText: text('location_text').notNull(),
    locationArea: text('location_area').notNull().default(''),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    incidentDate: text('incident_date').notNull(),
    incidentTime: text('incident_time').notNull().default(''),
    imageUrl: text('image_url').notNull().default(''),
    status: text('status').notNull().default('open'), // 'open' | 'matched' | 'verifying' | 'recovered' | 'archived'
    moderationStatus: text('moderation_status').notNull().default('approved'), // 'approved' | 'flagged' | 'removed'
    moderationNotes: text('moderation_notes').notNull().default(''),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('items_reporter_idx').on(table.reporterId),
    index('items_type_status_idx').on(table.reportType, table.status),
    index('items_category_idx').on(table.category),
    index('items_date_idx').on(table.incidentDate),
  ],
);

export const itemAnalyses = pgTable('item_analyses', {
  id: uuid('id').defaultRandom().primaryKey(),
  itemId: uuid('item_id')
    .notNull()
    .unique()
    .references(() => items.id, { onDelete: 'cascade' }),
  objectType: text('object_type').notNull(),
  detectedCategory: text('detected_category').notNull(),
  primaryColor: text('primary_color').notNull(),
  secondaryColors: jsonb('secondary_colors').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  visibleBrand: text('visible_brand').notNull().default('Unbranded / Not visible'),
  shape: text('shape').notNull().default(''),
  distinctiveFeatures: jsonb('distinctive_features').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  confidence: integer('confidence').notNull().default(0),
  rawSummary: text('raw_summary').notNull().default(''),
  modelUsed: text('model_used').notNull().default('gemini-4-hydrogen'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const matches = pgTable(
  'matches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    lostItemId: uuid('lost_item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    foundItemId: uuid('found_item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    caseNumber: text('case_number').notNull().unique(),
    aiScore: integer('ai_score').notNull(),
    deterministicScore: integer('deterministic_score').notNull(),
    compatibilityScore: integer('compatibility_score').notNull(),
    matchingReasons: jsonb('matching_reasons').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    differences: jsonb('differences').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    scoreBreakdown: jsonb('score_breakdown')
      .$type<{
        category: number;
        color: number;
        brand: number;
        location: number;
        date: number;
        features: number;
      }>()
      .notNull(),
    verificationStatus: text('verification_status').notNull().default('pending'),
    // 'pending' | 'questions_ready' | 'ai_passed' | 'escalated' | 'approved' | 'rejected'
    recoveryStatus: text('recovery_status').notNull().default('not_started'),
    // 'not_started' | 'coordinating' | 'scheduled' | 'confirmed_partial' | 'recovered'
    caseStatus: text('case_status').notNull().default('investigating'),
    // 'investigating' | 'verification_required' | 'under_admin_review' | 'ready_for_handover' | 'closed_recovered' | 'closed_dismissed'
    adminReviewReason: text('admin_review_reason').notNull().default(''),
    reviewedBy: uuid('reviewed_by').references(() => profiles.id, { onDelete: 'set null' }),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('matches_lost_found_unique_idx').on(table.lostItemId, table.foundItemId),
    index('matches_score_idx').on(table.compatibilityScore),
    index('matches_case_status_idx').on(table.caseStatus),
  ],
);

export const verificationQuestions = pgTable(
  'verification_questions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    claimantId: uuid('claimant_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    questions: jsonb('questions')
      .$type<Array<{ id: string; prompt: string; clueType: string }>>()
      .notNull(),
    expectedGuidance: jsonb('expected_guidance')
      .$type<Array<{ id: string; expectedSummary: string }>>()
      .notNull(),
    attemptCount: integer('attempt_count').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    status: text('status').notNull().default('open'),
    // 'open' | 'evaluated' | 'escalated' | 'locked' | 'approved' | 'rejected'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('vq_match_claimant_idx').on(table.matchId, table.claimantId),
  ],
);

export const verificationResponses = pgTable(
  'verification_responses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    questionSetId: uuid('question_set_id')
      .notNull()
      .references(() => verificationQuestions.id, { onDelete: 'cascade' }),
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    claimantId: uuid('claimant_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    answers: jsonb('answers')
      .$type<Array<{ questionId: string; answer: string }>>()
      .notNull(),
    aiEvaluation: jsonb('ai_evaluation')
      .$type<{
        confidence: number;
        verdict: 'likely_match' | 'unclear' | 'mismatch';
        reasoning: string;
        suspiciousFlags: string[];
      }>()
      .notNull(),
    escalatedToAdmin: boolean('escalated_to_admin').notNull().default(false),
    adminDecision: text('admin_decision').notNull().default('pending'),
    // 'pending' | 'approved' | 'rejected'
    adminNote: text('admin_note').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('vr_match_idx').on(table.matchId)],
);

export const recoveryRecords = pgTable('recovery_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  matchId: uuid('match_id')
    .notNull()
    .unique()
    .references(() => matches.id, { onDelete: 'cascade' }),
  proposedBy: uuid('proposed_by').references(() => profiles.id, { onDelete: 'set null' }),
  safeLocation: text('safe_location').notNull().default(''),
  proposedTime: text('proposed_time').notNull().default(''),
  notes: text('notes').notNull().default(''),
  suggestedSpots: jsonb('suggested_spots').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  lostOwnerConfirmed: boolean('lost_owner_confirmed').notNull().default(false),
  finderConfirmed: boolean('finder_confirmed').notNull().default(false),
  lostOwnerHandoverDone: boolean('lost_owner_handover_done').notNull().default(false),
  finderHandoverDone: boolean('finder_handover_done').notNull().default(false),
  status: text('status').notNull().default('pending_proposal'),
  // 'pending_proposal' | 'proposed' | 'agreed' | 'recovered' | 'disputed'
  recoveredAt: timestamp('recovered_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    matchId: uuid('match_id').references(() => matches.id, { onDelete: 'set null' }),
    itemId: uuid('item_id').references(() => items.id, { onDelete: 'set null' }),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('notifications_user_read_idx').on(table.userId, table.isRead),
  ],
);

export const aiWorkflowLogs = pgTable(
  'ai_workflow_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    agentName: text('agent_name').notNull(),
    itemId: uuid('item_id'),
    matchId: uuid('match_id'),
    actorId: uuid('actor_id'),
    status: text('status').notNull(),
    summary: text('summary').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('ai_logs_created_idx').on(table.createdAt)],
);

export const caseTimelineEvents = pgTable(
  'case_timeline_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id'),
    actorRole: text('actor_role').notNull().default('system'),
    eventType: text('event_type').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('case_timeline_match_idx').on(table.matchId)],
);

export const profilesRelations = relations(profiles, ({ many }) => ({
  items: many(items),
  notifications: many(notifications),
}));

export const itemsRelations = relations(items, ({ one }) => ({
  reporter: one(profiles, {
    fields: [items.reporterId],
    references: [profiles.id],
  }),
  analysis: one(itemAnalyses, {
    fields: [items.id],
    references: [itemAnalyses.itemId],
  }),
}));

export const matchesRelations = relations(matches, ({ one, many }) => ({
  lostItem: one(items, {
    fields: [matches.lostItemId],
    references: [items.id],
  }),
  foundItem: one(items, {
    fields: [matches.foundItemId],
    references: [items.id],
  }),
  recovery: one(recoveryRecords, {
    fields: [matches.id],
    references: [recoveryRecords.matchId],
  }),
  timeline: many(caseTimelineEvents),
}));
