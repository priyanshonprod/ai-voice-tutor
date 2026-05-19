'use client'

import React from 'react'
import { Volume2, VolumeX, X } from 'lucide-react'

type Status = 'teaching' | 'paused' | 'muted' | 'thinking'

interface SessionTopBarProps {
  lessonName: string
  chapterNumber: number
  status: Status
  onMute: () => void
  onExit: () => void
}

export default function SessionTopBar({
  lessonName,
  chapterNumber,
  status,
  onMute,
  onExit,
}: SessionTopBarProps) {
  const isMuted = status === 'muted'

  return (
    <div
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 50,
        width: '100%',
        height: 48,
        backgroundColor: '#111111',
        borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 24px',
        fontFamily: "'DM Sans', sans-serif",
      }}
    >
      {/* Left: Lesson name + chapter */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: '#EEEEEE', letterSpacing: '-0.01em' }}>
          {lessonName}
        </span>
        <span style={{ fontSize: 13, fontWeight: 400, color: '#555555' }}>
          · Ch. {chapterNumber}
        </span>
      </div>

      {/* Center: v0 note */}
      <div style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', fontSize: 11, color: '#666666', fontWeight: 500, letterSpacing: '0.01em', pointerEvents: 'none' }}>
        v0 version — improvements underway
      </div>

      {/* Right: Mute + Exit */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <button
          onClick={onMute}
          aria-label={isMuted ? 'Unmute' : 'Mute'}
          style={{
            width: 36,
            height: 36,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 10,
            border: 'none',
            backgroundColor: isMuted ? 'rgba(248, 113, 113, 0.12)' : 'transparent',
            cursor: 'pointer',
            transition: 'background-color 0.15s ease',
          }}
          onMouseEnter={(e) => {
            if (!isMuted) e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)'
          }}
          onMouseLeave={(e) => {
            if (!isMuted) e.currentTarget.style.backgroundColor = 'transparent'
          }}
        >
          {isMuted ? (
            <VolumeX size={18} color="#F87171" />
          ) : (
            <Volume2 size={18} color="#555555" />
          )}
        </button>

        <button
          onClick={onExit}
          aria-label="Exit session"
          style={{
            width: 36,
            height: 36,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 10,
            border: 'none',
            backgroundColor: 'transparent',
            cursor: 'pointer',
            transition: 'background-color 0.15s ease',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(248, 113, 113, 0.12)' }}
          onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
        >
          <X size={18} color="#555555" />
        </button>
      </div>
    </div>
  )
}
