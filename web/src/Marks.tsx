import { memo } from 'react'
import { useApp } from './app'
import type { Platform, RunStatus } from './studio'
import { sourceInfo, runLabel } from './studio'
import { Check, Circle, CircleAlert, Clock3, Minus, Pause, Loader, Square } from 'lucide-react'
export function Mark({ id, size = 24 }: { id: Platform; size?: number }) {
  const { t } = useApp()
  const glyph = {
    feishu: (
      <>
        <path fill="#00C6BF" d="M1 7q2 5 8 5c3 0 6-1 10-5l-4 7-5 1q-8-1-9-8Z" />
        <path fill="#357CFA" d="M2 8q2 6 10 5 5 0 8-4-2 7-12 9Z" />
        <path fill="#3162F7" d="M7 18 17 4q3-4 6 0c-4-1-3 7-5 10q-2 5-8 6l-5 1Z" />
        <path fill="#42C8E6" d="M5 21q2-4 6-5 6-2 8-6c-2 9-6 9-14 11" />
      </>
    ),
    github: (
      <path
        fill="#1c1e23"
        d="M12 1a11.1 11.1 0 0 0-3.5 21.6c.6.1.8-.3.8-.6v-2.1c-3.1.7-3.8-1.3-3.8-1.3-.5-1.2-1.2-1.5-1.2-1.5-1-.7.1-.7.1-.7 1.1.1 1.7 1.2 1.7 1.2 1 1.7 2.6 1.2 3.2.9.1-.7.4-1.2.7-1.5-2.4-.3-5-1.2-5-5.5 0-1.2.4-2.2 1.1-3-.1-.3-.5-1.4.1-3 0 0 .9-.3 3.1 1.1a11 11 0 0 1 5.6 0C17 5.2 18 5.5 18 5.5c.6 1.6.2 2.7.1 3 .7.8 1.1 1.8 1.1 3 0 4.3-2.6 5.2-5.1 5.5.4.3.8 1 .8 2V22c0 .3.2.7.8.6A11.1 11.1 0 0 0 12 1Z"
      />
    ),
    notion: (
      <>
        <path
          fill="white"
          stroke="#111"
          strokeWidth="1.4"
          strokeLinejoin="round"
          d="M1.5 2.7 16.4 1.6l6 4.2v15.6l-16 1.1-4.9-4.7Zm0 0 5 4.4 15.9-1.3M6.5 7.1v15.4"
        />
        <path
          fill="#111"
          d="m8.3 9 3.9-.3 5.5 7V9.4l-1.4-.2v-.9l4.1-.4v1l-1.1.4v10l-1.9.3-6.5-8.3v7l1.6.3v.9l-4.1.4v-1l1.1-.4v-8.4l-1.2-.2Z"
        />
      </>
    ),
    jira: (
      <>
        <path fill="#347ffa" d="M8 2h14v14c-3.6 0-5.3-1.8-5.3-5V7.3H13Q8 7.3 8 2Z" />
        <path fill="#1865e5" d="M4.4 6h11.7v12q-5 0-5-5v-2H9q-4.6 0-4.6-5Z" />
        <path fill="#124fbf" d="M1.5 10.5h9V21q-4-.2-4.3-4v-2q-4.7-.3-4.7-4.5Z" />
      </>
    ),
    calendar: (
      <>
        <path fill="#4285F4" d="M1 3q0-2 2-2h18v5H6v14H1Z" />
        <path fill="#34A853" d="M6 18h12v5H6Z" />
        <path fill="#EA4335" d="M18 18v5l5-5Z" />
        <path fill="#FBBC04" d="M18 6h5v12h-5z" />
        <path fill="#1967d2" d="M1 18h5v5H3q-2 0-2-2Z" />
        <path fill="#EA4335" d="M18 1h3q2 0 2 2v3h-5Z" />
        <text
          x="12"
          y="15.6"
          fill="#2874ea"
          textAnchor="middle"
          fontSize="10"
          fontWeight="700"
          fontFamily="Arial"
        >
          31
        </text>
      </>
    ),
    gmail: (
      <>
        <path fill="#4285f4" d="M1 6v13q0 1.5 1.5 1.5h3V9Z" />
        <path fill="#34a853" d="M23 6v13q0 1.5-1.5 1.5h-3V9Z" />
        <path fill="#ea4335" d="m4 4 8 6 8-6v5.5L12 15 4 9.5Z" />
        <path fill="#c5221f" d="M1 6q0-4 3.5-1.8l1 .9v5.5L1 7.3Z" />
        <path fill="#fbbc04" d="M23 6q0-4-3.5-1.8l-1 .9v5.5L23 7.3Z" />
      </>
    ),
    slack: (
      <>
        {['#e01e5a', '#36c5f0', '#2eb67d', '#ecb22e'].map((fill, i) => (
          <g key={i} transform={'rotate(' + 90 * i + ' 12 12)'} fill={fill}>
            <rect x="6.5" y="12.6" width="4.6" height="10.2" rx="2.3" />
            <rect x="1" y="12.6" width="4.6" height="4.6" rx="2.3" />
          </g>
        ))}
      </>
    ),
    figma: (
      <>
        {['#f24e1e', '#ff7262', '#a259ff', '#1abcfe', '#0acf83'].map((fill, i) => (
          <circle key={i} cx={8.35 + (i % 2) * 7.3} cy={4.7 + Math.floor(i / 2) * 7.3} r="3.7" fill={fill} />
        ))}
      </>
    ),
  }[id]
  return (
    <svg
      className="app-mark"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="img"
      aria-label={sourceInfo(t)[id].name}
    >
      <title>{sourceInfo(t)[id].name}</title>
      {glyph}
    </svg>
  )
}
export function Marks({
  ids,
  limit = 4,
  size = 21,
  stack = false,
}: {
  ids: Platform[]
  limit?: number
  size?: number
  stack?: boolean
}) {
  return (
    <span className={'mark-group ' + (stack ? 'stack' : '')}>
      {ids.slice(0, limit).map((id) => (
        <span key={id}>
          <Mark id={id} size={size} />
        </span>
      ))}
      {ids.length > limit && <small>+{ids.length - limit}</small>}
    </span>
  )
}
export function RunPill({ s }: { s: RunStatus }) {
  const { t } = useApp()
  const Icon =
    {
      done: Check,
      stopped: Square,
      paused: Pause,
      queue: Minus,
      running: Loader,
      blocked: CircleAlert,
      plan: Clock3,
    }[s] || Circle
  return (
    <span className={'run-pill ' + s}>
      <Icon size={14} className={s === 'running' ? 'spin' : ''} />
      {runLabel(s, t)}
    </span>
  )
}
// A contour drawing with a transparent edge, sized to the prompt instead of the viewport.
export const Horizon = memo(function Horizon() {
  return (
    <svg className="horizon" viewBox="0 0 660 188" aria-hidden="true" fill="none">
      <defs>
        <linearGradient id="sea">
          <stop stopColor="#87baff" stopOpacity="0" />
          <stop offset=".36" stopColor="#80b4fe" />
          <stop offset=".73" stopColor="#5088ff" />
          <stop offset="1" stopColor="#6999ff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="mizzen" x1="0" x2="1" y1=".95" y2=".36">
          <stop stopColor="#2048d6" />
          <stop offset=".58" stopColor="#467fff" />
          <stop offset="1" stopColor="#81b3fe" />
        </linearGradient>
        <linearGradient id="fore" x1="0" x2=".8" y1=".1" y2="1">
          <stop stopColor="#c1f1ff" />
          <stop offset=".53" stopColor="#71c3ff" />
          <stop offset="1" stopColor="#3f80fa" />
        </linearGradient>
        <linearGradient id="hull" x1="0" y1="0" x2=".9" y2=".2">
          <stop stopColor="#234fdf" />
          <stop offset=".65" stopColor="#2f6aef" />
          <stop offset="1" stopColor="#76aaff" />
        </linearGradient>
        <radialGradient id="haze">
          <stop stopColor="#dceeff" />
          <stop offset="1" stopColor="#deedff" stopOpacity="0" />
        </radialGradient>
        <pattern id="salt" width="4" height="4" patternUnits="userSpaceOnUse">
          <circle r=".68" cx="2" cy="2" fill="#73a5ff" />
        </pattern>
        <linearGradient id="shade">
          <stop stopColor="#c1ddff" stopOpacity="0" />
          <stop offset=".56" stopColor="#b8ddff" />
          <stop offset="1" stopColor="#eff7ff" stopOpacity=".2" />
        </linearGradient>
      </defs>
      <ellipse cx="393" cy="129" rx="264" ry="98" fill="url(#haze)" />
      <circle cx="472" cy="102" r="54" stroke="#83b3fe" strokeWidth=".8" strokeDasharray="1 4" />
      <circle cx="472" cy="102" r="45" fill="url(#shade)" opacity=".6" />
      <path
        d="M90 138Q199 134 253 107T365 106Q410 118 474 112T590 105L623 139Z"
        fill="url(#shade)"
        opacity=".45"
      />
      <path d="M155 135Q225 135 285 107Q337 83 376 106T511 109L576 144Z" fill="url(#salt)" opacity=".32" />
      {Array.from({ length: 25 }, (_, i) => (
        <path
          key={i}
          d={
            'M12 ' +
            (110 + i * 2.1) +
            ' C146 ' +
            (73 + i * 4.1) +
            ' 236 ' +
            (193 - i * 3.5) +
            ' 369 ' +
            (138 + i * 0.8) +
            ' S548 ' +
            (42 + i * 4.5) +
            ' 673 ' +
            (114 + i * 1.7)
          }
          stroke="url(#sea)"
          strokeWidth={i % 5 === 0 ? 1 : 0.6}
          opacity={0.65 - i * 0.018}
        />
      ))}
      <g transform="translate(371 20) rotate(-7 49 74)">
        <path d="M-11 112 51 100 129 114 94 131 28 126Z" fill="url(#hull)" />
        <path d="M-11 112 50 101 120 113 62 116Z" fill="#a4cbff" />
        <path d="m28 126 34-10 67-2-35 17Z" fill="#1741bd" />
        <path d="M53 2Q38 40 6 106L54 93Z" fill="url(#mizzen)" />
        <path d="M53 2 31 93 6 106Z" fill="#548cfb" />
        <path d="m53 2 1 91-23 0Z" fill="url(#mizzen)" />
        <path d="m6 106 25-13 23 0Z" fill="#2a5be7" />
        <path d="M59 18 115 109 59 93Z" fill="url(#fore)" />
        <path d="m59 18 33 72 23 19Z" fill="#a6d7ff" />
        <path d="M59 93 92 90 115 109Z" fill="#3c78ed" />
        <path d="M53 2 50 101M31 93 53 2M59 18 92 90 59 93" stroke="white" opacity=".6" strokeWidth=".65" />
      </g>
      {Array.from({ length: 22 }, (_, i) => (
        <path
          key={i}
          d={
            'M75 ' +
            (163 + i * 0.5) +
            ' Q220 ' +
            (74 + i * 4.5) +
            ' 331 ' +
            (133 + i * 1.9) +
            ' T522 ' +
            (139 + i * 1.5) +
            ' T668 ' +
            (155 + i * 1.4)
          }
          stroke="url(#sea)"
          strokeWidth=".85"
          opacity={0.55 - i * 0.017}
        />
      ))}
      <g stroke="#649aff" strokeLinecap="round" strokeWidth="1.7">
        <path d="M310 49q7 0 10 6 2-7 10-9M336 64q5 0 7 4 2-5 7-6M551 57q6 1 8 5 2-5 9-6" />
      </g>
      <g fill="#80aeff">
        <circle cx="380" cy="33" r="1.8" />
        <circle cx="578" cy="86" r="1.5" />
        <circle cx="277" cy="74" r="1.4" />
        <path d="M372 63q0 6 6 6-6 0-6 6 0-6-6-6 6 0 6-6ZM524 21q0 5 5 5-5 0-5 5 0-5-5-5 5 0 5-5Z" />
      </g>
    </svg>
  )
})
