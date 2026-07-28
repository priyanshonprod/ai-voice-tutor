'use client'

import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { prefetch as prefetchNarration, isPrefetchable } from '@/lib/narration-cache'

type Difficulty = 'easy' | 'medium' | 'hard'

type Accent = 'blue' | 'amber' | 'green' | 'purple' | 'rose'

interface Topic {
  name: string
  tagline: string
  chapters: number
  accent: Accent
  isTopPick?: boolean
  comingSoon?: boolean
}

interface SavedSession {
  topic: string
  progress: number
  estimatedTime: string
  difficulty: Difficulty
}

const TOPICS: Topic[] = [
  {
    name: 'Surface Areas & Volumes',
    tagline: 'Unfold shapes and see where formulas come from',
    chapters: 8,
    accent: 'blue',
    isTopPick: true,
  },
  {
    name: 'Circles & Tangents',
    tagline: 'Build intuition for angles, chords, and tangent lines',
    chapters: 8,
    accent: 'amber',
  },
  {
    name: 'Quadratic Equations',
    tagline: 'Roots, factoring, and the shape of parabolas',
    chapters: 6,
    accent: 'green',
    comingSoon: true,
  },
  {
    name: 'Triangles & Similarity',
    tagline: 'Prove theorems with ratios you can actually see',
    chapters: 7,
    accent: 'purple',
    comingSoon: true,
  },
  {
    name: 'Statistics & Probability',
    tagline: 'Turn data into decisions with mean, median, and chance',
    chapters: 6,
    accent: 'rose',
    comingSoon: true,
  },
]

const STORAGE_KEY = 'ai-tutor-last-session'

// Inline SVG hero illustration per topic — Brilliant-style: soft pastel band
// with a simple isometric shape.
const ACCENT_PALETTE: Record<Accent, { bg: string; hill: string; primary: string; deep: string }> = {
  blue:   { bg: '#E4EAFB', hill: '#D2DAF3', primary: '#4C6FE0', deep: '#3D5AC7' },
  amber:  { bg: '#FBE7D2', hill: '#F5D3B0', primary: '#E37E3E', deep: '#B85820' },
  green:  { bg: '#DDF2E4', hill: '#C4E4CE', primary: '#22A06B', deep: '#127449' },
  purple: { bg: '#EAE4FB', hill: '#D6CBF3', primary: '#7C5BE0', deep: '#5638B8' },
  rose:   { bg: '#FBE4EC', hill: '#F3CBDA', primary: '#E15887', deep: '#B02F5E' },
}

function TopicHeroIllustration({ accent, name }: { accent: Accent; name: string }) {
  const { bg, hill, primary, deep } = ACCENT_PALETTE[accent]
  return (
    <svg viewBox="0 0 400 200" width="100%" height="200" style={{ display: 'block' }} preserveAspectRatio="xMidYMid slice">
      <rect width="400" height="200" fill={bg} />
      <path d="M0,155 Q100,125 200,145 T400,135 L400,200 L0,200 Z" fill={hill} opacity="0.7" />
      {name === 'Surface Areas & Volumes' && (
        <g transform="translate(200,100)">
          <ellipse cx="0" cy="-32" rx="38" ry="11" fill={deep} />
          <rect x="-38" y="-32" width="76" height="64" fill={primary} />
          <ellipse cx="0" cy="32" rx="38" ry="11" fill={deep} />
          <ellipse cx="0" cy="-32" rx="38" ry="11" fill="none" stroke="#1E3A9A" strokeWidth="1.2" opacity="0.4" />
        </g>
      )}
      {name === 'Circles & Tangents' && (
        <g transform="translate(200,100)">
          <circle cx="0" cy="0" r="46" fill={primary} />
          <circle cx="0" cy="0" r="46" fill="none" stroke={deep} strokeWidth="1.5" opacity="0.5" />
          <line x1="-66" y1="46" x2="66" y2="46" stroke={deep} strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="0" cy="46" r="4.5" fill={deep} />
        </g>
      )}
      {name === 'Quadratic Equations' && (
        <g transform="translate(200,100)">
          <path d="M -70,40 Q 0,-70 70,40" fill="none" stroke={primary} strokeWidth="6" strokeLinecap="round" />
          <line x1="-80" y1="40" x2="80" y2="40" stroke={deep} strokeWidth="2" opacity="0.6" />
          <circle cx="-46" cy="40" r="5" fill={deep} />
          <circle cx="46" cy="40" r="5" fill={deep} />
        </g>
      )}
      {name === 'Triangles & Similarity' && (
        <g transform="translate(200,100)">
          <polygon points="-56,36 56,36 -16,-46" fill={primary} />
          <polygon points="-16,-46 56,36 -56,36" fill="none" stroke={deep} strokeWidth="1.5" opacity="0.5" />
          <polygon points="12,20 42,20 26,0" fill={deep} opacity="0.55" />
        </g>
      )}
      {name === 'Statistics & Probability' && (
        <g transform="translate(200,100)">
          <rect x="-64" y="0" width="22" height="42" fill={primary} rx="3" />
          <rect x="-34" y="-22" width="22" height="64" fill={primary} rx="3" />
          <rect x="-4" y="-40" width="22" height="82" fill={deep} rx="3" />
          <rect x="26" y="-14" width="22" height="56" fill={primary} rx="3" />
          <line x1="-72" y1="42" x2="60" y2="42" stroke={deep} strokeWidth="2" />
        </g>
      )}
    </svg>
  )
}

