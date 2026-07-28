'use client'

import React, { useRef, useState } from 'react'
import { prefetch, isPrefetchable } from '@/lib/narration-cache'

// Module-level guard: route-level warmup (204) fires at most once per session.
let warmupFired = false

type Difficulty = 'easy' | 'medium' | 'hard'

interface TopicCardProps {
  name: string
  estimatedTime: string
  difficulty: Difficulty
  isContinue?: boolean
  progress?: number
  onClick: () => void
}

const difficultyConfig: Record<Difficulty, { color: string; label: string }> = {
  easy: { color: '#22C55E', label: 'Easy' },
  medium: { color: '#F59E0B', label: 'Medium' },
  hard: { color: '#EF4444', label: 'Hard' },
}

export default function TopicCard({
  name,
  estimatedTime,
  difficulty,
  isContinue = false,
  progress,
  onClick,
}: TopicCardProps) {
  const [isHovered, setIsHovered] = useState(false)
  const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const { color: diffColor, label: diffLabel } = difficultyConfig[difficulty]

  const handleHoverStart = () => {
    setIsHovered(true)

    // Fire the free 204 route-warmup on the first hover of the session
    if (!warmupFired) {
      warmupFired = true
      try {
        fetch('/api/tutor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic: name, mode: 'narrate', warmup: true }),
          keepalive: true,
        }).catch(() => { /* best-effort */ })
      } catch { /* noop */ }
    }

    // Real Gemini prefetch — scoped to the two demo topics only, gated on
    // 400ms hover to filter out fly-over cursors. Consumes 1 req from the
    // 250/day Flash quota per real prefetch.
    if (isPrefetchable(name)) {
      if (prefetchTimerRef.current) clearTimeout(prefetchTimerRef.current)
      prefetchTimerRef.current = setTimeout(() => { prefetch(name) }, 400)
    }
  }

  const handleHoverEnd = () => {
    setIsHovered(false)
    if (prefetchTimerRef.current) {
      clearTimeout(prefetchTimerRef.current)
      prefetchTimerRef.current = null
    }
  }

  // Unlock browser audio autoplay on the click gesture, before navigating away.
  // A silent play() inside the user gesture grants Chrome/Safari permission for
  // subsequent autoplay on this origin (survives the /tutor → /tutor/session nav).
  const handleClick = () => {
    try {
      const a = new Audio(
        'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA='
      )
      a.volume = 0
      a.play().catch(() => { /* ignore — narration will retry on next gesture */ })
    } catch { /* noop */ }
    // Click-without-hover safety net — kicks off prefetch so the session page
    // finds a cache entry when it mounts a moment later.
    if (isPrefetchable(name)) prefetch(name)
    onClick()
  }

  return (
    <button
      onClick={handleClick}
      onMouseEnter={handleHoverStart}
      onTouchStart={handleHoverStart}
      onMouseLeave={handleHoverEnd}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        width: '100%',
        padding: isContinue ? '22px 24px' : '18px 20px',
        backgroundColor: isHovered ? '#222222' : '#1A1A1A',
        borderRadius: 14,
        border: `1px solid ${isHovered ? '#444444' : '#2A2A2A'}`,
        borderLeft: isContinue ? '2px solid #FFFFFF' : `1px solid ${isHovered ? '#444444' : '#2A2A2A'}`,
        cursor: 'pointer',
        textAlign: 'left',
        fontFamily: "'DM Sans', sans-serif",
        transition: 'all 0.18s cubic-bezier(0.4, 0, 0.2, 1)',
        transform: isHovered ? 'translateY(-1px)' : 'translateY(0)',
        boxShadow: 'none',
        outline: 'none',
      }}
    >
      {/* Topic name */}
      <h3 style={{ fontSize: isContinue ? 17 : 15, fontWeight: 600, color: '#EEEEEE', margin: 0, lineHeight: 1.4, letterSpacing: '-0.01em' }}>
        {name}
      </h3>

      {/* Progress bar for continue cards */}
      {isContinue && progress !== undefined && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ width: '100%', height: 3, backgroundColor: '#2A2A2A', borderRadius: 2, overflow: 'hidden' }}>
            <div style={{
              width: `${Math.min(Math.max(progress, 0), 100)}%`,
              height: '100%',
              backgroundColor: '#FFFFFF',
              borderRadius: 2,
              transition: 'width 0.4s ease',
            }} />
          </div>
          <span style={{ fontSize: 11, color: '#DDDDDD', fontWeight: 500 }}>{progress}% complete</span>
        </div>
      )}

      {/* Metadata row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {/* Difficulty */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div style={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: diffColor, flexShrink: 0 }} />
          <span style={{ fontSize: 12, color: '#666666', fontWeight: 500 }}>{diffLabel}</span>
        </div>

        <div style={{ width: 3, height: 3, borderRadius: '50%', backgroundColor: '#333333', flexShrink: 0 }} />

        {/* Time */}
        <span style={{ fontSize: 12, color: '#666666' }}>{estimatedTime}</span>

        {/* Continue CTA */}
        {isContinue && (
          <span style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 600, color: '#DDDDDD', display: 'flex', alignItems: 'center', gap: 3 }}>
            Continue
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
              <path d="M6 4L10 8L6 12" stroke="#DDDDDD" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </span>
        )}
      </div>
    </button>
  )
}
