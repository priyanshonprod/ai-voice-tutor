'use client'

import React, { useEffect, useRef, useState } from 'react'
import VoiceWaveform from './VoiceWaveform'

interface Step {
  id: string
  text: string
  type: 'narration' | 'formula' | 'example'
  isCurrentStep: boolean
  isDimmed: boolean
}

interface InterruptStep {
  id: string
  text: string
  type: 'narration' | 'formula' | 'example'
}

interface TeachingBoardProps {
  steps: Step[]
  isPaused: boolean
  interruptStep?: InterruptStep
}

function StepContent({
  step,
  isInterrupt = false,
}: {
  step: Step | InterruptStep
  isInterrupt?: boolean
}) {
  const [isVisible, setIsVisible] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = setTimeout(() => setIsVisible(true), 50)
    return () => clearTimeout(timer)
  }, [])

  const textColor = isInterrupt ? '#6D28D9' : '#111827'
  const isCurrentStep = 'isCurrentStep' in step ? step.isCurrentStep : true
  const isDimmed = 'isDimmed' in step ? step.isDimmed : false

  const getTypeStyles = (): React.CSSProperties => {
    switch (step.type) {
      case 'formula':
        return {
          fontFamily: "'Lora', Georgia, 'Times New Roman', serif",
          fontSize: 18,
          fontWeight: 500,
          fontStyle: 'italic',
          backgroundColor: isInterrupt ? '#F5F3FF' : '#F9FAFB',
          padding: '16px 24px',
          borderRadius: 8,
          borderLeft: isInterrupt
            ? '3px solid #6D28D9'
            : '3px solid #1A56DB',
        }
      case 'example':
        return {
          fontFamily: "'Lora', Georgia, 'Times New Roman', serif",
          fontSize: 17,
          lineHeight: 1.7,
          backgroundColor: isInterrupt ? '#F5F3FF' : '#FFF7ED',
          padding: '16px 24px',
          borderRadius: 8,
          borderLeft: isInterrupt
            ? '3px solid #6D28D9'
            : '3px solid #F59E0B',
        }
      case 'narration':
      default:
        return {
          fontFamily: "'Lora', Georgia, 'Times New Roman', serif",
          fontSize: 17,
          lineHeight: 1.7,
        }
    }
  }

  return (
    <div
      ref={ref}
      style={{
        opacity: isVisible ? (isDimmed ? 0.6 : 1) : 0,
        transform: isVisible ? 'translateY(0)' : 'translateY(8px)',
        transition: 'opacity 0.2s ease-out, transform 0.2s ease-out',
        color: textColor,
        marginBottom: 24,
        ...getTypeStyles(),
      }}
    >
      {step.text}
    </div>
  )
}

export default function TeachingBoard({
  steps,
  isPaused,
  interruptStep,
}: TeachingBoardProps) {
  const boardRef = useRef<HTMLDivElement>(null)
  const isActive = !isPaused

  // Auto-scroll to bottom when new steps appear
  useEffect(() => {
    if (boardRef.current) {
      boardRef.current.scrollTo({
        top: boardRef.current.scrollHeight,
        behavior: 'smooth',
      })
    }
  }, [steps.length, interruptStep])

  return (
    <div
      style={{
        position: 'relative',
        backgroundColor: '#FFFFFF',
        borderTop: `2px solid ${isActive ? '#1A56DB' : '#E5E7EB'}`,
        borderRadius: 12,
        border: '1px solid #E5E7EB',
        borderTopWidth: 2,
        borderTopColor: isActive ? '#1A56DB' : '#E5E7EB',
        opacity: isPaused ? 0.6 : 1,
        transition: 'opacity 0.3s ease, border-color 0.3s ease',
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        minHeight: 0,
        overflow: 'hidden',
      }}
    >
      <div
        ref={boardRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: 40,
          paddingBottom: 64,
        }}
      >
        {steps.map((step) => (
          <StepContent key={step.id} step={step} />
        ))}

        {interruptStep && (
          <StepContent step={interruptStep} isInterrupt />
        )}
      </div>

      {/* Voice waveform positioned bottom-right */}
      <div
        style={{
          position: 'absolute',
          bottom: 16,
          right: 16,
        }}
      >
        <VoiceWaveform isActive={isActive} />
      </div>
    </div>
  )
}
