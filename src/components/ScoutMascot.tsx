import React from 'react';
import type { ScoutExpression } from '../shared/types.ts';

export const SCOUT_ART = {
  hero: '/src/assets/images/scout_hero_detective_1796879108868.jpg',
  analysing: '/src/assets/images/scout_analyzing_clues_1796879107920.jpg',
  thinking: '/src/assets/images/scout_thinking_verify_1796879107697.jpg',
  celebrating: '/src/assets/images/scout_celebrating_case_1796879107298.jpg',
} as const;

interface ScoutAvatarProps {
  expression?: ScoutExpression;
  size?: number;
  className?: string;
}

export const ScoutAvatar: React.FC<ScoutAvatarProps> = ({
  expression = 'happy',
  size = 56,
  className = '',
}) => {
  const isExcited = expression === 'excited' || expression === 'celebrating';
  const isThinking = expression === 'thinking' || expression === 'curious';
  const isAnalysing = expression === 'analysing';
  const isSurprised = expression === 'surprised';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-label={`Scout mascot looking ${expression}`}
    >
      <defs>
        <linearGradient id="scoutBodyGrad" x1="48" y1="16" x2="48" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2F2145" />
          <stop offset="100%" stopColor="#1B1229" />
        </linearGradient>
      </defs>

      {/* Playful Antenna with Glowing Tip */}
      <path d="M48 18C48 13.5 49.5 10.5 51 8.5" stroke="#21172F" strokeWidth="3.6" strokeLinecap="round" />
      <circle cx="51.5" cy="7.5" r="5.5" fill="#C7F36B" fillOpacity="0.28" />
      <circle cx="51.5" cy="7.5" r="3.6" fill="#C7F36B" stroke="#21172F" strokeWidth="1.8" />
      <circle cx="50.4" cy="6.4" r="1" fill="#F7F1E8" />

      {/* Stubby Chubby Feet */}
      <rect x="31" y="75" width="13" height="11" rx="5.5" fill="#21172F" stroke="#3D2D59" strokeWidth="1.2" />
      <rect x="52" y="75" width="13" height="11" rx="5.5" fill="#21172F" stroke="#3D2D59" strokeWidth="1.2" />
      <ellipse cx="37.5" cy="82.5" rx="4" ry="2" fill="#C7F36B" />
      <ellipse cx="58.5" cy="82.5" rx="4" ry="2" fill="#C7F36B" />

      {/* Cute Waving Paws */}
      <ellipse
        cx="17.5"
        cy={isExcited ? '45' : '55'}
        rx="6.8"
        ry="9.5"
        transform={isExcited ? 'rotate(-36 17.5 45)' : 'rotate(22 17.5 55)'}
        fill="#2A1D3D"
        stroke="#3D2D59"
        strokeWidth="1.2"
      />
      <ellipse
        cx="78.5"
        cy={isExcited ? '45' : '55'}
        rx="6.8"
        ry="9.5"
        transform={isExcited ? 'rotate(36 78.5 45)' : 'rotate(-22 78.5 55)'}
        fill="#2A1D3D"
        stroke="#3D2D59"
        strokeWidth="1.2"
      />

      {/* Plump Chibi Rounded Body */}
      <rect x="20" y="17" width="56" height="63" rx="28" fill="url(#scoutBodyGrad)" />
      <rect x="20.75" y="17.75" width="54.5" height="61.5" rx="27.25" stroke="#4B376B" strokeWidth="1.5" />

      {/* Plump Ear Headphones */}
      <rect x="14.5" y="29" width="7.5" height="16" rx="3.75" fill="#C7F36B" stroke="#21172F" strokeWidth="1.5" />
      <rect x="74" y="29" width="7.5" height="16" rx="3.75" fill="#C7F36B" stroke="#21172F" strokeWidth="1.5" />
      <rect x="16.5" y="33" width="3" height="8" rx="1.5" fill="#FF795E" />
      <rect x="76.5" y="33" width="3" height="8" rx="1.5" fill="#FF795E" />

      {/* Big Rounded Visor */}
      <rect x="26" y="23" width="44" height="27" rx="13.5" fill="#130C1D" stroke="#C7F36B" strokeWidth="2.2" />
      {/* Subtle Visor Shine */}
      <path d="M33 26.5C37 25.2 44 25.2 49 26" stroke="#F7F1E8" strokeOpacity="0.22" strokeWidth="1.6" strokeLinecap="round" />

      {/* Rosy Blush Cheeks */}
      <ellipse cx="32.2" cy="41.2" rx="3.5" ry="2" fill="#FF795E" fillOpacity="0.65" />
      <ellipse cx="63.8" cy="41.2" rx="3.5" ry="2" fill="#FF795E" fillOpacity="0.65" />

      {/* Expressive Big Sparkling Kawaii Eyes */}
      {isExcited ? (
        <>
          <path d="M34 37.5C35.8 33 40.8 33 42.6 37.5" stroke="#F7F1E8" strokeWidth="3" strokeLinecap="round" />
          <path d="M53.4 37.5C55.2 33 60.2 33 62 37.5" stroke="#F7F1E8" strokeWidth="3" strokeLinecap="round" />
        </>
      ) : (
        <g className="animate-scout-blink" style={{ transformOrigin: '48px 35px' }}>
          <circle cx="38.2" cy={isThinking ? '34.2' : '35.2'} r={isSurprised ? '5.4' : '4.9'} fill="#F7F1E8" />
          <circle cx="57.8" cy={isThinking ? '34.2' : '35.2'} r={isSurprised ? '5.4' : '4.9'} fill="#F7F1E8" />
          <circle cx="38.8" cy={isThinking ? '34.6' : '35.6'} r="2.6" fill="#1B1229" />
          <circle cx="58.4" cy={isThinking ? '34.6' : '35.6'} r="2.6" fill="#1B1229" />
          {/* Main Catchlights */}
          <circle cx="37" cy={isThinking ? '32.8' : '33.6'} r="1.7" fill="#FFFFFF" />
          <circle cx="56.6" cy={isThinking ? '32.8' : '33.6'} r="1.7" fill="#FFFFFF" />
          {/* Tiny Lime Sparkle Catchlights */}
          <circle cx="40.1" cy={isThinking ? '36.2' : '37'} r="1" fill="#C7F36B" />
          <circle cx="59.7" cy={isThinking ? '36.2' : '37'} r="1" fill="#C7F36B" />
        </g>
      )}

      {/* Cute Mouth */}
      {isSurprised ? (
        <circle cx="48" cy="43.5" r="2.3" fill="#FF795E" />
      ) : isThinking ? (
        <path d="M44.5 43.2C46.5 42.2 49.5 44.2 51.5 43.2" stroke="#FF795E" strokeWidth="2.2" strokeLinecap="round" />
      ) : (
        <path d="M43.5 42.2C44.8 44.8 47 44.8 48 42.8C49 44.8 51.2 44.8 52.5 42.2" stroke="#C7F36B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      )}

      {/* Cozy Coral Scarf + Cute Little Scarf Tail */}
      <rect x="26" y="51" width="44" height="7" rx="3.5" fill="#FF795E" />
      <rect x="55" y="55" width="8.5" height="10.5" rx="3.5" transform="rotate(-8 55 55)" fill="#FF795E" />
      <circle cx="48" cy="54.5" r="2.2" fill="#F7F1E8" />

      {/* Cute Tiny Chest Heart Emblem */}
      <path
        d="M44 67.5C44 65.5 46.2 64.5 48 66.2C49.8 64.5 52 65.5 52 67.5C52 69.8 48 72.2 48 72.2C48 72.2 44 69.8 44 67.5Z"
        fill="#C7F36B"
        fillOpacity="0.88"
      />

      {/* Magnifying Glass */}
      {isAnalysing ? (
        <g transform="translate(50, 52)">
          <circle cx="14" cy="10" r="8" fill="#C7F36B" fillOpacity="0.28" stroke="#C7F36B" strokeWidth="2.5" />
          <path d="M11 6.5C12.5 5.3 14.5 5.3 16 6" stroke="#F7F1E8" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="8" y1="16" x2="2" y2="23" stroke="#FF795E" strokeWidth="3" strokeLinecap="round" />
        </g>
      ) : (
        <g transform="translate(61, 56)">
          <circle cx="8" cy="7" r="6" fill="#C7F36B" fillOpacity="0.25" stroke="#C7F36B" strokeWidth="2.2" />
          <path d="M5.8 4.6C6.8 3.8 8.3 3.8 9.4 4.3" stroke="#F7F1E8" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="4" y1="11" x2="0" y2="16" stroke="#FF795E" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
};

interface ScoutSpeechBannerProps {
  expression: ScoutExpression;
  message: string;
  subtext?: string;
  tone?: 'light' | 'dark';
  artUrl?: string;
}

export const ScoutSpeechBanner: React.FC<ScoutSpeechBannerProps> = ({
  expression,
  message,
  subtext,
  tone = 'light',
  artUrl,
}) => {
  const isDark = tone === 'dark';
  return (
    <div
      className={`flex items-center gap-4 rounded-xl border px-4 py-3 transition-colors ${
        isDark
          ? 'bg-[#2D2140] border-[#42325B] text-[#F7F1E8]'
          : 'bg-[#E8E1EE]/70 border-[#D5CBE0] text-[#25232B]'
      }`}
    >
      {artUrl ? (
        <img
          src={artUrl}
          alt="Scout detective mascot"
          referrerPolicy="no-referrer"
          className="h-14 w-14 rounded-lg object-cover shrink-0 border border-[#21172F]/15"
        />
      ) : (
        <ScoutAvatar expression={expression} size={52} />
      )}
      <div className="min-w-0">
        <p className="text-sm font-semibold leading-snug">{message}</p>
        {subtext && (
          <p className={`text-xs mt-0.5 ${isDark ? 'text-[#E8E1EE]/80' : 'text-[#25232B]/70'}`}>
            {subtext}
          </p>
        )}
      </div>
    </div>
  );
};
