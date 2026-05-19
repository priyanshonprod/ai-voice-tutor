'use client'

import React from 'react'

interface NextLesson {
  name: string
  time: string
}

interface SessionEndCardProps {
  lessonName: string
  duration: string
  covered: string[]
  didWell: string
  nextLesson: NextLesson
  onNext: () => void
  onHome: () => void
}

export default function SessionEndCard({
  lessonName,
  duration,
  covered,
  didWell,
  nextLesson,
  onNext,
  onHome,
}: SessionEndCardProps) {
  // Limit to 3 bullet points max
  const coveredItems = covered.slice(0, 3)

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.7)',
        fontFamily: "'DM Sans', sans-serif",
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 560,
          backgroundColor: '#1C1C1C',
          borderRadius: 16,
          border: '1px solid #333333',
          padding: 32,
          margin: 16,
          position: 'relative',
        }}
      >
        {/* Header */}
        <div style={{ marginBottom: 24 }}>
          <h2
            style={{
              fontSize: 20,
              fontWeight: 600,
              color: '#F0F0F0',
              margin: 0,
              marginBottom: 4,
            }}
          >
            {lessonName}
          </h2>
          <p
            style={{
              fontSize: 14,
              color: '#9CA3AF',
              margin: 0,
            }}
          >
            {duration}
          </p>
        </div>

        {/* What we covered */}
        <div style={{ marginBottom: 24 }}>
          <h3
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: '#F0F0F0',
              margin: 0,
              marginBottom: 12,
              textTransform: 'uppercase' as const,
              letterSpacing: '0.04em',
            }}
          >
            What we covered
          </h3>
          <ul
            style={{
              margin: 0,
              paddingLeft: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {coveredItems.map((item, index) => (
              <li
                key={index}
                style={{
                  fontSize: 14,
                  lineHeight: 1.6,
                  color: '#D1D5DB',
                }}
              >
                {item}
              </li>
            ))}
          </ul>
        </div>

        {/* What you did well */}
        <div
          style={{
            marginBottom: 24,
            padding: 16,
            backgroundColor: '#0D2818',
            borderRadius: 8,
          }}
        >
          <h3
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: '#78C850',
              margin: 0,
              marginBottom: 8,
              textTransform: 'uppercase' as const,
              letterSpacing: '0.04em',
            }}
          >
            You did well
          </h3>
          <p
            style={{
              fontSize: 14,
              lineHeight: 1.6,
              color: '#78C850',
              margin: 0,
            }}
          >
            {didWell}
          </p>
        </div>

        {/* Next lesson suggestion */}
        <div
          style={{
            marginBottom: 32,
            padding: 16,
            backgroundColor: '#2D2D2D',
            borderRadius: 8,
          }}
        >
          <p
            style={{
              fontSize: 13,
              color: '#9CA3AF',
              margin: 0,
              marginBottom: 4,
            }}
          >
            Suggested next session
          </p>
          <p
            style={{
              fontSize: 15,
              fontWeight: 600,
              color: '#F0F0F0',
              margin: 0,
            }}
          >
            {nextLesson.name}
          </p>
          <p
            style={{
              fontSize: 13,
              color: '#9CA3AF',
              margin: 0,
              marginTop: 2,
            }}
          >
            {nextLesson.time}
          </p>
        </div>

        {/* Buttons */}
        <div
          style={{
            display: 'flex',
            gap: 12,
          }}
        >
          <button
            onClick={onNext}
            style={{
              flex: 1,
              height: 44,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 8,
              border: 'none',
              backgroundColor: '#18D0EB',
              color: '#111111',
              fontSize: 14,
              fontWeight: 600,
              fontFamily: "'DM Sans', sans-serif",
              cursor: 'pointer',
              transition: 'background-color 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = '#14B8CC'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = '#1A56DB'
            }}
          >
            Start next lesson
          </button>
          <button
            onClick={onHome}
            style={{
              flex: 1,
              height: 44,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 8,
              border: '1px solid #444444',
              backgroundColor: '#2D2D2D',
              color: '#D1D5DB',
              fontSize: 14,
              fontWeight: 600,
              fontFamily: "'DM Sans', sans-serif",
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = '#333333'
              e.currentTarget.style.borderColor = '#555555'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = '#2D2D2D'
              e.currentTarget.style.borderColor = '#444444'
            }}
          >
            Go home
          </button>
        </div>
      </div>
    </div>
  )
}
