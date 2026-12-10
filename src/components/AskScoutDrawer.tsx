import React, { useEffect, useState } from 'react';
import { MessageSquare, Send, X } from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import { ScoutAvatar } from './ScoutMascot.tsx';

interface ChatMessage {
  id: string;
  role: 'user' | 'scout';
  text: string;
  isError?: boolean;
}

const SCOUT_HISTORY_STORAGE_KEY = 'findit_scout_chat_history';
const FRIENDLY_SCOUT_RETRY_MESSAGE = 'Scout is investigating! Please try again in a moment.';

function sanitizeUserFacingError(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return FRIENDLY_SCOUT_RETRY_MESSAGE;
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (
    trimmed.startsWith('{') ||
    trimmed.startsWith('[') ||
    trimmed.startsWith('<') ||
    lower.includes('apierror') ||
    lower.includes('503') ||
    lower.includes('502') ||
    lower.includes('500') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('syntaxerror')
  ) {
    return FRIENDLY_SCOUT_RETRY_MESSAGE;
  }
  return trimmed;
}

const STARTER_PROMPTS = [
  'How does compatibility scoring work?',
  'What happens after I verify ownership?',
  'Check the status of my active cases',
  'How do you keep private clues safe?',
];

export const AskScoutDrawer: React.FC<{ isSignedIn: boolean }> = ({ isSignedIn }) => {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const welcomeMessage: ChatMessage = {
    id: 'welcome',
    role: 'scout',
    text: isSignedIn
      ? "Hi! I'm Scout. Ask me about your reported items, compatibility scores, verification steps, or safe recovery!"
      : "Hi! I'm Scout, your FindIt AI detective guide. Ask me how reporting, smart matching, or ownership verification works.",
  };

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = window.sessionStorage.getItem(SCOUT_HISTORY_STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored) as ChatMessage[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        }
      } catch {
        // Ignore malformed storage
      }
    }
    return [welcomeMessage];
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(SCOUT_HISTORY_STORAGE_KEY, JSON.stringify(messages.slice(-30)));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [messages]);

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || loading) return;

    const historyPayload = messages
      .filter((m) => m.id !== 'welcome' && !m.isError && m.text.trim().length > 0)
      .slice(-12)
      .map((m) => ({ role: m.role, text: m.text }));

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text: trimmed };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const currentUser = auth.currentUser;
      if (currentUser) {
        const token = await currentUser.getIdToken();
        headers['Authorization'] = `Bearer ${token}`;
      }
      const res = await fetch('/api/scout/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({ question: trimmed, history: historyPayload }),
      });

      const rawText = await res.text();
      let data: { answer?: string; error?: string } = {};
      try {
        data = rawText ? (JSON.parse(rawText) as { answer?: string; error?: string }) : {};
      } catch {
        data = {};
      }

      if (!res.ok || !data.answer) {
        throw new Error(sanitizeUserFacingError(data.error));
      }

      setMessages((prev) => [
        ...prev,
        { id: `s-${Date.now()}`, role: 'scout', text: data.answer! },
      ]);
    } catch (err) {
      const friendly = sanitizeUserFacingError(err instanceof Error ? err.message : '');
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'scout',
          text: friendly,
          isError: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-40 flex items-center gap-2.5 rounded-xl bg-[#21172F] px-4 py-2.5 text-sm font-semibold text-[#F7F1E8] shadow-lg border border-[#C7F36B]/40 hover:bg-[#2D2140] transition-transform duration-150 hover:-translate-y-0.5 cursor-pointer"
          aria-label="Open Ask Scout AI assistant"
        >
          <ScoutAvatar expression="happy" size={30} />
          <span className="whitespace-nowrap">Ask Scout</span>
        </button>
      )}

      {open && (
        <aside
          aria-label="Ask Scout Assistant"
          className="fixed bottom-4 right-4 z-50 w-[min(92vw,390px)] rounded-2xl bg-[#F7F1E8] border border-[#21172F]/20 shadow-2xl overflow-hidden flex flex-col max-h-[78vh]"
        >
          <div className="flex items-center justify-between bg-[#21172F] px-4 py-3 text-[#F7F1E8]">
            <div className="flex items-center gap-2.5">
              <ScoutAvatar expression={loading ? 'thinking' : 'curious'} size={34} />
              <div>
                <h3 className="text-sm font-semibold leading-tight">Ask Scout</h3>
                <p className="text-xs text-[#E8E1EE]/75">Detective Case Assistant</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1.5 text-[#E8E1EE] hover:bg-white/10 transition-colors cursor-pointer"
              aria-label="Close Ask Scout"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F7F1E8]">
            {messages.map((m, idx) => {
              const previousUserMsg =
                m.isError && idx > 0
                  ? [...messages.slice(0, idx)].reverse().find((prev) => prev.role === 'user')
                  : undefined;
              return (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-[#21172F] text-[#F7F1E8]'
                        : 'bg-[#E8E1EE] text-[#25232B] border border-[#21172F]/10'
                    }`}
                  >
                    <p>{m.text}</p>
                    {m.isError && previousUserMsg && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => sendQuestion(previousUserMsg.text)}
                        className="mt-1.5 text-xs font-semibold text-[#21172F] underline hover:opacity-80 cursor-pointer disabled:opacity-50"
                      >
                        Try again
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {loading && (
              <div className="flex justify-start">
                <div className="rounded-xl bg-[#E8E1EE] px-3.5 py-2 text-xs text-[#25232B]/75">
                  Scout is checking case notes...
                </div>
              </div>
            )}

            <div className="pt-1 flex flex-wrap gap-1.5">
              {STARTER_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => sendQuestion(q)}
                  className="text-left text-xs px-2.5 py-1.5 rounded-lg bg-white border border-[#21172F]/15 text-[#25232B] hover:border-[#21172F]/40 transition-colors cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendQuestion(input);
            }}
            className="border-t border-[#21172F]/12 bg-white p-3 flex items-center gap-2"
          >
            <MessageSquare className="w-4 h-4 text-[#25232B]/45 shrink-0" />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about a match, score, or recovery..."
              className="flex-1 bg-transparent text-sm text-[#25232B] placeholder:text-[#25232B]/45 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="rounded-lg bg-[#21172F] p-2 text-[#C7F36B] disabled:opacity-40 hover:bg-[#2D2140] transition-colors cursor-pointer"
              aria-label="Send message to Scout"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      )}
    </>
  );
};
