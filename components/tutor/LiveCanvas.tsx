'use client'

import React, {
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
} from 'react'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DrawCommand {
  id: string
  type: 'text' | 'shape' | 'line' | 'formula' | 'highlight' | 'clear'
  content?: string
  x: number
  y: number
  fontSize?: number
  color?: string
  shape?: 'circle' | 'rectangle' | 'triangle'
  width?: number
  height?: number
  fillColor?: string
  strokeColor?: string
  endX?: number
  endY?: number
  lineWidth?: number
  arrowEnd?: boolean
  targetId?: string
}

export interface LiveCanvasProps {
  commands: DrawCommand[]
  activeHighlightId: string | null
  isPaused: boolean
  className?: string
}

// ---------------------------------------------------------------------------
// Internal element state
// ---------------------------------------------------------------------------

interface CanvasElement {
  command: DrawCommand
  revealedChars: number
  strokeProgress: number
  fillOpacity: number
  complete: boolean
  fadingOut: boolean
  opacity: number
}

// ---------------------------------------------------------------------------
// Constants — Real blackboard theme
// ---------------------------------------------------------------------------

const VIEWBOX_W = 1000
const VIEWBOX_H = 562.5
const STROKE_DURATION_MS = 500       // shapes draw in 0.5s
const LINE_STROKE_DURATION_MS = 300  // lines draw in 0.3s
const FILL_FADE_MS = 120
const CLEAR_FADE_MS = 80             // fast clear so new content doesn't land on top of fading old
const ARROW_MARKER_ID = 'livecanvas-arrow'

// True blackboard
const BG_COLOR = '#111111'
const BORDER_ACTIVE = 'rgba(255,255,255,0.25)'
const BORDER_INACTIVE = 'rgba(255,255,255,0.07)'

// Chalk white defaults
const DEFAULT_TEXT_COLOR = '#F5F5F0'
const DEFAULT_FORMULA_COLOR = '#F5F5F0'
const DEFAULT_SHAPE_STROKE = '#F5F5F0'
const DEFAULT_SHAPE_FILL = 'rgba(255,255,255,0.04)'
const DEFAULT_LINE_COLOR = '#F5F5F0'
const HIGHLIGHT_COLOR = '#FFD700'

// Fonts — bold chalk strokes
const HANDWRITING_FONT = "'Caveat', 'Kalam', cursive"
const HANDWRITING_WEIGHT = 700

// SVG filter IDs
const SKETCH_FILTER_ID = 'sketch-roughness'
const TEXT_FILTER_ID = 'text-roughness'

// ---------------------------------------------------------------------------
// Utility: SVG path lengths
// ---------------------------------------------------------------------------

function circleCircumference(r: number): number {
  return 2 * Math.PI * r
}

function rectPerimeter(w: number, h: number): number {
  return 2 * (w + h)
}

function trianglePerimeter(w: number, h: number): number {
  const halfW = w / 2
  const side = Math.sqrt(halfW * halfW + h * h)
  return w + 2 * side
}

function lineLength(x1: number, y1: number, x2: number, y2: number): number {
  return Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2)
}

// ---------------------------------------------------------------------------
// Sub-components — blackboard chalk theme
// ---------------------------------------------------------------------------

interface ElementProps {
  el: CanvasElement
  isHighlighted: boolean
}

