import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  FolderKanban,
  Loader2,
  LogOut,
  Package,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { MatchCaseDTO, ProfileDTO, PublicItemDTO } from '../shared/types.ts';

type AdminTab =
  | 'overview'
  | 'users'
  | 'lost'
  | 'found'
  | 'matches'
  | 'verifications'
  | 'cases'
  | 'recovery'
  | 'moderation'
  | 'analytics';

interface WorkflowLog {
  id: string;
  agentName: string;
  itemId: string | null;
  matchId: string | null;
  status: string;
  summary: string;
  createdAt: string;
}

export const AdminPortal: React.FC<{
  profile: ProfileDTO;
  onExitAdmin: () => void;
  onLogout: () => void | Promise<void>;
  loggingOut?: boolean;
}> = ({ profile, onExitAdmin, onLogout, loggingOut = false }) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [users, setUsers] = useState<ProfileDTO[]>([]);
  const [items, setItems] = useState<PublicItemDTO[]>([]);
  const [matches, setMatches] = useState<MatchCaseDTO[]>([]);
  const [logs, setLogs] = useState<WorkflowLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reasonDrafts, setReasonDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadOverview = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/admin/overview');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load admin overview.');
      setUsers(data.users || []);
      setItems(data.items || []);
      setMatches(data.matches || []);
      setLogs(data.logs || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin load error.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const handleToggleSuspend = async (target: ProfileDTO) => {
    setBusyId(target.id);
    try {
      const res = await authFetch(`/api/admin/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isSuspended: !target.isSuspended }),
      });
      if (res.ok) await loadOverview();
    } finally {
      setBusyId(null);
    }
  };

  const handleModerateItem = async (
    itemId: string,
    moderationStatus: 'approved' | 'flagged' | 'removed',
  ) => {
    setBusyId(itemId);
    try {
      const res = await authFetch(`/api/admin/items/${itemId}/moderate`, {
        method: 'PATCH',
        body: JSON.stringify({
          moderationStatus,
          moderationNotes: reasonDrafts[itemId] || `Set to ${moderationStatus} by admin.`,
        }),
      });
      if (res.ok) await loadOverview();
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewCase = async (matchId: string, decision: 'approve' | 'reject') => {
    const reason = (reasonDrafts[matchId] || '').trim();
    if (!reason) {
      setError('Please enter a brief review reason before approving or rejecting a verification.');
      return;
    }
    setBusyId(matchId);
    setError(null);
    try {
      const res = await authFetch(`/api/admin/cases/${matchId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Review failed.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review error.');
    } finally {
      setBusyId(null);
    }
  };

  const lostItems = items.filter((i) => i.reportType === 'lost');
  const foundItems = items.filter((i) => i.reportType === 'found');
  const pendingReviews = matches.filter((m) =>
    ['ai_passed', 'escalated', 'questions_ready', 'pending'].includes(m.verificationStatus),
  );
  const recoveryCases = matches.filter(
    (m) => m.verificationStatus === 'approved' || m.recoveryStatus !== 'not_started',
  );

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <Activity className="w-4 h-4" /> },
    { id: 'users', label: 'User Management', icon: <Users className="w-4 h-4" /> },
    { id: 'lost', label: 'Lost Reports', icon: <Package className="w-4 h-4" /> },
    { id: 'found', label: 'Found Reports', icon: <Package className="w-4 h-4" /> },
    { id: 'matches', label: 'AI Matches', icon: <Search className="w-4 h-4" /> },
    { id: 'verifications', label: 'Verification Reviews', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'cases', label: 'Case Files', icon: <FolderKanban className="w-4 h-4" /> },
    { id: 'recovery', label: 'Recovery Management', icon: <CheckCircle2 className="w-4 h-4" /> },
    { id: 'moderation', label: 'Report Moderation', icon: <ShieldAlert className="w-4 h-4" /> },
    { id: 'analytics', label: 'Analytics & AI Logs', icon: <BarChart3 className="w-4 h-4" /> },
  ];

  const categoryCounts = items.reduce<Record<string, number>>((acc, item) => {
    acc[item.category] = (acc[item.category] || 0) + 1;
    return acc;
  }, {});

  return (
    <div className="min-h-screen bg-[#F7F1E8] text-[#25232B] flex flex-col lg:flex-row">
      {/* Admin Sidebar */}
      <aside className="lg:w-[270px] bg-[#21172F] text-[#F7F1E8] p-5 flex flex-col justify-between shrink-0">
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="font-display text-lg font-bold text-[#F7F1E8]">FindIt AI</p>
              <p className="text-xs text-[#C7F36B]">Admin Console</p>
            </div>
            <button
              type="button"
              onClick={onExitAdmin}
              className="text-xs px-2.5 py-1 rounded-md border border-white/20 text-[#E8E1EE] hover:bg-white/10 cursor-pointer"
            >
              User View
            </button>
          </div>

          <nav className="space-y-1">
            {navItems.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => setTab(n.id)}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  tab === n.id
                    ? 'bg-[#C7F36B] text-[#21172F] font-semibold'
                    : 'text-[#E8E1EE]/85 hover:bg-white/10'
                }`}
              >
                {n.icon}
                <span className="truncate">{n.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="pt-6 border-t border-white/10 space-y-3">
          <div className="text-xs">
            <p className="font-semibold text-[#F7F1E8] truncate">{profile.fullName}</p>
            <p className="text-[#E8E1EE]/65 truncate">{profile.email}</p>
          </div>
          <button
            type="button"
            disabled={loggingOut}
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold border border-[#FF795E]/35 text-[#FF795E] hover:bg-[#FF795E] hover:text-[#21172F] transition-colors cursor-pointer disabled:opacity-60"
          >
            {loggingOut ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
            <span>{loggingOut ? 'Signing Out...' : 'Logout'}</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-6 lg:p-8 max-w-6xl space-y-6">
        {error && (
          <div className="rounded-xl bg-[#FF795E]/15 border border-[#FF795E] px-4 py-3 text-sm text-[#25232B]">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid sm:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-xl bg-[#E8E1EE]/60 animate-pulse" />
            ))}
          </div>
        ) : (
          <>
            {tab === 'overview' && (
              <div className="space-y-6">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#21172F]">
                    Administrator Overview
                  </h1>
                  <p className="text-sm text-[#25232B]/75 mt-1">
                    Live database metrics, escalated verification queue, and AI workflow audit trail.
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="rounded-xl bg-white border border-[#21172F]/12 p-5">
                    <p className="text-xs text-[#25232B]/65">Registered Users</p>
                    <p className="font-display text-2xl font-bold tabular-nums text-[#21172F] mt-1">
                      {users.length}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white border border-[#21172F]/12 p-5">
                    <p className="text-xs text-[#25232B]/65">Total Reports (Lost / Found)</p>
                    <p className="font-display text-2xl font-bold tabular-nums text-[#21172F] mt-1">
                      {lostItems.length} / {foundItems.length}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white border border-[#21172F]/12 p-5">
                    <p className="text-xs text-[#25232B]/65">Reviews Needed</p>
                    <p className="font-display text-2xl font-bold tabular-nums text-[#C24127] mt-1">
                      {pendingReviews.length}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white border border-[#21172F]/12 p-5">
                    <p className="text-xs text-[#25232B]/65">Recovered Cases</p>
                    <p className="font-display text-2xl font-bold tabular-nums text-[#21172F] mt-1">
                      {matches.filter((m) => m.recoveryStatus === 'recovered').length}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl bg-white border border-[#21172F]/12 p-5 space-y-3">
                  <h2 className="font-display text-lg font-bold text-[#21172F]">
                    Recent AI Agent Workflow Logs
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#21172F]/10 text-[#25232B]/65">
                        <tr>
                          <th className="py-2 pr-4">Agent</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 pr-4">Summary</th>
                          <th className="py-2 text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#21172F]/8">
                        {logs.slice(0, 10).map((log) => (
                          <tr key={log.id} className="h-10">
                            <td className="py-2 pr-4 font-mono font-semibold text-[#21172F]">
                              {log.agentName}
                            </td>
                            <td className="py-2 pr-4 capitalize">{log.status}</td>
                            <td className="py-2 pr-4 text-[#25232B]/80">{log.summary}</td>
                            <td className="py-2 text-right font-mono tabular-nums text-[#25232B]/60">
                              {new Date(log.createdAt).toLocaleTimeString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {tab === 'users' && (
              <div className="space-y-4">
                <h1 className="font-display text-2xl font-bold text-[#21172F]">User Management</h1>
                <div className="rounded-xl bg-white border border-[#21172F]/12 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#21172F]/10 text-xs text-[#25232B]/65">
                      <tr>
                        <th className="p-4">Name</th>
                        <th className="p-4">Email</th>
                        <th className="p-4">Role</th>
                        <th className="p-4">Status</th>
                        <th className="p-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#21172F]/8">
                      {users.map((u) => (
                        <tr key={u.id}>
                          <td className="p-4 font-semibold text-[#21172F]">{u.fullName}</td>
                          <td className="p-4 text-xs">{u.email}</td>
                          <td className="p-4 text-xs font-mono uppercase">{u.role}</td>
                          <td className="p-4 text-xs">
                            {u.isSuspended ? 'Suspended' : 'Active'}
                          </td>
                          <td className="p-4 text-right">
                            {u.id !== profile.id && (
                              <button
                                type="button"
                                disabled={busyId === u.id}
                                onClick={() => handleToggleSuspend(u)}
                                className="px-3 py-1.5 rounded-lg border border-[#21172F]/20 text-xs font-semibold hover:bg-[#E8E1EE] cursor-pointer"
                              >
                                {u.isSuspended ? 'Reactivate' : 'Suspend'}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {(tab === 'lost' || tab === 'found' || tab === 'moderation') && (
              <div className="space-y-4">
                <h1 className="font-display text-2xl font-bold text-[#21172F]">
                  {tab === 'lost'
                    ? 'Lost Reports'
                    : tab === 'found'
                      ? 'Found Reports'
                      : 'Report Moderation'}
                </h1>
                <div className="space-y-3">
                  {(tab === 'lost' ? lostItems : tab === 'found' ? foundItems : items).map(
                    (item) => (
                      <div
                        key={item.id}
                        className="rounded-xl bg-white border border-[#21172F]/12 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                      >
                        <div className="space-y-1">
                          <div className="text-xs text-[#25232B]/65 flex flex-wrap gap-2">
                            <span className="font-semibold text-[#21172F] uppercase">
                              {item.reportType}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{item.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>By {item.reporterName}</span>
                            <span aria-hidden="true">·</span>
                            <span>Moderation: {item.moderationStatus}</span>
                          </div>
                          <p className="font-display font-bold text-[#21172F]">{item.title}</p>
                          <p className="text-xs text-[#25232B]/75">{item.locationText}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            placeholder="Moderation note..."
                            value={reasonDrafts[item.id] || ''}
                            onChange={(e) =>
                              setReasonDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            className="rounded-lg border border-[#21172F]/20 px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleModerateItem(item.id, 'approved')}
                            className="px-3 py-1.5 rounded-lg bg-[#C7F36B] text-[#21172F] text-xs font-semibold cursor-pointer"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleModerateItem(item.id, 'flagged')}
                            className="px-3 py-1.5 rounded-lg border border-[#FF795E] text-[#C24127] text-xs font-semibold cursor-pointer"
                          >
                            Flag
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleModerateItem(item.id, 'removed')}
                            className="px-3 py-1.5 rounded-lg bg-[#21172F] text-[#F7F1E8] text-xs font-semibold cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ),
                  )}
                </div>
              </div>
            )}

            {(tab === 'verifications' || tab === 'matches' || tab === 'cases' || tab === 'recovery') && (
              <div className="space-y-4">
                <h1 className="font-display text-2xl font-bold text-[#21172F]">
                  {tab === 'verifications'
                    ? 'Verification Reviews & Disputed Claims'
                    : tab === 'matches'
                      ? 'All AI Matches'
                      : tab === 'cases'
                        ? 'All Case Files'
                        : 'Recovery Management'}
                </h1>

                {(tab === 'verifications'
                  ? pendingReviews
                  : tab === 'recovery'
                    ? recoveryCases
                    : matches
                ).map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl bg-white border border-[#21172F]/12 p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#21172F]/10 pb-3">
                      <div className="text-xs font-mono text-[#25232B]/70 flex flex-wrap gap-2">
                        <span className="font-semibold text-[#21172F]">{m.caseNumber}</span>
                        <span aria-hidden="true">·</span>
                        <span>Score: {m.compatibilityScore}%</span>
                        <span aria-hidden="true">·</span>
                        <span>Verification: {m.verificationStatus}</span>
                        <span aria-hidden="true">·</span>
                        <span>Recovery: {m.recoveryStatus}</span>
                      </div>
                    </div>

                    <div className="grid md:grid-cols-2 gap-4 text-xs">
                      <div className="rounded-lg bg-[#F7F1E8] p-3 space-y-1">
                        <p className="font-semibold text-[#C24127]">
                          Lost: {m.lostItem.title} ({m.lostItem.reporterName})
                        </p>
                        <p className="text-[#25232B]/80">
                          Private Clue: {m.lostItem.privateDetails || 'N/A'}
                        </p>
                      </div>
                      <div className="rounded-lg bg-[#F7F1E8] p-3 space-y-1">
                        <p className="font-semibold text-[#21172F]">
                          Found: {m.foundItem.title} ({m.foundItem.reporterName})
                        </p>
                        <p className="text-[#25232B]/80">
                          Private Clue: {m.foundItem.privateDetails || 'N/A'}
                        </p>
                      </div>
                    </div>

                    {m.verification?.latestEvaluation && (
                      <div className="rounded-lg bg-[#E8E1EE]/70 p-3 text-xs space-y-1">
                        <p className="font-semibold text-[#21172F]">
                          Claimant AI Evaluation: {m.verification.latestEvaluation.verdict} (
                          {m.verification.latestEvaluation.confidence}%)
                        </p>
                        <p>{m.verification.latestEvaluation.reasoning}</p>
                      </div>
                    )}

                    {['pending', 'questions_ready', 'ai_passed', 'escalated'].includes(
                      m.verificationStatus,
                    ) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          placeholder="Required admin review reason..."
                          value={reasonDrafts[m.id] || ''}
                          onChange={(e) =>
                            setReasonDrafts((prev) => ({ ...prev, [m.id]: e.target.value }))
                          }
                          className="flex-1 min-w-[220px] rounded-lg border border-[#21172F]/20 px-3 py-2 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() => handleReviewCase(m.id, 'approve')}
                          className="px-4 py-2 rounded-lg bg-[#C7F36B] text-[#21172F] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve Verification</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() => handleReviewCase(m.id, 'reject')}
                          className="px-4 py-2 rounded-lg bg-[#FF795E] text-[#21172F] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject Claim</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {tab === 'analytics' && (
              <div className="space-y-6">
                <h1 className="font-display text-2xl font-bold text-[#21172F]">
                  Platform Analytics & AI Workflow History
                </h1>
                <div className="rounded-xl bg-white border border-[#21172F]/12 p-5 space-y-3">
                  <h2 className="font-display text-lg font-bold text-[#21172F]">
                    Reports by Category
                  </h2>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {Object.entries(categoryCounts).map(([cat, count]) => (
                      <div
                        key={cat}
                        className="flex items-center justify-between rounded-lg bg-[#F7F1E8] px-4 py-2.5 text-sm"
                      >
                        <span>{cat}</span>
                        <span className="font-mono font-bold tabular-nums text-[#21172F]">
                          {count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl bg-white border border-[#21172F]/12 p-5 space-y-3">
                  <h2 className="font-display text-lg font-bold text-[#21172F]">
                    Complete AI Agent Audit Trail
                  </h2>
                  <div className="space-y-2 text-xs">
                    {logs.map((log) => (
                      <div
                        key={log.id}
                        className="flex flex-wrap items-center justify-between gap-2 border-b border-[#21172F]/8 pb-2"
                      >
                        <div>
                          <span className="font-mono font-semibold text-[#21172F]">
                            {log.agentName}
                          </span>{' '}
                          <span className="text-[#25232B]/75">— {log.summary}</span>
                        </div>
                        <span className="font-mono tabular-nums text-[#25232B]/55">
                          {new Date(log.createdAt).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};
