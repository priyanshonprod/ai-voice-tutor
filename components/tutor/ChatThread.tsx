'use client'

import React, { useEffect, useRef, useState } from 'react'

interface Message {
  id: string
  role: 'ai' | 'student' | 'system'
  text: string
  isDoubt?: boolean
}

interface ChatThreadProps {
  messages: Message[]
  isStreaming: boolean
}

function TypewriterText({ text, isStreaming }: { text: string; isStreaming: boolean }) {
  const [displayedText, setDisplayedText] = useState('')
  const [isComplete, setIsComplete] = useState(false)
  const indexRef = useRef(0)

  useEffect(() => {
    if (!isStreaming) {
      setDisplayedText(text)
      setIsComplete(true)
      return
    }

    setDisplayedText('')
    indexRef.current = 0
    setIsComplete(false)

    const interval = setInterval(() => {
      indexRef.current += 1
      if (indexRef.current >= text.length) {
        setDisplayedText(text)
        setIsComplete(true)
        clearInterval(interval)
      } else {
        setDisplayedText(text.slice(0, indexRef.current))
      }
    }, 20)

    return () => clearInterval(interval)
  }, [text, isStreaming])

  return (
    <span>
      {displayedText}
      {isStreaming && !isComplete && (
        <span
          style={{
            display: 'inline-block',
            width: 2,
            height: '1em',
            backgroundColor: '#6B7280',
            marginLeft: 1,
            verticalAlign: 'text-bottom',
            animation: 'cursorBlink 0.8s step-end infinite',
          }}
        />
      )}
    </span>
  )
}

function MessageBubble({
  message,
  isLatest,
  isStreaming,
}: {
  message: Message
  isLatest: boolean
  isStreaming: boolean
}) {
  if (message.role === 'system') {
    return (
      <div
        style={{
          textAlign: 'center',
          padding: '8px 16px',
          color: '#9CA3AF',
          fontSize: 13,
          fontFamily: "'DM Sans', sans-serif",
        }}
      >
        {message.text}
      </div>
    )
  }

  const isAI = message.role === 'ai'
  const isStudent = message.role === 'student'
  const shouldStream = isAI && isLatest && isStreaming

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: isStudent ? 'flex-end' : 'flex-start',
        padding: '4px 0',
      }}
    >
      <div
        style={{
          maxWidth: '80%',
          padding: '10px 16px',
          borderRadius: 16,
          borderTopLeftRadius: isAI ? 4 : 16,
          borderTopRightRadius: isStudent ? 4 : 16,
          backgroundColor: isAI ? '#2D2D2D' : '#18D0EB',
          color: isAI ? '#F0F0F0' : '#111111',
          fontSize: 14,
          lineHeight: 1.6,
          fontFamily: "'DM Sans', sans-serif",
          borderLeft: message.isDoubt ? '2px solid #D8B4FE' : 'none',
          wordBreak: 'break-word' as const,
        }}
      >
        {shouldStream ? (
          <TypewriterText text={message.text} isStreaming />
        ) : (
          message.text
        )}
      </div>
    </div>
  )
}

export default function ChatThread({ messages, isStreaming }: ChatThreadProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const isUserScrolledUpRef = useRef(false)

  // Auto-scroll to latest message unless user scrolled up
  useEffect(() => {
    if (scrollRef.current && !isUserScrolledUpRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, isStreaming])

  const handleScroll = () => {
    if (!scrollRef.current) return
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current
    // If user is within 80px of bottom, consider them "at bottom"
    isUserScrolledUpRef.current = scrollHeight - scrollTop - clientHeight > 80
  }

  if (messages.length === 0) {
    return null
  }

  return (
    <>
      <style>
        {`
          @keyframes cursorBlink {
            0%, 100% { opacity: 1; }
            50% { opacity: 0; }
          }
        `}
      </style>
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '16px 16px 8px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
          minHeight: 0,
        }}
      >
        {messages.map((msg, index) => (
          <MessageBubble
            key={msg.id}
            message={msg}
            isLatest={index === messages.length - 1}
            isStreaming={isStreaming}
          />
        ))}
      </div>
    </>
  )
}
