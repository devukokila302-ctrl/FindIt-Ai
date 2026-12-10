export const ITEM_CATEGORIES = [
  'Electronics',
  'Wallets/Purses',
  'Bags',
  'Documents/ID Cards',
  'Jewellery',
  'Keys',
  'Clothing',
  'Books/Stationery',
  'Accessories',
  'Other',
] as const;

export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

export type ScoutExpression =
  | 'happy'
  | 'curious'
  | 'thinking'
  | 'analysing'
  | 'excited'
  | 'surprised'
  | 'celebrating';

export interface ProfileDTO {
  id: string;
  uid: string;
  email: string;
  fullName: string;
  phoneNumber: string;
  phoneHint: string;
  avatarUrl: string;
  role: 'user' | 'admin';
  isSuspended: boolean;
  createdAt: string;
}

export interface ItemAnalysisDTO {
  id: string;
  itemId: string;
  objectType: string;
  detectedCategory: string;
  primaryColor: string;
  secondaryColors: string[];
  visibleBrand: string;
  shape: string;
  distinctiveFeatures: string[];
  confidence: number;
  rawSummary: string;
  modelUsed: string;
  createdAt: string;
}

export interface PublicItemDTO {
  id: string;
  reporterId: string;
  reporterName: string;
  reportType: 'lost' | 'found';
  title: string;
  category: string;
  description: string;
  color: string;
  brand: string;
  visibleFeatures: string;
  privateDetails?: string; // Only present for owner or admin
  locationText: string;
  locationArea: string;
  latitude: number | null;
  longitude: number | null;
  incidentDate: string;
  incidentTime: string;
  imageUrl: string;
  status: string;
  moderationStatus: string;
  moderationNotes: string;
  isDemo: boolean;
  createdAt: string;
  analysis?: ItemAnalysisDTO | null;
}

export interface VerificationQuestionDTO {
  id: string;
  prompt: string;
  clueType: string;
}

export interface VerificationStateDTO {
  questionSetId: string;
  matchId: string;
  claimantId: string;
  questions: VerificationQuestionDTO[];
  attemptCount: number;
  maxAttempts: number;
  status: string;
  latestEvaluation?: {
    confidence: number;
    verdict: 'likely_match' | 'unclear' | 'mismatch';
    reasoning: string;
    suspiciousFlags: string[];
    escalatedToAdmin: boolean;
    adminDecision: string;
    adminNote: string;
    createdAt: string;
  } | null;
}

export interface RecoveryRecordDTO {
  id: string;
  matchId: string;
  safeLocation: string;
  proposedTime: string;
  notes: string;
  suggestedSpots: string[];
  lostOwnerConfirmed: boolean;
  finderConfirmed: boolean;
  lostOwnerHandoverDone: boolean;
  finderHandoverDone: boolean;
  status: string;
  recoveredAt: string | null;
}

export interface CaseTimelineEventDTO {
  id: string;
  matchId: string;
  actorRole: string;
  eventType: string;
  title: string;
  description: string;
  createdAt: string;
}

export interface MatchCaseDTO {
  id: string;
  caseNumber: string;
  aiScore: number;
  deterministicScore: number;
  compatibilityScore: number;
  matchingReasons: string[];
  differences: string[];
  scoreBreakdown: {
    category: number;
    color: number;
    brand: number;
    location: number;
    date: number;
    features: number;
  };
  verificationStatus: string;
  recoveryStatus: string;
  caseStatus: string;
  adminReviewReason: string;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  lostItem: PublicItemDTO;
  foundItem: PublicItemDTO;
  verification?: VerificationStateDTO | null;
  recovery?: RecoveryRecordDTO | null;
  timeline?: CaseTimelineEventDTO[];
  viewerRoleInCase?: 'lost_owner' | 'finder' | 'admin' | 'observer';
}

export interface NotificationDTO {
  id: string;
  matchId: string | null;
  itemId: string | null;
  type: string;
  title: string;
  message: string;
  matchUrl?: string | null;
  compatibilityScore?: number | null;
  caseNumber?: string | null;
  matchedItem?: {
    id: string;
    title: string;
    reportType: 'lost' | 'found';
    category: string;
    color: string;
    locationText: string;
    incidentDate: string;
    imageUrl: string;
  } | null;
  isRead: boolean;
  createdAt: string;
}

export interface DashboardStatsDTO {
  lostReports: number;
  foundReports: number;
  potentialMatches: number;
  pendingVerifications: number;
  recoveredItems: number;
  unreadNotifications: number;
}
