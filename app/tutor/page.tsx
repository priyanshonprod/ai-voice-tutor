'use client'

import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import TopicCard from '@/components/tutor/TopicCard'

type Difficulty = 'easy' | 'medium' | 'hard'

interface Topic {
  name: string
  estimatedTime: string
  difficulty: Difficulty
}

interface SavedSession {
  topic: string
  progress: number
  estimatedTime: string
  difficulty: Difficulty
}

const TOPICS: Topic[] = [
  { name: 'Quadratic Equations', estimatedTime: '25 min', difficulty: 'medium' },
  { name: 'Arithmetic Progressions', estimatedTime: '20 min', difficulty: 'easy' },
  { name: 'Triangles & Similarity', estimatedTime: '30 min', difficulty: 'hard' },
  { name: 'Circles & Tangents', estimatedTime: '25 min', difficulty: 'medium' },
  { name: 'Surface Areas & Volumes', estimatedTime: '20 min', difficulty: 'medium' },
  { name: 'Statistics & Probability', estimatedTime: '15 min', difficulty: 'easy' },
  { name: 'Real Numbers', estimatedTime: '15 min', difficulty: 'easy' },
  { name: 'Polynomials', estimatedTime: '20 min', difficulty: 'medium' },
]

const STORAGE_KEY = 'ai-tutor-last-session'

export default function SessionHomePage() {
  const router = useRouter()
  const [lastSession, setLastSession] = useState<SavedSession | null>(null)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    try {
      const stored = localStorage.getItem(STORAGE_KEY)
      if (stored) setLastSession(JSON.parse(stored))
    } catch { /* ignore */ }
  }, [])

  const handleTopicClick = (topicName: string) => {
    router.push(`/tutor/session?topic=${encodeURIComponent(topicName)}`)
  }

  const handleContinue = () => {
    if (lastSession) router.push(`/tutor/session?topic=${encodeURIComponent(lastSession.topic)}`)
  }

  if (!mounted) return null

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#0D0D0D', fontFamily: "'DM Sans', sans-serif", position: 'relative', overflow: 'hidden' }}>
      <div style={{ maxWidth: 960, margin: '0 auto', padding: '48px 40px', position: 'relative', zIndex: 1 }}>
        {/* Top bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 48 }}>
          <span style={{ fontSize: 17, fontWeight: 600, color: '#FFFFFF', letterSpacing: '-0.02em' }}>AI Voice Tutor</span>
          <span style={{ fontSize: 13, color: '#555555', fontWeight: 500 }}>Class 10 · CBSE</span>
        </div>

        {/* Hero */}
        <div style={{ marginBottom: 40 }}>
          <h1 style={{ fontSize: 28, fontWeight: 700, color: '#EEEEEE', margin: '0 0 10px 0', letterSpacing: '-0.02em', lineHeight: 1.3 }}>
            Choose a topic
          </h1>
          <p style={{ fontSize: 15, color: '#666666', margin: 0, fontWeight: 400 }}>
            Pick a topic and your AI tutor will walk you through it, step by step.
          </p>
        </div>

        {/* Continue card */}
        {lastSession && (
          <div style={{ marginBottom: 36 }}>
            <p style={{ fontSize: 11, fontWeight: 600, color: '#555555', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 10px 0' }}>
              Continue where you left off
            </p>
            <TopicCard
              name={lastSession.topic}
              estimatedTime={lastSession.estimatedTime}
              difficulty={lastSession.difficulty}
              isContinue
              progress={lastSession.progress}
              onClick={handleContinue}
            />
          </div>
        )}

        {/* Topic grid */}
        <div>
          <p style={{ fontSize: 11, fontWeight: 600, color: '#555555', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 14px 0' }}>
            All topics
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 12 }}>
            {TOPICS.map((topic) => (
              <TopicCard
                key={topic.name}
                name={topic.name}
                estimatedTime={topic.estimatedTime}
                difficulty={topic.difficulty}
                onClick={() => handleTopicClick(topic.name)}
              />
            ))}
          </div>
        </div>

        {/* v0 note */}
        <p style={{ marginTop: 48, textAlign: 'center', fontSize: 12, color: '#555555', fontWeight: 400, letterSpacing: '0.01em' }}>
          This is a v0 version — improvements underway.
        </p>
      </div>

      <style jsx global>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&display=swap');
        * { box-sizing: border-box; }
        body { margin: 0; }
        @media (max-width: 640px) {
          div[style*="padding: 48px 40px"] { padding: 24px 16px !important; }
          div[style*="gridTemplateColumns: repeat(2, 1fr)"] { grid-template-columns: 1fr !important; }
          h1[style] { font-size: 24px !important; }
        }
      `}</style>
    </div>
  )
}
