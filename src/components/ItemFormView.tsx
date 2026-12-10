import React, { useState } from 'react';
import { ArrowUpRight, Camera, CheckCircle2, Loader2, Lock, RefreshCw, UploadCloud } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { ITEM_CATEGORIES, type MatchCaseDTO, type PublicItemDTO } from '../shared/types.ts';
import { SCOUT_ART, ScoutSpeechBanner } from './ScoutMascot.tsx';

interface ItemFormViewProps {
  reportType: 'lost' | 'found';
  onSubmitted: (result: { item: PublicItemDTO; matchesCreated: number }) => void;
  onGoToMatches: () => void;
  onOpenCase?: (matchId: string) => void;
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {
      error: res.ok
        ? 'Unexpected response format from server.'
        : `Server returned HTTP ${res.status} (${res.statusText || 'Error'}).`,
    };
  }
}

async function compressImageToDataUrl(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read photograph file.'));
    reader.readAsDataURL(file);
  });

  // Resize large photos client-side (max 1280px, JPEG 0.85) so upload and AI vision stay fast
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed.'));
      el.src = rawDataUrl;
    });

    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    if (scale === 1 && file.size < 650 * 1024) {
      return rawDataUrl;
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const outputMime = file.type === 'image/png' && file.size < 500 * 1024 ? 'image/png' : 'image/jpeg';
    return canvas.toDataURL(outputMime, 0.85);
  } catch {
    return rawDataUrl;
  }
}

