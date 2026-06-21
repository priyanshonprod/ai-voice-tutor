'use client'

/* eslint-disable @typescript-eslint/no-explicit-any */

import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import SessionTopBar from '@/components/tutor/SessionTopBar'
import LiveCanvas from '@/components/tutor/LiveCanvas'
import type { DrawCommand } from '@/components/tutor/LiveCanvas'
import InstructorBar from '@/components/tutor/InstructorBar'
import type { InstructorMessage } from '@/components/tutor/InstructorBar'
import DoubtSidebar from '@/components/tutor/DoubtSidebar'
import SessionEndCard from '@/components/tutor/SessionEndCard'
import ProgressDots from '@/components/tutor/ProgressDots'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface StepRecord {
  id: string
  stepIndex: number
  speech: string
  drawCommands: DrawCommand[]
  highlightId: string | null
}

interface Message {
  id: string
  role: 'ai' | 'student' | 'system'
  text: string
  isDoubt?: boolean
}

type Status = 'teaching' | 'paused' | 'muted' | 'thinking'

// ---------------------------------------------------------------------------
// SSE parsing
// ---------------------------------------------------------------------------

function stripCodeFences(text: string): string {
  return text.replace(/```json\s*/g, '').replace(/```\s*/g, '')
}

async function* parseSSE(response: Response) {
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let sseBuffer = ''
  let textAccumulator = ''

  function* extractJSON(raw: string): Generator<any> {
    let depth = 0, start = -1
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] === '{') { if (depth === 0) start = i; depth++ }
      else if (raw[i] === '}') {
        depth--
        if (depth === 0 && start >= 0) {
          try { yield JSON.parse(raw.slice(start, i + 1)) } catch { /* skip */ }
          start = -1
        }
      }
    }
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    sseBuffer += decoder.decode(value, { stream: true })
    const lines = sseBuffer.split('\n')
    sseBuffer = lines.pop() || ''

    for (const line of lines) {
      if (!line.startsWith('data: ')) continue
      const data = line.slice(6)
      if (data === '[DONE]') return
      let event: { type: string; text?: string }
      try { event = JSON.parse(data) } catch { continue }
      if (event.type === 'done') return

      if (event.type === 'text-delta' && event.text) {
        textAccumulator += event.text
        textAccumulator = stripCodeFences(textAccumulator)
        let depth = 0, start = -1, lastEnd = 0
        for (let i = 0; i < textAccumulator.length; i++) {
          if (textAccumulator[i] === '{') { if (depth === 0) start = i; depth++ }
          else if (textAccumulator[i] === '}') {
            depth--
            if (depth === 0 && start >= 0) {
              try {
                const parsed = JSON.parse(textAccumulator.slice(start, i + 1))
                yield parsed; lastEnd = i + 1
              } catch { /* keep accumulating */ }
              start = -1
            }
          }
        }
        if (lastEnd > 0) textAccumulator = textAccumulator.slice(lastEnd)
      }
    }
  }

  textAccumulator = stripCodeFences(textAccumulator)
  for (const obj of extractJSON(textAccumulator)) yield obj
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let _idCounter = 0
function uid(prefix = 'id') {
  _idCounter += 1
  return `${prefix}_${Date.now()}_${_idCounter}`
}

// ---------------------------------------------------------------------------
// Spatial registry — tracks bounding boxes of everything placed on the
// canvas so far in the current step. New elements are checked against it
// and nudged to clear space before being committed.
// Canvas logical size: 1000 × 562.5
// ---------------------------------------------------------------------------

interface BBox { x1: number; y1: number; x2: number; y2: number }

// All occupied regions in this step (cleared on new step or clear command)
let _placedBoxes: BBox[] = []

function bboxesOverlap(a: BBox, b: BBox, padding = 8): boolean {
  return (
    a.x1 - padding < b.x2 + padding &&
    a.x2 + padding > b.x1 - padding &&
    a.y1 - padding < b.y2 + padding &&
    a.y2 + padding > b.y1 - padding
  )
}

function isClear(box: BBox, padding = 8): boolean {
  return !_placedBoxes.some(b => bboxesOverlap(box, b, padding))
}

function register(box: BBox) {
  _placedBoxes.push(box)
}

// ---------------------------------------------------------------------------
// Per-element placement logic
// ---------------------------------------------------------------------------

const CANVAS_W = 1000
const CANVAS_H = 562.5

