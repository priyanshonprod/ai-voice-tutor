'use client'

import React from 'react'

type ChipState = 'default' | 'doubt' | 'post-lesson'

interface QuickChipsProps {
  state: ChipState
  onChipClick: (label: string) => void
}

interface ChipConfig {
  label: string
  isPrimary: boolean
}

const chipSets: Record<ChipState, ChipConfig[]> = {
  default: [
    { label: 'Repeat that', isPrimary: false },
    { label: 'Slower please', isPrimary: false },
    { label: 'I have a doubt', isPrimary: false },
  ],
  doubt: [
    { label: 'Got it, continue', isPrimary: true },
    { label: 'Tell me more', isPrimary: false },
  ],
  'post-lesson': [
    { label: 'Start next lesson', isPrimary: true },
    { label: 'Ask a question', isPrimary: false },
  ],
}

export default function QuickChips({ state, onChipClick }: QuickChipsProps) {
  const chips = chipSets[state]

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 8,
        padding: '8px 0',
      }}
    >
      {chips.map((chip) => (
        <button
          key={chip.label}
          onClick={() => onChipClick(chip.label)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '8px 16px',
            borderRadius: 20,
            border: 'none',
            backgroundColor: chip.isPrimary ? '#18D0EB' : '#333333',
            color: chip.isPrimary ? '#111111' : '#F0F0F0',
            fontFamily: "'DM Sans', sans-serif",
            fontSize: 13,
            fontWeight: 500,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            whiteSpace: 'nowrap',
          }}
          onMouseEnter={(e) => {
            if (chip.isPrimary) {
              e.currentTarget.style.backgroundColor = '#14B8CC'
            } else {
              e.currentTarget.style.backgroundColor = '#444444'
            }
          }}
          onMouseLeave={(e) => {
            if (chip.isPrimary) {
              e.currentTarget.style.backgroundColor = '#18D0EB'
            } else {
              e.currentTarget.style.backgroundColor = '#333333'
            }
          }}
        >
          {chip.label}
        </button>
      ))}
    </div>
  )
}
