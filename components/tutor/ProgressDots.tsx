'use client'

import React from 'react'

interface ProgressDotsProps {
  totalSteps: number
  currentStep: number
  completedSteps: number
}

export default function ProgressDots({
  totalSteps,
  currentStep,
  completedSteps,
}: ProgressDotsProps) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 0',
      }}
    >
      {Array.from({ length: totalSteps }, (_, index) => {
        const isActive = index === currentStep
        const isCompleted = index < completedSteps

        let backgroundColor = 'rgba(255, 255, 255, 0.10)' // upcoming
        let size = 6

        if (isActive) {
          backgroundColor = '#FFFFFF'
          size = 8
        } else if (isCompleted) {
          backgroundColor = 'rgba(255, 255, 255, 0.35)'
          size = 6
        }

        return (
          <div
            key={index}
            style={{
              width: size,
              height: size,
              borderRadius: '50%',
              backgroundColor,
              boxShadow: 'none',
              transition: 'all 0.2s ease-out',
              flexShrink: 0,
            }}
          />
        )
      })}
    </div>
  )
}