function placeText(d: any): any {
  const fs: number = d.fontSize ?? 20
  const content: string = d.content ?? ''
  // Estimate text width: ~0.55 * fontSize per char, capped
  const estW = Math.min(content.length * fs * 0.55, CANVAS_W - 40)
  const estH = fs * 1.3

  const requestedX: number = d.x ?? 500
  const requestedY: number = d.y ?? 150

  // Build candidate list: start from requested position, then fallback rows
  const ROWS = [48, 88, 148, 188, 228, 268, 308, 348, 390, 430, 490, 530]
  const candidateYs = [requestedY, ...ROWS.filter(r => r !== requestedY)]

  for (const cy of candidateYs) {
    const box: BBox = {
      x1: requestedX - estW / 2,
      y1: cy - estH,
      x2: requestedX + estW / 2,
      y2: cy + 4,
    }
    if (cy < 10 || cy > CANVAS_H - 10) continue
    if (isClear(box)) {
      register(box)
      return { ...d, x: requestedX, y: cy }
    }
  }

  // Nothing clear — find the row with least overlap score
  let bestY = requestedY
  let bestOverlap = Infinity
  for (const cy of ROWS) {
    const box: BBox = { x1: requestedX - estW / 2, y1: cy - estH, x2: requestedX + estW / 2, y2: cy + 4 }
    const overlaps = _placedBoxes.filter(b => bboxesOverlap(box, b, 4)).length
    if (overlaps < bestOverlap) { bestOverlap = overlaps; bestY = cy }
  }
  const fallbackBox: BBox = { x1: requestedX - estW / 2, y1: bestY - estH, x2: requestedX + estW / 2, y2: bestY + 4 }
  register(fallbackBox)
  return { ...d, x: requestedX, y: bestY }
}

function placeShape(d: any): any {
  const w: number = d.width ?? 80
  const h: number = d.height ?? 80
  const requestedX: number = d.x ?? (CANVAS_W / 2 - w / 2)
  const requestedY: number = d.y ?? (CANVAS_H / 2 - h / 2)

  const box: BBox = { x1: requestedX, y1: requestedY, x2: requestedX + w, y2: requestedY + h }

  if (isClear(box, 12)) {
    register(box)
    return d
  }

  // Try offsets: right, left, down, up, diagonals
  const offsets = [
    [w + 20, 0], [-(w + 20), 0], [0, h + 20], [0, -(h + 20)],
    [w + 20, h + 20], [-(w + 20), h + 20], [w + 20, -(h + 20)],
    [160, 0], [-160, 0], [0, 160], [0, -160],
  ]

  for (const [dx, dy] of offsets) {
    const nx = requestedX + dx
    const ny = requestedY + dy
    if (nx < 0 || ny < 0 || nx + w > CANVAS_W || ny + h > CANVAS_H) continue
    const nb: BBox = { x1: nx, y1: ny, x2: nx + w, y2: ny + h }
    if (isClear(nb, 12)) {
      register(nb)
      return { ...d, x: nx, y: ny }
    }
  }

  // Give up nudging — register at original and draw anyway (avoids infinite loop)
  register(box)
  return d
}

function placeLine(d: any): any {
  // Lines mostly connect two points contextually — just register their bounding box
  // and do minimal collision nudge (lines are thin, less likely to visually clash)
  const x1 = d.x ?? 0; const y1 = d.y ?? 0
  const x2 = d.endX ?? x1; const y2 = d.endY ?? y1
  const box: BBox = {
    x1: Math.min(x1, x2) - 4,
    y1: Math.min(y1, y2) - 4,
    x2: Math.max(x1, x2) + 4,
    y2: Math.max(y1, y2) + 4,
  }
  // Don't move lines — they're positional (connecting shapes). Just register.
  register(box)
  return d
}

// ---------------------------------------------------------------------------
// Main normalizer — called per beat, context persists across beats in a step
// ---------------------------------------------------------------------------

function normalizeDrawCommands(rawArray: any[], isFirstBeatOfStep: boolean): any[] {
  if (!Array.isArray(rawArray)) return []

  // New step = fresh canvas = clear the spatial registry
  if (isFirstBeatOfStep) _placedBoxes = []

  const result: any[] = []

  for (const d of rawArray) {
    if (d.type === 'clear') {
      _placedBoxes = []
      result.push(d)
      continue
    }

    if (d.type === 'shape') {
      result.push(placeShape(d))
    } else if (d.type === 'line') {
      result.push(placeLine(d))
    } else if (d.type === 'text' || d.type === 'formula') {
      result.push(placeText(d))
    } else {
      result.push(d)
    }
  }
  return result
}

function toDrawCommands(drawArray: any[], stepId: string, isFirstBeat = false): DrawCommand[] {
  if (!Array.isArray(drawArray)) return []
  const normalized = normalizeDrawCommands(drawArray, isFirstBeat)
  return normalized.map((d: any, i: number) => ({
    id: `${stepId}_draw_${i}`,
    type: d.type ?? 'text',
    content: d.content,
    x: d.x ?? 0, y: d.y ?? 0,
    fontSize: d.fontSize, color: d.color,
    shape: d.shape, width: d.width, height: d.height,
    fillColor: d.fillColor, strokeColor: d.strokeColor,
    endX: d.endX, endY: d.endY, lineWidth: d.lineWidth,
    arrowEnd: d.arrowEnd, targetId: d.targetId,
  }))
}

