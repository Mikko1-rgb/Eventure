import { useEffect, useId, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

export function EvieMascot({
  mood = 'idle', // 'idle' | 'thinking' | 'happy' | 'listening'
  size = 56,
  interactive = true,
  className = '',
}) {
  const uid = useId();
  const ref = useRef(null);
  const [hovered, setHovered] = useState(false);
  const [blinking, setBlinking] = useState(false);
  const [pupil, setPupil] = useState({ x: 0, y: 0 });

  // Natural blinking loop with cleanup of both timers.
  useEffect(() => {
    let waitTimer;
    let closeTimer;

    const scheduleBlink = () => {
      const next = 2600 + Math.random() * 2800;
      waitTimer = setTimeout(() => {
        setBlinking(true);
        closeTimer = setTimeout(() => {
          setBlinking(false);
          scheduleBlink();
        }, 140);
      }, next);
    };

    scheduleBlink();
    return () => {
      clearTimeout(waitTimer);
      clearTimeout(closeTimer);
    };
  }, []);

  // Gentle clamped cursor tracking so Evie glances warmly toward the pointer.
  useEffect(() => {
    if (!interactive) return undefined;

    const handleMove = (event) => {
      if (!ref.current) return;
      const rect = ref.current.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = event.clientX - cx;
      const dy = event.clientY - cy;
      const angle = Math.atan2(dy, dx);
      const dist = Math.min(Math.hypot(dx, dy) / 95, 1);
      setPupil({ x: Math.cos(angle) * 2.4 * dist, y: Math.sin(angle) * 1.8 * dist });
    };

    window.addEventListener('pointermove', handleMove, { passive: true });
    return () => window.removeEventListener('pointermove', handleMove);
  }, [interactive]);

  const activeMood = hovered && mood === 'idle' ? 'happy' : mood;
  const isHappy = activeMood === 'happy';
  const isThinking = activeMood === 'thinking';
  const isListening = activeMood === 'listening';

  const shellGradId = `${uid}-shell`;
  const screenGradId = `${uid}-screen`;
  const animClass = isThinking
    ? 'animate-mascot-think'
    : mood === 'happy'
      ? 'animate-mascot-hop'
      : 'animate-mascot-float';

  return (
    <div
      ref={ref}
      onMouseEnter={() => interactive && setHovered(true)}
      onMouseLeave={() => interactive && setHovered(false)}
      style={{ width: size, height: size }}
      className={cn(
        'relative inline-flex shrink-0 select-none items-center justify-center transition-transform duration-200 ease-out',
        interactive && 'cursor-pointer hover:-translate-y-0.5 hover:scale-[1.04]',
        className,
      )}
      role="img"
      aria-label="Evie, Eventure AI Co-Director"
    >
      <svg viewBox="0 0 80 80" className={cn('h-full w-full overflow-visible drop-shadow-[0_4px_10px_rgba(23,22,27,0.18)]', animClass)}>
        <defs>
          <linearGradient id={shellGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="color-mix(in oklab, var(--cobalt) 78%, white)" />
            <stop offset="55%" stopColor="var(--cobalt)" />
            <stop offset="100%" stopColor="var(--cobalt-deep)" />
          </linearGradient>
          <linearGradient id={screenGradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="var(--rail-raised)" />
            <stop offset="100%" stopColor="var(--rail)" />
          </linearGradient>
        </defs>

        {/* Studio antenna + warm status bobble */}
        <line x1="40" y1="16" x2="40" y2="9" stroke="var(--cobalt)" strokeWidth="3" strokeLinecap="round" />
        <circle
          cx="40"
          cy="7"
          r={isThinking ? '4.5' : isHappy ? '4' : '3.4'}
          fill={isThinking ? 'var(--apricot)' : isHappy ? 'var(--rose)' : 'color-mix(in oklab, var(--cobalt) 42%, white)'}
          className={isThinking ? 'animate-pulse' : 'transition-all duration-200'}
        />

        {/* Side studio headset buds */}
        <rect x="7" y="34" width="6" height="16" rx="3" fill="var(--cobalt-deep)" />
        <rect x="67" y="34" width="6" height="16" rx="3" fill="var(--cobalt-deep)" />

        {/* Soft squircle body */}
        <rect x="12" y="16" width="56" height="52" rx="20" fill={`url(#${shellGradId})`} />
        <path d="M24 21 H56" stroke="#ffffff" strokeOpacity="0.42" strokeWidth="2.5" strokeLinecap="round" />

        {/* Inner obsidian visor */}
        <rect x="18" y="24" width="44" height="36" rx="14" fill={`url(#${screenGradId})`} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />

        {/* Warm rosy cheeks */}
        <ellipse
          cx="25"
          cy="47.5"
          rx="4.2"
          ry="2.4"
          fill="var(--rose)"
          fillOpacity={isHappy ? '0.82' : '0.44'}
          className="transition-opacity duration-200"
        />
        <ellipse
          cx="55"
          cy="47.5"
          rx="4.2"
          ry="2.4"
          fill="var(--rose)"
          fillOpacity={isHappy ? '0.82' : '0.44'}
          className="transition-opacity duration-200"
        />

        {/* Eyes */}
        {isHappy ? (
          <g stroke="#e6fffa" strokeWidth="3" strokeLinecap="round" fill="none">
            <path d="M26 41 Q30.5 35.5 35 41" />
            <path d="M45 41 Q49.5 35.5 54 41" />
            <circle cx="24" cy="34" r="1.2" fill="var(--apricot)" stroke="none" />
            <circle cx="56" cy="34" r="1.2" fill="var(--apricot)" stroke="none" />
          </g>
        ) : (
          <g transform={`translate(${isThinking ? 1.8 : pupil.x}, ${isThinking ? -1.8 : pupil.y})`}>
            <rect
              x="26.5"
              y={blinking ? '39.5' : '34.5'}
              width="7.5"
              height={blinking ? '2' : isListening ? '11.5' : '10.5'}
              rx="3.75"
              fill="#e6fffa"
              className="transition-all duration-100"
            />
            {!blinking && <circle cx="31.4" cy="37.2" r="1.5" fill="#ffffff" />}

            <rect
              x="46"
              y={blinking ? '39.5' : '34.5'}
              width="7.5"
              height={blinking ? '2' : isListening ? '11.5' : '10.5'}
              rx="3.75"
              fill="#e6fffa"
              className="transition-all duration-100"
            />
            {!blinking && <circle cx="50.9" cy="37.2" r="1.5" fill="#ffffff" />}
          </g>
        )}

        {/* Expressive mouth */}
        {isThinking ? (
          <circle cx="40" cy="50.5" r="2.6" fill="#ccf7f1" />
        ) : isHappy ? (
          <path d="M35 48.5 Q40 54.5 45 48.5" stroke="#ccf7f1" strokeWidth="2.6" strokeLinecap="round" fill="none" />
        ) : (
          <path d="M36.5 49.5 Q40 52.5 43.5 49.5" stroke="#ccf7f1" strokeWidth="2.4" strokeLinecap="round" fill="none" />
        )}
      </svg>
    </div>
  );
}
