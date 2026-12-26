export type StarboatState = 'idle' | 'working' | 'completed' | 'needsAttention'

interface ArgoStarboatProps {
  state: StarboatState
  size?: number
  label?: string
}

/**
 * Scalable, accessible Argo "星舟" SVG mark (transparent background, no black circle).
 * Palette: Deep Sea Blue #10263D, Sail White #F8FAFC, Cyan Blue #7CD9ED, Warm Gold #F8CF80.
 * Honors prefers-reduced-motion cleanly.
 */
export function ArgoStarboat({ state, size = 36, label = 'Argo 星舟' }: ArgoStarboatProps) {
  const showFace = size >= 36
  return (
    <span
      className={`argo-starboat argo-starboat--${state}`}
      style={{ display: 'inline-flex', width: size, height: size, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}
      role="img"
      aria-label={label}
    >
      <style>{`
        .argo-starboat svg { overflow: visible; }
        .argo-starboat--idle svg { animation: argo-bob 2.8s ease-in-out infinite; }
        .argo-starboat--working svg { animation: argo-sail 2.2s ease-in-out infinite; }
        .argo-starboat--working .argo-wake-dot { animation: argo-wake-glide 2s linear infinite; }
        .argo-starboat--completed .argo-star-beacon { animation: argo-star-flash 1.4s ease-out 1; transform-origin: 56px 20.5px; }
        .argo-starboat--completed .argo-sails { animation: argo-billow 1.2s ease-out 1; transform-origin: 56px 56px; }
        @keyframes argo-bob { 0%, 100% { transform: translateY(0px); } 50% { transform: translateY(-2px); } }
        @keyframes argo-sail { 0%, 100% { transform: translateY(0px) rotate(-1deg); } 50% { transform: translateY(-1.5px) rotate(1.6deg); } }
        @keyframes argo-wake-glide { 0% { transform: translateX(0px); opacity: 0.25; } 50% { opacity: 1; } 100% { transform: translateX(46px); opacity: 0.2; } }
        @keyframes argo-star-flash { 0% { transform: scale(1); } 35% { transform: scale(1.3); } 100% { transform: scale(1); } }
        @keyframes argo-billow { 0% { transform: scaleX(1); } 40% { transform: scaleX(1.07); } 100% { transform: scaleX(1); } }
        @media (prefers-reduced-motion: reduce) {
          .argo-starboat svg, .argo-starboat * { animation: none !important; }
        }
      `}</style>
      <svg viewBox="0 0 120 120" width={size} height={size} fill="none">
        {/* Wake Line (#7CD9ED) */}
        <path
          d="M14 96 C30 99, 52 99, 76 96 C88 94.6, 98 95.5, 106 97"
          stroke="#7CD9ED"
          strokeWidth="2.6"
          strokeLinecap="round"
          opacity={state === 'working' ? 0.95 : 0.72}
        />
        {state === 'working' ? (
          <g className="argo-wake-dot">
            <circle cx="22" cy="101" r="2.4" fill="#7CD9ED" />
            <circle cx="40" cy="102.5" r="2.0" fill="#F8CF80" />
          </g>
        ) : (
          <circle cx="26" cy="101.5" r="1.8" fill="#7CD9ED" opacity="0.55" />
        )}

        {/* Mast (#10263D) */}
        <path d="M56 27 L56 76" stroke="#10263D" strokeWidth="3.2" strokeLinecap="round" />

        {/* Two Asymmetrical Sails */}
        <g className="argo-sails">
          <path
            d="M54 31 C36 39, 25 56, 24 72 C35 70, 46 70, 54 72 Z"
            fill="#F8FAFC"
            stroke="#10263D"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M59 38 C72 46, 82 58, 86 71 C77 70, 67 70, 59 71 Z"
            fill="#7CD9ED"
            stroke="#10263D"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
        </g>

        {/* Shallow Curved Hull with Upturned Bow (#10263D) */}
        <path
          d="M18 75 C32 76, 70 76, 98 70 C101 69.2, 103 71.5, 100.5 74.5 C92 85, 78 90, 56 90 C35 90, 23 85, 17 77.8 C15.8 76.4, 16.5 74.9, 18 75 Z"
          fill="#10263D"
        />

        {showFace && (
          <>
            <circle cx="72" cy="80.5" r="1.7" fill="#F8FAFC" />
            <circle cx="81.5" cy="79.5" r="1.7" fill="#F8FAFC" />
            <path d="M74.5 83.2 Q77.2 85.4 80.2 82.6" stroke="#7CD9ED" strokeWidth="1.5" strokeLinecap="round" fill="none" />
          </>
        )}

        {/* Warm Gold Masthead Star Beacon (#F8CF80) */}
        <path
          className="argo-star-beacon"
          d="M56 12 L58.4 18.2 L64.8 20.5 L58.4 22.8 L56 29 L53.6 22.8 L47.2 20.5 L53.6 18.2 Z"
          fill="#F8CF80"
        />

        {/* Amber Docked Lantern when needsAttention */}
        {state === 'needsAttention' && (
          <g>
            <circle cx="99" cy="63" r="8" fill="#F59E0B" opacity="0.28" />
            <circle cx="99" cy="63" r="4" fill="#F59E0B" />
          </g>
        )}
      </svg>
    </span>
  )
}
