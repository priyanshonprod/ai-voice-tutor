'use client'

import React, { useRef, useEffect } from 'react'
import { Pause, Play, Mic, MessageSquare } from 'lucide-react'
import VoiceWaveform from './VoiceWaveform'
import StatusChip from './StatusChip'

type Status = 'teaching' | 'paused' | 'muted' | 'thinking'

export interface InstructorMessage {
  id: string
  role: 'instructor' | 'student'
  text: string
  timestamp: number
}

interface InstructorBarProps {
  liveTranscript: string
  instructorMessages: InstructorMessage[]
  status: Status
  isVoiceActive: boolean
  isPaused: boolean
  isRecording: boolean
  isStreaming: boolean
  isModelLoading?: boolean
  waitingForContinue?: boolean
  onPausePlay: () => void
  onMicToggle: () => void
  onOpenDoubtPanel: () => void
}

export default function InstructorBar({
  liveTranscript,
  status,
  isVoiceActive,
  isPaused,
  isRecording,
  isStreaming,
  isModelLoading,
  waitingForContinue,
  onPausePlay,
  onMicToggle,
  onOpenDoubtPanel,
}: InstructorBarProps) {
  const transcriptRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (transcriptRef.current) {
      transcriptRef.current.scrollTop = transcriptRef.current.scrollHeight
    }
  }, [liveTranscript])

  const displayText = liveTranscript
    ? liveTranscript.length > 150
      ? '...' + liveTranscript.slice(-147)
      : liveTranscript
    : null

  // Pause/Play button styles
  const getPausePlayStyles = () => {
    if (waitingForContinue) {
      return {
        width: 52,
        height: 52,
        borderColor: '#FFFFFF',
        backgroundColor: 'rgba(255,255,255,0.12)',
        animation: 'continuePulse 1.2s ease-in-out infinite',
      }
    }
    if (isPaused) {
      return {
        width: 46,
        height: 46,
        borderColor: 'rgba(255,255,255,0.3)',
        backgroundColor: 'rgba(255,255,255,0.08)',
        animation: 'none',
      }
    }
    return {
      width: 46,
      height: 46,
      borderColor: 'rgba(255,255,255,0.3)',
      backgroundColor: 'transparent',
      animation: 'none',
    }
  }

  const ppStyles = getPausePlayStyles()

  return (
    <>
      <style>{`
        @keyframes micPulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(248, 113, 113, 0.4); }
          50% { box-shadow: 0 0 0 8px rgba(248, 113, 113, 0); }
        }
        @keyframes continuePulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(255, 255, 255, 0.3); }
          50% { box-shadow: 0 0 0 10px rgba(255, 255, 255, 0); }
        }
        @media (max-width: 767px) {
          .instructor-bar {
            max-width: 100% !important;
            width: calc(100% - 0px) !important;
            border-radius: 20px 20px 0 0 !important;
            bottom: 0 !important;
            left: 0 !important;
            transform: none !important;
          }
        }
      `}</style>
      <div
        className="instructor-bar"
        style={{
          position: 'fixed',
          bottom: 12,
          left: '50%',
          transform: 'translateX(-50%)',
          width: 'calc(100% - 48px)',
          maxWidth: 640,
          zIndex: 60,
          backgroundColor: 'rgba(20, 20, 20, 0.90)',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          border: '1px solid rgba(255, 255, 255, 0.10)',
          borderRadius: 20,
          fontFamily: "'DM Sans', sans-serif",
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 8px 32px rgba(0, 0, 0, 0.45), 0 2px 8px rgba(0, 0, 0, 0.2)',
        }}
      >
        {/* Live transcript */}
        {displayText && (
          <div
            ref={transcriptRef}
            style={{
              maxHeight: 52,
              overflowY: 'hidden',
              padding: '10px 20px 4px 20px',
              fontSize: 14,
              lineHeight: '20px',
              color: isRecording ? '#EF4444' : '#DDDDDD',
              textAlign: 'center',
              fontStyle: isRecording ? 'italic' : 'normal',
            }}
          >
            {displayText}
          </div>
        )}

        {/* Controls row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 14,
            padding: displayText ? '6px 20px 12px 20px' : '12px 20px',
          }}
        >
          {/* Status chip */}
          <StatusChip status={status} />

          {/* Pause / Play button */}
          <button
            onClick={onPausePlay}
            aria-label={isPaused ? 'Resume' : 'Pause'}
            style={{
              width: ppStyles.width,
              height: ppStyles.height,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '50%',
              border: '2px solid',
              borderColor: ppStyles.borderColor,
              backgroundColor: ppStyles.backgroundColor,
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              flexShrink: 0,
              animation: ppStyles.animation,
            }}
          >
            {isPaused ? (
              <Play size={waitingForContinue ? 24 : 20} color="#EEEEEE" fill="#EEEEEE" />
            ) : (
              <Pause size={20} color="#DDDDDD" />
            )}
          </button>

          {/* Voice waveform */}
          <VoiceWaveform isActive={isVoiceActive && !isPaused} />

          {/* Mic button */}
          <button
            onClick={onMicToggle}
            disabled={isModelLoading}
            aria-label={isRecording ? 'Stop recording' : 'Start recording'}
            title={isModelLoading ? 'Loading...' : isRecording ? 'Tap to stop' : 'Tap to speak'}
            style={{
              width: 46,
              height: 46,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '50%',
              border: '1.5px solid',
              borderColor: isRecording ? '#EF4444' : 'rgba(255, 255, 255, 0.12)',
              backgroundColor: isRecording ? 'rgba(239, 68, 68, 0.15)' : 'transparent',
              cursor: isModelLoading ? 'wait' : 'pointer',
              transition: 'all 0.2s ease',
              flexShrink: 0,
              animation: isRecording ? 'micPulse 1.5s ease-in-out infinite' : 'none',
              opacity: isModelLoading ? 0.5 : 1,
            }}
          >
            <Mic size={20} color={isRecording ? '#EF4444' : '#888888'} />
          </button>

          {/* Open doubts sidebar */}
          <button
            onClick={onOpenDoubtPanel}
            aria-label="Open doubts panel"
            style={{
              width: 42,
              height: 42,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 12,
              border: '1px solid rgba(255, 255, 255, 0.08)',
              backgroundColor: 'rgba(255, 255, 255, 0.04)',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
              flexShrink: 0,
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)'
              e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.12)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.04)'
              e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)'
            }}
          >
            <MessageSquare size={18} color="#777777" />
          </button>
        </div>
      </div>
    </>
  )
}
