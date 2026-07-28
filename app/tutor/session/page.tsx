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
import { consume as consumeNarrationCache } from '@/lib/narration-cache'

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
      let event: { type: string; text?: string; message?: string }
      try { event = JSON.parse(data) } catch { continue }
      if (event.type === 'done') return
      if (event.type === 'error') {
        // Bubble upstream error out of parseSSE so the caller can show it
        throw new Error(event.message || 'Upstream error')
      }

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

// A shape we've committed to the canvas — used for dedup (dropping re-draws).
interface PlacedShape {
  kind: string          // "circle" | "rectangle" | "triangle"
  box: BBox
}

// All occupied regions in this step (cleared on new step or clear command)
let _placedBoxes: BBox[] = []
// Persistent shapes committed this step — for dedup detection
let _placedShapes: PlacedShape[] = []
// Persistent lines committed this step — dedup identical/near-identical lines
let _placedLines: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
// Shapes the LLM tried to draw this step but were dropped as duplicates.
// Used to remap dependent lines/dots/labels back onto the real primary shape.
let _droppedShapes: PlacedShape[] = []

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
      x1: requestedX - estW / 2 - 6,
      y1: cy - estH - 4,
      x2: requestedX + estW / 2 + 6,
      y2: cy + 8,
    }
    if (cy < 10 || cy > CANVAS_H - 10) continue
    if (isClear(box, 12)) {   // stricter padding — no near-touching text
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

// Remap a point that lives inside (or near) a dropped phantom shape onto
// the equivalent position on the real shape of the same kind. This is what
// makes "the LLM re-drew the circle and put the tangent on the second one"
// still look right — we translate the tangent onto the first (real) circle.
//
// Strategy: if (px, py) lies within an expanded bbox of a dropped shape,
// compute its relative offset within that shape and re-apply the offset to
// the real shape's bbox of the same kind. Falls back to the input point.
function remapPoint(px: number, py: number): { x: number; y: number } {
  if (_droppedShapes.length === 0) return { x: px, y: py }

  for (const dropped of _droppedShapes) {
    const pad = 30 // small halo so points *near* the phantom edge are caught
    const inside =
      px >= dropped.box.x1 - pad &&
      px <= dropped.box.x2 + pad &&
      py >= dropped.box.y1 - pad &&
      py <= dropped.box.y2 + pad
    if (!inside) continue

    // Find the real shape of same kind — prefer the largest (the primary)
    const candidates = _placedShapes.filter(s => s.kind === dropped.kind)
    if (candidates.length === 0) continue
    const real = candidates.reduce((best, cur) => {
      const bestArea = (best.box.x2 - best.box.x1) * (best.box.y2 - best.box.y1)
      const curArea = (cur.box.x2 - cur.box.x1) * (cur.box.y2 - cur.box.y1)
      return curArea > bestArea ? cur : best
    })

    // Relative position (0..1) within the dropped bbox
    const dw = dropped.box.x2 - dropped.box.x1
    const dh = dropped.box.y2 - dropped.box.y1
    if (dw === 0 || dh === 0) continue
    const rx = (px - dropped.box.x1) / dw
    const ry = (py - dropped.box.y1) / dh

    // Apply that relative position to the real bbox
    const rw = real.box.x2 - real.box.x1
    const rh = real.box.y2 - real.box.y1
    return {
      x: real.box.x1 + rx * rw,
      y: real.box.y1 + ry * rh,
    }
  }

  return { x: px, y: py }
}

// Bounding-box intersection-over-union — used for dedup similarity check.
function bboxIoU(a: BBox, b: BBox): number {
  const ix1 = Math.max(a.x1, b.x1)
  const iy1 = Math.max(a.y1, b.y1)
  const ix2 = Math.min(a.x2, b.x2)
  const iy2 = Math.min(a.y2, b.y2)
  const iw = Math.max(0, ix2 - ix1)
  const ih = Math.max(0, iy2 - iy1)
  const inter = iw * ih
  if (inter === 0) return 0
  const areaA = (a.x2 - a.x1) * (a.y2 - a.y1)
  const areaB = (b.x2 - b.x1) * (b.y2 - b.y1)
  return inter / (areaA + areaB - inter)
}

// Special sentinel — normalizer drops nulls before rendering.
const DEDUP_DROP = null

function placeShape(d: any): any {
  const w: number = d.width ?? 80
  const h: number = d.height ?? 80
  const requestedX: number = d.x ?? (CANVAS_W / 2 - w / 2)
  const requestedY: number = d.y ?? (CANVAS_H / 2 - h / 2)
  const kind: string = d.shape ?? 'rectangle'

  const box: BBox = { x1: requestedX, y1: requestedY, x2: requestedX + w, y2: requestedY + h }

  // Marker dots (≤40px) can legitimately appear multiple times in a step
  // (multiple tangent points, vertex highlights, etc.) — dedup only by IoU.
  const isMarkerNow = w <= 40 && h <= 40

  // DEDUP for PRIMARY shapes (bigger than 40px):
  // A step almost always has exactly ONE primary shape of each kind.
  // If we've already drawn a large circle/rectangle/triangle this step, a
  // second one of the same kind is the LLM re-drawing — DROP it, always.
  // Rationale: a teacher draws the circle once, then uses lines/dots/labels
  // to teach about it. Never re-draws the base shape.
  if (!isMarkerNow) {
    for (const p of _placedShapes) {
      if (p.kind !== kind) continue
      const pw = p.box.x2 - p.box.x1
      const ph = p.box.y2 - p.box.y1
      const primary = pw > 40 && ph > 40
      if (primary) {
        // Remember the phantom position so subsequent commands in this beat
        // that reference it (lines, dots, labels aimed at the "second circle")
        // can be remapped onto the real one.
        _droppedShapes.push({ kind, box })
        return DEDUP_DROP
      }
    }
  } else {
    for (const p of _placedShapes) {
      if (p.kind !== kind) continue
      if (bboxIoU(box, p.box) >= 0.5) return DEDUP_DROP
    }
  }

  // NEVER relocate marker dots (small shapes ≤ 40px). They exist to point at
  // a specific spot on the diagram — moving them 160px away is worse than
  // dropping them or leaving them exactly where the LLM asked.
  const isMarker = w <= 40 && h <= 40

  // NEVER relocate shapes placed inside the left diagram column — coordinates
  // there are computed relative to other diagram elements, so nudging breaks
  // the spatial relationship (e.g. "tangent point on circle edge").
  const inLeftDiagramZone = requestedX + w / 2 < 560

  if (isMarker || inLeftDiagramZone) {
    // Remap marker position if it was placed relative to a dropped phantom shape
    let finalX = requestedX
    let finalY = requestedY
    if (isMarker) {
      const centerX = requestedX + w / 2
      const centerY = requestedY + h / 2
      const remapped = remapPoint(centerX, centerY)
      finalX = remapped.x - w / 2
      finalY = remapped.y - h / 2
    }
    const finalBox: BBox = { x1: finalX, y1: finalY, x2: finalX + w, y2: finalY + h }
    register(finalBox)
    _placedShapes.push({ kind, box: finalBox })
    return { ...d, x: finalX, y: finalY }
  }

  if (isClear(box, 12)) {
    register(box)
    _placedShapes.push({ kind, box })
    return d
  }

  // Right-column decorative shapes only — allow offset nudging.
  const offsets = [
    [w + 20, 0], [-(w + 20), 0], [0, h + 20], [0, -(h + 20)],
    [w + 20, h + 20], [-(w + 20), h + 20], [w + 20, -(h + 20)],
  ]

  for (const [dx, dy] of offsets) {
    const nx = requestedX + dx
    const ny = requestedY + dy
    if (nx < 0 || ny < 0 || nx + w > CANVAS_W || ny + h > CANVAS_H) continue
    const nb: BBox = { x1: nx, y1: ny, x2: nx + w, y2: ny + h }
    if (isClear(nb, 12)) {
      register(nb)
      _placedShapes.push({ kind, box: nb })
      return { ...d, x: nx, y: ny }
    }
  }

  register(box)
  _placedShapes.push({ kind, box })
  return d
}

// Line dedup — treat two lines as duplicates when their endpoints (in either
// order) are within 10px. Prevents "draw the tangent line" repeating each beat.
function linesSimilar(a: {x1:number;y1:number;x2:number;y2:number}, b: {x1:number;y1:number;x2:number;y2:number}, tol = 10): boolean {
  const near = (p: number, q: number) => Math.abs(p - q) <= tol
  const aFwd = near(a.x1, b.x1) && near(a.y1, b.y1) && near(a.x2, b.x2) && near(a.y2, b.y2)
  const aRev = near(a.x1, b.x2) && near(a.y1, b.y2) && near(a.x2, b.x1) && near(a.y2, b.y1)
  return aFwd || aRev
}

function placeLine(d: any): any {
  const rawX1 = d.x ?? 0; const rawY1 = d.y ?? 0
  const rawX2 = d.endX ?? rawX1; const rawY2 = d.endY ?? rawY1

  // Remap each endpoint if it was aimed at a phantom (dropped) shape.
  // Only remap the diagram-side endpoint (x < 560); label anchors on the
  // right column (x >= 560) stay where they are.
  const p1 = rawX1 < 560 ? remapPoint(rawX1, rawY1) : { x: rawX1, y: rawY1 }
  const p2 = rawX2 < 560 ? remapPoint(rawX2, rawY2) : { x: rawX2, y: rawY2 }
  const x1 = p1.x, y1 = p1.y, x2 = p2.x, y2 = p2.y

  const line = { x1, y1, x2, y2 }
  for (const p of _placedLines) {
    if (linesSimilar(line, p)) return DEDUP_DROP
  }

  const box: BBox = {
    x1: Math.min(x1, x2) - 4,
    y1: Math.min(y1, y2) - 4,
    x2: Math.max(x1, x2) + 4,
    y2: Math.max(y1, y2) + 4,
  }
  register(box)
  _placedLines.push(line)
  return { ...d, x: x1, y: y1, endX: x2, endY: y2 }
}

// ---------------------------------------------------------------------------
// Main normalizer — called per beat, context persists across beats in a step
// ---------------------------------------------------------------------------

function normalizeDrawCommands(rawArray: any[], isFirstBeatOfStep: boolean): any[] {
  if (!Array.isArray(rawArray)) return []

  // New step = fresh canvas = clear the spatial registry + dedup registries
  if (isFirstBeatOfStep) {
    _placedBoxes = []
    _placedShapes = []
    _placedLines = []
  }
  // Phantom (dropped) shapes are per-beat context — the LLM's spatial
  // planning within ONE beat may reference a phantom, but doesn't carry over.
  _droppedShapes = []

  const result: any[] = []

  for (const d of rawArray) {
    if (d.type === 'clear') {
      _placedBoxes = []
      _placedShapes = []
      _placedLines = []
      _droppedShapes = []
      result.push(d)
      continue
    }

    let out: any
    if (d.type === 'shape') {
      out = placeShape(d)
    } else if (d.type === 'line') {
      out = placeLine(d)
    } else if (d.type === 'text' || d.type === 'formula') {
      out = placeText(d)
    } else if (
      d.type === 'cylinder' || d.type === 'cone' ||
      d.type === 'sphere'   || d.type === 'cuboid' ||
      d.type === 'panel'    || d.type === 'annotation' ||
      d.type === 'dimension' ||
      d.type === 'unfold_cylinder' || d.type === 'unfold_cone' || d.type === 'unfold_cuboid'
    ) {
      registerOccupancy(d)
      out = d
    } else {
      out = d
    }
    // Dedup drops (null) are skipped — LLM was re-drawing existing element.
    if (out !== null && out !== undefined) result.push(out)
  }
  return result
}

// Reserve screen area for non-2D-shape draw commands so subsequent text
// placement can detect the collision and relocate. Called for cylinder,
// cone, sphere, cuboid, panel, annotation, dimension, unfold_*.
function registerOccupancy(d: any) {
  const x = d.x ?? 0
  const y = d.y ?? 0
  const w = d.width ?? 200
  const h = d.height ?? 200

  switch (d.type) {
    case 'cylinder':
    case 'cone':
    case 'cuboid':
      register({ x1: x, y1: y, x2: x + w + (d.depth ?? 0) * 0.7, y2: y + h })
      break
    case 'sphere': {
      const r = d.radius ?? Math.min(w, h) / 2
      register({ x1: x, y1: y, x2: x + r * 2, y2: y + r * 2 })
      break
    }
    case 'panel':
      register({ x1: x, y1: y, x2: x + w, y2: y + h })
      break
    case 'annotation': {
      // Label area — reserve enough vertical space that subsequent text
      // placement doesn't stack on top. Real annotation labels render at
      // ~18px font with ~1.3 line-height, so ~28px tall visible.
      const labelW = Math.min(((d.content ?? '').length * 18 * 0.6), 300)
      register({ x1: x - labelW / 2 - 8, y1: y - 22, x2: x + labelW / 2 + 8, y2: y + 14 })
      break
    }
    case 'dimension': {
      const x1 = d.x1 ?? x
      const y1 = d.y1 ?? y
      const x2 = d.x2 ?? d.endX ?? x
      const y2 = d.y2 ?? d.endY ?? y
      register({
        x1: Math.min(x1, x2) - 4,
        y1: Math.min(y1, y2) - 12,
        x2: Math.max(x1, x2) + 4,
        y2: Math.max(y1, y2) + 12,
      })
      break
    }
    case 'unfold_cylinder':
    case 'unfold_cone':
    case 'unfold_cuboid': {
      // The whole unfold animation eats source AND target zone. Reserve both.
      const tx = d.targetX ?? (x + w + 60)
      const ty = d.targetY ?? y
      // source
      register({ x1: x, y1: y, x2: x + w, y2: y + h })
      // target zone (rough — the peel + labels span ~380 × 320)
      register({ x1: tx - 20, y1: ty - 20, x2: tx + 400, y2: ty + 340 })
      break
    }
  }
}

function toDrawCommands(drawArray: any[], stepId: string, isFirstBeat = false): DrawCommand[] {
  if (!Array.isArray(drawArray)) return []
  const normalized = normalizeDrawCommands(drawArray, isFirstBeat)
  return normalized.map((d: any, i: number) => ({
    // Preserve LLM-declared id (namespaced by stepId to avoid cross-step collisions)
    // so annotations can resolve targetId → hero geometry. Fall back to positional id.
    id: d.id ? `${stepId}_${d.id}` : `${stepId}_draw_${i}`,
    type: d.type ?? 'text',
    content: d.content,
    x: d.x ?? 0, y: d.y ?? 0,
    fontSize: d.fontSize, color: d.color,
    shape: d.shape, width: d.width, height: d.height,
    fillColor: d.fillColor, strokeColor: d.strokeColor,
    fillGradient: d.fillGradient,
    endX: d.endX, endY: d.endY, lineWidth: d.lineWidth,
    arrowEnd: d.arrowEnd,
    targetId: d.targetId ? `${stepId}_${d.targetId}` : undefined,
    depth: d.depth, radius: d.radius,
    pointToX: d.pointToX, pointToY: d.pointToY, anchor: d.anchor,
    x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2, label: d.label,
    title: d.title,
    targetX: d.targetX, targetY: d.targetY,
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
    if (signal?.aborted) { onEnd(); resolve(); return }

    // Hard-cancel any currently-playing TTS BEFORE we start speaking this text.
    // Resolve any prior pending speak promises so their awaits unblock —
    // otherwise an un-awaited filler leaks a promise that stays pending forever.
    // Do this BEFORE registering our own resolver so we don't cancel ourselves.
    const priorResolvers = new Set(_ttsCancelResolvers)
    _ttsCancelResolvers.clear()
    if (_ttsAudio) {
      try { _ttsAudio.pause() } catch { /* ignore */ }
      try { _ttsAudio.src = '' } catch { /* ignore */ }
      _ttsAudio = null
    }
    if (_activeTTSController) {
      try { _activeTTSController.abort() } catch { /* ignore */ }
      _activeTTSController = null
    }
    for (const r of priorResolvers) { try { r() } catch { /* ignore */ } }
    _ttsCancelResolvers.add(wrappedResolve)
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try { window.speechSynthesis.cancel() } catch { /* ignore */ }
    }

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

      // Sarvam TTS returns a complete WAV file (not chunked MP3), so MediaSource
      // streaming doesn't apply — always use the buffered blob path below.
      const mimeType = 'audio/mpeg'
      if (false && typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(mimeType)) {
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
      if (!signal?.aborted) {
        try {
          await audio.play()
        } catch (err: any) {
          if (err?.name === 'NotAllowedError') {
            console.warn('TTS blocked by autoplay policy — waiting for gesture', text.slice(0, 40))
            // Wait for next user gesture, then retry once
            const retry = async () => {
              document.removeEventListener('pointerdown', retry)
              document.removeEventListener('keydown', retry)
              try { await audio.play() } catch { wrappedResolve() }
            }
            document.addEventListener('pointerdown', retry, { once: true })
            document.addEventListener('keydown', retry, { once: true })
          } else {
            console.warn('TTS play failed:', err?.message)
            wrappedResolve()
          }
        }
      }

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
  const handleInterruptRef = useRef<(q: string, deeper?: boolean) => Promise<void>>(() => Promise.resolve())
  const handleResumeRef = useRef<() => void>(() => {})
  const speechRecognitionRef = useRef<any>(null)
  const usingSpeechAPIRef = useRef<boolean>(false)
  // Snapshot of drawCommands captured right before a doubt clears the board.
  // Restored when the student confirms understanding so the lesson resumes on the same visual context.
  const preDoubtBoardRef = useRef<DrawCommand[] | null>(null)
  const activeDoubtTokenRef = useRef<number>(0)
  // Mirror of drawCommands so the doubt flow can snapshot synchronously
  const drawCommandsRef = useRef<DrawCommand[]>([])

  useEffect(() => { stepRecordsRef.current = stepRecords }, [stepRecords])
  useEffect(() => { currentStepIndexRef.current = currentStepIndex }, [currentStepIndex])
  useEffect(() => { mutedRef.current = status === 'muted' }, [status])
  useEffect(() => { totalExpectedStepsRef.current = totalExpectedSteps }, [totalExpectedSteps])
  useEffect(() => { drawCommandsRef.current = drawCommands }, [drawCommands])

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

  // ---- Confirmation listener (after a doubt is answered) -------------------
  // Short listen window that classifies the student's reply into:
  //   understood → speak "back to where we were" and resume the lesson
  //   deeper     → re-fire the doubt with a DEEPER_RETRY hint (fresh blank board)
  //   other      → treated as a new follow-up doubt
  // If no speech / mic denied → fall back to the "Tap ▶ to continue" button.
  const startConfirmationListener = useCallback((originalQuestion: string) => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SR) {
      // No browser STT — just leave the "waiting for continue" prompt visible
      setLiveTranscript('Tap ▶ to continue, or ask another doubt.')
      return
    }
    const rec = new SR()
    rec.lang = 'en-IN'
    rec.interimResults = false
    rec.continuous = false
    rec.maxAlternatives = 1
    speechRecognitionRef.current = rec
    setIsRecording(true)
    setLiveTranscript('🎙 Listening...')

    const UNDERSTOOD_RE = /\b(understood|got it|yes|yep|yeah|clear|makes sense|i see|okay got|ok got|understood it|understand|proceed|continue|resume|next|go on|carry on|move on)\b/i
    const DEEPER_RE = /\b(deeper|more detail|more depth|explain more|dont get|didn'?t get|still confused|not clear|repeat|another way|explain again|once more|try again)\b/i

    let finalText = ''
    rec.onresult = (event: any) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) finalText += event.results[i][0].transcript
      }
    }
    rec.onend = async () => {
      speechRecognitionRef.current = null
      setIsRecording(false)
      const reply = finalText.trim()
      setLiveTranscript('')
      if (!reply) {
        setLiveTranscript('Tap ▶ to continue, or ask another doubt.')
        return
      }
      if (DEEPER_RE.test(reply)) {
        await handleInterruptRef.current(originalQuestion, true) // deeper retry
        return
      }
      if (UNDERSTOOD_RE.test(reply)) {
        if (!mutedRef.current) await speakAndWait('Okay — back to where we were.')
        if (preDoubtBoardRef.current) {
          setDrawCommands(preDoubtBoardRef.current)
          preDoubtBoardRef.current = null
        }
        handleResumeRef.current()
        return
      }
      // Anything else — treat as a fresh doubt
      await handleInterruptRef.current(reply)
    }
    rec.onerror = () => {
      speechRecognitionRef.current = null
      setIsRecording(false)
      setLiveTranscript('Tap ▶ to continue, or ask another doubt.')
    }

    try { rec.start() } catch { setIsRecording(false); return }
    // 8s confirmation window — long enough to answer, short enough to not linger
    micTimeoutRef.current = setTimeout(() => {
      try { rec.stop() } catch { /* already stopped */ }
    }, 8000)
  }, [speakAndWait])

  // ---- Interrupt / Doubt flow -----------------------------------------------
  // Full doubt flow: blank board → beats-based explanation (voice + sketches, same
  // fidelity as the lesson) → followup question → listen for "understood"/"deeper"
  // → resume with the pre-doubt board restored, OR re-explain more deeply on a
  // fresh blank board.
  //
  // `deeperRetry` is true when the student asked for "more depth" — we route a
  // DEEPER_RETRY hint to the LLM so it restarts from a more elementary prerequisite.
  const handleInterrupt = useCallback(async (studentQuestion: string, deeperRetry = false) => {
    cancelCurrentTTS()
    // Bump the token — any prior in-flight doubt flow will see its stale token
    // at the next checkpoint and bail out instead of racing with this new flow.
    const myToken = ++activeDoubtTokenRef.current
    const isStale = () => activeDoubtTokenRef.current !== myToken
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

    // Snapshot the pre-doubt board on the FIRST doubt only. A deeper-retry keeps
    // whatever snapshot the original doubt took (so "understood" still restores
    // the original lesson board, not the previous doubt sketch).
    if (!deeperRetry) {
      preDoubtBoardRef.current = [...drawCommandsRef.current]
    }
    // Blank the canvas immediately — the doubt gets its own clean board
    setDrawCommands([])
    setActiveHighlightId(null)

    // ---- Demo scripted answers ------------------------------------------------
    // For the live demo we intercept specific questions and answer them from a
    // hand-authored script instead of calling the LLM. This guarantees the exact
    // wording + sketches Priyansh wants on stage, and removes the 3–8s Gemini
    // wait entirely. Match is loose (substring, case-insensitive) so paraphrases
    // still trigger.
    const q = studentQuestion.toLowerCase()
    const isTwoCirclesQ =
      /\btwo\s+circles?\b/.test(q) ||
      /\b2\s+circles?\b/.test(q) ||
      (/\bwhy\b/.test(q) && /\bcircle/.test(q))

    if (isTwoCirclesQ) {
      const aiMsgId = uid('msg')
      setInstructorMessages(prev => [...prev, { id: aiMsgId, role: 'instructor', text: '', timestamp: Date.now() }])
      setDoubtMessages(prev => [...prev, { id: aiMsgId, role: 'ai', text: '', isDoubt: true }])

      const scripted: Array<{ say: string; draw: any[] }> = [
        {
          say: 'Great question — the two circles are the two flat ends of the cylinder.',
          draw: [
            { type: 'ellipse', cx: 320, cy: 140, rx: 110, ry: 34, color: '#60A5FA', fillGradient: 'blue', id: 'top_cap' },
            { type: 'ellipse', cx: 320, cy: 380, rx: 110, ry: 34, color: '#60A5FA', fillGradient: 'blue', id: 'bot_cap' },
          ],
        },
        {
          say: 'One circle is the top head, and the other is the bottom head of the cylinder.',
          draw: [
            { type: 'text', text: 'Top head', x: 460, y: 140, color: '#FBBF24', fontSize: 22 },
            { type: 'text', text: 'Bottom head', x: 460, y: 380, color: '#FBBF24', fontSize: 22 },
          ],
        },
        {
          say: 'Both heads are identical circles with the same radius r.',
          draw: [
            { type: 'line', x1: 320, y1: 140, x2: 430, y2: 140, color: '#FBBF24', strokeWidth: 3 },
            { type: 'text', text: 'r', x: 370, y: 125, color: '#FBBF24', fontSize: 22 },
            { type: 'line', x1: 320, y1: 380, x2: 430, y2: 380, color: '#FBBF24', strokeWidth: 3 },
            { type: 'text', text: 'r', x: 370, y: 400, color: '#FBBF24', fontSize: 22 },
          ],
        },
        {
          say: 'That is why the total surface area needs two circles — one for each head.',
          draw: [
            { type: 'text', text: 'Total Surface Area', x: 660, y: 150, color: '#F8FAFC', fontSize: 26, fontWeight: 'bold' },
            { type: 'text', text: '= 2πr² + 2πrh', x: 660, y: 210, color: '#FBBF24', fontSize: 28 },
            { type: 'text', text: '↑ two circles', x: 660, y: 260, color: '#34D399', fontSize: 20 },
          ],
        },
      ]

      const followup = 'Does that make sense, or want me to go a little deeper?'
      const doubtId = uid('doubt')
      let spokenSoFar = ''
      setIsStreaming(false)

      for (let i = 0; i < scripted.length; i++) {
        if (isStale()) return
        const beat = scripted[i]
        const beatCmds = toDrawCommands(beat.draw, `${doubtId}_b${i}`, i === 0)
        const drawable = beatCmds.filter(c => c.type !== 'clear')
        if (drawable.length > 0) {
          if (i === 0) setDrawCommands(drawable)
          else setDrawCommands(prev => [...prev, ...drawable])
        }
        spokenSoFar = spokenSoFar ? `${spokenSoFar} ${beat.say}` : beat.say
        setInstructorMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, text: spokenSoFar } : m))
        setDoubtMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, text: spokenSoFar } : m))
        setLiveTranscript(beat.say)
        if (!mutedRef.current) await speakAndWait(beat.say)
        if (isStale()) return
        setLiveTranscript('')
        if (i < scripted.length - 1) await new Promise(r => setTimeout(r, 150))
      }

      if (!mutedRef.current) {
        setLiveTranscript(followup)
        await speakAndWait(followup)
      }
      if (isStale()) return
      setLiveTranscript('')
      setStatus('paused')
      setWaitingForContinue(true)
      startConfirmationListener(studentQuestion)
      return
    }
    // ---- End scripted answers -------------------------------------------------

    // Filler line covers Gemini's 3–8s think-time so the student isn't staring
    // at a blank board in silence. Non-blocking: fires in parallel with the
    // fetch, and beat 1's speakAndWait hard-cancels it the instant the real
    // answer starts speaking. If the answer arrives fast, filler is truncated;
    // if slow, filler covers the wait.
    const FILLERS = deeperRetry
      ? [
          'Sure — let me try that again from a different angle.',
          'Okay, let me break it down a bit more.',
          'Got it — let me explain that one more time.',
        ]
      : [
          'Sure — let me think about that for a moment.',
          'Good question. Let me draw this out.',
          'Okay, let me answer that.',
        ]
    const filler = FILLERS[Math.floor(Math.random() * FILLERS.length)]
    if (!mutedRef.current && !isStale()) { speakAndWait(filler).catch(() => {}) }

    try {
      const lastStep = stepRecordsRef.current.at(-1)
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
          // The DEEPER_RETRY sentinel in memoryContext is what the server prompt
          // keys on to escalate the explanation.
          memoryContext: deeperRetry ? 'DEEPER_RETRY' : undefined,
        }),
      })
      if (!response.ok) throw new Error('Interrupt fetch failed')
      if (isStale()) return

      // Doubt responses are a single JSON object (small enough to buffer).
      // Concatenate all SSE text-delta chunks then parse once.
      let raw = ''
      for await (const chunk of parseSSE(response)) {
        if (isStale()) return
        const t: string = chunk.text || chunk.speech || chunk.answer || ''
        if (t) raw += t
      }
      if (isStale()) return
      setIsStreaming(false)

      // Extract the outermost JSON object (LLMs occasionally wrap with prose).
      // If parsing fails, treat the whole raw string as a single spoken answer
      // rather than crashing — the doubt still gets answered, just without sketches.
      let parsed: { beats?: Array<{say: string, draw: any[]}>, followup?: string, answer?: string, draw?: any[] } = {}
      const jsonStart = raw.indexOf('{')
      const jsonEnd = raw.lastIndexOf('}')
      if (jsonStart >= 0 && jsonEnd > jsonStart) {
        try { parsed = JSON.parse(raw.slice(jsonStart, jsonEnd + 1)) }
        catch { parsed = { answer: raw.trim() } }
      } else {
        parsed = { answer: raw.trim() }
      }

      // Normalize to beats — legacy flat answer becomes a single beat
      const rawBeats: Array<{say: string, draw: any[]}> = Array.isArray(parsed.beats) && parsed.beats.length > 0
        ? parsed.beats
        : [{ say: parsed.answer || '', draw: parsed.draw || [] }]
      // Guard against Gemini leaking the followup into a beat's "say". Only drop
      // a beat if it's basically JUST the followup (short + matches). We used to
      // filter too aggressively — dropping legitimate answer beats that happened
      // to contain "understand", which triggered "lost my train of thought."
      const FOLLOWUP_ONLY_RE = /^(so\s*[—-]\s*)?(want me to go (a little )?deeper|does that click|were you able to (follow|understand))[?.!]*$/i
      const beats = rawBeats.filter(b => {
        const s = (b.say || '').trim()
        return s.length > 0 && !FOLLOWUP_ONLY_RE.test(s)
      })
      const followup = parsed.followup || 'Were you able to follow, or want me to go a little deeper?'

      // Register the AI message once, append beat text to it for the transcript
      const aiMsgId = uid('msg')
      setInstructorMessages(prev => [...prev, { id: aiMsgId, role: 'instructor', text: '', timestamp: Date.now() }])
      setDoubtMessages(prev => [...prev, { id: aiMsgId, role: 'ai', text: '', isDoubt: true }])
      let spokenSoFar = ''
      let spokenBeats = 0

      // Play the beats using the same draw-then-speak rhythm as the narration loop
      const doubtId = uid('doubt')
      const DOUBT_FILLER_RE = /\b(set up the board|start the board|give me a moment|allow me a moment|just a moment|hold on|one second|let me draw|let me begin|let me set|great question|good question)\b/i
      for (let i = 0; i < beats.length; i++) {
        if (isStale()) return
        const beat = beats[i]
        const isFirst = i === 0
        const beatCmds = toDrawCommands(beat.draw || [], `${doubtId}_b${i}`, isFirst)
        const drawable = beatCmds.filter(c => c.type !== 'clear')

        if (drawable.length > 0) {
          if (isFirst) setDrawCommands(drawable)          // first beat resets the (already-blank) board
          else setDrawCommands(prev => [...prev, ...drawable])
        }

        let say = (beat.say || '').trim()
        // Strip filler openers even if the LLM slipped one through. Keep draws.
        if (DOUBT_FILLER_RE.test(say)) { say = '' }
        if (say && !mutedRef.current) {
          spokenSoFar = spokenSoFar ? `${spokenSoFar} ${say}` : say
          setInstructorMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, text: spokenSoFar } : m))
          setDoubtMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, text: spokenSoFar } : m))
          setLiveTranscript(say)
          await speakAndWait(say)
          if (isStale()) return
          setLiveTranscript('')
          spokenBeats++
        }
        if (i < beats.length - 1) await new Promise(r => setTimeout(r, 150))
      }

      // Zero-beat fallback: instead of the awkward "lost my train of thought"
      // apology, speak whatever raw text the model returned. Better to hear a
      // slightly unstructured answer than nothing.
      if (spokenBeats === 0) {
        const fallback = (parsed.answer || raw).trim().replace(/[{}\[\]"]/g, '').slice(0, 400) || 'Let me try that again from another angle.'
        setInstructorMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, text: fallback } : m))
        setDoubtMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, text: fallback } : m))
        setLiveTranscript(fallback)
        if (!mutedRef.current) await speakAndWait(fallback)
        setLiveTranscript('')
        // Continue to the followup + confirmation listener — don't dead-end.
      }

      // Speak the followup, then listen for confirmation
      if (!mutedRef.current) {
        setLiveTranscript(followup)
        await speakAndWait(followup)
      }
      if (isStale()) return
      setLiveTranscript('')
      setStatus('paused')
      setWaitingForContinue(true)
      startConfirmationListener(studentQuestion)
    } catch (err) {
      console.error('Interrupt error:', err)
      setStatus('paused')
      setIsStreaming(false)
      setLiveTranscript('Sorry — I had trouble with that. Tap ▶ to continue.')
      setWaitingForContinue(true)
    }
  }, [topic, speakAndWait, cancelCurrentTTS])

  useEffect(() => { handleInterruptRef.current = handleInterrupt }, [handleInterrupt])

  // ---- Resume ---------------------------------------------------------------
  const handleResume = useCallback(() => {
    // If a doubt cleared the board and the student hits Play (rather than saying
    // "understood"), still restore the pre-doubt board so the lesson doesn't
    // resume on a blank canvas.
    if (preDoubtBoardRef.current) {
      setDrawCommands(preDoubtBoardRef.current)
      preDoubtBoardRef.current = null
    }
    pausedRef.current = false
    setIsPaused(false)
    setStatus('teaching')
    setActiveHighlightId(null)
    setWaitingForContinue(false)
    setLiveTranscript('')
    if (resumeResolverRef.current) { resumeResolverRef.current(); resumeResolverRef.current = null }
  }, [])
  useEffect(() => { handleResumeRef.current = handleResume }, [handleResume])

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
    // SOFT PAUSE: cancel current TTS + freeze the loop between beats.
    // Do NOT abort the narration fetch — the SSE stream needs to stay alive
    // so we can resume the lesson after the doubt is answered. (Aborting here
    // was the "session cuts short after a doubt" bug.)
    cancelCurrentTTS()
    pausedRef.current = true
    setIsPaused(true)
    setStatus('paused')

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
      setIsRecording(false)
      const blob = new Blob(audioChunksRef.current, { type: mimeType })
      if (blob.size < 500) { setLiveTranscript('No audio. Try again.'); setTimeout(() => setLiveTranscript(''), 3000); return }

      setIsTranscribing(true)
      setLiveTranscript('Thinking...')
      setStatus('thinking')
      try {
        const fd = new FormData()
        fd.append('audio', blob, 'recording.webm')
        const res = await fetch('/api/transcribe', { method: 'POST', body: fd })
        if (!res.ok) throw new Error(`${res.status}`)
        const data = await res.json()
        setIsTranscribing(false)
        const trimmed = (data.text || '').trim()
        if (!trimmed || trimmed === '...' || trimmed.length < 2) {
          setLiveTranscript('No speech detected. Try again.')
          setTimeout(() => setLiveTranscript(''), 3000); return
        }
        // Show what was heard while the answer is being generated
        setLiveTranscript(`You: ${trimmed}`)
        const lower = trimmed.toLowerCase()
        if (lower.includes('continue') || lower.includes('yes') || lower.includes('go ahead') || lower.includes('carry on')) {
          setLiveTranscript(''); handleResume(); return
        }
        await handleInterruptRef.current(trimmed)
        setLiveTranscript('')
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
    setLiveTranscript('🎙 Listening... tap mic when done')
    micTimeoutRef.current = setTimeout(() => {
      if (mediaRecorderRef.current?.state !== 'inactive') mediaRecorderRef.current?.stop()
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

    // Route STT through Sarvam (MediaRecorder → /api/transcribe).
    // Web Speech API is bypassed so Hindi/English mixed input is handled server-side.
    await startMediaRecorderFallback()
  }, [isRecording, startSpeechAPIRecognition, startMediaRecorderFallback])

  // Capture a spoken quiz answer. Starts MediaRecorder, resolves with transcript
  // when user taps mic again (via handleMicToggle) or after a 45s cap.
  const captureQuizAnswer = useCallback(async (): Promise<string> => {
    let stream: MediaStream
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }) }
    catch { return '' }

    const chunks: Blob[] = []
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/ogg'
    const rec = new MediaRecorder(stream, { mimeType })
    rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data) }

    return new Promise<string>((resolve) => {
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop())
        setIsRecording(false)
        const blob = new Blob(chunks, { type: mimeType })
        if (blob.size < 500) { resolve(''); return }
        setIsTranscribing(true)
        try {
          const fd = new FormData()
          fd.append('audio', blob, 'recording.webm')
          const res = await fetch('/api/transcribe', { method: 'POST', body: fd })
          setIsTranscribing(false)
          if (!res.ok) { resolve(''); return }
          const data = await res.json()
          resolve((data.text || '').trim())
        } catch {
          setIsTranscribing(false)
          resolve('')
        }
      }

      mediaRecorderRef.current = rec
      rec.start(100)
      setIsRecording(true)
      // Safety cap — 45s of answering is plenty.
      micTimeoutRef.current = setTimeout(() => {
        if (mediaRecorderRef.current?.state !== 'inactive') mediaRecorderRef.current?.stop()
      }, 45000)
    })
  }, [])

  // ---- Narration loop -------------------------------------------------------
  const startNarration = useCallback(async (fromStepIndex: number) => {
    if (narrationActiveRef.current) return
    narrationActiveRef.current = true
    // Reset spatial registry on fresh session start so prior session data
    // doesn't bleed into placement logic for the new session
    _placedBoxes = []
    _placedShapes = []
    _placedLines = []
    _droppedShapes = []

    const controller = new AbortController()
    abortRef.current = controller

    setStatus('teaching')
    setIsStreaming(true)

    // First check the prefetch cache — hover-triggered narration may already
    // be streaming. Cache hit = zero wait for Gemini TTFT.
    const cached = fromStepIndex === 0 ? consumeNarrationCache(topic) : null
    const fetchPromise: Promise<Response> = cached
      ? Promise.resolve(cached)
      : fetch('/api/tutor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'narrate', topic, currentStepIndex: fromStepIndex, totalSteps: 8, lastBoardText: '' }),
          signal: controller.signal,
        })

    // Non-blocking bridge line — covers Gemini TTFT so the student hears activity
    // immediately. Topic-specific so it sets up the lesson concretely. Beat 1's
    // speakAndWait hard-cancels this the moment the real lesson begins.
    const TOPIC_INTROS: Record<string, string> = {
      'Surface Areas & Volumes': "Let's start learning total surface area today. We'll take the example of a cylinder to help demonstrate it. Here we go.",
      'Circles & Tangents': "Let's start learning about circles and tangents today. We'll use a bicycle wheel touching the ground as our example. Here we go.",
    }
    if (fromStepIndex === 0 && !mutedRef.current && !cached) {
      const intro = TOPIC_INTROS[topic] || `Alright — ${topic}. Here we go.`
      setLiveTranscript(intro)
      setInstructorMessages(prev => [...prev, { id: uid('instr'), role: 'instructor', text: intro, timestamp: Date.now() }])
      speakAndWait(intro).catch(() => {})
    }
    const introPromise: Promise<void> = Promise.resolve()

    try {
      const response = await fetchPromise
      if (!response.ok) throw new Error(`Narration fetch failed: ${response.status}`)
      setStatus('teaching')

      // Wait for the intro TTS to finish speaking before we let Beat 1 speak,
      // so the two audios don't collide. But the SSE stream is already flowing
      // in the background — no wait time lost.
      await introPromise
      setLiveTranscript('')

      let receivedAnyChunk = false
      for await (const chunk of parseSSE(response)) {
        receivedAnyChunk = true

        // Final quiz — end of lesson. Ask, capture spoken answer, LLM-judge, appreciate, complete.
        if (chunk.type === 'final_quiz') {
          setIsStreaming(false)
          const q: string = chunk.question || ''
          const modelAnswer: string = chunk.modelAnswer || ''
          setInstructorMessages(prev => [...prev, { id: uid('instr'), role: 'instructor', text: q, timestamp: Date.now() }])
          setLiveTranscript(q)
          if (!mutedRef.current) await speakAndWait(q)

          // Auto-open mic. Student taps mic again (or 30s timeout) to submit.
          setLiveTranscript('🎙 Answer aloud — tap mic when done')
          const answer = await captureQuizAnswer()

          if (!answer) {
            setLiveTranscript('')
            setIsSessionComplete(true)
            narrationActiveRef.current = false
            break
          }

          setLiveTranscript(`You: ${answer}`)
          setStatus('thinking')

          // LLM judge
          let feedback = "Great effort! Let's move on."
          let correct = false
          try {
            const gradeRes = await fetch('/api/tutor', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ mode: 'grade', topic, currentStepIndex: 0, totalSteps: 10, lastBoardText: '', quizQuestion: q, studentAnswer: answer, modelAnswer }),
            })
            if (gradeRes.ok) {
              const raw = await gradeRes.text()
              // Grade endpoint streams SSE text-delta chunks — reassemble the JSON body.
              const assembled = raw
                .split('\n')
                .filter(l => l.startsWith('data: '))
                .map(l => { try { return JSON.parse(l.slice(6)) } catch { return null } })
                .filter(Boolean)
                .map((o: any) => o.type === 'text-delta' ? o.text : '')
                .join('')
              const match = assembled.match(/\{[\s\S]*\}/)
              if (match) {
                const parsed = JSON.parse(match[0])
                correct = !!parsed.correct
                feedback = parsed.feedback || feedback
              }
            }
          } catch (e) {
            console.error('Grade error:', e)
          }

          setInstructorMessages(prev => [...prev, { id: uid('instr'), role: 'instructor', text: feedback, timestamp: Date.now() }])
          setLiveTranscript(feedback)
          if (!mutedRef.current) await speakAndWait(feedback)
          setLiveTranscript('')

          setIsSessionComplete(true)
          narrationActiveRef.current = false
          break
        }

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
          let beatSay = beat.say || ''
          const beatDraw = beat.draw || []

          // Safety net: strip filler openers even if the LLM slips them through.
          // These phrases have caused past bugs where the lesson stalls or opens with
          // "let me set up the board". If detected, we drop the say text entirely for
          // this beat but KEEP the draw commands so the visual still lands.
          const FILLER_RE = /\b(set up the board|start the board|give me a moment|allow me a moment|just a moment|hold on|one second|let me draw|let me begin|welcome to today's lesson|end of (?:today's |the )?lesson|that's the end|thanks for watching|class dismissed)\b/i
          if (FILLER_RE.test(beatSay)) {
            console.warn('[tutor] filler opener stripped:', beatSay)
            beatSay = ''
          }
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
      // If the stream ended without ever emitting a chunk, the LLM call silently
      // failed (rate limit, network, empty response). Surface it to the user instead
      // of silently marking the session complete — this was the "session doesn't start"
      // bug's fallthrough behaviour.
      if (!receivedAnyChunk) {
        console.error('Narration stream ended with zero chunks — likely rate limit or upstream error')
        setLiveTranscript('Couldn\'t reach the tutor. Please try again in a moment.')
        setStatus('paused')
      } else {
        setIsSessionComplete(true)
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') { /* intentional */ }
      else {
        console.error('Narration error:', err)
        const msg = err instanceof Error ? err.message : String(err)
        const friendly = /quota|429|rate/i.test(msg)
          ? 'Daily lesson quota reached. Please try again tomorrow or upgrade.'
          : `Tutor error: ${msg.slice(0, 120)}`
        setLiveTranscript(friendly)
        setStatus('paused')
      }
      setIsStreaming(false)
      narrationActiveRef.current = false
    }
  }, [topic, speakAndWait, waitForResume, captureQuizAnswer])

  // ---- Mount ----------------------------------------------------------------
  // React 19 dev intentionally double-mounts effects (mount → cleanup → mount)
  // to catch bugs. The old cleanup aborted the narration fetch mid-flight, which
  // killed the lesson at ~3s. We now defer cleanup to a real unload/navigation
  // (handled by handleExit), so mount 2 finds narrationActiveRef=true and skips
  // re-starting — the original stream survives.
  useEffect(() => {
    startNarration(0)
    // No cleanup that aborts the stream — exit is handled by handleExit + the
    // browser unloading the page.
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
