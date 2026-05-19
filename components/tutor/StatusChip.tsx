'use client'

import React from 'react'

type Status = 'teaching' | 'paused' | 'muted' | 'thinking'

interface StatusChipProps {
  status: Status
}

const statusConfig: Record<Status, { bg: string; text: string; dot: string; label: string }> = {
  teaching: { bg: 'rgba(255, 255, 255, 0.08)', text: '#CCCCCC', dot: '#FFFFFF', label: 'TEACHING' },
  paused:   { bg: 'rgba(255, 255, 255, 0.06)', text: '#999999', dot: '#999999', label: 'PAUSED' },
  muted:    { bg: 'rgba(255, 255, 255, 0.04)', text: '#666666', dot: '#555555', label: 'MUTED' },
  thinking: { bg: 'rgba(255, 255, 255, 0.08)', text: '#CCCCCC', dot: '#FFFFFF', label: 'THINKING' },
}

export default function StatusChip({ status }: StatusChipProps) {
  const cfg = statusConfig[status]
  const isPulsing = status === 'thinking'

  return (
    <>
      {isPulsing && (
        <style>{`
          @keyframes chipPulse {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.45; }
          }
        `}</style>
      )}
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          backgroundColor: cfg.bg,
          color: cfg.text,
          borderRadius: 20,
          padding: '5px 12px',
          fontFamily: "'DM Sans', sans-serif",
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: '0.05em',
          textTransform: 'uppercase',
          lineHeight: 1,
          whiteSpace: 'nowrap',
          animation: isPulsing ? 'chipPulse 1.5s ease-in-out infinite' : 'none',
        }}
      >
        <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: cfg.dot, flexShrink: 0, display: 'inline-block' }} />
        {cfg.label}
      </span>
    </>
  )
}
