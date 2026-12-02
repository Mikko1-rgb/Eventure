import { useEffect, useId, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

export function AssistantMascot({
  mood = 'idle', // 'idle' | 'thinking' | 'happy' | 'listening'
  size = 56,
  interactive = true,
  className = '',
}) {
  const uid = useId().replace(/:/g, '');
  const ref = useRef(null);
  const [hovered, setHovered] = useState(false);
  const [blinking, setBlinking] = useState(false);
  const [pupil, setPupil] = useState({ x: 0, y: 0 });

  // Natural random blinking loop with clean teardown for both timers.
  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return undefined;
    }

    let waitTimer;
    let blinkTimer;

    const scheduleBlink = () => {
      const next = 2600 + Math.random() * 2800;
      waitTimer = setTimeout(() => {
        setBlinking(true);
        blinkTimer = setTimeout(() => {
          setBlinking(false);
          scheduleBlink();
        }, 140);
      }, next);
    };

    scheduleBlink();
    return () => {
      clearTimeout(waitTimer);
      clearTimeout(blinkTimer);
    };
  }, []);

  // Gentle cursor tracking, clamped so eyes stay warm and natural.
  useEffect(() => {
    if (!interactive) return undefined;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return undefined;
    }

    const handleMove = (event) => {
      if (!ref.current) return;
      const rect = ref.current.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = event.clientX - cx;
      const dy = event.clientY - cy;
      const angle = Math.atan2(dy, dx);
      const dist = Math.min(Math.hypot(dx, dy) / 95, 1);
      setPupil({
        x: Math.cos(angle) * 2.4 * dist,
        y: Math.sin(angle) * 1.8 * dist,
      });
    };

    window.addEventListener('pointermove', handleMove, { passive: true });
    return () => window.removeEventListener('pointermove', handleMove);
  }, [interactive]);

  const activeMood = hovered && (mood === 'idle' || mood === 'listening') ? 'happy' : mood;
  const isHappy = activeMood === 'happy';
  const isThinking = activeMood === 'thinking';
  const isListening = activeMood === 'listening';

  const shellGradId = `evie-shell-${uid}`;
  const visorGradId = `evie-visor-${uid}`;

  const motionClass = isThinking
    ? 'animate-mascot-think'
    : mood === 'happy'
      ? 'animate-mascot-hop'
      : 'animate-mascot-float';

  const eyeShiftX = isThinking ? 1.6 : isListening ? pupil.x * 0.65 : pupil.x;
  const eyeShiftY = isThinking ? -1.9 : isListening ? pupil.y * 0.65 - 0.4 : pupil.y;

  return (
    <div
      ref={ref}
      onMouseEnter={() => interactive && setHovered(true)}
      onMouseLeave={() => interactive && setHovered(false)}
      style={{ width: size, height: size }}
      className={cn(
        'relative inline-flex shrink-0 select-none items-center justify-center transition-transform duration-200 ease-out',
        interactive && 'cursor-pointer hover:-translate-y-0.5 hover:rotate-[-2deg] hover:scale-[1.04]',
        className,
      )}
      aria-label="Evie, Eventure AI Assistant"
    >
      <svg
        viewBox="0 0 80 80"
        className={cn('h-full w-full overflow-visible drop-shadow-sm', motionClass)}
        role="img"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={shellGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="color-mix(in srgb, var(--cobalt) 78%, white)" />
            <stop offset="55%" stopColor="var(--cobalt)" />
            <stop offset="100%" stopColor="var(--cobalt-deep)" />
          </linearGradient>
          <linearGradient id={visorGradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="var(--rail-raised)" />
            <stop offset="100%" stopColor="var(--rail)" />
          </linearGradient>
        </defs>

        {/* Star-antenna stem + glowing bobble */}
        <line
          x1="40"
          y1="16"
          x2="40"
          y2="9"
          stroke="var(--cobalt)"
          strokeWidth="3"
          strokeLinecap="round"
        />
        {isThinking && (
          <circle
            cx="40"
            cy="6.8"
            r="7.4"
            fill="var(--apricot)"
            fillOpacity="0.24"
            className="animate-pulse"
          />
        )}
        <path
          d="M40 2.5 L41.4 5.4 L44.5 6.8 L41.4 8.2 L40 11.1 L38.6 8.2 L35.5 6.8 L38.6 5.4 Z"
          fill={isThinking ? 'var(--apricot)' : isHappy ? 'var(--rose)' : 'color-mix(in srgb, var(--cobalt) 35%, white)'}
          className={cn('transition-all duration-200', isThinking && 'animate-pulse')}
        />

        {/* Cute side ear-buds */}
        <rect x="7" y="34" width="6" height="16" rx="3" fill="var(--cobalt-deep)" />
        <rect x="67" y="34" width="6" height="16" rx="3" fill="var(--cobalt-deep)" />
        <rect x="8.5" y="37" width="2" height="10" rx="1" fill="white" fillOpacity="0.28" />
        <rect x="69.5" y="37" width="2" height="10" rx="1" fill="white" fillOpacity="0.28" />

        {/* Soft squircle head */}
        <rect x="12" y="16" width="56" height="52" rx="20" fill={`url(#${shellGradId})`} />
        {/* Subtle top gloss sheen */}
        <path d="M24 21 H56" stroke="white" strokeOpacity="0.34" strokeWidth="2.5" strokeLinecap="round" />

        {/* Inner face visor */}
        <rect x="18" y="24" width="44" height="36" rx="14" fill={`url(#${visorGradId})`} />

        {/* Rosy cheeks */}
        <ellipse
          cx="25"
          cy="47.5"
          rx="4.3"
          ry="2.5"
          fill="var(--rose)"
          fillOpacity={isHappy ? '0.82' : isListening ? '0.55' : '0.45'}
          className="transition-opacity duration-200"
        />
        <ellipse
          cx="55"
          cy="47.5"
          rx="4.3"
          ry="2.5"
          fill="var(--rose)"
          fillOpacity={isHappy ? '0.82' : isListening ? '0.55' : '0.45'}
          className="transition-opacity duration-200"
        />

        {/* Eyes */}
        {isHappy ? (
          <g>
            <g stroke="var(--paper-raised)" strokeWidth="3" strokeLinecap="round" fill="none">
              <path d="M25.5 41 Q30.25 35.2 35 41" />
              <path d="M45 41 Q49.75 35.2 54.5 41" />
            </g>
            {/* Tiny eye sparkles */}
            <circle cx="23.5" cy="34.5" r="1.3" fill="var(--rose)" />
            <circle cx="56.5" cy="34.5" r="1.3" fill="var(--rose)" />
          </g>
        ) : (
          <g transform={`translate(${eyeShiftX.toFixed(2)}, ${eyeShiftY.toFixed(2)})`}>
            {/* Left pill eye */}
            <rect
              x="26.5"
              y={blinking ? '39.5' : '34.2'}
              width="7.5"
              height={blinking ? '2' : isListening ? '11.2' : '10.6'}
              rx="3.75"
              fill="var(--paper-raised)"
              className="transition-all duration-100"
            />
            {!blinking && (
              <>
                <circle cx="31.4" cy="37" r="1.55" fill="#ffffff" />
                <circle cx="29" cy="41.4" r="0.8" fill="#ffffff" fillOpacity="0.65" />
              </>
            )}

            {/* Right pill eye */}
            <rect
              x="46"
              y={blinking ? '39.5' : '34.2'}
              width="7.5"
              height={blinking ? '2' : isListening ? '11.2' : '10.6'}
              rx="3.75"
              fill="var(--paper-raised)"
              className="transition-all duration-100"
            />
            {!blinking && (
              <>
                <circle cx="50.9" cy="37" r="1.55" fill="#ffffff" />
                <circle cx="48.5" cy="41.4" r="0.8" fill="#ffffff" fillOpacity="0.65" />
              </>
            )}
          </g>
        )}

        {/* Expressive mouth */}
        {isThinking ? (
          <circle cx="40" cy="50.2" r="2.6" fill="var(--paper-raised)" fillOpacity="0.9" />
        ) : isHappy ? (
          <path
            d="M34.8 48.4 Q40 54.4 45.2 48.4"
            stroke="var(--paper-raised)"
            strokeWidth="2.6"
            strokeLinecap="round"
            fill="none"
          />
        ) : isListening ? (
          <path
            d="M36 49 Q40 52.8 44 49"
            stroke="var(--paper-raised)"
            strokeWidth="2.4"
            strokeLinecap="round"
            fill="none"
          />
        ) : (
          <path
            d="M36.5 49.2 Q40 52 43.5 49.2"
            stroke="var(--paper-raised)"
            strokeWidth="2.3"
            strokeLinecap="round"
            fill="none"
          />
        )}
      </svg>
    </div>
  );
}

export default AssistantMascot;
