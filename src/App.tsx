import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  Bell,
  FilePlus2,
  FolderKanban,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  PackageSearch,
  Phone,
  Search,
  Shield,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { AdminPortal } from './components/AdminPortal.tsx';
import { AskScoutDrawer } from './components/AskScoutDrawer.tsx';
import { BrowseItemsView } from './components/BrowseItemsView.tsx';
import { ItemFormView } from './components/ItemFormView.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { MatchesAndCasesView } from './components/MatchesAndCasesView.tsx';
import { SCOUT_ART, ScoutAvatar, ScoutSpeechBanner } from './components/ScoutMascot.tsx';
import { MyReportsView, NotificationsView, ProfileView } from './components/UserSections.tsx';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase.ts';
import type { DashboardStatsDTO, ProfileDTO } from './shared/types.ts';

type PortalTab =
  | 'dashboard'
  | 'report-lost'
  | 'report-found'
  | 'browse'
  | 'matches'
  | 'my-reports'
  | 'cases'
  | 'notifications'
  | 'profile';

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [profile, setProfile] = useState<ProfileDTO | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'landing' | 'portal' | 'admin'>('landing');
  const [activeTab, setActiveTab] = useState<PortalTab>('dashboard');
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [stats, setStats] = useState<DashboardStatsDTO | null>(null);
  const [mySummary, setMySummary] = useState<{
    myReportsCount: number;
    myMatchesCount: number;
    myRecoveredCount: number;
  } | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);

  const [signInIntent, setSignInIntent] = useState<'lost' | 'found' | 'browse' | 'portal' | null>(null);
  const [signInPhone, setSignInPhone] = useState('');
  const [signInModalError, setSignInModalError] = useState<string | null>(null);

  const [requiredPhoneInput, setRequiredPhoneInput] = useState('');
  const [requiredPhoneError, setRequiredPhoneError] = useState<string | null>(null);
  const [savingRequiredPhone, setSavingRequiredPhone] = useState(false);

  const syncProfileAndDashboard = async (isBackgroundRefresh = false) => {
    try {
      const [meRes, dashRes] = await Promise.all([
        authFetch('/api/me'),
        authFetch('/api/dashboard'),
      ]);
      if (meRes.ok) {
        const meData = await meRes.json();
        setProfile(meData.profile);
        setAuthError(null);
      } else {
        const err = await meRes.json().catch(() => ({}));
        setAuthError(err.error || 'Could not load profile.');
      }
      if (dashRes.ok) {
        const dashData = await dashRes.json();
        setStats(dashData.stats);
        setMySummary(dashData.mySummary);
      }
    } catch (err) {
      if (!isBackgroundRefresh) {
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Unable to reach FindIt AI server right now. Please try again.',
        );
      }
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        await syncProfileAndDashboard();
        if (typeof window !== 'undefined') {
          const matchParam = new URLSearchParams(window.location.search).get('match');
          if (matchParam) {
            setSelectedCaseId(matchParam);
            setActiveTab('cases');
            setViewMode('portal');
          }
        }
      } else {
        setProfile(null);
        setStats(null);
        setMySummary(null);
        setSelectedCaseId(null);
        setActiveTab('dashboard');
        setViewMode('landing');
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    const onFocus = () => {
      syncProfileAndDashboard(true);
    };
    window.addEventListener('focus', onFocus);
    const intervalId = window.setInterval(() => {
      syncProfileAndDashboard(true);
    }, 15000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(intervalId);
    };
  }, [firebaseUser]);

  const handleSignIn = async (intent?: 'lost' | 'found' | 'browse' | 'portal') => {
    setAuthError(null);
    setSignInModalError(null);
    setSignInIntent(intent || 'portal');
  };

  const handleSubmitPhoneAndSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = signInPhone.trim();
    if (cleaned.replace(/\D/g, '').length < 7) {
      setSignInModalError('Please enter a valid phone number (at least 7 digits) first.');
      return;
    }

    const intent = signInIntent || 'portal';
    setSignInModalError(null);
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signInWithGoogle();
      const saveRes = await authFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ phoneNumber: cleaned }),
      });
      if (!saveRes.ok) {
        const errData = await saveRes.json().catch(() => ({}));
        throw new Error(errData.error || 'Could not save your phone number.');
      }
      await syncProfileAndDashboard();
      setSignInIntent(null);
      setSignInPhone('');
      setViewMode('portal');
      if (intent === 'lost') setActiveTab('report-lost');
      else if (intent === 'found') setActiveTab('report-found');
      else if (intent === 'browse') setActiveTab('browse');
      else setActiveTab('dashboard');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in was cancelled or failed.';
      setSignInModalError(msg);
      setAuthError(msg);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSaveRequiredPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = requiredPhoneInput.trim();
    if (cleaned.replace(/\D/g, '').length < 7) {
      setRequiredPhoneError('Please enter a valid phone number (at least 7 digits).');
      return;
    }
    setRequiredPhoneError(null);
    setSavingRequiredPhone(true);
    try {
      const res = await authFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ phoneNumber: cleaned }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save phone number.');
      }
      if (data.profile) {
        setProfile(data.profile);
      } else {
        await syncProfileAndDashboard();
      }
      setRequiredPhoneInput('');
    } catch (err) {
      setRequiredPhoneError(err instanceof Error ? err.message : 'Failed to save phone number.');
    } finally {
      setSavingRequiredPhone(false);
    }
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logOut();
    } catch (err) {
      console.error('Sign out error:', err);
    } finally {
      setFirebaseUser(null);
      setProfile(null);
      setStats(null);
      setMySummary(null);
      setSelectedCaseId(null);
      setActiveTab('dashboard');
      setMobileMenuOpen(false);
      setAuthError(null);
      setViewMode('landing');
      if (typeof window !== 'undefined') {
        if (window.location.pathname !== '/' || window.location.hash) {
          window.history.replaceState(null, '', '/');
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      setLoggingOut(false);
    }
  };

  const handleLaunchWalletDemo = async () => {
    setDemoBusy(true);
    try {
      const res = await authFetch('/api/demo/launch-wallet-journey', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.caseFile) {
        await syncProfileAndDashboard();
        setSelectedCaseId(data.caseFile.id);
        setActiveTab('cases');
      }
    } finally {
      setDemoBusy(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#21172F] text-[#F7F1E8] flex flex-col items-center justify-center gap-4">
        <ScoutAvatar expression="curious" size={72} />
        <p className="text-sm font-medium text-[#E8E1EE]">Loading FindIt AI...</p>
      </div>
    );
  }

  const signInPhoneModal = signInIntent ? (
    <div className="fixed inset-0 z-50 bg-[#21172F]/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#F7F1E8] text-[#25232B] border border-[#21172F]/20 shadow-2xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <ScoutAvatar expression="curious" size={48} />
            <div>
              <p className="text-xs font-mono text-[#25232B]/65">STEP 1 OF SIGN-IN</p>
              <h2 className="font-display text-xl font-bold text-[#21172F]">
                Enter Your Phone Number
              </h2>
            </div>
          </div>
          <button
            type="button"
            disabled={authBusy}
            onClick={() => {
              setSignInIntent(null);
              setSignInModalError(null);
            }}
            className="p-1.5 rounded-lg hover:bg-[#E8E1EE] cursor-pointer disabled:opacity-50"
            aria-label="Close sign-in modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-[#25232B]/80 leading-relaxed">
          We collect your phone number first so FindIt AI can alert you right away if someone finds an item you reported lost. Your number stays private and is never shown publicly.
        </p>

        {signInModalError && (
          <div className="rounded-lg bg-[#FF795E]/15 border border-[#FF795E] px-3.5 py-2.5 text-xs font-medium text-[#21172F]">
            {signInModalError}
          </div>
        )}

        <form onSubmit={handleSubmitPhoneAndSignIn} className="space-y-4">
          <div>
            <label
              htmlFor="signin-phone-input"
              className="block text-xs font-semibold text-[#21172F] mb-1.5"
            >
              Mobile Phone Number *
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-[#25232B]/50 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="signin-phone-input"
                type="tel"
                required
                autoFocus
                value={signInPhone}
                onChange={(e) => setSignInPhone(e.target.value)}
                placeholder="+1 555 234 5678"
                className="w-full rounded-lg border border-[#21172F]/25 bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#21172F] focus:border-[#21172F] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={authBusy}
              onClick={() => {
                setSignInIntent(null);
                setSignInModalError(null);
              }}
              className="px-4 py-2.5 rounded-lg border border-[#21172F]/20 text-xs font-semibold hover:bg-[#E8E1EE] cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={authBusy}
              className="px-5 py-2.5 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold hover:bg-[#2D2140] inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {authBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{authBusy ? 'Signing In...' : 'Continue with Google'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  ) : null;

  if (viewMode === 'landing' || !firebaseUser || !profile) {
    return (
      <>
        {authError && (
          <div className="bg-[#FF795E] text-[#21172F] px-6 py-2.5 text-xs font-semibold text-center">
            {authError}
          </div>
        )}
        <LandingPage
          isSignedIn={Boolean(firebaseUser && profile)}
          authBusy={authBusy}
          loggingOut={loggingOut}
          onSignIn={handleSignIn}
          onLogout={handleLogout}
          onEnterPortal={(tab) => {
            setViewMode('portal');
            if (tab) setActiveTab(tab);
          }}
        />
        {signInPhoneModal}
        <AskScoutDrawer isSignedIn={Boolean(firebaseUser)} />
      </>
    );
  }

  if (!profile.phoneNumber?.trim()) {
    return (
      <div className="min-h-screen bg-[#21172F] text-[#F7F1E8] flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-[#F7F1E8] text-[#25232B] border border-white/15 shadow-2xl p-6 space-y-5">
          <div className="flex items-center gap-3">
            <ScoutAvatar expression="curious" size={52} />
            <div>
              <p className="text-xs font-mono text-[#25232B]/65">ACCOUNT ALERT SETUP</p>
              <h1 className="font-display text-xl font-bold text-[#21172F]">
                Add Your Phone Number
              </h1>
            </div>
          </div>

          <p className="text-sm text-[#25232B]/80 leading-relaxed">
            Welcome, {profile.fullName}. Please register your phone number so FindIt AI can notify you immediately whenever a lost item is found. It is kept private and never displayed publicly.
          </p>

          {requiredPhoneError && (
            <div className="rounded-lg bg-[#FF795E]/15 border border-[#FF795E] px-3.5 py-2.5 text-xs font-medium text-[#21172F]">
              {requiredPhoneError}
            </div>
          )}

          <form onSubmit={handleSaveRequiredPhone} className="space-y-4">
            <div>
              <label
                htmlFor="required-phone-input"
                className="block text-xs font-semibold text-[#21172F] mb-1.5"
              >
                Mobile Phone Number *
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-[#25232B]/50 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="required-phone-input"
                  type="tel"
                  required
                  autoFocus
                  value={requiredPhoneInput}
                  onChange={(e) => setRequiredPhoneInput(e.target.value)}
                  placeholder="+1 555 234 5678"
                  className="w-full rounded-lg border border-[#21172F]/25 bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#21172F] focus:border-[#21172F] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={savingRequiredPhone || loggingOut}
                onClick={handleLogout}
                className="px-4 py-2.5 rounded-lg border border-[#FF795E] text-[#C24127] text-xs font-semibold hover:bg-[#FF795E]/10 cursor-pointer disabled:opacity-50"
              >
                {loggingOut ? 'Signing Out...' : 'Logout'}
              </button>
              <button
                type="submit"
                disabled={savingRequiredPhone}
                className="px-5 py-2.5 rounded-lg bg-[#21172F] text-[#C7F36B] text-xs font-semibold hover:bg-[#2D2140] inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {savingRequiredPhone && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{savingRequiredPhone ? 'Saving...' : 'Save & Continue'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  if (viewMode === 'admin' && profile?.role === 'admin') {
    return (
      <>
        <AdminPortal
          profile={profile}
          onExitAdmin={() => setViewMode('portal')}
          onLogout={handleLogout}
          loggingOut={loggingOut}
        />
        <AskScoutDrawer isSignedIn={Boolean(firebaseUser)} />
      </>
    );
  }

  const sidebarItems: Array<{
    id: PortalTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'report-lost', label: 'Report Lost', icon: <FilePlus2 className="w-4 h-4" /> },
    { id: 'report-found', label: 'Report Found', icon: <FilePlus2 className="w-4 h-4" /> },
    { id: 'browse', label: 'Browse Items', icon: <PackageSearch className="w-4 h-4" /> },
    { id: 'matches', label: 'AI Matches', icon: <Search className="w-4 h-4" /> },
    { id: 'my-reports', label: 'My Reports', icon: <FolderKanban className="w-4 h-4" /> },
    { id: 'cases', label: 'Case Files', icon: <FolderKanban className="w-4 h-4" /> },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: <Bell className="w-4 h-4" />,
      badge: stats?.unreadNotifications || 0,
    },
    { id: 'profile', label: 'Profile', icon: <User className="w-4 h-4" /> },
  ];

  const selectPortalTab = (tab: PortalTab) => {
    setActiveTab(tab);
    if (tab !== 'cases' && tab !== 'matches') {
      setSelectedCaseId(null);
      if (typeof window !== 'undefined' && window.location.search) {
        window.history.replaceState(null, '', '/');
      }
    }
    setMobileMenuOpen(false);
    syncProfileAndDashboard();
  };

  return (
    <div className="min-h-screen bg-[#F7F1E8] text-[#25232B] flex flex-col lg:flex-row">
      {/* Mobile Header */}
      <div className="lg:hidden bg-[#21172F] text-[#F7F1E8] px-4 py-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setViewMode('landing')}
          className="font-display text-lg font-bold cursor-pointer"
        >
          FindIt AI
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
          aria-label="Toggle navigation"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Responsive Sidebar */}
      <aside
        className={`${
          mobileMenuOpen ? 'flex' : 'hidden'
        } lg:flex lg:w-[260px] bg-[#21172F] text-[#F7F1E8] p-5 flex-col justify-between shrink-0`}
      >
        <div className="space-y-6">
          <div className="hidden lg:flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setViewMode('landing')}
              className="font-display text-xl font-bold text-[#F7F1E8] cursor-pointer"
            >
              FindIt AI
            </button>
            {profile.role === 'admin' && (
              <button
                type="button"
                onClick={() => setViewMode('admin')}
                className="text-xs px-2.5 py-1 rounded-md bg-[#C7F36B] text-[#21172F] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Shield className="w-3 h-3" />
                <span>Admin</span>
              </button>
            )}
          </div>

          <nav className="space-y-1">
            {sidebarItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectPortalTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  activeTab === item.id
                    ? 'bg-[#C7F36B] text-[#21172F] font-semibold'
                    : 'text-[#E8E1EE]/85 hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-3 truncate">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge != null && item.badge > 0 && (
                  <span className="font-mono text-xs tabular-nums px-1.5 py-0.5 rounded bg-[#FF795E] text-[#21172F] font-bold">
                    {item.badge}
                  </span>
                )}
              </button>
            ))}

            {profile.role === 'admin' && (
              <button
                type="button"
                onClick={() => setViewMode('admin')}
                className="lg:hidden w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-semibold text-[#C7F36B] hover:bg-white/10 cursor-pointer"
              >
                <Shield className="w-4 h-4" />
                <span>Admin Console</span>
              </button>
            )}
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
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold border border-[#FF795E]/35 text-[#FF795E] hover:bg-[#FF795E] hover:text-[#21172F] transition-colors cursor-pointer disabled:opacity-60"
          >
            {loggingOut ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
            <span>{loggingOut ? 'Signing Out...' : 'Logout'}</span>
          </button>
        </div>
      </aside>

      {/* Main Viewport */}
      <main className="flex-1 p-6 lg:p-8 max-w-6xl space-y-8 pb-24">
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#21172F]">
                  Welcome back, {profile.fullName}
                </h1>
                <p className="text-sm text-[#25232B]/75 mt-1">
                  Live database activity across Lost & Found reports, AI leads, and closed recoveries.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('report-lost')}
                  className="px-4 py-2 rounded-lg bg-[#C7F36B] text-[#21172F] text-xs font-semibold cursor-pointer"
                >
                  Report Lost
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('report-found')}
                  className="px-4 py-2 rounded-lg bg-[#FF795E] text-[#21172F] text-xs font-semibold cursor-pointer"
                >
                  Report Found
                </button>
              </div>
            </div>

            <ScoutSpeechBanner
              expression="happy"
              artUrl={SCOUT_ART.hero}
              message="Hey! Lost something? Let's track it down!"
              subtext={`You currently have ${mySummary?.myReportsCount ?? 0} active report(s) and ${mySummary?.myMatchesCount ?? 0} linked Case File(s).`}
            />

            {/* Real Database Statistics Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              {[
                { label: 'Lost Reports', value: stats?.lostReports },
                { label: 'Found Reports', value: stats?.foundReports },
                { label: 'Potential Matches', value: stats?.potentialMatches },
                { label: 'Pending Verifications', value: stats?.pendingVerifications },
                { label: 'Recovered Items', value: stats?.recoveredItems },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-xl bg-white border border-[#21172F]/12 p-4 space-y-1"
                >
                  <p className="text-xs text-[#25232B]/65">{kpi.label}</p>
                  <p className="font-display text-2xl font-bold tabular-nums text-[#21172F]">
                    {kpi.value ?? '—'}
                  </p>
                </div>
              ))}
            </div>

            {/* Interactive End-to-End Wallet Recovery Demo Card */}
            <div className="rounded-xl bg-[#21172F] text-[#F7F1E8] p-6 grid md:grid-cols-12 gap-6 items-center">
              <div className="md:col-span-8 space-y-2.5">
                <p className="text-xs font-mono text-[#C7F36B]">INTERACTIVE END-TO-END SHOWCASE</p>
                <h2 className="font-display text-xl sm:text-2xl font-bold">
                  Walk through the Wallet Lost-to-Recovery Case
                </h2>
                <p className="text-sm text-[#E8E1EE]/85 leading-relaxed">
                  Launch a live PostgreSQL demo case pairing your Lost Cognac Leather Wallet with Maya Lin's Found Wallet, answer Agent 3's Gemini verification questions, schedule a safe public handover, and close the case.
                </p>
                <div className="pt-2 flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={demoBusy}
                    onClick={handleLaunchWalletDemo}
                    className="px-5 py-2.5 rounded-lg bg-[#C7F36B] text-[#21172F] text-sm font-semibold hover:bg-[#d5f88a] inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {demoBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    <span>Start Interactive Wallet Case</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('cases')}
                    className="px-5 py-2.5 rounded-lg border border-white/25 text-[#F7F1E8] text-sm font-semibold hover:bg-white/10 cursor-pointer"
                  >
                    Open Case Files
                  </button>
                </div>
              </div>
              <div className="md:col-span-4">
                <img
                  src="/src/assets/images/demo_lost_wallet_1796879108331.jpg"
                  alt="Cognac leather wallet demo case"
                  referrerPolicy="no-referrer"
                  className="w-full h-40 object-cover rounded-xl border border-white/15"
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'report-lost' && (
          <ItemFormView
            reportType="lost"
            onSubmitted={() => syncProfileAndDashboard()}
            onGoToMatches={() => {
              setSelectedCaseId(null);
              setActiveTab('matches');
            }}
            onOpenCase={(matchId) => {
              if (typeof window !== 'undefined') {
                window.history.replaceState(null, '', `/?match=${encodeURIComponent(matchId)}`);
              }
              setSelectedCaseId(matchId);
              setActiveTab('cases');
            }}
          />
        )}

        {activeTab === 'report-found' && (
          <ItemFormView
            reportType="found"
            onSubmitted={() => syncProfileAndDashboard()}
            onGoToMatches={() => {
              setSelectedCaseId(null);
              setActiveTab('matches');
            }}
            onOpenCase={(matchId) => {
              if (typeof window !== 'undefined') {
                window.history.replaceState(null, '', `/?match=${encodeURIComponent(matchId)}`);
              }
              setSelectedCaseId(matchId);
              setActiveTab('cases');
            }}
          />
        )}

        {activeTab === 'browse' && (
          <BrowseItemsView
            currentUserId={profile.id}
            onCaseOpened={(caseFile) => {
              syncProfileAndDashboard();
              setSelectedCaseId(caseFile.id);
              setActiveTab('cases');
            }}
          />
        )}

        {(activeTab === 'matches' || activeTab === 'cases') && (
          <MatchesAndCasesView
            mode={activeTab === 'cases' ? 'cases' : 'matches'}
            selectedCaseId={selectedCaseId}
            onSelectCase={(id) => {
              setSelectedCaseId(id);
              if (id && activeTab !== 'cases') setActiveTab('cases');
            }}
            onLaunchDemo={handleLaunchWalletDemo}
            demoBusy={demoBusy}
          />
        )}

        {activeTab === 'my-reports' && (
          <MyReportsView
            onGoToMatches={() => setActiveTab('matches')}
            onOpenCase={(matchId) => {
              if (typeof window !== 'undefined') {
                window.history.replaceState(null, '', `/?match=${encodeURIComponent(matchId)}`);
              }
              setSelectedCaseId(matchId);
              setActiveTab('cases');
            }}
            onReportNew={(type) => setActiveTab(type === 'lost' ? 'report-lost' : 'report-found')}
            onChanged={() => syncProfileAndDashboard()}
          />
        )}

        {activeTab === 'notifications' && (
          <NotificationsView
            onOpenCase={(matchId) => {
              if (typeof window !== 'undefined') {
                window.history.replaceState(null, '', `/?match=${encodeURIComponent(matchId)}`);
              }
              setSelectedCaseId(matchId);
              setActiveTab('cases');
            }}
            onChanged={() => syncProfileAndDashboard()}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            profile={profile}
            onUpdated={(p) => setProfile(p)}
            onLogout={handleLogout}
            loggingOut={loggingOut}
          />
        )}
      </main>

      <AskScoutDrawer isSignedIn={true} />
    </div>
  );
}
