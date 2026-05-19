'use client'

import React from 'react'
import ChatThread from './ChatThread'
import QuickChips from './QuickChips'
import MessageInput from './MessageInput'

interface Message {
  id: string
  role: 'ai' | 'student' | 'system'
  text: string
  isDoubt?: boolean
}

type ChipState = 'default' | 'doubt' | 'post-lesson'

interface InteractionPanelProps {
  messages: Message[]
  chipState: ChipState
  isStreaming: boolean
  isListening: boolean
  onSend: (message: string) => void
  onChipClick: (label: string) => void
  onVoiceStart: () => void
  onVoiceEnd: () => void
}

export default function InteractionPanel({
  messages,
  chipState,
  isStreaming,
  isListening,
  onSend,
  onChipClick,
  onVoiceStart,
  onVoiceEnd,
}: InteractionPanelProps) {
  return (
    <div
      style={{
        width: 360,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: '#1C1C1C',
        borderLeft: '1px solid #333333',
        fontFamily: "'DM Sans', sans-serif",
      }}
    >
      {/* Scrollable chat area */}
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        <ChatThread messages={messages} isStreaming={isStreaming} />
      </div>

      {/* Fixed bottom: chips + input */}
      <div
        style={{
          flexShrink: 0,
          padding: '8px 16px 16px 16px',
          borderTop: messages.length > 0 ? '1px solid #333333' : 'none',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <QuickChips state={chipState} onChipClick={onChipClick} />
        <MessageInput
          onSend={onSend}
          onVoiceStart={onVoiceStart}
          onVoiceEnd={onVoiceEnd}
          isListening={isListening}
        />
      </div>
    </div>
  )
}
