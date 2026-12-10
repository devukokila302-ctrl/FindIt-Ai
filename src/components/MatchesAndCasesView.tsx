import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  FolderKanban,
  Loader2,
  MapPin,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { MatchCaseDTO } from '../shared/types.ts';
import { SCOUT_ART, ScoutSpeechBanner } from './ScoutMascot.tsx';

interface MatchesAndCasesViewProps {
  mode: 'matches' | 'cases';
  selectedCaseId: string | null;
  onSelectCase: (id: string | null) => void;
  onLaunchDemo: () => Promise<void>;
  demoBusy: boolean;
}

function sanitizeCaseError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  if (
    trimmed.startsWith('{') ||
    trimmed.startsWith('[') ||
    trimmed.startsWith('<') ||
    lower.includes('apierror') ||
    lower.includes('503') ||
    lower.includes('502') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('syntaxerror') ||
    lower.includes('failed to fetch')
  ) {
    return fallback;
  }
  return trimmed;
}

export const MatchesAndCasesView: React.FC<MatchesAndCasesViewProps> = ({
  mode,
  selectedCaseId,
  onSelectCase,
  onLaunchDemo,
  demoBusy,
}) => {
  const [cases, setCases] = useState<MatchCaseDTO[]>([]);
  const [activeCase, setActiveCase] = useState<MatchCaseDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Verification form state
  const [answersMap, setAnswersMap] = useState<Record<string, string>>({});

  // Recovery form state
  const [safeLocation, setSafeLocation] = useState('');
  const [proposedTime, setProposedTime] = useState('');
  const [handoverNotes, setHandoverNotes] = useState('');

  const loadMatches = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/matches');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load matches.');
      setCases(data.matches || []);
      if (selectedCaseId) {
        const found = (data.matches || []).find((m: MatchCaseDTO) => m.id === selectedCaseId);
        if (found) setActiveCase(found);
      }
    } catch (err) {
      setError(sanitizeCaseError(err, 'Unable to fetch matches right now. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const loadSingleCase = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`/api/cases/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to load case file.');
      setActiveCase(data.caseFile);
      setCases((prev) => prev.map((c) => (c.id === id ? data.caseFile : c)));
      if (data.caseFile?.recovery?.safeLocation) {
        setSafeLocation(data.caseFile.recovery.safeLocation);
      }
      if (data.caseFile?.recovery?.proposedTime) {
        setProposedTime(data.caseFile.recovery.proposedTime);
      }
    } catch (err) {
      setError(sanitizeCaseError(err, 'Unable to load case right now. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedCaseId) {
      setActiveCase(null);
      loadMatches();
    } else {
      loadSingleCase(selectedCaseId);
    }
  }, [selectedCaseId, mode]);

  const handleStartVerification = async (caseId: string) => {
    setBusyAction('start-verify');
    setError(null);
    try {
      const res = await authFetch(`/api/cases/${caseId}/verification/start`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string'
            ? data.error
            : 'Scout is preparing your verification clues—please try again in a moment.',
        );
      }
      setActiveCase(data.caseFile);
    } catch (err) {
      setError(
        sanitizeCaseError(
          err,
          'Scout is preparing your verification clues—the AI service is temporarily busy. Please try again in a moment.',
        ),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmitAnswers = async (e: React.FormEvent, caseFile: MatchCaseDTO) => {
    e.preventDefault();
    if (!caseFile.verification) return;
    setBusyAction('submit-verify');
    setError(null);
    try {
      const answers = caseFile.verification.questions.map((q) => ({
        questionId: q.id,
        answer: answersMap[q.id] || '',
      }));
      const res = await authFetch(`/api/cases/${caseFile.id}/verification/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string'
            ? data.error
            : 'Verification check is temporarily busy. Please try again in a moment.',
        );
      }
      setActiveCase(data.caseFile);
      setAnswersMap({});
    } catch (err) {
      setError(
        sanitizeCaseError(
          err,
          'Verification check is temporarily busy—your attempt was not used. Please try again in a moment.',
        ),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleFinderConfirm = async (caseId: string, decision: 'approve' | 'reject') => {
    setBusyAction('finder-confirm');
    setError(null);
    try {
      const res = await authFetch(`/api/cases/${caseId}/verification/finder-confirm`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Confirmation failed.');
      setActiveCase(data.caseFile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error updating verification.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleProposeHandover = async (e: React.FormEvent, caseId: string) => {
    e.preventDefault();
    setBusyAction('propose-handover');
    setError(null);
    try {
      const res = await authFetch(`/api/cases/${caseId}/recovery/propose`, {
        method: 'POST',
        body: JSON.stringify({ safeLocation, proposedTime, notes: handoverNotes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not propose handover.');
      setActiveCase(data.caseFile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Handover proposal failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRecoveryAction = async (
    caseId: string,
    action: 'agree_plan' | 'complete_handover',
    simulatePartnerDemo = false,
  ) => {
    setBusyAction(action + (simulatePartnerDemo ? '-demo' : ''));
    setError(null);
    try {
      const res = await authFetch(`/api/cases/${caseId}/recovery/confirm`, {
        method: 'POST',
        body: JSON.stringify({ action, simulatePartnerDemo }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed.');
      setActiveCase(data.caseFile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Confirmation failed.');
    } finally {
      setBusyAction(null);
    }
  };

  // =========================================================================
  // CASE FILE DETAIL VIEW
  // =========================================================================
  if (activeCase) {
    const vStatus = activeCase.verificationStatus;
    const rStatus = activeCase.recoveryStatus;
    const isRecovered = rStatus === 'recovered';
    const isOwnerOrAdmin =
      activeCase.viewerRoleInCase === 'lost_owner' || activeCase.viewerRoleInCase === 'admin';
    const isFinderOrAdmin =
      activeCase.viewerRoleInCase === 'finder' || activeCase.viewerRoleInCase === 'admin';

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onSelectCase(null)}
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#21172F] hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to {mode === 'cases' ? 'Case Files' : 'AI Matches'}</span>
          </button>

          <div className="text-xs font-mono text-[#25232B]/75 flex items-center gap-3">
            <span>{activeCase.caseNumber}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{activeCase.caseStatus.replaceAll('_', ' ')}</span>
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-[#FF795E]/15 border border-[#FF795E] px-4 py-3 text-sm text-[#25232B] flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            {vStatus === 'pending' && isOwnerOrAdmin && (
              <button
                type="button"
                disabled={busyAction === 'start-verify'}
                onClick={() => handleStartVerification(activeCase.id)}
                className="px-3 py-1 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                Retry Verification
              </button>
            )}
          </div>
        )}

        {/* Contextual Scout Banner */}
        <ScoutSpeechBanner
          expression={isRecovered ? 'celebrating' : vStatus === 'approved' ? 'excited' : 'thinking'}
          artUrl={
            isRecovered
              ? SCOUT_ART.celebrating
              : vStatus === 'approved'
                ? SCOUT_ART.hero
                : SCOUT_ART.thinking
          }
          message={
            isRecovered
              ? 'Case closed! Another belonging back where it belongs!'
              : vStatus === 'approved'
                ? 'Verification cleared! Pick a safe public meetup spot to complete handover.'
                : 'One last thing! Let’s make sure it’s really yours.'
          }
          subtext="Compatibility scores are investigative leads only—private verification and human confirmation protect true owners."
        />

        {/* Side-by-side Evidence Comparison */}
        <div className="rounded-xl bg-white border border-[#21172F]/12 p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#21172F]/10 pb-4">
            <div>
              <p className="text-xs font-mono text-[#25232B]/60">CASE DOSSIER · {activeCase.caseNumber}</p>
              <h1 className="font-display text-2xl font-bold text-[#21172F] mt-0.5">
                {activeCase.lostItem.title}
              </h1>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#25232B]/65">Compatibility Lead Score</p>
              <p className="font-display text-3xl font-bold tabular-nums text-[#21172F]">
                {activeCase.compatibilityScore}%
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            {[
              {
                label:
                  activeCase.viewerRoleInCase === 'lost_owner'
                    ? 'Your Lost Item'
                    : 'Matched Lost Item',
                item: activeCase.lostItem,
              },
              {
                label:
                  activeCase.viewerRoleInCase === 'finder'
                    ? 'Your Found Item'
                    : 'Matched Found Item',
                item: activeCase.foundItem,
              },
            ].map(({ label, item }) => (
              <div key={item.id} className="space-y-3">
                <div className="flex items-center justify-between text-xs font-semibold text-[#21172F]">
                  <span>{label}</span>
                  <span className="font-normal text-[#25232B]/65">Reported by {item.reporterName}</span>
                </div>
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-52 rounded-xl object-cover border border-[#21172F]/10 bg-[#E8E1EE]"
                  />
                ) : (
                  <div className="w-full h-52 rounded-xl bg-[#21172F] text-[#F7F1E8] flex flex-col items-center justify-center">
                    <Camera className="w-6 h-6 text-[#C7F36B] mb-1" />
                    <span className="text-xs">{item.category}</span>
                  </div>
                )}
                <div className="space-y-1 text-sm">
                  <p className="font-semibold text-[#21172F]">{item.title}</p>
                  <p className="text-xs text-[#25232B]/75">{item.description}</p>
                  <div className="text-xs text-[#25232B]/65 flex flex-wrap gap-2 pt-1">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" /> {item.locationText}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Calendar className="w-3.5 h-3.5" /> {item.incidentDate} {item.incidentTime}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Matching Clues & Differences */}
          <div className="grid md:grid-cols-2 gap-6 pt-4 border-t border-[#21172F]/10">
            <div>
              <h3 className="text-xs font-semibold text-[#21172F] mb-2">Matching Clues</h3>
              <ul className="space-y-1.5 text-sm text-[#25232B]/85">
                {activeCase.matchingReasons.map((reason, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#21172F] shrink-0 mt-0.5" />
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-[#21172F] mb-2">Observed Differences</h3>
              <ul className="space-y-1.5 text-sm text-[#25232B]/75">
                {activeCase.differences.length > 0 ? (
                  activeCase.differences.map((diff, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-[#FF795E] shrink-0 mt-0.5" />
                      <span>{diff}</span>
                    </li>
                  ))
                ) : (
                  <li className="text-xs text-[#25232B]/60">No major visual contradictions noted.</li>
                )}
              </ul>
            </div>
          </div>
        </div>

        {/* Agent 3: Ownership Verification Section */}
        <div className="rounded-xl bg-white border border-[#21172F]/12 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#21172F]" />
              <h2 className="font-display text-xl font-bold text-[#21172F]">
                Step 1: Private Ownership Verification
              </h2>
            </div>
            <span className="text-xs font-mono text-[#25232B]/70 capitalize">
              Status: {vStatus.replaceAll('_', ' ')}
            </span>
          </div>

          {vStatus === 'pending' && isOwnerOrAdmin && (
            <div className="space-y-3">
              <p className="text-sm text-[#25232B]/75">
                Agent 3 will generate questions from the private identifying details on file without exposing expected answers. You get up to 3 attempts.
              </p>
              <button
                type="button"
                disabled={busyAction === 'start-verify'}
                onClick={() => handleStartVerification(activeCase.id)}
                className="px-5 py-2.5 rounded-lg bg-[#21172F] text-[#C7F36B] text-sm font-semibold hover:bg-[#2D2140] inline-flex items-center gap-2 cursor-pointer"
              >
                {busyAction === 'start-verify' && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Start Ownership Verification</span>
              </button>
            </div>
          )}

          {activeCase.verification &&
            ['questions_ready', 'pending'].includes(vStatus) &&
            isOwnerOrAdmin && (
              <form
                onSubmit={(e) => handleSubmitAnswers(e, activeCase)}
                className="space-y-4 pt-2"
              >
                <div className="flex items-center justify-between text-xs text-[#25232B]/70">
                  <span>Answer all 3 private-clue questions clearly:</span>
                  <span className="font-mono tabular-nums">
                    Attempts used: {activeCase.verification.attemptCount}/{activeCase.verification.maxAttempts}
                  </span>
                </div>

                {activeCase.isDemo && (
                  <div className="rounded-lg bg-[#E8E1EE] px-4 py-2.5 text-xs text-[#25232B]">
                    Demo Guide: Remember your wallet's private clues from the demo brief—a blue Metro Transit card ending in 4821, a Fitness Club keytag, and a golden retriever photo inside the clear slot.
                  </div>
                )}

                {activeCase.verification.questions.map((q, idx) => (
                  <div key={q.id} className="space-y-1.5">
                    <label className="block text-sm font-semibold text-[#21172F]">
                      {idx + 1}. {q.prompt}
                    </label>
                    <input
                      type="text"
                      required
                      value={answersMap[q.id] || ''}
                      onChange={(e) =>
                        setAnswersMap((prev) => ({ ...prev, [q.id]: e.target.value }))
                      }
                      placeholder="Enter your answer..."
                      className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2.5 text-sm focus:border-[#21172F] focus:outline-none"
                    />
                  </div>
                ))}

                <button
                  type="submit"
                  disabled={busyAction === 'submit-verify'}
                  className="px-5 py-2.5 rounded-lg bg-[#C7F36B] text-[#21172F] text-sm font-semibold hover:bg-[#d5f88a] inline-flex items-center gap-2 cursor-pointer"
                >
                  {busyAction === 'submit-verify' && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Submit Verification Clues</span>
                </button>
              </form>
            )}

          {activeCase.verification?.latestEvaluation && (
            <div className="rounded-xl bg-[#F7F1E8] border border-[#21172F]/12 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#21172F]">
                <span>
                  Agent 3 Evaluation:{' '}
                  {activeCase.verification.latestEvaluation.verdict.replaceAll('_', ' ')}
                </span>
                <span className="font-mono tabular-nums">
                  AI Confidence: {activeCase.verification.latestEvaluation.confidence}%
                </span>
              </div>
              <p className="text-sm text-[#25232B]/85">
                {activeCase.verification.latestEvaluation.reasoning}
              </p>

              {vStatus === 'ai_passed' && (isFinderOrAdmin || (activeCase.isDemo && isOwnerOrAdmin)) && (
                <div className="pt-3 border-t border-[#21172F]/10 space-y-2">
                  <p className="text-xs text-[#25232B]/75">
                    AI never certifies ownership independently. Confirm below (Finder / Admin sign-off) to unlock Safe Recovery Coordination:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyAction === 'finder-confirm'}
                      onClick={() => handleFinderConfirm(activeCase.id, 'approve')}
                      className="px-4 py-2 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold hover:bg-[#2D2140] cursor-pointer"
                    >
                      {activeCase.isDemo && !isFinderOrAdmin
                        ? 'Complete Finder Sign-Off (Demo)'
                        : 'Confirm Ownership & Unlock Handover'}
                    </button>
                    <button
                      type="button"
                      disabled={busyAction === 'finder-confirm'}
                      onClick={() => handleFinderConfirm(activeCase.id, 'reject')}
                      className="px-4 py-2 rounded-lg border border-[#FF795E] text-[#C24127] text-xs font-semibold hover:bg-[#FF795E]/10 cursor-pointer"
                    >
                      Escalate to Admin Review
                    </button>
                  </div>
                </div>
              )}

              {vStatus === 'escalated' && (
                <p className="text-xs font-semibold text-[#C24127] pt-1">
                  This claim has been escalated to the Administrator Console for human review.
                </p>
              )}

              {vStatus === 'approved' && (
                <p className="text-xs font-semibold text-[#21172F] pt-1">
                  Ownership approved! {activeCase.adminReviewReason}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Agent 4: Recovery Coordination Section */}
        <div className="rounded-xl bg-white border border-[#21172F]/12 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-xl font-bold text-[#21172F]">
              Step 2: Safe Public Handover & Recovery
            </h2>
            <span className="text-xs font-mono text-[#25232B]/70 capitalize">
              {rStatus.replaceAll('_', ' ')}
            </span>
          </div>

          {vStatus !== 'approved' ? (
            <p className="text-sm text-[#25232B]/65">
              Recovery Coordination unlocks automatically once ownership verification is approved. Personal phone numbers and home addresses are never exposed.
            </p>
          ) : (
            <div className="space-y-5">
              {activeCase.recovery && activeCase.recovery.suggestedSpots.length > 0 && !isRecovered && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#21172F]">
                    Agent 4 Recommended Public Meetup Locations (click to select):
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {activeCase.recovery.suggestedSpots.map((spot) => (
                      <button
                        key={spot}
                        type="button"
                        onClick={() => setSafeLocation(spot)}
                        className="text-left text-xs px-3 py-1.5 rounded-lg bg-[#E8E1EE] hover:bg-[#dfd4ea] text-[#21172F] font-medium cursor-pointer"
                      >
                        {spot}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!isRecovered && (
                <form
                  onSubmit={(e) => handleProposeHandover(e, activeCase.id)}
                  className="grid sm:grid-cols-2 gap-4"
                >
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#21172F] mb-1">
                      Safe Public Location *
                    </label>
                    <input
                      type="text"
                      required
                      value={safeLocation}
                      onChange={(e) => setSafeLocation(e.target.value)}
                      placeholder="e.g., Central Station Security & Lost Property Desk"
                      className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#21172F] mb-1">
                      Proposed Date & Time *
                    </label>
                    <input
                      type="text"
                      required
                      value={proposedTime}
                      onChange={(e) => setProposedTime(e.target.value)}
                      placeholder="e.g., Tomorrow at 17:30"
                      className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#21172F] mb-1">
                      Handover Note (optional)
                    </label>
                    <input
                      type="text"
                      value={handoverNotes}
                      onChange={(e) => setHandoverNotes(e.target.value)}
                      placeholder="e.g., Wearing a navy coat near info counter"
                      className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2 flex flex-wrap gap-3">
                    <button
                      type="submit"
                      disabled={busyAction === 'propose-handover'}
                      className="px-4 py-2 rounded-lg bg-[#21172F] text-[#F7F1E8] text-xs font-semibold hover:bg-[#2D2140] cursor-pointer"
                    >
                      {activeCase.recovery?.safeLocation ? 'Update Meetup Proposal' : 'Propose Safe Meetup'}
                    </button>

                    {activeCase.recovery?.safeLocation && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleRecoveryAction(activeCase.id, 'agree_plan', false)}
                          className="px-4 py-2 rounded-lg border border-[#21172F]/25 text-xs font-semibold hover:bg-[#E8E1EE] cursor-pointer"
                        >
                          Confirm Schedule
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleRecoveryAction(activeCase.id, 'complete_handover', false)
                          }
                          className="px-4 py-2 rounded-lg bg-[#C7F36B] text-[#21172F] text-xs font-semibold hover:bg-[#d5f88a] cursor-pointer"
                        >
                          Confirm Handover Completed
                        </button>
                        {activeCase.isDemo && (
                          <button
                            type="button"
                            onClick={() =>
                              handleRecoveryAction(activeCase.id, 'complete_handover', true)
                            }
                            className="px-4 py-2 rounded-lg bg-[#FF795E] text-[#21172F] text-xs font-semibold hover:bg-[#ff8d75] cursor-pointer"
                          >
                            Confirm Both Parties & Close Demo Case
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </form>
              )}

              {activeCase.recovery && (
                <div className="rounded-lg bg-[#F7F1E8] border border-[#21172F]/10 p-4 text-xs space-y-1.5">
                  <div className="flex flex-wrap gap-4">
                    <span>
                      Owner Schedule Confirmed: {activeCase.recovery.lostOwnerConfirmed ? 'Yes' : 'Pending'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Finder Schedule Confirmed: {activeCase.recovery.finderConfirmed ? 'Yes' : 'Pending'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-4">
                    <span>
                      Owner Handover Done: {activeCase.recovery.lostOwnerHandoverDone ? 'Yes' : 'Pending'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Finder Handover Done: {activeCase.recovery.finderHandoverDone ? 'Yes' : 'Pending'}
                    </span>
                  </div>
                  {isRecovered && activeCase.recovery.recoveredAt && (
                    <p className="font-semibold text-[#21172F] pt-1">
                      Recovered & Case Closed on{' '}
                      {new Date(activeCase.recovery.recoveredAt).toLocaleString()}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Chronological Case Timeline */}
        <div className="rounded-xl bg-white border border-[#21172F]/12 p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-[#21172F]">Case Activity Timeline</h2>
          <div className="space-y-3">
            {(activeCase.timeline || []).map((ev) => (
              <div
                key={ev.id}
                className="flex items-start gap-3 pb-3 border-b border-[#21172F]/8 last:border-0 last:pb-0"
              >
                <Clock className="w-4 h-4 text-[#21172F]/60 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[#21172F]">{ev.title}</p>
                    <span className="text-xs font-mono tabular-nums text-[#25232B]/55">
                      {new Date(ev.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-xs text-[#25232B]/75 mt-0.5">{ev.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // LIST OF MATCHES / CASE FILES
  // =========================================================================
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#21172F]">
            {mode === 'cases' ? 'Detective Case Files' : 'AI Compatibility Matches'}
          </h1>
          <p className="text-sm text-[#25232B]/75 mt-1">
            Side-by-side visual comparisons, weighted compatibility leads, private verification, and recovery tracking.
          </p>
        </div>

        <button
          type="button"
          disabled={demoBusy}
          onClick={onLaunchDemo}
          className="px-4 py-2 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold hover:bg-[#2D2140] inline-flex items-center gap-2 whitespace-nowrap self-start sm:self-auto cursor-pointer disabled:opacity-60"
        >
          {demoBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          <span>Launch Interactive Wallet Recovery Demo</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-[#FF795E]/15 border border-[#FF795E] px-4 py-3 text-sm text-[#25232B]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-44 rounded-xl bg-[#E8E1EE]/60 animate-pulse border border-[#21172F]/10"
            />
          ))}
        </div>
      ) : cases.length === 0 ? (
        <div className="rounded-xl bg-white border border-[#21172F]/12 p-10 text-center space-y-3">
          <FolderKanban className="w-8 h-8 text-[#21172F]/60 mx-auto" />
          <h2 className="font-display text-lg font-bold text-[#21172F]">No active matches yet</h2>
          <p className="text-sm text-[#25232B]/70 max-w-md mx-auto">
            Report a lost or found item—or launch the interactive Wallet Recovery Demo above to test the complete AI verification and handover workflow.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {cases.map((m) => (
            <article
              key={m.id}
              className="rounded-xl bg-white border border-[#21172F]/12 p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#21172F]/10 pb-3">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#25232B]/70">
                  <span className="font-semibold text-[#21172F]">{m.caseNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">Verification: {m.verificationStatus.replaceAll('_', ' ')}</span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">Recovery: {m.recoveryStatus.replaceAll('_', ' ')}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-mono text-[#25232B]/65 tabular-nums">
                    AI {m.aiScore}% · Signal {m.deterministicScore}%
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-[#C7F36B] text-[#21172F] font-display text-sm font-bold tabular-nums">
                    {m.compatibilityScore}% Match
                  </span>
                </div>
              </div>

              <div className="grid md:grid-cols-12 gap-4 items-center">
                <div className="md:col-span-5 flex items-center gap-3">
                  {m.lostItem.imageUrl ? (
                    <img
                      src={m.lostItem.imageUrl}
                      alt={m.lostItem.title}
                      referrerPolicy="no-referrer"
                      className="w-20 h-16 rounded-lg object-cover border border-[#21172F]/10 shrink-0"
                    />
                  ) : (
                    <div className="w-20 h-16 rounded-lg bg-[#21172F] text-[#C7F36B] flex items-center justify-center shrink-0">
                      <Camera className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold text-[#C24127]">
                      {m.viewerRoleInCase === 'lost_owner' ? 'Your Lost Item' : 'Matched Lost Item'}
                    </p>
                    <p className="text-sm font-semibold text-[#21172F] truncate">{m.lostItem.title}</p>
                    <p className="text-xs text-[#25232B]/70 truncate">
                      {m.lostItem.color}
                      {m.lostItem.brand ? ` · ${m.lostItem.brand}` : ''} · {m.lostItem.incidentDate}
                    </p>
                    <p className="text-xs text-[#25232B]/60 truncate">{m.lostItem.locationText}</p>
                  </div>
                </div>

                <div className="md:col-span-5 flex items-center gap-3">
                  {m.foundItem.imageUrl ? (
                    <img
                      src={m.foundItem.imageUrl}
                      alt={m.foundItem.title}
                      referrerPolicy="no-referrer"
                      className="w-20 h-16 rounded-lg object-cover border border-[#21172F]/10 shrink-0"
                    />
                  ) : (
                    <div className="w-20 h-16 rounded-lg bg-[#21172F] text-[#C7F36B] flex items-center justify-center shrink-0">
                      <Camera className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold text-[#21172F]">
                      {m.viewerRoleInCase === 'finder' ? 'Your Found Item' : 'Matched Found Item'}
                    </p>
                    <p className="text-sm font-semibold text-[#21172F] truncate">{m.foundItem.title}</p>
                    <p className="text-xs text-[#25232B]/70 truncate">
                      {m.foundItem.color}
                      {m.foundItem.brand ? ` · ${m.foundItem.brand}` : ''} · {m.foundItem.incidentDate}
                    </p>
                    <p className="text-xs text-[#25232B]/60 truncate">{m.foundItem.locationText}</p>
                  </div>
                </div>

                <div className="md:col-span-2 flex md:justify-end">
                  <button
                    type="button"
                    onClick={() => onSelectCase(m.id)}
                    className="px-4 py-2 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold hover:bg-[#2D2140] cursor-pointer whitespace-nowrap"
                  >
                    Open Case File
                  </button>
                </div>
              </div>

              {(m.matchingReasons.length > 0 || m.differences.length > 0) && (
                <div className="rounded-lg bg-[#F7F1E8]/80 border border-[#21172F]/10 p-3.5 grid md:grid-cols-2 gap-4 text-xs">
                  <div>
                    <p className="font-semibold text-[#21172F] mb-1.5">AI Matching Reasons</p>
                    <ul className="space-y-1 text-[#25232B]/85">
                      {m.matchingReasons.map((reason, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#21172F] shrink-0 mt-0.5" />
                          <span>{reason}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  {m.differences.length > 0 && (
                    <div>
                      <p className="font-semibold text-[#21172F] mb-1.5">Observed Differences</p>
                      <ul className="space-y-1 text-[#25232B]/75">
                        {m.differences.map((diff, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-[#FF795E] shrink-0 mt-0.5" />
                            <span>{diff}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
