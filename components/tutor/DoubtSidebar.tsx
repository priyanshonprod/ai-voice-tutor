'use client'

import React from 'react'
import { X } from 'lucide-react'
import ChatThread from './ChatThread'
import MessageInput from './MessageInput'

interface Message {
  id: string
  role: 'ai' | 'student' | 'system'
  text: string
  isDoubt?: boolean
}

interface DoubtSidebarProps {
  isOpen: boolean
  onClose: () => void
  messages: Message[]
  isStreaming: boolean
  onSend: (message: string) => void
}

export default function DoubtSidebar({
  isOpen,
  onClose,
  messages,
  isStreaming,
  onSend,
}: DoubtSidebarProps) {
  return (
    <>
      <style>{`
        @media (max-width: 767px) {
          .doubt-sidebar {
            position: fixed !important;
            bottom: 0 !important;
            left: 0 !important;
            right: 0 !important;
            top: auto !important;
            width: 100% !important;
            height: 70vh !important;
            border-left: none !important;
            border-top: 1px solid #333333 !important;
            border-radius: 16px 16px 0 0 !important;
            z-index: 70 !important;
          }
          .doubt-sidebar-backdrop {
            display: block !important;
          }
        }
      `}</style>

      {/* Backdrop for mobile */}
      {isOpen && (
        <div
          className="doubt-sidebar-backdrop"
          onClick={onClose}
          style={{
            display: 'none', // only shows on mobile via CSS
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            zIndex: 65,
          }}
        />
      )}

      <div
        className="doubt-sidebar"
        style={{
          width: isOpen ? 380 : 0,
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: '#1C1C1C',
          borderLeft: isOpen ? '1px solid #333333' : 'none',
          fontFamily: "'DM Sans', sans-serif",
          overflow: 'hidden',
          transition: 'width 0.3s ease',
          flexShrink: 0,
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderBottom: '1px solid #333333',
            flexShrink: 0,
            minWidth: 380,
          }}
        >
          <span style={{ fontSize: 15, fontWeight: 600, color: '#F0F0F0' }}>
            Doubts
          </span>
          <button
            onClick={onClose}
            aria-label="Close doubts panel"
            style={{
              width: 32,
              height: 32,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 8,
              border: 'none',
              backgroundColor: 'transparent',
              cursor: 'pointer',
              transition: 'background-color 0.15s ease',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#2D2D2D' }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
          >
            <X size={18} color="#9CA3AF" />
          </button>
        </div>

        {/* Chat area */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            overflow: 'hidden',
            minWidth: 380,
          }}
        >
          {messages.length === 0 ? (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 28, marginBottom: 8 }}>?</div>
                <div style={{ fontSize: 14, color: '#6B7280', lineHeight: '20px' }}>
                  Type a question below or use the mic on the instructor bar to ask a doubt.
                </div>
              </div>
            </div>
          ) : (
            <ChatThread messages={messages} isStreaming={isStreaming} />
          )}
        </div>

        {/* Input — no mic button here (mic is on InstructorBar) */}
        <div
          style={{
            flexShrink: 0,
            padding: '8px 16px 16px 16px',
            borderTop: '1px solid #333333',
            minWidth: 380,
          }}
        >
          <MessageInput
            onSend={onSend}
            onVoiceStart={() => {}}
            onVoiceEnd={() => {}}
            isListening={false}
            showMic={false}
          />
        </div>
      </div>
    </>
  )
}
