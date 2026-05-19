'use client'

import React, { useState, useCallback, useRef } from 'react'
import { Mic, Send } from 'lucide-react'

interface MessageInputProps {
  onSend: (message: string) => void
  onVoiceStart: () => void
  onVoiceEnd: () => void
  isListening: boolean
  showMic?: boolean
}

export default function MessageInput({
  onSend,
  onVoiceStart,
  onVoiceEnd,
  isListening,
  showMic = true,
}: MessageInputProps) {
  const [text, setText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const handleSend = useCallback(() => {
    const trimmed = text.trim()
    if (!trimmed) return
    onSend(trimmed)
    setText('')
    inputRef.current?.focus()
  }, [text, onSend])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        handleSend()
      }
    },
    [handleSend]
  )

  const handleMicClick = useCallback(() => {
    if (isListening) {
      onVoiceEnd()
    } else {
      onVoiceStart()
    }
  }, [isListening, onVoiceStart, onVoiceEnd])

  const showSend = text.trim().length > 0

  return (
    <>
      {isListening && (
        <style>
          {`
            @keyframes listeningRing {
              0% { box-shadow: 0 0 0 0 rgba(26, 86, 219, 0.4); }
              70% { box-shadow: 0 0 0 8px rgba(26, 86, 219, 0); }
              100% { box-shadow: 0 0 0 0 rgba(26, 86, 219, 0); }
            }
          `}
        </style>
      )}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          width: '100%',
          height: 48,
          backgroundColor: '#2D2D2D',
          border: '1px solid #444444',
          borderRadius: 24,
          padding: '0 8px 0 16px',
          gap: 8,
          fontFamily: "'DM Sans', sans-serif",
        }}
      >
        <input
          ref={inputRef}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask anything..."
          style={{
            flex: 1,
            border: 'none',
            outline: 'none',
            backgroundColor: 'transparent',
            fontSize: 14,
            color: '#F0F0F0',
            fontFamily: "'DM Sans', sans-serif",
            lineHeight: '20px',
          }}
        />

        {/* Mic button */}
        {showMic && (
          <button
            onClick={handleMicClick}
            aria-label={isListening ? 'Stop listening' : 'Start listening'}
            style={{
              width: 36,
              height: 36,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '50%',
              border: 'none',
              backgroundColor: isListening ? '#0D3331' : 'transparent',
              cursor: 'pointer',
              transition: 'background-color 0.15s ease',
              flexShrink: 0,
              animation: isListening ? 'listeningRing 1.2s infinite' : 'none',
            }}
            onMouseEnter={(e) => {
              if (!isListening)
                e.currentTarget.style.backgroundColor = '#333333'
            }}
            onMouseLeave={(e) => {
              if (!isListening)
                e.currentTarget.style.backgroundColor = 'transparent'
            }}
          >
            <Mic
              size={18}
              color={isListening ? '#18D0EB' : '#9CA3AF'}
            />
          </button>
        )}

        {/* Send button -- appears only when text present */}
        {showSend && (
          <button
            onClick={handleSend}
            aria-label="Send message"
            style={{
              width: 36,
              height: 36,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '50%',
              border: 'none',
              backgroundColor: '#18D0EB',
              cursor: 'pointer',
              transition: 'background-color 0.15s ease',
              flexShrink: 0,
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = '#14B8CC'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = '#1A56DB'
            }}
          >
            <Send size={16} color="#111111" />
          </button>
        )}
      </div>
    </>
  )
}