export const ItemFormView: React.FC<ItemFormViewProps> = ({
  reportType,
  onSubmitted,
  onGoToMatches,
  onOpenCase,
}) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>('Wallets/Purses');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('');
  const [brand, setBrand] = useState('');
  const [visibleFeatures, setVisibleFeatures] = useState('');
  const [privateDetails, setPrivateDetails] = useState('');
  const [locationText, setLocationText] = useState('');
  const [locationArea, setLocationArea] = useState('');
  const [incidentDate, setIncidentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [incidentTime, setIncidentTime] = useState('14:00');
  const [imageUrl, setImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryingAi, setRetryingAi] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successData, setSuccessData] = useState<{
    item: PublicItemDTO;
    matchesCreated: number;
    matchedCases?: MatchCaseDTO[];
    aiWarning?: string | null;
  } | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    const allowedTypes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
    if (!allowedTypes.has(file.type.toLowerCase())) {
      setError('Please upload a JPEG, PNG, or WebP photograph.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Original photograph must be smaller than 10 MB.');
      return;
    }

    setUploadingImage(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      const res = await authFetch('/api/media/upload', {
        method: 'POST',
        body: JSON.stringify({ dataUrl, fileName: file.name }),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(typeof json.error === 'string' ? json.error : 'Image upload failed.');
      }
      setImageUrl(String(json.imageUrl || ''));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await authFetch('/api/items', {
        method: 'POST',
        body: JSON.stringify({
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
          incidentDate,
          incidentTime,
          imageUrl,
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Failed to submit report.',
        );
      }
      const typed = data as unknown as {
        item: PublicItemDTO;
        matchesCreated: number;
        matchedCases?: MatchCaseDTO[];
        aiWarning?: string | null;
      };
      setSuccessData(typed);
      onSubmitted({ item: typed.item, matchesCreated: typed.matchesCreated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to submit report.';
      // Verify whether the report was persisted before a network interruption occurred
      try {
        const checkRes = await authFetch(`/api/items?mine=true&type=${reportType}`);
        if (checkRes.ok) {
          const checkJson = (await parseJsonSafe(checkRes)) as { items?: PublicItemDTO[] };
          const savedMatch = (checkJson.items || []).find(
            (it) =>
              it.title.trim().toLowerCase() === title.trim().toLowerCase() &&
              it.incidentDate === incidentDate,
          );
          if (savedMatch) {
            setSuccessData({
              item: savedMatch,
              matchesCreated: 0,
              matchedCases: [],
              aiWarning:
                'Your report was saved, though the connection dropped during AI scanning. Click "Retry AI Analysis" below.',
            });
            onSubmitted({ item: savedMatch, matchesCreated: 0 });
            return;
          }
        }
      } catch {
        // Fall through to showing primary error message
      }
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryAiAnalysis = async () => {
    if (!successData) return;
    setRetryingAi(true);
    try {
      const res = await authFetch(`/api/items/${successData.item.id}/rescan`, {
        method: 'POST',
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : 'AI analysis retry failed.');
      }
      const typed = data as unknown as {
        item?: PublicItemDTO;
        analysis?: PublicItemDTO['analysis'];
        matchesCreated?: number;
        matchedCases?: MatchCaseDTO[];
        aiWarning?: string | null;
      };
      setSuccessData((prev) =>
        prev
          ? {
              item: typed.item || { ...prev.item, analysis: typed.analysis ?? prev.item.analysis },
              matchesCreated: typed.matchesCreated ?? prev.matchesCreated,
              matchedCases: typed.matchedCases ?? prev.matchedCases,
              aiWarning: typed.aiWarning ?? null,
            }
          : prev,
      );
      onSubmitted({
        item: typed.item || successData.item,
        matchesCreated: typed.matchesCreated ?? 0,
      });
    } catch (err) {
      setSuccessData((prev) =>
        prev
          ? {
              ...prev,
              aiWarning: err instanceof Error ? err.message : 'Retry failed. Try again shortly.',
            }
          : prev,
      );
    } finally {
      setRetryingAi(false);
    }
  };

  if (successData) {
    return (
      <div className="max-w-3xl space-y-6">
        <ScoutSpeechBanner
          expression={successData.matchesCreated > 0 ? 'excited' : 'celebrating'}
          artUrl={successData.matchesCreated > 0 ? SCOUT_ART.analysing : SCOUT_ART.celebrating}
          message={
            successData.matchesCreated > 0
              ? "Psst! I think we found a possible match!"
              : 'Detective mode activated! Report logged and indexed.'
          }
          subtext={
            successData.matchesCreated > 0
              ? `Scout opened ${successData.matchesCreated} new Case File(s) from your report.`
              : 'Your report is safely stored in PostgreSQL. Scout will notify you as soon as a match arrives.'
          }
        />

        <div className="rounded-xl bg-white border border-[#21172F]/12 p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-mono text-[#25232B]/60">REPORT FILED</p>
              <h2 className="font-display text-2xl font-bold text-[#21172F] mt-1">
                {successData.item.title}
              </h2>
            </div>
            <CheckCircle2 className="w-7 h-7 text-[#21172F] shrink-0" />
          </div>

          {successData.aiWarning && (
            <div className="rounded-lg bg-[#FF795E]/15 border border-[#FF795E] px-4 py-3 text-sm text-[#25232B] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span>{successData.aiWarning}</span>
              <button
                type="button"
                disabled={retryingAi}
                onClick={handleRetryAiAnalysis}
                className="px-3.5 py-1.5 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
              >
                {retryingAi ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>{retryingAi ? 'Retrying...' : 'Retry AI Analysis'}</span>
              </button>
            </div>
          )}

          {successData.item.analysis && (
            <div className="rounded-xl bg-[#F7F1E8] border border-[#21172F]/10 p-4 space-y-2">
              <p className="text-xs font-semibold text-[#21172F]">
                Agent 1 — Visual Analysis Findings ({successData.item.analysis.confidence}% confidence)
              </p>
              <p className="text-sm text-[#25232B]/85">{successData.item.analysis.rawSummary}</p>
              <div className="text-xs text-[#25232B]/70 flex flex-wrap gap-3 pt-1">
                <span>Object: {successData.item.analysis.objectType}</span>
                <span aria-hidden="true">·</span>
                <span>Primary Colour: {successData.item.analysis.primaryColor}</span>
                <span aria-hidden="true">·</span>
                <span>Brand: {successData.item.analysis.visibleBrand}</span>
              </div>
            </div>
          )}

          {successData.matchedCases && successData.matchedCases.length > 0 && (
            <div className="rounded-xl bg-[#E8E1EE]/65 border border-[#21172F]/15 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-[#21172F]">
                  {reportType === 'lost' ? 'Matched Found Item(s) Detected' : 'Matched Lost Item(s) Detected'}
                </p>
                <span className="text-xs text-[#25232B]/75">
                  Notifications sent to both reporters
                </span>
              </div>
              <div className="space-y-3">
                {successData.matchedCases.map((m) => {
                  const counterpart = reportType === 'lost' ? m.foundItem : m.lostItem;
                  const counterpartLabel =
                    reportType === 'lost' ? 'Matched Found Item' : 'Matched Lost Item';
                  return (
                    <div
                      key={m.id}
                      className="rounded-lg bg-white border border-[#21172F]/12 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        {counterpart.imageUrl ? (
                          <img
                            src={counterpart.imageUrl}
                            alt={counterpart.title}
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 rounded-lg object-cover border border-[#21172F]/10 shrink-0"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-lg bg-[#21172F] text-[#C7F36B] flex items-center justify-center shrink-0">
                            <Camera className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="px-2 py-0.5 rounded bg-[#21172F] text-[#F7F1E8] font-semibold">
                              {counterpartLabel}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-[#C7F36B] text-[#21172F] font-mono font-bold tabular-nums">
                              {m.compatibilityScore}% Match
                            </span>
                            <span className="font-mono text-[#25232B]/70">{m.caseNumber}</span>
                          </div>
                          <p className="text-sm font-bold text-[#21172F] truncate">
                            {counterpart.title}
                          </p>
                          <p className="text-xs text-[#25232B]/75 truncate">
                            {counterpart.color}
                            {counterpart.brand ? ` · ${counterpart.brand}` : ''} ·{' '}
                            {counterpart.locationText} · {counterpart.incidentDate}
                          </p>
                          {m.matchingReasons[0] && (
                            <p className="text-xs text-[#25232B]/80 line-clamp-2">
                              {m.matchingReasons[0]}
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => (onOpenCase ? onOpenCase(m.id) : onGoToMatches())}
                        className="px-3.5 py-2 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#2D2140] cursor-pointer shrink-0"
                      >
                        <span>Open Matched Case</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-3 pt-2">
            {successData.matchesCreated > 0 && (
              <button
                type="button"
                onClick={onGoToMatches}
                className="px-5 py-2.5 rounded-lg bg-[#C7F36B] text-[#21172F] text-sm font-semibold hover:bg-[#d5f88a] cursor-pointer"
              >
                Inspect AI Matches ({successData.matchesCreated})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSuccessData(null);
                setTitle('');
                setDescription('');
                setColor('');
                setBrand('');
                setVisibleFeatures('');
                setPrivateDetails('');
                setLocationText('');
                setImageUrl('');
              }}
              className="px-5 py-2.5 rounded-lg bg-[#21172F] text-[#F7F1E8] text-sm font-semibold hover:bg-[#2D2140] cursor-pointer"
            >
              File Another Report
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#21172F]">
          {reportType === 'lost' ? 'Report a Lost Item' : 'Report a Found Item'}
        </h1>
        <p className="text-sm text-[#25232B]/75 mt-1">
          {reportType === 'lost'
            ? 'Share public appearance clues plus private details only you know for ownership verification.'
            : 'Help reunite this item safely. Keep hidden contents or serial numbers in the Private Clues box below.'}
        </p>
      </div>

      <ScoutSpeechBanner
        expression={submitting ? 'analysing' : uploadingImage ? 'curious' : 'happy'}
        message={
          submitting
            ? "Detective mode activated! I'm checking for clues."
            : imageUrl
              ? 'Nice! Let me take a closer look.'
              : "Hey! Tell me what happened and I'll start tracking leads."
        }
        subtext="Your private identifying clues stay sealed on our server and are never shown in public browse."
      />

      {error && (
        <div className="rounded-xl bg-[#FF795E]/15 border border-[#FF795E] px-4 py-3 text-sm text-[#25232B]">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-xl bg-white border border-[#21172F]/12 p-6 space-y-6"
      >
        <div className="grid sm:grid-cols-2 gap-5">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
              Item Name *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                reportType === 'lost'
                  ? 'e.g., Cognac Brown Leather Bifold Wallet'
                  : 'e.g., Found Brown Leather Wallet near Bus Bay 3'
              }
              className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2.5 text-sm focus:border-[#21172F] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
              Category *
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2.5 text-sm focus:border-[#21172F] focus:outline-none"
            >
              {ITEM_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
              Primary Colour *
            </label>
            <input
              type="text"
              required
              value={color}
              onChange={(e) => setColor(e.target.value)}
              placeholder="e.g., Dark Brown, Matte Charcoal"
              className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2.5 text-sm focus:border-[#21172F] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
              Brand (if visible)
            </label>
            <input
              type="text"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="e.g., Bellroy, Apple, Unbranded"
              className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2.5 text-sm focus:border-[#21172F] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
              Visible Characteristics
            </label>
            <input
              type="text"
              value={visibleFeatures}
              onChange={(e) => setVisibleFeatures(e.target.value)}
              placeholder="e.g., Scuffed corner, tan stitching, silver clasp"
              className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2.5 text-sm focus:border-[#21172F] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
              Public Description *
            </label>
            <textarea
              required
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe general appearance and context without sharing private contents or personal phone numbers."
              className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2.5 text-sm focus:border-[#21172F] focus:outline-none"
            />
          </div>

          {/* Photograph Upload */}
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
              Item Photograph (recommended for AI Image Analysis)
            </label>
            <div className="rounded-xl border border-dashed border-[#21172F]/30 bg-[#F7F1E8]/60 p-4 flex flex-col sm:flex-row items-center gap-4">
              {imageUrl ? (
                <img
                  src={imageUrl}
                  alt="Uploaded item preview"
                  referrerPolicy="no-referrer"
                  className="w-28 h-24 rounded-lg object-cover border border-[#21172F]/15 shrink-0"
                />
              ) : (
                <div className="w-28 h-24 rounded-lg bg-[#E8E1EE] flex items-center justify-center shrink-0">
                  <Camera className="w-6 h-6 text-[#21172F]/60" />
                </div>
              )}
              <div className="flex-1 space-y-2 text-center sm:text-left">
                <p className="text-xs text-[#25232B]/75">
                  Upload a JPEG, PNG, or WebP photo (max 10 MB). Our Image Analysis Agent inspects visual cues automatically.
                </p>
                <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#21172F] text-[#F7F1E8] text-xs font-semibold cursor-pointer hover:bg-[#2D2140] transition-colors">
                  {uploadingImage ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Uploading...</span>
                    </>
                  ) : (
                    <>
                      <UploadCloud className="w-3.5 h-3.5 text-[#C7F36B]" />
                      <span>{imageUrl ? 'Replace Photo' : 'Upload Photograph'}</span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Private Identifying Characteristics */}
          <div className="sm:col-span-2 rounded-xl bg-[#21172F] text-[#F7F1E8] p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#C7F36B]">
              <Lock className="w-3.5 h-3.5" />
              <span>Private Identifying Characteristics (Server-Sealed) *</span>
            </div>
            <p className="text-xs text-[#E8E1EE]/80">
              Never shown publicly. Used strictly by our Ownership Verification Agent to challenge claimants (e.g., inside card names, hidden scratch, keyring initials, keepsake photo).
            </p>
            <textarea
              required
              rows={3}
              value={privateDetails}
              onChange={(e) => setPrivateDetails(e.target.value)}
              placeholder="e.g., Blue Metro Transit card ending in 4821 inside left slot, plus a photo of a golden retriever."
              className="w-full rounded-lg border border-white/20 bg-[#160F21] px-3.5 py-2.5 text-sm text-[#F7F1E8] placeholder:text-[#E8E1EE]/40 focus:border-[#C7F36B] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
              Approximate Location *
            </label>
            <input
              type="text"
              required
              value={locationText}
              onChange={(e) => setLocationText(e.target.value)}
              placeholder="e.g., Central Station Transit Plaza"
              className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2.5 text-sm focus:border-[#21172F] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
              District / Neighborhood
            </label>
            <input
              type="text"
              value={locationArea}
              onChange={(e) => setLocationArea(e.target.value)}
              placeholder="e.g., Downtown District"
              className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2.5 text-sm focus:border-[#21172F] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
              Date *
            </label>
            <input
              type="date"
              required
              value={incidentDate}
              onChange={(e) => setIncidentDate(e.target.value)}
              className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2.5 text-sm tabular-nums focus:border-[#21172F] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
              Approximate Time
            </label>
            <input
              type="time"
              value={incidentTime}
              onChange={(e) => setIncidentTime(e.target.value)}
              className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2.5 text-sm tabular-nums focus:border-[#21172F] focus:outline-none"
            />
          </div>
        </div>

        <div className="pt-2 flex items-center justify-end gap-3">
          <button
            type="submit"
            disabled={submitting || uploadingImage}
            className="px-6 py-2.5 rounded-lg bg-[#C7F36B] text-[#21172F] text-sm font-semibold hover:bg-[#d5f88a] transition-colors flex items-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {submitting
                ? 'Saving & Running AI Clues...'
                : reportType === 'lost'
                  ? 'Submit Lost Report'
                  : 'Submit Found Report'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
