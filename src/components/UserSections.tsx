import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Bell, Camera, Check, Loader2, RefreshCw, Shield, User } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { MatchCaseDTO, NotificationDTO, ProfileDTO, PublicItemDTO } from '../shared/types.ts';

export const MyReportsView: React.FC<{
  onGoToMatches: () => void;
  onOpenCase?: (matchId: string) => void;
  onReportNew: (type: 'lost' | 'found') => void;
  onChanged?: () => void;
}> = ({ onGoToMatches, onOpenCase, onReportNew, onChanged }) => {
  const [items, setItems] = useState<PublicItemDTO[]>([]);
  const [matchesByItemId, setMatchesByItemId] = useState<Record<string, MatchCaseDTO[]>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadMine = async () => {
    setLoading(true);
    try {
      const [itemsRes, matchesRes] = await Promise.all([
        authFetch('/api/items?mine=true'),
        authFetch('/api/matches'),
      ]);
      const itemsData = await itemsRes.json().catch(() => ({}));
      const matchesData = await matchesRes.json().catch(() => ({}));

      if (itemsRes.ok) setItems(itemsData.items || []);
      if (matchesRes.ok) {
        const grouped: Record<string, MatchCaseDTO[]> = {};
        const matchList = (matchesData.matches || []) as MatchCaseDTO[];
        for (const m of matchList) {
          grouped[m.lostItem.id] = grouped[m.lostItem.id] || [];
          grouped[m.lostItem.id].push(m);
          grouped[m.foundItem.id] = grouped[m.foundItem.id] || [];
          grouped[m.foundItem.id].push(m);
        }
        for (const key of Object.keys(grouped)) {
          grouped[key].sort((a, b) => b.compatibilityScore - a.compatibilityScore);
        }
        setMatchesByItemId(grouped);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMine();
  }, []);

  const handleRescan = async (id: string) => {
    setBusyId(id);
    setNotice(null);
    try {
      const res = await authFetch(`/api/items/${id}/rescan`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Rescan failed.');
      if (data.aiWarning) {
        setNotice(data.aiWarning);
      } else {
        setNotice(
          data.matchesCreated > 0
            ? `Scout discovered ${data.matchesCreated} new match lead(s) and sent notifications!`
            : 'AI visual & matching scan completed—no new matches yet.',
        );
      }
      await loadMine();
      onChanged?.();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Rescan failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleArchive = async (item: PublicItemDTO) => {
    setBusyId(item.id);
    try {
      const next = item.status === 'archived' ? 'open' : 'archived';
      const res = await authFetch(`/api/items/${item.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      if (res.ok) await loadMine();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#21172F]">My Reports</h1>
          <p className="text-sm text-[#25232B]/75 mt-1">
            Manage your lost and found filings, re-run AI matching, or inspect linked case files.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onReportNew('lost')}
            className="px-4 py-2 rounded-lg bg-[#C7F36B] text-[#21172F] text-xs font-semibold cursor-pointer"
          >
            New Lost Report
          </button>
          <button
            type="button"
            onClick={() => onReportNew('found')}
            className="px-4 py-2 rounded-lg bg-[#21172F] text-[#F7F1E8] text-xs font-semibold cursor-pointer"
          >
            New Found Report
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl bg-[#E8E1EE] border border-[#21172F]/15 px-4 py-3 text-sm text-[#21172F] flex items-center justify-between gap-4">
          <span>{notice}</span>
          <button
            type="button"
            onClick={onGoToMatches}
            className="text-xs font-semibold underline cursor-pointer shrink-0"
          >
            View Matches
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-32 rounded-xl bg-[#E8E1EE]/60 animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl bg-white border border-[#21172F]/12 p-10 text-center space-y-2">
          <p className="font-display text-lg font-bold text-[#21172F]">No reports filed yet</p>
          <p className="text-sm text-[#25232B]/70">
            Submit a Lost or Found report and Scout will automatically catalogue clues and scan for matches.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((item) => {
            const linkedMatches = matchesByItemId[item.id] || [];
            const topMatch = linkedMatches[0];
            return (
              <article
                key={item.id}
                className="rounded-xl bg-white border border-[#21172F]/12 p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row gap-5 items-start sm:items-center justify-between">
                  <div className="flex items-start gap-4 min-w-0">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-20 h-20 rounded-lg object-cover border border-[#21172F]/10 shrink-0"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-lg bg-[#21172F] text-[#C7F36B] flex items-center justify-center shrink-0">
                        <Camera className="w-5 h-5" />
                      </div>
                    )}
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#25232B]/65">
                        <span className="font-semibold text-[#21172F] capitalize">{item.reportType}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{item.incidentDate}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize font-medium">{item.status}</span>
                      </div>
                      <h2 className="font-display text-lg font-bold text-[#21172F] truncate">
                        {item.title}
                      </h2>
                      <p className="text-xs text-[#25232B]/75 line-clamp-2">{item.description}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 shrink-0">
                    {item.status !== 'recovered' && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleRescan(item.id)}
                          className="px-3.5 py-2 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {busyId === item.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3.5 h-3.5" />
                          )}
                          <span>Re-run AI Scan</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleToggleArchive(item)}
                          className="px-3.5 py-2 rounded-lg border border-[#21172F]/20 text-xs font-semibold cursor-pointer hover:bg-[#E8E1EE]"
                        >
                          {item.status === 'archived' ? 'Reopen' : 'Archive'}
                        </button>
                      </>
                    )}
                    {item.status === 'matched' && (
                      <button
                        type="button"
                        onClick={() =>
                          topMatch && onOpenCase ? onOpenCase(topMatch.id) : onGoToMatches()
                        }
                        className="px-3.5 py-2 rounded-lg bg-[#C7F36B] text-[#21172F] text-xs font-semibold cursor-pointer"
                      >
                        View Case
                      </button>
                    )}
                  </div>
                </div>

                {linkedMatches.length > 0 && (
                  <div className="rounded-xl bg-[#F7F1E8]/85 border border-[#21172F]/12 p-3.5 space-y-2.5">
                    <p className="text-xs font-bold text-[#21172F]">
                      {item.reportType === 'lost'
                        ? `Matched Found Item${linkedMatches.length > 1 ? 's' : ''} (${linkedMatches.length})`
                        : `Matched Lost Item${linkedMatches.length > 1 ? 's' : ''} (${linkedMatches.length})`}
                    </p>
                    <div className="space-y-2">
                      {linkedMatches.map((m) => {
                        const counterpart = item.reportType === 'lost' ? m.foundItem : m.lostItem;
                        const counterpartLabel =
                          item.reportType === 'lost' ? 'Matched Found Item' : 'Matched Lost Item';
                        return (
                          <div
                            key={m.id}
                            className="rounded-lg bg-white border border-[#21172F]/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              {counterpart.imageUrl ? (
                                <img
                                  src={counterpart.imageUrl}
                                  alt={counterpart.title}
                                  referrerPolicy="no-referrer"
                                  className="w-14 h-14 rounded-lg object-cover border border-[#21172F]/10 shrink-0"
                                />
                              ) : (
                                <div className="w-14 h-14 rounded-lg bg-[#21172F] text-[#C7F36B] flex items-center justify-center shrink-0">
                                  <Camera className="w-4 h-4" />
                                </div>
                              )}
                              <div className="min-w-0 space-y-0.5">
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
                                <p className="text-xs text-[#25232B]/70 truncate">
                                  {counterpart.color}
                                  {counterpart.brand ? ` · ${counterpart.brand}` : ''} ·{' '}
                                  {counterpart.locationText} · {counterpart.incidentDate}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => (onOpenCase ? onOpenCase(m.id) : onGoToMatches())}
                              className="px-3.5 py-1.5 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#2D2140] cursor-pointer shrink-0"
                            >
                              <span>View Matched Item</span>
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const NotificationsView: React.FC<{
  onOpenCase: (matchId: string) => void;
  onChanged: () => void;
}> = ({ onOpenCase, onChanged }) => {
  const [list, setList] = useState<NotificationDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await authFetch('/api/notifications');
      const data = await res.json();
      if (res.ok) setList(data.notifications || []);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load();
    const timer = window.setInterval(() => {
      load(true);
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  const markRead = async (id: string) => {
    await authFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
    setList((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    onChanged();
  };

  const markAllRead = async () => {
    await authFetch('/api/notifications/read-all', { method: 'POST' });
    setList((prev) => prev.map((n) => ({ ...n, isRead: true })));
    onChanged();
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#21172F]">
            Notifications
          </h1>
          <p className="text-sm text-[#25232B]/75 mt-1">
            Real-time alerts for AI matches, matching percentages, verification updates, and recovered cases.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => load(true)}
            className="px-3.5 py-2 rounded-lg border border-[#21172F]/20 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#E8E1EE] cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {list.some((n) => !n.isRead) && (
            <button
              type="button"
              onClick={markAllRead}
              className="px-4 py-2 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Mark All Read</span>
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 rounded-xl bg-[#E8E1EE]/60 animate-pulse" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-xl bg-white border border-[#21172F]/12 p-10 text-center space-y-2">
          <Bell className="w-7 h-7 text-[#21172F]/50 mx-auto" />
          <p className="font-display text-lg font-bold text-[#21172F]">All caught up</p>
          <p className="text-sm text-[#25232B]/70">
            Scout will notify you here when new matches or verification updates arrive.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {list.map((n) => (
            <div
              key={n.id}
              className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                n.isRead
                  ? 'bg-white border-[#21172F]/10'
                  : 'bg-[#E8E1EE]/75 border-[#21172F]/30'
              }`}
            >
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#25232B]/65">
                  <span className="font-semibold text-[#21172F]">
                    {n.isRead ? 'Read' : 'Unread'}
                  </span>
                  {typeof n.compatibilityScore === 'number' && (
                    <span className="px-2 py-0.5 rounded bg-[#C7F36B] text-[#21172F] font-mono text-xs font-bold tabular-nums">
                      {n.compatibilityScore}% Match
                    </span>
                  )}
                  {n.caseNumber && (
                    <span className="font-mono text-[#21172F]/80">{n.caseNumber}</span>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {new Date(n.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-sm font-bold text-[#21172F]">{n.title}</p>
                <p className="text-sm text-[#25232B]/80">{n.message}</p>

                {n.matchedItem && (
                  <div className="mt-2 rounded-lg bg-[#F7F1E8]/90 border border-[#21172F]/12 p-2.5 flex items-center gap-3">
                    {n.matchedItem.imageUrl ? (
                      <img
                        src={n.matchedItem.imageUrl}
                        alt={n.matchedItem.title}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-md object-cover border border-[#21172F]/10 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-md bg-[#21172F] text-[#C7F36B] flex items-center justify-center shrink-0">
                        <Camera className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <span className="inline-block px-1.5 py-0.5 rounded bg-[#21172F] text-[#F7F1E8] text-[11px] font-semibold">
                        {n.matchedItem.reportType === 'found'
                          ? 'Matched Found Item'
                          : 'Matched Lost Item'}
                      </span>
                      <p className="text-xs font-bold text-[#21172F] truncate">
                        {n.matchedItem.title}
                      </p>
                      <p className="text-xs text-[#25232B]/70 truncate">
                        {n.matchedItem.color} · {n.matchedItem.locationText} ·{' '}
                        {n.matchedItem.incidentDate}
                      </p>
                    </div>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {n.matchId && (
                  <a
                    href={n.matchUrl || `/?match=${n.matchId}`}
                    onClick={(e) => {
                      e.preventDefault();
                      if (!n.isRead) markRead(n.id);
                      onOpenCase(n.matchId!);
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#2D2140] cursor-pointer"
                  >
                    <span>View Match</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                )}
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => markRead(n.id)}
                    className="px-3 py-1.5 rounded-lg border border-[#21172F]/20 text-xs font-semibold cursor-pointer"
                  >
                    Mark Read
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const ProfileView: React.FC<{
  profile: ProfileDTO;
  onUpdated: (p: ProfileDTO) => void;
  onLogout: () => void | Promise<void>;
  loggingOut?: boolean;
}> = ({ profile, onUpdated, onLogout, loggingOut = false }) => {
  const [fullName, setFullName] = useState(profile.fullName);
  const [phoneNumber, setPhoneNumber] = useState(profile.phoneNumber || '');
  const [phoneHint, setPhoneHint] = useState(profile.phoneHint);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setFullName(profile.fullName);
    setPhoneNumber(profile.phoneNumber || '');
    setPhoneHint(profile.phoneHint);
  }, [profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedMsg(null);
    if (phoneNumber.trim().replace(/\D/g, '').length < 7) {
      setErrorMsg('Please enter a valid phone number (at least 7 digits).');
      return;
    }
    setSaving(true);
    try {
      const res = await authFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ fullName, phoneNumber: phoneNumber.trim(), phoneHint }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update profile.');
      }
      if (data.profile) {
        onUpdated(data.profile);
        setSavedMsg('Profile saved.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#21172F]">Profile & Account</h1>
        <p className="text-sm text-[#25232B]/75 mt-1">
          Manage your display details and alert phone number. Private contact details are never shared publicly.
        </p>
      </div>

      <div className="rounded-xl bg-white border border-[#21172F]/12 p-6 space-y-6">
        <div className="flex items-center gap-4 border-b border-[#21172F]/10 pb-5">
          {profile.avatarUrl ? (
            <img
              src={profile.avatarUrl}
              alt={profile.fullName}
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-full object-cover border border-[#21172F]/15"
            />
          ) : (
            <div className="w-14 h-14 rounded-full bg-[#21172F] text-[#C7F36B] flex items-center justify-center">
              <User className="w-6 h-6" />
            </div>
          )}
          <div>
            <p className="font-display text-lg font-bold text-[#21172F]">{profile.fullName}</p>
            <p className="text-xs text-[#25232B]/70">{profile.email}</p>
            <p className="text-xs font-mono text-[#21172F] mt-1 inline-flex items-center gap-1">
              <Shield className="w-3.5 h-3.5" />
              <span className="capitalize">Role: {profile.role}</span>
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#21172F] mb-1.5">Display Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
              Phone Number (for Found-Item Alerts, private) *
            </label>
            <input
              type="tel"
              required
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="+1 555 234 5678"
              className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#21172F] mb-1.5">
              Safe Handover Preference (internal only)
            </label>
            <input
              type="text"
              value={phoneHint}
              onChange={(e) => setPhoneHint(e.target.value)}
              placeholder="e.g., Prefer weekday afternoons at Central Station desk"
              className="w-full rounded-lg border border-[#21172F]/20 bg-[#F7F1E8]/50 px-3.5 py-2.5 text-sm"
            />
          </div>

          {errorMsg && <p className="text-xs font-semibold text-[#C24127]">{errorMsg}</p>}
          {savedMsg && <p className="text-xs font-semibold text-[#21172F]">{savedMsg}</p>}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-lg bg-[#21172F] text-[#C7F36B] text-sm font-semibold hover:bg-[#2D2140] cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
            <button
              type="button"
              disabled={loggingOut}
              onClick={onLogout}
              className="px-5 py-2.5 rounded-lg border border-[#FF795E] text-[#C24127] text-sm font-semibold hover:bg-[#FF795E]/10 cursor-pointer disabled:opacity-60"
            >
              {loggingOut ? 'Signing Out...' : 'Sign Out'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