// ---------------------------------------------------------------------------
// TTS — streaming audio engine
// ---------------------------------------------------------------------------

let _ttsAudio: HTMLAudioElement | null = null
let _ttsCancelResolvers: Set<() => void> = new Set()
let _activeTTSController: AbortController | null = null

function cancelTTS() {
  _activeTTSController?.abort()
  _activeTTSController = null
  if (_ttsAudio) {
    _ttsAudio.pause()
    _ttsAudio.src = ''
    _ttsAudio = null
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel()
  }
  const resolvers = new Set(_ttsCancelResolvers)
  _ttsCancelResolvers.clear()
  for (const r of resolvers) r()
}

async function speakWithServerTTS(
  text: string,
  onStart: () => void,
  onEnd: () => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise(async (resolve) => {
    const wrappedResolve = () => {
      _ttsCancelResolvers.delete(wrappedResolve)
      onEnd()
      resolve()
    }
    _ttsCancelResolvers.add(wrappedResolve)
    if (signal?.aborted) { wrappedResolve(); return }

    try {
      const controller = new AbortController()
      _activeTTSController = controller

      signal?.addEventListener('abort', () => controller.abort())

      const res = await fetch('/api/tutor/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
        signal: controller.signal,
      })

      if (!res.ok) throw new Error(`TTS ${res.status}`)
      if (!res.body) throw new Error('No body')

      const mimeType = 'audio/mpeg'
      if (typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(mimeType)) {
        const ms = new MediaSource()
        const url = URL.createObjectURL(ms)
        const audio = new Audio(url)
        _ttsAudio = audio

        await new Promise<void>((msReady) => { ms.addEventListener('sourceopen', () => msReady(), { once: true }) })
        const sb = ms.addSourceBuffer(mimeType)

        audio.onplay = onStart
        audio.onended = () => {
          URL.revokeObjectURL(url)
          _ttsAudio = null
          if (ms.readyState === 'open') try { ms.endOfStream() } catch { /* ignore */ }
          wrappedResolve()
        }
        audio.onerror = () => {
          URL.revokeObjectURL(url)
          _ttsAudio = null
          wrappedResolve()
        }

        const reader = res.body.getReader()
        let playStarted = false

        const pump = async () => {
          while (true) {
            if (controller.signal.aborted) break
            const { done, value } = await reader.read()
            if (done) {
              const waitDrain = () => new Promise<void>(r => { sb.addEventListener('updateend', () => r(), { once: true }) })
              if (sb.updating) await waitDrain()
              if (ms.readyState === 'open') try { ms.endOfStream() } catch { /* ignore */ }
              break
            }
            if (sb.updating) {
              await new Promise<void>(r => { sb.addEventListener('updateend', () => r(), { once: true }) })
            }
            try { sb.appendBuffer(value) } catch { break }

            if (!playStarted && audio.readyState >= 2) {
              playStarted = true
              audio.play().catch(() => { /* autoplay blocked */ })
            } else if (!playStarted && !audio.paused === false) {
              audio.play().catch(() => { /* autoplay blocked */ })
              playStarted = true
            }
          }
        }

        audio.play().catch(() => { /* will retry after first chunk */ })
        await pump()

        if (!audio.ended && !audio.paused) {
          await new Promise<void>(r => {
            audio.addEventListener('ended', () => r(), { once: true })
            audio.addEventListener('error', () => r(), { once: true })
          })
        }
        if (!audio.ended) wrappedResolve()
        return
      }

      // Fallback: buffer whole response (Safari / no MediaSource)
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      _ttsAudio = audio
      audio.onplay = onStart
      audio.onended = () => { URL.revokeObjectURL(url); _ttsAudio = null; wrappedResolve() }
      audio.onerror = () => { URL.revokeObjectURL(url); _ttsAudio = null; wrappedResolve() }
      if (!signal?.aborted) await audio.play().catch(() => wrappedResolve())

    } catch (err: any) {
      if (err?.name === 'AbortError') { wrappedResolve(); return }
      console.warn('Server TTS failed, falling back to Web Speech API:', err?.message)
      try {
        const utt = new SpeechSynthesisUtterance(text)
        utt.rate = 0.95
        utt.onstart = onStart
        utt.onend = wrappedResolve
        utt.onerror = wrappedResolve
        window.speechSynthesis.speak(utt)
      } catch { wrappedResolve() }
    }
  })
}

// ---------------------------------------------------------------------------
// ActiveSession
// ---------------------------------------------------------------------------