function CatalystMark() {
  // Simple soft-diamond blob, similar to Brilliant's mascot mark
  return (
    <svg width="32" height="32" viewBox="0 0 40 40" style={{ display: 'block' }}>
      <defs>
        <linearGradient id="catalystGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FBBF24" />
          <stop offset="1" stopColor="#F97316" />
        </linearGradient>
      </defs>
      <path
        d="M20 3 L34 13 Q37 20 34 27 L20 37 L6 27 Q3 20 6 13 Z"
        fill="url(#catalystGrad)"
      />
    </svg>
  )
}

export default function SessionHomePage() {
  const router = useRouter()
  const [lastSession, setLastSession] = useState<SavedSession | null>(null)
  const [mounted, setMounted] = useState(false)
  const [hovered, setHovered] = useState<string | null>(null)

  useEffect(() => {
    setMounted(true)
    try {
      const stored = localStorage.getItem(STORAGE_KEY)
      if (stored) setLastSession(JSON.parse(stored))
    } catch { /* ignore */ }

    // Prefetch disabled — it was racing with the session-page consumer under
    // React 19 dev double-mount, causing the narration stream to abort mid-flight.
    // Cold start is worth ~2s of intro-line buffer time on the session page.
  }, [])

  const handleTopicClick = (topicName: string) => {
    // Unlock browser audio autoplay before navigating
    try {
      const a = new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=')
      a.volume = 0
      a.play().catch(() => { /* ignore */ })
    } catch { /* noop */ }
    if (isPrefetchable(topicName)) prefetchNarration(topicName)
    router.push(`/tutor/session?topic=${encodeURIComponent(topicName)}`)
  }

  // Hover-prewarm: fire prefetch after 300ms of hover so by the time the user
  // clicks, the SSE stream is already flowing. Session mount consumes the cache.
  const hoverTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const handleHoverStart = (topicName: string) => {
    setHovered(topicName)
    if (!isPrefetchable(topicName)) return
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current)
    hoverTimerRef.current = setTimeout(() => { prefetchNarration(topicName) }, 300)
  }
  const handleHoverEnd = () => {
    setHovered(null)
    if (hoverTimerRef.current) { clearTimeout(hoverTimerRef.current); hoverTimerRef.current = null }
  }

  if (!mounted) return null

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#FFFFFF', fontFamily: "'DM Sans', sans-serif", position: 'relative', overflow: 'hidden', color: '#0F172A' }}>
      {/* Top bar */}
      <div style={{ maxWidth: 1080, margin: '0 auto', padding: '28px 40px 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <CatalystMark />
          <span style={{ fontSize: 17, fontWeight: 700, color: '#0F172A', letterSpacing: '0.14em' }}>CATALYST</span>
        </div>
        <span style={{ fontSize: 13, color: '#64748B', fontWeight: 500 }}>Class 10 · CBSE</span>
      </div>

      <div style={{ maxWidth: 1240, margin: '0 auto', padding: '64px 48px 48px', textAlign: 'center' }}>
        {/* Mascot + heading — centered */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, marginBottom: 48, flexWrap: 'wrap' }}>
          <CatalystMark />
          <h1 style={{ fontSize: 24, fontWeight: 700, color: '#0F172A', margin: 0, letterSpacing: '-0.01em', lineHeight: 1.4, maxWidth: 640, textAlign: 'left' }}>
            Here's what I recommend. Get started with one and switch any time.
          </h1>
        </div>

        {/* Cards grid — 3 columns, all topics same size */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 24, justifyItems: 'stretch' }}>
          {TOPICS.map((topic) => {
            const isHovered = hovered === topic.name
            const accentColor = ACCENT_PALETTE[topic.accent].deep
            const isDisabled = topic.comingSoon === true
            return (
              <button
                key={topic.name}
                onClick={() => { if (!isDisabled) handleTopicClick(topic.name) }}
                onMouseEnter={() => handleHoverStart(topic.name)}
                onMouseLeave={handleHoverEnd}
                disabled={isDisabled}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  width: '100%',
                  padding: 0,
                  backgroundColor: '#FFFFFF',
                  borderRadius: 18,
                  border: isHovered && !isDisabled ? '2px solid #3B4FBF' : topic.isTopPick && !isDisabled ? '2px solid #3B4FBF' : '1.5px solid #E5E7EB',
                  cursor: isDisabled ? 'not-allowed' : 'pointer',
                  textAlign: 'left',
                  fontFamily: 'inherit',
                  overflow: 'hidden',
                  transition: 'all 0.18s cubic-bezier(0.4, 0, 0.2, 1)',
                  transform: isHovered && !isDisabled ? 'translateY(-3px)' : 'translateY(0)',
                  boxShadow: isHovered && !isDisabled ? '0 16px 40px rgba(15, 23, 42, 0.10)' : '0 1px 3px rgba(15, 23, 42, 0.04)',
                  outline: 'none',
                  position: 'relative',
                  opacity: isDisabled ? 0.62 : 1,
                }}
              >
                {/* Top illustration */}
                <div style={{ position: 'relative' }}>
                  <TopicHeroIllustration accent={topic.accent} name={topic.name} />
                  {topic.isTopPick && (
                    <div style={{
                      position: 'absolute',
                      top: 14,
                      right: 14,
                      backgroundColor: '#FBBF24',
                      color: '#1F1300',
                      fontSize: 11,
                      fontWeight: 700,
                      letterSpacing: '0.08em',
                      padding: '6px 10px',
                      borderRadius: 6,
                    }}>
                      TOP PICK
                    </div>
                  )}
                  {topic.comingSoon && (
                    <div style={{
                      position: 'absolute',
                      top: 14,
                      right: 14,
                      backgroundColor: '#1F2937',
                      color: '#F1F5F9',
                      fontSize: 11,
                      fontWeight: 700,
                      letterSpacing: '0.08em',
                      padding: '6px 10px',
                      borderRadius: 6,
                    }}>
                      COMING SOON
                    </div>
                  )}
                </div>

                {/* Body */}
                <div style={{ padding: '24px 28px 28px' }}>
                  <p style={{ fontSize: 11, fontWeight: 700, color: accentColor, textTransform: 'uppercase', letterSpacing: '0.09em', margin: '0 0 12px 0' }}>
                    Learning Path · {topic.chapters} Chapters
                  </p>
                  <h3 style={{ fontSize: 22, fontWeight: 700, color: '#0F172A', margin: '0 0 10px 0', letterSpacing: '-0.01em', lineHeight: 1.25 }}>
                    {topic.name}
                  </h3>
                  <p style={{ fontSize: 15, color: '#64748B', margin: 0, fontWeight: 400, lineHeight: 1.5 }}>
                    {topic.tagline}
                  </p>
                </div>
              </button>
            )
          })}
        </div>

        {/* Footnote */}
        <p style={{ marginTop: 64, textAlign: 'center', fontSize: 12, color: '#94A3B8', fontWeight: 400, letterSpacing: '0.01em' }}>
          Catalyst v0 — an AI tutor that sketches as it teaches.
        </p>
      </div>

      <style jsx global>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&display=swap');
        * { box-sizing: border-box; }
        body { margin: 0; background: #FFFFFF; }
        @media (max-width: 1000px) {
          div[style*="gridTemplateColumns: repeat(3, 1fr)"] { grid-template-columns: repeat(2, 1fr) !important; }
        }
        @media (max-width: 640px) {
          div[style*="padding: 64px 48px 48px"] { padding: 32px 20px 24px !important; }
          div[style*="gridTemplateColumns: repeat(3, 1fr)"] { grid-template-columns: 1fr !important; }
          h1[style] { font-size: 20px !important; }
        }
      `}</style>
    </div>
  )
}
