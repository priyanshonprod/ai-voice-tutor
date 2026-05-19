'use client'

import React from 'react'

interface VoiceWaveformProps {
  isActive: boolean
  color?: string
}

export default function VoiceWaveform({
  isActive,
  color = '#DDDDDD',
}: VoiceWaveformProps) {
  const delays = [0, 0.15, 0.3, 0.45]

  return (
    <>
      <style>
        {`
          @keyframes voiceBar {
            0%, 100% { transform: scaleY(0.4); }
            50% { transform: scaleY(1); }
          }
        `}
      </style>
      <div
        style={{
          width: 48,
          height: 24,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 4,
          flexShrink: 0,
        }}
      >
        {delays.map((delay, index) => (
          <div
            key={index}
            style={{
              width: 3.5,
              height: isActive ? '100%' : 6,
              backgroundColor: isActive ? color : 'rgba(255, 255, 255, 0.12)',
              borderRadius: 2,
              transformOrigin: 'center',
              transition: 'height 0.2s ease-out, background-color 0.2s ease-out',
              animation: isActive
                ? `voiceBar 0.8s ease-in-out ${delay}s infinite`
                : 'none',
            }}
          />
        ))}
      </div>
    </>
  )
}