function ActiveSession() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const topic = searchParams.get('topic') || 'Introduction'

  const [stepRecords, setStepRecords] = useState<StepRecord[]>([])
  const [currentStepIndex, setCurrentStepIndex] = useState(0)
  const [drawCommands, setDrawCommands] = useState<DrawCommand[]>([])
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null)
  const [status, setStatus] = useState<Status>('thinking')
  const [isVoiceActive, setIsVoiceActive] = useState(false)
  const [isPaused, setIsPaused] = useState(false)
  const [isSessionComplete, setIsSessionComplete] = useState(false)
  const [isStreaming, setIsStreaming] = useState(false)
  const [totalExpectedSteps, setTotalExpectedSteps] = useState(0)
  const [instructorMessages, setInstructorMessages] = useState<InstructorMessage[]>([])
  const [liveTranscript, setLiveTranscript] = useState('')
  const [isRecording, setIsRecording] = useState(false)
  const [isTranscribing, setIsTranscribing] = useState(false)
  const [doubtMessages, setDoubtMessages] = useState<Message[]>([])
  const [isDoubtSidebarOpen, setIsDoubtSidebarOpen] = useState(false)
  const [waitingForContinue, setWaitingForContinue] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  const ttsCancelRef = useRef<AbortController | null>(null)
  const pausedRef = useRef(false)
  const resumeResolverRef = useRef<(() => void) | null>(null)
  const mutedRef = useRef(false)
  const stepRecordsRef = useRef<StepRecord[]>([])
  const currentStepIndexRef = useRef(0)
  const narrationActiveRef = useRef(false)
  const sessionStartTimeRef = useRef(Date.now())
  const coveredTopicsRef = useRef<string[]>([])
  const totalExpectedStepsRef = useRef(0)
  const micTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const handleInterruptRef = useRef<(q: string) => Promise<void>>(() => Promise.resolve())
  const speechRecognitionRef = useRef<any>(null)
  const usingSpeechAPIRef = useRef<boolean>(
    typeof window !== 'undefined' &&
    !!(window as any).SpeechRecognition || !!(window as any).webkitSpeechRecognition
  )

  useEffect(() => { stepRecordsRef.current = stepRecords }, [stepRecords])
  useEffect(() => { currentStepIndexRef.current = currentStepIndex }, [currentStepIndex])
  useEffect(() => { mutedRef.current = status === 'muted' }, [status])
  useEffect(() => { totalExpectedStepsRef.current = totalExpectedSteps }, [totalExpectedSteps])

  // ---- TTS helper -----------------------------------------------------------
  const speakAndWait = useCallback((text: string): Promise<void> => {
    if (mutedRef.current) return Promise.resolve()
    const ctrl = new AbortController()
    ttsCancelRef.current = ctrl
    return speakWithServerTTS(
      text,
      () => setIsVoiceActive(true),
      () => setIsVoiceActive(false),
      ctrl.signal,
    )
  }, [])

  const cancelCurrentTTS = useCallback(() => {
    ttsCancelRef.current?.abort()
    cancelTTS()
    setIsVoiceActive(false)
  }, [])

  const waitForResume = useCallback((): Promise<void> => {
    return new Promise((resolve) => { resumeResolverRef.current = resolve })
  }, [])

  // ---- Interrupt / Doubt flow -----------------------------------------------
  const handleInterrupt = useCallback(async (studentQuestion: string) => {
    cancelCurrentTTS()
    pausedRef.current = true
    setIsPaused(true)
    setStatus('thinking')
    setWaitingForContinue(false)

    if (studentQuestion.trim()) {
      const msgId = uid('msg')
      setInstructorMessages(prev => [...prev, { id: msgId, role: 'student', text: studentQuestion, timestamp: Date.now() }])
      setDoubtMessages(prev => [...prev, { id: msgId, role: 'student', text: studentQuestion, isDoubt: true }])
    }

    setIsStreaming(true)

    try {
      // Serialize last board state as coordinate JSON for spatial context
      const lastStep = stepRecordsRef.current.at(-1)
      const lastBoardState = lastStep
        ? JSON.stringify(
            lastStep.drawCommands
              .filter(c => c.type !== 'clear')
              .map(c => ({
                type: c.type,
                x: c.x, y: c.y,
                ...(c.width != null ? { width: c.width } : {}),
                ...(c.height != null ? { height: c.height } : {}),
                ...(c.content != null ? { content: c.content } : {}),
              }))
          )
        : ''
      const lastBoardText = lastStep?.drawCommands
        .filter(c => c.type === 'text' || c.type === 'formula')
        .map(c => c.content).join('; ') ?? ''

      const response = await fetch('/api/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'interrupt', studentQuestion, topic,
          currentStepIndex: currentStepIndexRef.current,
          totalSteps: totalExpectedStepsRef.current || 10,
          lastBoardText,
          lastBoardState,
        }),
      })

      if (!response.ok) throw new Error('Interrupt fetch failed')

      let fullResponse = ''
      const aiMsgId = uid('msg')
      setInstructorMessages(prev => [...prev, { id: aiMsgId, role: 'instructor', text: '', timestamp: Date.now() }])
      setDoubtMessages(prev => [...prev, { id: aiMsgId, role: 'ai', text: '', isDoubt: true }])

      // Optimistic TTS: queue sentences as they arrive, chain audio playback
      let spokenUpTo = 0 // index into fullResponse up to which TTS has been queued
      let ttsChain: Promise<void> = Promise.resolve()
      const sentencePattern = /[.?!](?:\s|$)/

      const queueNewSentences = (text: string) => {
        const remaining = text.slice(spokenUpTo)
        const match = sentencePattern.exec(remaining)
        if (!match) return
        // There's at least one complete sentence
        const sentenceEnd = spokenUpTo + match.index + match[0].length
        const sentence = text.slice(spokenUpTo, sentenceEnd).trim()
        spokenUpTo = sentenceEnd
        if (sentence) {
          ttsChain = ttsChain.then(() => speakAndWait(sentence))
          setStatus('paused') // show speaking state
        }
        // Recurse — there may be more complete sentences
        queueNewSentences(text)
      }

      for await (const chunk of parseSSE(response)) {
        if (chunk.answer) {
          fullResponse = chunk.answer
          if (Array.isArray(chunk.draw) && chunk.draw.length > 0) {
            const cmds = toDrawCommands(chunk.draw, uid('doubt'), true)
            const hasClear = cmds.some(c => c.type === 'clear')
            const drawable = cmds.filter(c => c.type !== 'clear')
            if (hasClear) setDrawCommands(drawable)
            else setDrawCommands(prev => [...prev, ...drawable])
          }
        } else {
          const t: string = chunk.text || chunk.speech || ''
          if (t) fullResponse += t
        }
        setInstructorMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, text: fullResponse } : m))
        setDoubtMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, text: fullResponse } : m))
        setLiveTranscript(fullResponse)

        // Fire TTS on each new complete sentence
        queueNewSentences(fullResponse)
      }

      setIsStreaming(false)

      // Speak any remaining text that didn't end with punctuation
      const tail = fullResponse.slice(spokenUpTo).trim()
      if (tail) {
        ttsChain = ttsChain.then(() => speakAndWait(tail))
      }

      // Wait for all queued TTS to finish before showing continue prompt
      await ttsChain
      setLiveTranscript('')

      setWaitingForContinue(true)
      setStatus('paused')
      setLiveTranscript('Tap ▶ to continue the lesson')

    } catch (err) {
      console.error('Interrupt error:', err)
      setStatus('paused')
      setIsStreaming(false)
    }
  }, [topic, speakAndWait, cancelCurrentTTS])

  useEffect(() => { handleInterruptRef.current = handleInterrupt }, [handleInterrupt])

  // ---- Resume ---------------------------------------------------------------
  const handleResume = useCallback(() => {
    pausedRef.current = false
    setIsPaused(false)
    setStatus('teaching')
    setActiveHighlightId(null)
    setWaitingForContinue(false)
    setLiveTranscript('')
    if (resumeResolverRef.current) { resumeResolverRef.current(); resumeResolverRef.current = null }
  }, [])

  const handlePausePlay = useCallback(() => {
    if (isPaused) { handleResume() }
    else { cancelCurrentTTS(); pausedRef.current = true; setIsPaused(true); setStatus('paused') }
  }, [isPaused, handleResume, cancelCurrentTTS])

  const handleMute = useCallback(() => {
    if (status === 'muted') setStatus(isPaused ? 'paused' : 'teaching')
    else { cancelCurrentTTS(); setStatus('muted') }
  }, [status, isPaused, cancelCurrentTTS])

  const handleExit = useCallback(() => {
    cancelCurrentTTS(); abortRef.current?.abort(); narrationActiveRef.current = false
    if (mediaRecorderRef.current?.state !== 'inactive') mediaRecorderRef.current?.stop()
    if (micTimeoutRef.current) clearTimeout(micTimeoutRef.current)
    router.push('/tutor')
  }, [router, cancelCurrentTTS])

  // ---- Mic ------------------------------------------------------------------
  // Prefer Web Speech API (zero-latency, browser-native STT).
  // Falls back to MediaRecorder → /api/transcribe if SpeechRecognition is unavailable.

  const startSpeechAPIRecognition = useCallback(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SpeechRecognition) return false

    cancelCurrentTTS()
    pausedRef.current = true; setIsPaused(true); setStatus('paused')
    setIsRecording(true)
    setLiveTranscript('Listening...')

    const rec = new SpeechRecognition()
    rec.lang = 'en-IN'
    rec.interimResults = true
    rec.continuous = false
    rec.maxAlternatives = 1
    speechRecognitionRef.current = rec

    let finalTranscript = ''

    rec.onresult = (event: any) => {
      let interim = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (result.isFinal) {
          finalTranscript += result[0].transcript
        } else {
          interim += result[0].transcript
        }
      }
      // Show interim text as the user speaks
      setLiveTranscript(finalTranscript + interim || 'Listening...')
    }

    rec.onend = async () => {
      speechRecognitionRef.current = null
      setIsRecording(false)
      const trimmed = finalTranscript.trim()
      if (!trimmed || trimmed.length < 2) {
        setLiveTranscript('No speech detected. Try again.')
        setTimeout(() => setLiveTranscript(''), 3000)
        return
      }
      const lower = trimmed.toLowerCase()
      if (lower.includes('continue') || lower.includes('yes') || lower.includes('go ahead') || lower.includes('carry on')) {
        handleResume(); return
      }
      await handleInterruptRef.current(trimmed)
    }

    rec.onerror = (event: any) => {
      console.warn('SpeechRecognition error:', event.error)
      speechRecognitionRef.current = null
      setIsRecording(false)
      if (event.error === 'not-allowed') {
        setLiveTranscript('Mic access denied.')
      } else if (event.error !== 'no-speech') {
        setLiveTranscript('Could not understand. Try again.')
      } else {
        setLiveTranscript('')
      }
      setTimeout(() => setLiveTranscript(''), 3000)
    }

    rec.start()

    // Safety timeout — stop after 30s
    micTimeoutRef.current = setTimeout(() => {
      try { rec.stop() } catch { /* already stopped */ }
      setIsRecording(false)
    }, 30000)

    return true
  }, [cancelCurrentTTS, handleResume])

  const startMediaRecorderFallback = useCallback(async () => {
    cancelCurrentTTS()

    let stream: MediaStream
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }) }
    catch { setLiveTranscript('Mic access denied.'); setTimeout(() => setLiveTranscript(''), 3000); return }

    audioChunksRef.current = []
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/ogg'

    const rec = new MediaRecorder(stream, { mimeType })
    rec.ondataavailable = (e) => { if (e.data.size > 0) audioChunksRef.current.push(e.data) }

    rec.onstop = async () => {
      stream.getTracks().forEach(t => t.stop())
      const blob = new Blob(audioChunksRef.current, { type: mimeType })
      if (blob.size < 500) { setLiveTranscript('No audio. Try again.'); setTimeout(() => setLiveTranscript(''), 3000); return }

      setIsTranscribing(true)
      setLiveTranscript('Thinking...')
      try {
        const fd = new FormData()
        fd.append('audio', blob, 'recording.webm')
        const res = await fetch('/api/transcribe', { method: 'POST', body: fd })
        if (!res.ok) throw new Error(`${res.status}`)
        const data = await res.json()
        setIsTranscribing(false)
        setLiveTranscript('')
        const trimmed = (data.text || '').trim()
        if (!trimmed || trimmed === '...' || trimmed.length < 2) {
          setLiveTranscript('No speech detected. Try again.')
          setTimeout(() => setLiveTranscript(''), 3000); return
        }
        const lower = trimmed.toLowerCase()
        if (lower.includes('continue') || lower.includes('yes') || lower.includes('go ahead') || lower.includes('carry on')) {
          handleResume(); return
        }
        await handleInterruptRef.current(trimmed)
      } catch (err) {
        console.error('Transcription error:', err)
        setIsTranscribing(false)
        setLiveTranscript('Could not understand. Try again.')
        setTimeout(() => setLiveTranscript(''), 3000)
      }
    }

    mediaRecorderRef.current = rec
    rec.start(100)
    setIsRecording(true)
    pausedRef.current = true; setIsPaused(true); setStatus('paused')
    setLiveTranscript('Listening... tap mic again when done')
    micTimeoutRef.current = setTimeout(() => {
      if (mediaRecorderRef.current?.state !== 'inactive') mediaRecorderRef.current?.stop()
      setIsRecording(false)
    }, 30000)
  }, [cancelCurrentTTS, handleResume])

  const handleMicToggle = useCallback(async () => {
    if (isRecording) {
      // Stop whichever recorder is active
      if (speechRecognitionRef.current) {
        try { speechRecognitionRef.current.stop() } catch { /* ignore */ }
        speechRecognitionRef.current = null
      }
      if (mediaRecorderRef.current?.state !== 'inactive') mediaRecorderRef.current?.stop()
      if (micTimeoutRef.current) { clearTimeout(micTimeoutRef.current); micTimeoutRef.current = null }
      setIsRecording(false)
      return
    }

    // Detect SpeechRecognition support at call time (not at module load)
    const hasSpeechAPI = typeof window !== 'undefined' &&
      ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)

    if (hasSpeechAPI) {
      startSpeechAPIRecognition()
    } else {
      await startMediaRecorderFallback()
    }
  }, [isRecording, startSpeechAPIRecognition, startMediaRecorderFallback])

  // ---- Narration loop -------------------------------------------------------
  const startNarration = useCallback(async (fromStepIndex: number) => {
    if (narrationActiveRef.current) return
    narrationActiveRef.current = true
    // Reset spatial registry on fresh session start so prior session data
    // doesn't bleed into placement logic for the new session
    _placedBoxes = []

    const controller = new AbortController()
    abortRef.current = controller

    setStatus('teaching')
    setIsStreaming(true)

    // Kick off Gemini stream in parallel with the canned intro line
    const fetchPromise = fetch('/api/tutor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'narrate', topic, currentStepIndex: fromStepIndex, totalSteps: 10, lastBoardText: '' }),
      signal: controller.signal,
    })

    // Speak an instant intro while the model warms up — only on first step
    if (fromStepIndex === 0 && !mutedRef.current) {
      const intro = `Alright, let's dive into ${topic}. Give me a moment to set up the board.`
      setLiveTranscript(intro)
      setInstructorMessages(prev => [...prev, { id: uid('instr'), role: 'instructor', text: intro, timestamp: Date.now() }])
      try { await speakAndWait(intro) } catch { /* ignore */ }
      setLiveTranscript('')
    }

    try {
      const response = await fetchPromise
      if (!response.ok) throw new Error('Narration fetch failed')
      setStatus('teaching')

      for await (const chunk of parseSSE(response)) {

        // Checkpoint
        if (chunk.type === 'checkpoint') {
          setIsStreaming(false)
          const q: string = chunk.question
          setInstructorMessages(prev => [...prev, { id: uid('instr'), role: 'instructor', text: q, timestamp: Date.now() }])
          setLiveTranscript(q)
          if (!mutedRef.current) await speakAndWait(q)
          setLiveTranscript('Tap ▶ to continue')
          pausedRef.current = true; setIsPaused(true); setStatus('paused'); setWaitingForContinue(true)
          await waitForResume()
          setWaitingForContinue(false); setLiveTranscript('')
          setIsStreaming(true); setStatus('teaching')
          continue
        }

        if (chunk.totalSteps != null) setTotalExpectedSteps(chunk.totalSteps)

        const stepIdx: number = chunk.step ?? fromStepIndex
        const stepId = uid('step')
        setCurrentStepIndex(stepIdx)

        // Support both new "beats" format and old "speech"+"draw" format
        const beats: Array<{say: string, draw: any[]}> = Array.isArray(chunk.beats) && chunk.beats.length > 0
          ? chunk.beats
          : [{ say: chunk.speech || '', draw: chunk.draw || [] }]

        // Collect all draw commands for this step (for record-keeping)
        const allDrawCmds: DrawCommand[] = []
        let fullSpeech = ''

        // Clear board before first beat of this step
        setDrawCommands([])

        for (let beatIdx = 0; beatIdx < beats.length; beatIdx++) {
          if (controller.signal.aborted) break
          if (pausedRef.current) { await waitForResume(); setStatus('teaching'); setIsStreaming(true) }

          const beat = beats[beatIdx]
          const beatSay = beat.say || ''
          const beatDraw = beat.draw || []
          const isFirstBeat = beatIdx === 0

          // Normalize and convert this beat's draw commands
          const beatCmds = toDrawCommands(beatDraw, `${stepId}_b${beatIdx}`, isFirstBeat)
          const drawableBeatCmds = beatCmds.filter(c => c.type !== 'clear')

          allDrawCmds.push(...drawableBeatCmds)
          if (beatSay) fullSpeech += (fullSpeech ? ' ' : '') + beatSay

          // Track first text for covered topics
          const firstText = beatCmds.find(c => c.type === 'text' && c.content)
          if (firstText?.content) coveredTopicsRef.current.push(firstText.content.slice(0, 80))

          // Pick highlight for this beat — prefer formula, then shape, then text
          const beatFormula = drawableBeatCmds.find(c => c.type === 'formula')
          const beatShape = drawableBeatCmds.find(c => c.type === 'shape')
          const beatText = drawableBeatCmds.find(c => c.type === 'text')
          const beatHighlight = beatFormula?.id ?? beatShape?.id ?? beatText?.id ?? null

          // === DRAW FIRST, SPEAK SECOND — synchronized ===
          // 1. Add this beat's draw commands to the canvas (additive — board builds up)
          if (drawableBeatCmds.length > 0) {
            setDrawCommands(prev => [...prev, ...drawableBeatCmds])
            setActiveHighlightId(beatHighlight)
          }

          // 2. Speak this beat's sentence while the drawing is visible
          if (beatSay && !mutedRef.current) {
            setLiveTranscript(beatSay)
            setInstructorMessages(prev => [...prev, { id: uid('instr'), role: 'instructor', text: beatSay, timestamp: Date.now() }])
            await speakAndWait(beatSay)
            setLiveTranscript('')
          }

          setActiveHighlightId(null)

          // Small breath between beats (like a teacher pausing between sentences)
          if (beatIdx < beats.length - 1 && !pausedRef.current) {
            await new Promise(r => setTimeout(r, 150))
          }
        }

        // Save step record
        setStepRecords(prev => {
          const updated = [...prev, { id: stepId, stepIndex: stepIdx, speech: fullSpeech, drawCommands: allDrawCmds, highlightId: null }]
          stepRecordsRef.current = updated
          return updated
        })

        if (pausedRef.current) { await waitForResume(); setStatus('teaching'); setIsStreaming(true) }
      }

      setIsStreaming(false)
      narrationActiveRef.current = false
      setIsSessionComplete(true)
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') { /* intentional */ }
      else console.error('Narration error:', err)
      setIsStreaming(false)
      narrationActiveRef.current = false
    }
  }, [topic, speakAndWait, waitForResume])

  // ---- Mount ----------------------------------------------------------------
  useEffect(() => {
    startNarration(0)
    return () => {
      cancelTTS(); abortRef.current?.abort(); ttsCancelRef.current?.abort()
      narrationActiveRef.current = false
      if (micTimeoutRef.current) clearTimeout(micTimeoutRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const sessionDuration = () => {
    const e = Math.round((Date.now() - sessionStartTimeRef.current) / 60000)
    return e < 1 ? 'Less than a minute' : `${e} min`
  }

  // ---- Render ---------------------------------------------------------------
  return (
    <div style={{ width: '100%', height: '100dvh', display: 'flex', flexDirection: 'column', backgroundColor: '#0D0D0D', fontFamily: "'DM Sans', sans-serif", overflow: 'hidden' }}>
      <SessionTopBar lessonName={topic} chapterNumber={1} status={status} onMute={handleMute} onExit={handleExit} />

      <div style={{ padding: '4px 24px', backgroundColor: '#111111', borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
        <ProgressDots
          totalSteps={totalExpectedSteps || Math.max(stepRecords.length, 5)}
          currentStep={currentStepIndex}
          completedSteps={stepRecords.length > 0 ? stepRecords.length - 1 : 0}
        />
      </div>

      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        <style>{`
          @media (max-width: 767px) {
            .session-main-layout { flex-direction: column !important; }
            .session-board-area { height: 100% !important; width: 100% !important; }
          }
        `}</style>
        <div className="session-main-layout" style={{ flex: 1, display: 'flex', flexDirection: 'row', minHeight: 0, overflow: 'hidden' }}>
          <div className="session-board-area" style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: 16, paddingBottom: 110, minHeight: 0, overflow: 'hidden', transition: 'flex 0.3s ease' }}>
            <LiveCanvas commands={drawCommands} activeHighlightId={activeHighlightId} isPaused={isPaused} />
          </div>
          <DoubtSidebar
            isOpen={isDoubtSidebarOpen}
            onClose={() => setIsDoubtSidebarOpen(false)}
            messages={doubtMessages}
            isStreaming={isStreaming}
            onSend={(msg) => handleInterrupt(msg)}
          />
        </div>
      </div>

      <InstructorBar
        liveTranscript={liveTranscript}
        instructorMessages={instructorMessages}
        status={status}
        isVoiceActive={isVoiceActive}
        isPaused={isPaused}
        isRecording={isRecording || isTranscribing}
        isStreaming={isStreaming}
        waitingForContinue={waitingForContinue}
        onPausePlay={handlePausePlay}
        onMicToggle={handleMicToggle}
        onOpenDoubtPanel={() => setIsDoubtSidebarOpen(true)}
      />

      {isSessionComplete && (
        <SessionEndCard
          lessonName={topic}
          duration={sessionDuration()}
          covered={coveredTopicsRef.current.slice(0, 3)}
          didWell="You stayed engaged and asked great questions throughout the lesson."
          nextLesson={{ name: 'Next Topic', time: '~15 min' }}
          onNext={() => router.push('/tutor')}
          onHome={() => router.push('/tutor')}
        />
      )}
    </div>
  )
}

export default function SessionPage() {
  return (
    <Suspense fallback={
      <div style={{ width: '100%', height: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: '#0D0D0D', fontFamily: "'DM Sans', sans-serif" }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 32, height: 32, border: '2.5px solid rgba(255, 255, 255, 0.08)', borderTopColor: '#FFFFFF', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
          <span style={{ fontSize: 14, color: '#9CA3AF' }}>Your tutor is getting ready...</span>
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </div>
      </div>
    }>
      <ActiveSession />
    </Suspense>
  )
}
