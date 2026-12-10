import React, { useEffect, useState } from 'react';
import { BellRing, Camera, MapPin, Search, ShieldCheck, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { ITEM_CATEGORIES, type MatchCaseDTO, type PublicItemDTO } from '../shared/types.ts';

interface BrowseItemsViewProps {
  currentUserId: string;
  onCaseOpened: (caseFile: MatchCaseDTO) => void;
}

export const BrowseItemsView: React.FC<BrowseItemsViewProps> = ({
  currentUserId,
  onCaseOpened,
}) => {
  const [itemsList, setItemsList] = useState<PublicItemDTO[]>([]);
  const [myLostItems, setMyLostItems] = useState<PublicItemDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [typeFilter, setTypeFilter] = useState<'all' | 'lost' | 'found'>('all');
  const [locationFilter, setLocationFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  const [claimingItem, setClaimingItem] = useState<PublicItemDTO | null>(null);
  const [selectedLostId, setSelectedLostId] = useState('');
  const [claimNote, setClaimNote] = useState('');
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);

  const [foundTargetItem, setFoundTargetItem] = useState<PublicItemDTO | null>(null);
  const [foundLocation, setFoundLocation] = useState('');
  const [privateClue, setPrivateClue] = useState('');
  const [foundNote, setFoundNote] = useState('');
  const [foundBusy, setFoundBusy] = useState(false);
  const [foundError, setFoundError] = useState<string | null>(null);

  const loadItems = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      if (category !== 'All') params.set('category', category);
      if (typeFilter !== 'all') params.set('type', typeFilter);
      if (locationFilter.trim()) params.set('location', locationFilter.trim());
      if (dateFilter) params.set('date', dateFilter);

      const [res, mineRes] = await Promise.all([
        authFetch(`/api/items?${params.toString()}`),
        authFetch('/api/items?mine=true&type=lost'),
      ]);
      if (res.ok) {
        const data = await res.json();
        setItemsList(data.items || []);
      }
      if (mineRes.ok) {
        const mineData = await mineRes.json();
        setMyLostItems(mineData.items || []);
      }
    } catch (err) {
      console.error('Failed to browse items:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadItems();
  }, [category, typeFilter, dateFilter]);

  const handleOpenClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimingItem) return;
    setClaimBusy(true);
    setClaimError(null);
    try {
      const res = await authFetch(`/api/items/${claimingItem.id}/claim`, {
        method: 'POST',
        body: JSON.stringify({
          lostItemId: selectedLostId || undefined,
          claimNote: selectedLostId ? undefined : claimNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not initiate claim.');
      setClaimingItem(null);
      setClaimNote('');
      setSelectedLostId('');
      onCaseOpened(data.caseFile);
    } catch (err) {
      setClaimError(err instanceof Error ? err.message : 'Claim failed.');
    } finally {
      setClaimBusy(false);
    }
  };

  const handleReportFoundItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!foundTargetItem) return;
    setFoundBusy(true);
    setFoundError(null);
    try {
      const res = await authFetch(`/api/items/${foundTargetItem.id}/found-report`, {
        method: 'POST',
        body: JSON.stringify({
          foundLocation,
          privateClue,
          foundNote,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not notify the owner.');
      setFoundTargetItem(null);
      setFoundLocation('');
      setPrivateClue('');
      setFoundNote('');
      onCaseOpened(data.caseFile);
    } catch (err) {
      setFoundError(err instanceof Error ? err.message : 'Failed to submit found report.');
    } finally {
      setFoundBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#21172F]">
            Browse Community Reports
          </h1>
          <p className="text-sm text-[#25232B]/75 mt-1">
            Filter public lost and found records. Private identifying details and personal contacts are never exposed.
          </p>
        </div>

        {/* Lost / Found segmented filter */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#E8E1EE] self-start">
          {(['all', 'lost', 'found'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold capitalize transition-colors cursor-pointer ${
                typeFilter === t
                  ? 'bg-[#21172F] text-[#C7F36B]'
                  : 'text-[#25232B] hover:text-[#21172F]'
              }`}
            >
              {t === 'all' ? 'All Reports' : t}
            </button>
          ))}
        </div>
      </div>

      {/* Filter Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadItems();
        }}
        className="rounded-xl bg-white border border-[#21172F]/12 p-4 grid sm:grid-cols-2 lg:grid-cols-5 gap-3"
      >
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-[#25232B]/45 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title, colour, brand..."
            className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/40 pl-9 pr-3 py-2 text-sm focus:border-[#21172F] focus:outline-none"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/40 px-3 py-2 text-sm focus:border-[#21172F] focus:outline-none"
        >
          <option value="All">All Categories</option>
          {ITEM_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={locationFilter}
          onChange={(e) => setLocationFilter(e.target.value)}
          placeholder="Location area..."
          className="rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/40 px-3 py-2 text-sm focus:border-[#21172F] focus:outline-none"
        />
        <div className="flex gap-2">
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="flex-1 rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/40 px-2.5 py-2 text-sm tabular-nums focus:border-[#21172F] focus:outline-none"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold hover:bg-[#2D2140] cursor-pointer"
          >
            Filter
          </button>
        </div>
      </form>

      {/* Results Grid */}
      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="h-72 rounded-xl bg-[#E8E1EE]/60 animate-pulse border border-[#21172F]/10"
            />
          ))}
        </div>
      ) : itemsList.length === 0 ? (
        <div className="rounded-xl bg-white border border-[#21172F]/12 p-10 text-center space-y-2">
          <p className="font-display text-lg font-semibold text-[#21172F]">No matching items found</p>
          <p className="text-sm text-[#25232B]/70">
            Try clearing your search or date filter to broaden the clue board.
          </p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {itemsList.map((item) => {
            const isMine = item.reporterId === currentUserId;
            return (
              <article
                key={item.id}
                className="rounded-xl bg-white border border-[#21172F]/12 overflow-hidden flex flex-col"
              >
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-44 object-cover bg-[#E8E1EE]"
                  />
                ) : (
                  <div className="w-full h-44 bg-[#21172F] text-[#F7F1E8] flex flex-col items-center justify-center p-4 text-center">
                    <Camera className="w-6 h-6 text-[#C7F36B] mb-1.5" />
                    <span className="text-xs text-[#E8E1EE]/80">{item.category}</span>
                  </div>
                )}

                <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#25232B]/65">
                      <span
                        className={
                          item.reportType === 'lost'
                            ? 'text-[#C24127] font-semibold'
                            : 'text-[#21172F] font-semibold'
                        }
                      >
                        {item.reportType === 'lost' ? 'Lost' : 'Found'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{item.incidentDate}</span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-[#21172F] leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-sm text-[#25232B]/75 line-clamp-2">{item.description}</p>
                    <p className="text-xs text-[#25232B]/65">
                      Colour: {item.color}
                      {item.brand ? ` · Brand: ${item.brand}` : ''}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[#21172F]/10 space-y-3">
                    <div className="flex items-center justify-between text-xs text-[#25232B]/70">
                      <span className="flex items-center gap-1.5 truncate">
                        <MapPin className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{item.locationText}</span>
                      </span>
                      <span className="capitalize font-medium">{item.status}</span>
                    </div>

                    {item.reportType === 'found' && !isMine && item.status !== 'recovered' && (
                      <button
                        type="button"
                        onClick={() => {
                          setClaimingItem(item);
                          setClaimError(null);
                        }}
                        className="w-full py-2 px-3 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold hover:bg-[#2D2140] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Claim & Verify Ownership</span>
                      </button>
                    )}

                    {item.reportType === 'lost' && !isMine && item.status !== 'recovered' && (
                      <button
                        type="button"
                        onClick={() => {
                          setFoundTargetItem(item);
                          setFoundLocation('');
                          setPrivateClue('');
                          setFoundNote('');
                          setFoundError(null);
                        }}
                        className="w-full py-2 px-3 rounded-lg bg-[#FF795E] text-[#21172F] text-xs font-semibold hover:bg-[#ff8d75] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <BellRing className="w-3.5 h-3.5" />
                        <span>I Found This Item</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Claim Modal */}
      {claimingItem && (
        <div className="fixed inset-0 z-50 bg-[#21172F]/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#F7F1E8] border border-[#21172F]/20 shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-mono text-[#25232B]/60">OPEN CLAIM CASE</p>
                <h2 className="font-display text-xl font-bold text-[#21172F] mt-0.5">
                  {claimingItem.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setClaimingItem(null)}
                className="p-1.5 rounded-lg hover:bg-[#E8E1EE] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {claimError && (
              <div className="rounded-lg bg-[#FF795E]/15 border border-[#FF795E] px-3 py-2 text-xs text-[#25232B]">
                {claimError}
              </div>
            )}

            <form onSubmit={handleOpenClaim} className="space-y-4">
              {myLostItems.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
                    Link one of your existing Lost Reports (optional)
                  </label>
                  <select
                    value={selectedLostId}
                    onChange={(e) => setSelectedLostId(e.target.value)}
                    className="w-full rounded-lg border border-[#21172F]/20 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Create a new claim note instead</option>
                    {myLostItems.map((li) => (
                      <option key={li.id} value={li.id}>
                        {li.title} ({li.incidentDate})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {!selectedLostId && (
                <div>
                  <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
                    Private clue only the real owner knows *
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={claimNote}
                    onChange={(e) => setClaimNote(e.target.value)}
                    placeholder="Describe contents, engraving, sticker, or damage only you would know..."
                    className="w-full rounded-lg border border-[#21172F]/20 bg-white px-3 py-2 text-sm"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setClaimingItem(null)}
                  className="px-4 py-2 rounded-lg border border-[#21172F]/20 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={claimBusy}
                  className="px-4 py-2 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold hover:bg-[#2D2140] disabled:opacity-60 cursor-pointer"
                >
                  {claimBusy ? 'Opening Case...' : 'Open Case & Verify'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Found-Item Notification Modal */}
      {foundTargetItem && (
        <div className="fixed inset-0 z-50 bg-[#21172F]/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#F7F1E8] border border-[#21172F]/20 shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-mono text-[#25232B]/60">NOTIFY LOST-ITEM OWNER</p>
                <h2 className="font-display text-xl font-bold text-[#21172F] mt-0.5">
                  I Found &ldquo;{foundTargetItem.title}&rdquo;
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setFoundTargetItem(null)}
                className="p-1.5 rounded-lg hover:bg-[#E8E1EE] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#25232B]/75 leading-relaxed">
              Submitting this opens a Case File and immediately notifies the owner (in-app and via registered contact alerts) to verify ownership.
            </p>

            {foundError && (
              <div className="rounded-lg bg-[#FF795E]/15 border border-[#FF795E] px-3 py-2 text-xs text-[#25232B]">
                {foundError}
              </div>
            )}

            <form onSubmit={handleReportFoundItem} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
                  Where You Found It *
                </label>
                <input
                  type="text"
                  required
                  value={foundLocation}
                  onChange={(e) => setFoundLocation(e.target.value)}
                  placeholder="e.g., Central Station Platform 2 bench"
                  className="w-full rounded-lg border border-[#21172F]/20 bg-white px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
                  Private Identifying Detail for Verification *
                </label>
                <textarea
                  required
                  rows={2}
                  value={privateClue}
                  onChange={(e) => setPrivateClue(e.target.value)}
                  placeholder="Detail only the real owner can confirm (stays hidden from public browse)..."
                  className="w-full rounded-lg border border-[#21172F]/20 bg-white px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
                  Notes for the Owner (optional)
                </label>
                <input
                  type="text"
                  value={foundNote}
                  onChange={(e) => setFoundNote(e.target.value)}
                  placeholder="e.g., Left at station security desk or safe for pickup"
                  className="w-full rounded-lg border border-[#21172F]/20 bg-white px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFoundTargetItem(null)}
                  className="px-4 py-2 rounded-lg border border-[#21172F]/20 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={foundBusy}
                  className="px-4 py-2 rounded-lg bg-[#FF795E] text-[#21172F] text-xs font-semibold hover:bg-[#ff8d75] disabled:opacity-60 cursor-pointer"
                >
                  {foundBusy ? 'Notifying Owner...' : 'Notify Owner & Open Case'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
