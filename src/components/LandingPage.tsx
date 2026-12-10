import React, { useEffect, useState } from 'react';
import { ArrowRight, Camera, CheckCircle2, FolderKanban, Lock, MapPin, Search, ShieldCheck } from 'lucide-react';
import { ITEM_CATEGORIES, type PublicItemDTO } from '../shared/types.ts';
import { SCOUT_ART, ScoutAvatar, ScoutSpeechBanner } from './ScoutMascot.tsx';

interface LandingPageProps {
  onSignIn: (intent?: 'lost' | 'found' | 'browse' | 'portal') => void;
  onEnterPortal: (initialTab?: 'dashboard' | 'report-lost' | 'report-found' | 'browse') => void;
  onLogout: () => void | Promise<void>;
  isSignedIn: boolean;
  authBusy: boolean;
  loggingOut?: boolean;
}

interface PublicStats {
  lostReports: number;
  foundReports: number;
  potentialMatches: number;
  pendingVerifications: number;
  recoveredItems: number;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onSignIn,
  onEnterPortal,
  onLogout,
  isSignedIn,
  authBusy,
  loggingOut = false,
}) => {
  const [stats, setStats] = useState<PublicStats | null>(null);
  const [publicItems, setPublicItems] = useState<PublicItemDTO[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [loadingBoard, setLoadingBoard] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [sRes, iRes] = await Promise.all([
          fetch('/api/public/stats'),
          fetch('/api/items'),
        ]);
        if (sRes.ok && active) {
          setStats(await sRes.json());
        }
        if (iRes.ok && active) {
          const data = await iRes.json();
          setPublicItems(data.items || []);
        }
      } catch (err) {
        console.error('Landing fetch error:', err);
      } finally {
        if (active) setLoadingBoard(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const visibleItems =
    selectedCategory === 'All'
      ? publicItems.slice(0, 6)
      : publicItems.filter((item) => item.category === selectedCategory).slice(0, 6);

  const handlePrimaryAction = (tab: 'dashboard' | 'report-lost' | 'report-found' | 'browse') => {
    if (isSignedIn) {
      onEnterPortal(tab);
    } else {
      const intent =
        tab === 'report-lost'
          ? 'lost'
          : tab === 'report-found'
            ? 'found'
            : tab === 'browse'
              ? 'browse'
              : 'portal';
      onSignIn(intent);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F1E8] text-[#25232B] flex flex-col">
      {/* Top Navigation Bar (Strict 3-zone contract) */}
      <header className="sticky top-0 z-30 bg-[#21172F] text-[#F7F1E8] border-b border-white/10">
        <div className="max-w-[1200px] mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-xl font-bold tracking-tight text-[#F7F1E8] whitespace-nowrap shrink-0"
          >
            FindIt AI
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#E8E1EE]">
            <a href="#how-it-works" className="hover:text-[#C7F36B] transition-colors whitespace-nowrap shrink-0">
              How It Works
            </a>
            <a href="#benefits" className="hover:text-[#C7F36B] transition-colors whitespace-nowrap shrink-0">
              Safeguards
            </a>
            <a href="#categories" className="hover:text-[#C7F36B] transition-colors whitespace-nowrap shrink-0">
              Categories
            </a>
            <a href="#live-board" className="hover:text-[#C7F36B] transition-colors whitespace-nowrap shrink-0">
              Recent Reports
            </a>
          </nav>

          <div className="shrink-0 flex items-center gap-2.5">
            {isSignedIn && (
              <button
                type="button"
                disabled={loggingOut}
                onClick={onLogout}
                className="px-3.5 py-2 rounded-lg border border-[#FF795E]/40 text-[#FF795E] hover:bg-[#FF795E] hover:text-[#21172F] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {loggingOut ? 'Signing Out...' : 'Logout'}
              </button>
            )}
            <button
              type="button"
              disabled={authBusy}
              onClick={() => handlePrimaryAction('dashboard')}
              className="px-4 py-2 rounded-lg bg-[#C7F36B] text-[#21172F] text-sm font-semibold hover:bg-[#d4f787] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              {isSignedIn ? 'Open Portal' : authBusy ? 'Signing In...' : 'Sign In'}
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="top" className="bg-[#21172F] text-[#F7F1E8] pt-12 pb-16 border-b border-white/10">
        <div className="max-w-[1200px] mx-auto px-6 grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <p className="text-xs font-mono tracking-wider text-[#C7F36B]">
              DIGITAL LOST & FOUND DETECTIVE PLATFORM
            </p>
            <h1 className="font-display text-[clamp(2.25rem,4.3vw,3.75rem)] font-bold leading-[1.08] tracking-tight text-[#F7F1E8] [text-wrap:balance]">
              Track lost belongings, verify true owners, and close cases safely.
            </h1>
            <p className="text-base sm:text-lg text-[#E8E1EE]/85 max-w-2xl leading-relaxed">
              FindIt AI pairs visual item analysis with private ownership clues so everyday losses—from leather wallets to transit keys—find their way home without exposing personal details.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button
                type="button"
                onClick={() => handlePrimaryAction('report-lost')}
                className="px-6 py-3 rounded-lg bg-[#C7F36B] text-[#21172F] font-semibold text-sm hover:bg-[#d6f88c] transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <span>Report Lost Item</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handlePrimaryAction('report-found')}
                className="px-6 py-3 rounded-lg bg-[#FF795E] text-[#21172F] font-semibold text-sm hover:bg-[#ff8d75] transition-colors whitespace-nowrap cursor-pointer"
              >
                Report Found Item
              </button>
            </div>

            <div className="pt-2 max-w-xl">
              <ScoutSpeechBanner
                expression="happy"
                tone="dark"
                message="Hey! Lost something? Let's track it down!"
                subtext="Upload a photo and one private clue only you know. I'll handle the visual detective work."
              />
            </div>
          </div>

          <div className="lg:col-span-5 flex justify-center lg:justify-end">
            <div className="flex flex-col sm:flex-row items-center justify-center gap-5 sm:gap-6 py-4">
              {/* Animated Floating Scout Mascot */}
              <div className="flex flex-col items-center shrink-0">
                <div className="animate-scout-float relative flex items-center justify-center w-36 h-36 sm:w-40 sm:h-40 rounded-full bg-gradient-to-b from-[#36274E] to-[#281C3B] border border-[#C7F36B]/30 shadow-[0_14px_40px_rgba(199,243,107,0.14)]">
                  <ScoutAvatar
                    expression="happy"
                    size={124}
                    className="w-28 h-28 sm:w-32 sm:h-32 drop-shadow-[0_6px_14px_rgba(0,0,0,0.35)]"
                  />
                </div>
                <div
                  aria-hidden="true"
                  className="animate-scout-shadow mt-3 w-20 h-2.5 rounded-full bg-black/45 blur-[3px]"
                />
              </div>

              {/* Responsive Speech Bubble */}
              <div className="relative rounded-2xl bg-[#F7F1E8] text-[#21172F] px-4 py-3.5 shadow-xl border border-[#C7F36B]/60 max-w-[270px] sm:max-w-[245px] text-center sm:text-left">
                {/* Mobile upward tail */}
                <span
                  aria-hidden="true"
                  className="sm:hidden absolute -top-2 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rotate-45 bg-[#F7F1E8] border-l border-t border-[#C7F36B]/60"
                />
                {/* Desktop/tablet leftward tail */}
                <span
                  aria-hidden="true"
                  className="hidden sm:block absolute -left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 rotate-45 bg-[#F7F1E8] border-l border-b border-[#C7F36B]/60"
                />
                <p className="relative z-10 text-sm font-semibold leading-snug text-[#21172F]">
                  Have any doubts? You can always use{' '}
                  <span className="underline decoration-[#FF795E] decoration-2 underline-offset-2">
                    Ask Scout
                  </span>{' '}
                  in the bottom-right corner for help!
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live Database Metrics Row */}
      <section className="bg-[#E8E1EE] border-b border-[#21172F]/10">
        <div className="max-w-[1200px] mx-auto px-6 py-6 grid grid-cols-2 sm:grid-cols-4 gap-6">
          <div>
            <p className="text-xs text-[#25232B]/65">Active Lost Reports</p>
            <p className="font-display text-2xl font-bold tabular-nums text-[#21172F] mt-1">
              {stats ? stats.lostReports : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#25232B]/65">Active Found Reports</p>
            <p className="font-display text-2xl font-bold tabular-nums text-[#21172F] mt-1">
              {stats ? stats.foundReports : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#25232B]/65">AI Match Cases</p>
            <p className="font-display text-2xl font-bold tabular-nums text-[#21172F] mt-1">
              {stats ? stats.potentialMatches : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#25232B]/65">Recovered Belongings</p>
            <p className="font-display text-2xl font-bold tabular-nums text-[#21172F] mt-1">
              {stats ? stats.recoveredItems : '—'}
            </p>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="max-w-[1200px] mx-auto px-6 py-16 w-full">
        <div className="max-w-2xl mb-10">
          <h2 className="font-display text-3xl font-bold text-[#21172F] tracking-tight">
            How FindIt AI solves every case
          </h2>
          <p className="text-sm sm:text-base text-[#25232B]/75 mt-2">
            Four specialized Gemini-powered agents guide each item from initial photo analysis to safe public handover.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          <div className="rounded-xl bg-white border border-[#21172F]/12 p-6 flex gap-5 items-start">
            <img
              src={SCOUT_ART.analysing}
              alt="Scout inspecting clues with magnifying glass"
              referrerPolicy="no-referrer"
              className="w-24 h-24 rounded-xl object-cover shrink-0 border border-[#21172F]/10"
            />
            <div>
              <p className="text-xs font-mono text-[#25232B]/60">01. Visual Analysis</p>
              <h3 className="font-display text-lg font-bold text-[#21172F] mt-1">
                Photo & Clue Extraction
              </h3>
              <p className="text-sm text-[#25232B]/75 mt-1.5 leading-relaxed">
                Scout inspects uploaded photographs to catalogue visible shape, colour, brand, and wear marks without inventing unseen details.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-white border border-[#21172F]/12 p-6 flex gap-5 items-start">
            <div className="w-24 h-24 rounded-xl bg-[#21172F] text-[#C7F36B] flex items-center justify-center shrink-0">
              <Search className="w-8 h-8" />
            </div>
            <div>
              <p className="text-xs font-mono text-[#25232B]/60">02. Smart Matching</p>
              <h3 className="font-display text-lg font-bold text-[#21172F] mt-1">
                Weighted 0–100 Lead Scoring
              </h3>
              <p className="text-sm text-[#25232B]/75 mt-1.5 leading-relaxed">
                Combines deterministic category, location, and date signals with visual AI reasoning to open unique Case Files and explain why items align.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-white border border-[#21172F]/12 p-6 flex gap-5 items-start">
            <img
              src={SCOUT_ART.thinking}
              alt="Scout thinking carefully about verification questions"
              referrerPolicy="no-referrer"
              className="w-24 h-24 rounded-xl object-cover shrink-0 border border-[#21172F]/10"
            />
            <div>
              <p className="text-xs font-mono text-[#25232B]/60">03. Ownership Verification</p>
              <h3 className="font-display text-lg font-bold text-[#21172F] mt-1">
                Private-Clue Challenge
              </h3>
              <p className="text-sm text-[#25232B]/75 mt-1.5 leading-relaxed">
                Generates questions from hidden identifying details—never exposing answers. Suspicious or unclear claims escalate automatically to admin review.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-white border border-[#21172F]/12 p-6 flex gap-5 items-start">
            <img
              src={SCOUT_ART.celebrating}
              alt="Scout celebrating a closed case"
              referrerPolicy="no-referrer"
              className="w-24 h-24 rounded-xl object-cover shrink-0 border border-[#21172F]/10"
            />
            <div>
              <p className="text-xs font-mono text-[#25232B]/60">04. Safe Recovery</p>
              <h3 className="font-display text-lg font-bold text-[#21172F] mt-1">
                Public Handover Coordination
              </h3>
              <p className="text-sm text-[#25232B]/75 mt-1.5 leading-relaxed">
                Suggests well-lit public meetup spots without sharing phone numbers or home addresses, closing the case once both parties confirm return.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Platform Safeguards / Benefits */}
      <section id="benefits" className="bg-[#E8E1EE]/60 border-y border-[#21172F]/10 py-14">
        <div className="max-w-[1200px] mx-auto px-6">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#21172F] mb-8">
            Built for real-world trust and privacy
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="bg-white rounded-xl border border-[#21172F]/10 p-5 space-y-2">
              <Lock className="w-5 h-5 text-[#21172F]" />
              <h3 className="font-display font-bold text-[#21172F]">Hidden Private Clues</h3>
              <p className="text-sm text-[#25232B]/75">
                Serial numbers, wallet contents, and inside engravings stay sealed on the server and never appear in public browse feeds.
              </p>
            </div>
            <div className="bg-white rounded-xl border border-[#21172F]/10 p-5 space-y-2">
              <ShieldCheck className="w-5 h-5 text-[#21172F]" />
              <h3 className="font-display font-bold text-[#21172F]">Human + Admin Oversight</h3>
              <p className="text-sm text-[#25232B]/75">
                Compatibility scores are investigative leads only. AI never certifies ownership without finder or administrator approval.
              </p>
            </div>
            <div className="bg-white rounded-xl border border-[#21172F]/10 p-5 space-y-2">
              <FolderKanban className="w-5 h-5 text-[#21172F]" />
              <h3 className="font-display font-bold text-[#21172F]">Audited Case Files</h3>
              <p className="text-sm text-[#25232B]/75">
                Every potential match receives a numbered Case File tracking AI clues, verification attempts, and handover timestamps.
              </p>
            </div>
            <div className="bg-white rounded-xl border border-[#21172F]/10 p-5 space-y-2">
              <CheckCircle2 className="w-5 h-5 text-[#21172F]" />
              <h3 className="font-display font-bold text-[#21172F]">Two-Party Handover</h3>
              <p className="text-sm text-[#25232B]/75">
                Items move to Recovered only after both the owner and finder confirm the public exchange happened safely.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Supported Categories + Live Community Board */}
      <section id="categories" className="max-w-[1200px] mx-auto px-6 py-16 w-full space-y-10">
        <div id="live-board" className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-3xl font-bold text-[#21172F] tracking-tight">
              Browse community reports by category
            </h2>
            <p className="text-sm text-[#25232B]/75 mt-1">
              Public listings hide private identifying details and personal contact info.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handlePrimaryAction('browse')}
            className="px-4 py-2 rounded-lg bg-[#21172F] text-[#F7F1E8] text-sm font-semibold hover:bg-[#2D2140] transition-colors whitespace-nowrap self-start md:self-auto cursor-pointer"
          >
            Search All Items in Portal
          </button>
        </div>

        {/* Interactive Category Segmented Filter */}
        <div className="flex flex-wrap gap-2">
          {['All', ...ITEM_CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-[#21172F] text-[#C7F36B]'
                  : 'bg-white border border-[#21172F]/15 text-[#25232B] hover:border-[#21172F]/40'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {loadingBoard ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-72 rounded-xl bg-[#E8E1EE]/60 animate-pulse border border-[#21172F]/10"
              />
            ))}
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="rounded-xl bg-white border border-[#21172F]/12 p-10 text-center space-y-3">
            <p className="font-display text-lg font-semibold text-[#21172F]">
              No public reports in "{selectedCategory}" yet
            </p>
            <p className="text-sm text-[#25232B]/70">
              Sign in to file the first report in this category and let Scout scan for matches.
            </p>
            <button
              type="button"
              onClick={() => handlePrimaryAction('report-lost')}
              className="px-4 py-2 rounded-lg bg-[#C7F36B] text-[#21172F] text-sm font-semibold cursor-pointer"
            >
              File a Report
            </button>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {visibleItems.map((item) => (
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
                    <Camera className="w-6 h-6 text-[#C7F36B] mb-2" />
                    <span className="text-xs text-[#E8E1EE]/80">{item.category}</span>
                  </div>
                )}
                <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#25232B]/65">
                      <span
                        className={
                          item.reportType === 'lost' ? 'text-[#C24127] font-semibold' : 'text-[#21172F] font-semibold'
                        }
                      >
                        {item.reportType === 'lost' ? 'Lost Report' : 'Found Report'}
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
                  </div>

                  <div className="pt-3 border-t border-[#21172F]/10 flex items-center justify-between text-xs text-[#25232B]/70">
                    <span className="flex items-center gap-1.5 truncate">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{item.locationText}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePrimaryAction('browse')}
                      className="font-semibold text-[#21172F] hover:underline shrink-0 ml-2 cursor-pointer"
                    >
                      Inspect
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Quiet Footer */}
      <footer className="mt-auto bg-[#21172F] text-[#E8E1EE]/80 border-t border-white/10">
        <div className="max-w-[1200px] mx-auto px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
          <div>
            <span className="font-display text-base font-bold text-[#F7F1E8]">FindIt AI</span>
            <p className="mt-1 text-[#E8E1EE]/65">
              Community Lost & Found with Private Ownership Verification and Safe Handover.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <a href="#how-it-works" className="hover:text-[#C7F36B] transition-colors">
              How It Works
            </a>
            <a href="#benefits" className="hover:text-[#C7F36B] transition-colors">
              Privacy Rules
            </a>
            <button
              type="button"
              onClick={() => handlePrimaryAction('dashboard')}
              className="text-[#C7F36B] font-semibold hover:underline cursor-pointer"
            >
              {isSignedIn ? 'Go to Dashboard' : 'Sign In'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