const TextElement = React.memo(function TextElement({
  el,
  isHighlighted,
}: ElementProps) {
  const cmd = el.command
  const content = cmd.content ?? ''
  const revealed = content.slice(0, el.revealedChars)
  const fontSize = cmd.fontSize ?? 20
  const color = cmd.color ?? DEFAULT_TEXT_COLOR

  const lines = revealed.split('\n')

  return (
    <g data-id={cmd.id} opacity={el.opacity}>
      {isHighlighted && (
        <HighlightUnderline
          x={cmd.x}
          y={cmd.y}
          width={Math.min((revealed.length * fontSize * 0.55), 500)}
        />
      )}
      <text
        x={cmd.x}
        y={cmd.y}
        fontFamily={HANDWRITING_FONT}
        fontWeight={HANDWRITING_WEIGHT}
        fontSize={fontSize}
        fill={color}
        stroke={color}
        strokeWidth={0.5}
        paintOrder="stroke"
        dominantBaseline="auto"
        textAnchor="middle"
        filter={`url(#${TEXT_FILTER_ID})`}
      >
        {lines.map((line, i) => (
          <tspan key={i} x={cmd.x} dy={i === 0 ? 0 : fontSize * 1.4}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  )
})

const FormulaElement = React.memo(function FormulaElement({
  el,
  isHighlighted,
}: ElementProps) {
  const cmd = el.command
  const content = cmd.content ?? ''
  const revealed = content.slice(0, el.revealedChars)
  const fontSize = cmd.fontSize ?? 28
  const color = cmd.color ?? DEFAULT_FORMULA_COLOR

  const lines = revealed.split('\n')

  return (
    <g data-id={cmd.id} opacity={el.opacity}>
      {isHighlighted && (
        <HighlightUnderline
          x={cmd.x}
          y={cmd.y}
          width={Math.min((revealed.length * fontSize * 0.55), 500)}
        />
      )}
      <text
        x={cmd.x}
        y={cmd.y}
        fontFamily={HANDWRITING_FONT}
        fontWeight={HANDWRITING_WEIGHT}
        fontSize={fontSize}
        fill={color}
        stroke={color}
        strokeWidth={0.5}
        paintOrder="stroke"
        dominantBaseline="auto"
        textAnchor="middle"
        filter={`url(#${TEXT_FILTER_ID})`}
      >
        {lines.map((line, i) => (
          <tspan key={i} x={cmd.x} dy={i === 0 ? 0 : fontSize * 1.4}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  )
})

const ShapeElement = React.memo(function ShapeElement({
  el,
  isHighlighted,
}: ElementProps) {
  const cmd = el.command
  const strokeColor = cmd.strokeColor ?? DEFAULT_SHAPE_STROKE
  const fillColor = cmd.fillColor ?? DEFAULT_SHAPE_FILL
  const w = cmd.width ?? 80
  const h = cmd.height ?? 80

  const shapeNode = useMemo(() => {
    switch (cmd.shape) {
      case 'circle': {
        const r = Math.min(w, h) / 2
        const circ = circleCircumference(r)
        const offset = circ * (1 - el.strokeProgress)
        return (
          <circle
            cx={cmd.x + r}
            cy={cmd.y + r}
            r={r}
            fill={fillColor}
            fillOpacity={el.fillOpacity}
            stroke={strokeColor}
            strokeWidth={3.5}
            strokeDasharray={circ}
            strokeDashoffset={offset}
          />
        )
      }
      case 'triangle': {
        const points = `${cmd.x + w / 2},${cmd.y} ${cmd.x + w},${cmd.y + h} ${cmd.x},${cmd.y + h}`
        const perim = trianglePerimeter(w, h)
        const offset = perim * (1 - el.strokeProgress)
        return (
          <polygon
            points={points}
            fill={fillColor}
            fillOpacity={el.fillOpacity}
            stroke={strokeColor}
            strokeWidth={3.5}
            strokeDasharray={perim}
            strokeDashoffset={offset}
            strokeLinejoin="round"
          />
        )
      }
      case 'rectangle':
      default: {
        const perim = rectPerimeter(w, h)
        const offset = perim * (1 - el.strokeProgress)
        return (
          <rect
            x={cmd.x}
            y={cmd.y}
            width={w}
            height={h}
            rx={4}
            ry={4}
            fill={fillColor}
            fillOpacity={el.fillOpacity}
            stroke={strokeColor}
            strokeWidth={3.5}
            strokeDasharray={perim}
            strokeDashoffset={offset}
          />
        )
      }
    }
  }, [
    cmd.shape, cmd.x, cmd.y, w, h,
    strokeColor, fillColor,
    el.strokeProgress, el.fillOpacity,
  ])

  return (
    <g data-id={cmd.id} opacity={el.opacity} filter={`url(#${SKETCH_FILTER_ID})`}>
      {isHighlighted && (
        <HighlightUnderline x={cmd.x + w / 2} y={cmd.y + h} width={w} />
      )}
      {shapeNode}
    </g>
  )
})

const LineElement = React.memo(function LineElement({
  el,
  isHighlighted,
}: ElementProps) {
  const cmd = el.command
  const x1 = cmd.x
  const y1 = cmd.y
  const x2 = cmd.endX ?? cmd.x
  const y2 = cmd.endY ?? cmd.y
  const color = cmd.color ?? DEFAULT_LINE_COLOR
  const lw = cmd.lineWidth ?? 3

  const len = lineLength(x1, y1, x2, y2)
  const offset = len * (1 - el.strokeProgress)

  const midX = (x1 + x2) / 2
  const maxY = Math.max(y1, y2)

  return (
    <g data-id={cmd.id} opacity={el.opacity} filter={`url(#${SKETCH_FILTER_ID})`}>
      {isHighlighted && (
        <HighlightUnderline x={midX} y={maxY} width={len} />
      )}
      <line
        x1={x1} y1={y1} x2={x2} y2={y2}
        stroke={color}
        strokeWidth={lw}
        strokeDasharray={len}
        strokeDashoffset={offset}
        strokeLinecap="round"
        markerEnd={cmd.arrowEnd ? `url(#${ARROW_MARKER_ID})` : undefined}
      />
    </g>
  )
})

// ---------------------------------------------------------------------------
// Highlight underline — yellow chalk line under text (Khan Academy style)
// ---------------------------------------------------------------------------

const HighlightUnderline = React.memo(function HighlightUnderline({
  x, y, width,
}: { x: number; y: number; width: number }) {
  return (
    <line
      x1={x - width / 2} y1={y + 4}
      x2={x + width / 2} y2={y + 4}
      stroke={HIGHLIGHT_COLOR}
      strokeWidth={3}
      strokeLinecap="round"
      opacity={0.8}
      style={{ animation: 'livecanvas-highlight-pulse 1.2s ease-in-out infinite' }}
    />
  )
})

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function LiveCanvas({
  commands,
  activeHighlightId,
  isPaused,
  className,
}: LiveCanvasProps) {
  const [elements, setElements] = useState<CanvasElement[]>([])
  const processedCountRef = useRef(0)
  const animFrameRef = useRef<number | null>(null)
  const intervalsRef = useRef<Set<ReturnType<typeof setInterval>>>(new Set())
  const timeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())
  const isPausedRef = useRef(isPaused)

  useEffect(() => { isPausedRef.current = isPaused }, [isPaused])

  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current)
      intervalsRef.current.forEach(clearInterval)
      timeoutsRef.current.forEach(clearTimeout)
    }
  }, [])

  // -----------------------------------------------------------------------
  // Process commands
  // -----------------------------------------------------------------------
  const processCommand = useCallback((cmd: DrawCommand) => {
    if (cmd.type === 'clear') {
      // Cancel all in-progress animations so they don't fight with new content
      intervalsRef.current.forEach(clearInterval); intervalsRef.current.clear()
      if (animFrameRef.current !== null) { cancelAnimationFrame(animFrameRef.current); animFrameRef.current = null }
      // Quick fade then hard remove — keeps board clean for incoming content
      setElements((prev) => prev.map((el) => ({ ...el, fadingOut: true })))
      const t = setTimeout(() => {
        setElements([])
      }, CLEAR_FADE_MS + 20)
      timeoutsRef.current.add(t)
      return
    }

    if (cmd.type === 'highlight') return

    const newEl: CanvasElement = {
      command: cmd,
      revealedChars: 0,
      strokeProgress: 0,
      fillOpacity: 0,
      complete: false,
      fadingOut: false,
      opacity: 1,
    }

    setElements((prev) => [...prev, newEl])

    if (cmd.type === 'text' || cmd.type === 'formula') {
      const totalChars = (cmd.content ?? '').length
      // Appear instantly — so text is fully visible the moment the beat draws,
      // before TTS starts. No typewriter delay between drawing and speaking.
      setElements((prev) =>
        prev.map((el) =>
          el.command.id === cmd.id ? { ...el, revealedChars: totalChars, complete: true } : el
        )
      )
    } else if (cmd.type === 'shape') {
      const duration = STROKE_DURATION_MS
      let accumulated = 0
      let lastFrameTime = performance.now()

      const animate = (now: number) => {
        if (isPausedRef.current) { lastFrameTime = now; animFrameRef.current = requestAnimationFrame(animate); return }
        accumulated += now - lastFrameTime; lastFrameTime = now
        const progress = Math.min(accumulated / duration, 1)
        const eased = 1 - (1 - progress) * (1 - progress)
        setElements((prev) =>
          prev.map((el) => el.command.id === cmd.id ? { ...el, strokeProgress: eased } : el)
        )
        if (progress < 1) { animFrameRef.current = requestAnimationFrame(animate) }
        else {
          let fillAccumulated = 0; let fillLastTime = performance.now()
          const fillAnimate = (now2: number) => {
            if (isPausedRef.current) { fillLastTime = now2; animFrameRef.current = requestAnimationFrame(fillAnimate); return }
            fillAccumulated += now2 - fillLastTime; fillLastTime = now2
            const fp = Math.min(fillAccumulated / FILL_FADE_MS, 1)
            setElements((prev) =>
              prev.map((el) => el.command.id === cmd.id ? { ...el, fillOpacity: fp, complete: fp >= 1 } : el)
            )
            if (fp < 1) animFrameRef.current = requestAnimationFrame(fillAnimate)
          }
          animFrameRef.current = requestAnimationFrame(fillAnimate)
        }
      }
      animFrameRef.current = requestAnimationFrame(animate)
    } else if (cmd.type === 'line') {
      const duration = LINE_STROKE_DURATION_MS
      let accumulated = 0; let lastFrameTime = performance.now()
      const animate = (now: number) => {
        if (isPausedRef.current) { lastFrameTime = now; animFrameRef.current = requestAnimationFrame(animate); return }
        accumulated += now - lastFrameTime; lastFrameTime = now
        const progress = Math.min(accumulated / duration, 1)
        const eased = 1 - (1 - progress) * (1 - progress)
        setElements((prev) =>
          prev.map((el) => el.command.id === cmd.id ? { ...el, strokeProgress: eased, complete: progress >= 1 } : el)
        )
        if (progress < 1) animFrameRef.current = requestAnimationFrame(animate)
      }
      animFrameRef.current = requestAnimationFrame(animate)
    }
  }, [])

  useEffect(() => {
    const newCount = commands.length
    const oldCount = processedCountRef.current

    if (newCount < oldCount) {
      setElements([])
      intervalsRef.current.forEach(clearInterval); intervalsRef.current.clear()
      timeoutsRef.current.forEach(clearTimeout); timeoutsRef.current.clear()
      if (animFrameRef.current !== null) { cancelAnimationFrame(animFrameRef.current); animFrameRef.current = null }
      for (let i = 0; i < newCount; i++) processCommand(commands[i])
      processedCountRef.current = newCount
    } else if (newCount > oldCount) {
      for (let i = oldCount; i < newCount; i++) processCommand(commands[i])
      processedCountRef.current = newCount
    }
  }, [commands, processCommand])

  // Fade-out animation
  const hasFadingElements = elements.some((el) => el.fadingOut && el.opacity > 0)
  useEffect(() => {
    if (!hasFadingElements) return
    let rafId: number; const start = performance.now()
    const step = (now: number) => {
      const progress = Math.min((now - start) / CLEAR_FADE_MS, 1)
      setElements((prev) => prev.map((el) => el.fadingOut ? { ...el, opacity: 1 - progress } : el))
      if (progress < 1) rafId = requestAnimationFrame(step)
    }
    rafId = requestAnimationFrame(step)
    return () => { cancelAnimationFrame(rafId) }
  }, [hasFadingElements])

  // -----------------------------------------------------------------------
  // Render — Blackboard
  // -----------------------------------------------------------------------
  const isActive = !isPaused

  return (
    <>
      <style>
        {`
          @keyframes livecanvas-highlight-pulse {
            0%, 100% { opacity: 0.7; }
            50% { opacity: 1; }
          }
        `}
      </style>
      <div
        className={className}
        style={{
          position: 'relative',
          backgroundColor: BG_COLOR,
          border: `1.5px solid ${isActive ? BORDER_ACTIVE : BORDER_INACTIVE}`,
          borderRadius: 12,
          transition: 'border-color 0.3s ease',
          boxShadow: 'none',
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        <svg
          viewBox={`0 0 ${VIEWBOX_W} ${VIEWBOX_H}`}
          preserveAspectRatio="xMidYMid meet"
          style={{ width: '100%', height: '100%', display: 'block' }}
        >
          <defs>
            {/* Chalk roughness filter for shapes/lines — more displacement */}
            <filter id={SKETCH_FILTER_ID} x="-3%" y="-3%" width="106%" height="106%">
              <feTurbulence type="fractalNoise" baseFrequency="0.025" numOctaves="3" seed="7" result="noise" />
              <feDisplacementMap in="SourceGraphic" in2="noise" scale="2.5" xChannelSelector="R" yChannelSelector="G" />
            </filter>
            {/* Lighter filter for text — prevents overlap from too much displacement */}
            <filter id={TEXT_FILTER_ID} x="-2%" y="-2%" width="104%" height="104%">
              <feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="2" seed="5" result="noise" />
              <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.0" xChannelSelector="R" yChannelSelector="G" />
            </filter>
            <marker
              id={ARROW_MARKER_ID}
              viewBox="0 0 10 10"
              refX="9" refY="5"
              markerWidth={8} markerHeight={8}
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#F5F5F0" />
            </marker>
          </defs>

          {/* Solid blackboard background */}
          <rect x={0} y={0} width={VIEWBOX_W} height={VIEWBOX_H} fill={BG_COLOR} />

          <g>
            {elements.map((el) => {
              const highlighted = activeHighlightId === el.command.id
              const key = el.command.id
              switch (el.command.type) {
                case 'text':
                  return <TextElement key={key} el={el} isHighlighted={highlighted} />
                case 'formula':
                  return <FormulaElement key={key} el={el} isHighlighted={highlighted} />
                case 'shape':
                  return <ShapeElement key={key} el={el} isHighlighted={highlighted} />
                case 'line':
                  return <LineElement key={key} el={el} isHighlighted={highlighted} />
                default:
                  return null
              }
            })}
          </g>
        </svg>
      </div>
    </>
  )
}
