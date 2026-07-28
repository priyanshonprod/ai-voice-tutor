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

export type DrawType =
  | 'text' | 'formula' | 'shape' | 'line' | 'highlight' | 'clear'
  | 'cylinder' | 'cone' | 'sphere' | 'cuboid'
  | 'annotation' | 'dimension' | 'panel'
  | 'unfold_cylinder' | 'unfold_cone' | 'unfold_cuboid'

export type GradientName = 'blue' | 'gray' | 'gold' | 'green' | 'red'

export interface DrawCommand {
  id: string
  type: DrawType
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
  fillGradient?: GradientName
  endX?: number
  endY?: number
  lineWidth?: number
  arrowEnd?: boolean
  targetId?: string
  // 3D shape extras
  depth?: number
  radius?: number
  // annotation
  pointToX?: number
  pointToY?: number
  anchor?: string
  // dimension
  x1?: number
  y1?: number
  x2?: number
  y2?: number
  label?: string
  // panel
  title?: string
  // unfold_* targets
  targetX?: number
  targetY?: number
}

export interface LiveCanvasProps {
  commands: DrawCommand[]
  activeHighlightId: string | null
  isPaused: boolean
  className?: string
}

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
// Constants — Editorial dark theme
// ---------------------------------------------------------------------------

const VIEWBOX_W = 1000
const VIEWBOX_H = 562.5
const STROKE_DURATION_MS = 500
const LINE_STROKE_DURATION_MS = 300
const FILL_FADE_MS = 200
const CLEAR_FADE_MS = 80
const ARROW_MARKER_ID = 'livecanvas-arrow'

const BG_COLOR = '#0A0A0F'
const BORDER_ACTIVE = 'rgba(255,255,255,0.10)'
const BORDER_INACTIVE = 'rgba(255,255,255,0.04)'

const DEFAULT_TEXT_COLOR = '#F8FAFC'
const DEFAULT_FORMULA_COLOR = '#F8FAFC'
const DEFAULT_SHAPE_STROKE = '#F8FAFC'
const DEFAULT_SHAPE_FILL = 'rgba(248,250,252,0.04)'
const DEFAULT_LINE_COLOR = '#F8FAFC'
const HIGHLIGHT_COLOR = '#FBBF24'
const MUTED_COLOR = '#94A3B8'

const UI_FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Display', system-ui, sans-serif"

// Gradient defs
const GRADIENT_IDS: Record<GradientName, string> = {
  blue:  'lc-grad-blue',
  gray:  'lc-grad-gray',
  gold:  'lc-grad-gold',
  green: 'lc-grad-green',
  red:   'lc-grad-red',
}
const SPHERE_RADIAL_PREFIX = 'lc-grad-sphere'
const SHADOW_ID = 'lc-shadow'
const DOTGRID_ID = 'lc-dotgrid'

function gradientFill(name?: GradientName): string {
  if (!name) return DEFAULT_SHAPE_FILL
  return `url(#${GRADIENT_IDS[name]})`
}

function sphereFill(name?: GradientName): string {
  const key = (name ?? 'gray') as GradientName
  return `url(#${SPHERE_RADIAL_PREFIX}-${key})`
}

// ---------------------------------------------------------------------------
// Hero registry — shape geometry indexed by command id.
// Annotations reference targetId + anchor name → resolver returns exact pixel.
// This kills the "LLM guessed a pixel coordinate and got it wrong" class of bug.
// ---------------------------------------------------------------------------

interface HeroGeometry {
  type: 'cylinder' | 'cone' | 'sphere' | 'cuboid'
  x: number
  y: number
  width: number
  height: number
  depth?: number
  radius?: number
}

const _heroRegistry = new Map<string, HeroGeometry>()

function registerHero(cmd: DrawCommand): void {
  if (cmd.type !== 'cylinder' && cmd.type !== 'cone' && cmd.type !== 'sphere' && cmd.type !== 'cuboid') return
  _heroRegistry.set(cmd.id, {
    type: cmd.type,
    x: cmd.x,
    y: cmd.y,
    width: cmd.width ?? 200,
    height: cmd.height ?? 260,
    depth: cmd.depth,
    radius: cmd.radius,
  })
}

function resolveAnchor(targetId: string, anchor: string): { x: number; y: number } | null {
  const hero = _heroRegistry.get(targetId)
  if (!hero) return null
  const { type, x, y, width: w, height: h } = hero

  if (type === 'cylinder') {
    const rx = w / 2
    const ry = w * 0.15
    const cx = x + rx
    const topCy = y + ry
    const bottomCy = y + h - ry
    switch (anchor) {
      case 'top_center':      return { x: cx, y: topCy }
      case 'top_left':        return { x: x, y: topCy }
      case 'top_right':       return { x: x + w, y: topCy }
      case 'top_front':       return { x: cx, y: topCy + ry }
      case 'bottom_center':   return { x: cx, y: bottomCy }
      case 'bottom_left':     return { x: x, y: bottomCy }
      case 'bottom_right':    return { x: x + w, y: bottomCy }
      case 'bottom_front':    return { x: cx, y: bottomCy + ry }
      case 'side_left':       return { x: x, y: (topCy + bottomCy) / 2 }
      case 'side_right':      return { x: x + w, y: (topCy + bottomCy) / 2 }
      case 'center':          return { x: cx, y: (topCy + bottomCy) / 2 }
      case 'radius_end':      return { x: x + w, y: topCy }
      case 'height_top':      return { x: x + w, y: topCy }
      case 'height_bottom':   return { x: x + w, y: bottomCy }
    }
  }

  if (type === 'cone') {
    const rx = w / 2
    const ry = w * 0.15
    const apexX = x + rx
    const apexY = y
    const baseCy = y + h - ry
    switch (anchor) {
      case 'apex':          return { x: apexX, y: apexY }
      case 'base_center':   return { x: apexX, y: baseCy }
      case 'base_left':     return { x: x, y: baseCy }
      case 'base_right':    return { x: x + w, y: baseCy }
      case 'base_front':    return { x: apexX, y: baseCy + ry }
      case 'slant_left_mid':  return { x: (apexX + x) / 2, y: (apexY + baseCy) / 2 }
      case 'slant_right_mid': return { x: (apexX + x + w) / 2, y: (apexY + baseCy) / 2 }
      case 'height_mid':      return { x: apexX, y: (apexY + baseCy) / 2 }
    }
  }

  if (type === 'sphere') {
    const r = hero.radius ?? Math.min(w, h) / 2
    const cx = x + r
    const cy = y + r
    switch (anchor) {
      case 'center':  return { x: cx, y: cy }
      case 'top':     return { x: cx, y: cy - r }
      case 'bottom':  return { x: cx, y: cy + r }
      case 'left':    return { x: cx - r, y: cy }
      case 'right':   return { x: cx + r, y: cy }
      case 'radius_end': return { x: cx + r, y: cy }
    }
  }

  if (type === 'cuboid') {
    const d = hero.depth ?? Math.round(w * 0.5)
    const dx = d * 0.7
    const dy = d * 0.5
    // Front face corners (A=TL, B=TR, C=BR, D=BL)
    // Back face corners (E=TL, F=TR, G=BR, H=BL) — offset by (dx, -dy)
    switch (anchor) {
      case 'vertex_A':      return { x: x,          y: y + dy }
      case 'vertex_B':      return { x: x + w,      y: y + dy }
      case 'vertex_C':      return { x: x + w,      y: y + h }
      case 'vertex_D':      return { x: x,          y: y + h }
      case 'vertex_E':      return { x: x + dx,     y: y }
      case 'vertex_F':      return { x: x + w + dx, y: y }
      case 'vertex_G':      return { x: x + w + dx, y: y + h - dy }
      case 'vertex_H':      return { x: x + dx,     y: y + h - dy }
      case 'edge_length_front':  return { x: x + w / 2,     y: y + h }
      case 'edge_length_top':    return { x: x + w / 2 + dx / 2, y: y + dy / 2 }
      case 'edge_height_front':  return { x: x,             y: y + dy + (h - dy) / 2 }
      case 'edge_height_right':  return { x: x + w,         y: y + dy + (h - dy) / 2 }
      case 'edge_depth_top':     return { x: x + dx / 2,    y: y + dy / 2 }
      case 'edge_depth_right':   return { x: x + w + dx / 2, y: y + dy / 2 + (h - dy) / 2 }
      case 'face_front_center':  return { x: x + w / 2,     y: y + dy + (h - dy) / 2 }
      case 'face_top_center':    return { x: x + w / 2 + dx / 2, y: y + dy / 2 }
      case 'face_right_center':  return { x: x + w + dx / 2, y: y + dy / 2 + (h - dy) / 2 }
    }
  }

  return null
}

// ---------------------------------------------------------------------------
// Path/perimeter helpers
// ---------------------------------------------------------------------------

function circleCircumference(r: number): number { return 2 * Math.PI * r }
function rectPerimeter(w: number, h: number): number { return 2 * (w + h) }
function trianglePerimeter(w: number, h: number): number {
  const halfW = w / 2
  const side = Math.sqrt(halfW * halfW + h * h)
  return w + 2 * side
}
function lineLength(x1: number, y1: number, x2: number, y2: number): number {
  return Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2)
}

// ---------------------------------------------------------------------------
// Text / Formula
// ---------------------------------------------------------------------------

interface ElementProps {
  el: CanvasElement
  isHighlighted: boolean
}

const TextElement = React.memo(function TextElement({ el, isHighlighted }: ElementProps) {
  const cmd = el.command
  const content = cmd.content ?? ''
  const revealed = content.slice(0, el.revealedChars)
  const fontSize = cmd.fontSize ?? 18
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
        fontFamily={UI_FONT}
        fontWeight={500}
        fontSize={fontSize}
        fill={color}
        letterSpacing="-0.01em"
        textAnchor="middle"
      >
        {lines.map((line, i) => (
          <tspan key={i} x={cmd.x} dy={i === 0 ? 0 : fontSize * 1.35}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  )
})

const FormulaElement = React.memo(function FormulaElement({ el, isHighlighted }: ElementProps) {
  const cmd = el.command
  const content = cmd.content ?? ''
  const revealed = content.slice(0, el.revealedChars)
  const fontSize = cmd.fontSize ?? 26
  const color = cmd.color ?? DEFAULT_FORMULA_COLOR
  const lines = revealed.split('\n')

  return (
    <g data-id={cmd.id} opacity={el.opacity}>
      {isHighlighted && (
        <HighlightUnderline
          x={cmd.x}
          y={cmd.y}
          width={Math.min((revealed.length * fontSize * 0.55), 600)}
        />
      )}
      <text
        x={cmd.x}
        y={cmd.y}
        fontFamily={UI_FONT}
        fontWeight={600}
        fontSize={fontSize}
        fill={color}
        letterSpacing="-0.02em"
        textAnchor="middle"
      >
        {lines.map((line, i) => (
          <tspan key={i} x={cmd.x} dy={i === 0 ? 0 : fontSize * 1.3}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  )
})

// ---------------------------------------------------------------------------
// Classic shapes (2D)
// ---------------------------------------------------------------------------

const ShapeElement = React.memo(function ShapeElement({ el, isHighlighted }: ElementProps) {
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
            cx={cmd.x + r} cy={cmd.y + r} r={r}
            fill={fillColor} fillOpacity={el.fillOpacity}
            stroke={strokeColor} strokeWidth={2.5}
            strokeDasharray={circ} strokeDashoffset={offset}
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
            fill={fillColor} fillOpacity={el.fillOpacity}
            stroke={strokeColor} strokeWidth={2.5}
            strokeDasharray={perim} strokeDashoffset={offset}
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
            x={cmd.x} y={cmd.y} width={w} height={h} rx={4} ry={4}
            fill={fillColor} fillOpacity={el.fillOpacity}
            stroke={strokeColor} strokeWidth={2.5}
            strokeDasharray={perim} strokeDashoffset={offset}
          />
        )
      }
    }
  }, [cmd.shape, cmd.x, cmd.y, w, h, strokeColor, fillColor, el.strokeProgress, el.fillOpacity])

  return (
    <g data-id={cmd.id} opacity={el.opacity}>
      {isHighlighted && <HighlightUnderline x={cmd.x + w / 2} y={cmd.y + h} width={w} />}
      {shapeNode}
    </g>
  )
})

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

const LineElement = React.memo(function LineElement({ el, isHighlighted }: ElementProps) {
  const cmd = el.command
  const x1 = cmd.x
  const y1 = cmd.y
  const x2 = cmd.endX ?? cmd.x
  const y2 = cmd.endY ?? cmd.y
  const color = cmd.color ?? DEFAULT_LINE_COLOR
  const lw = cmd.lineWidth ?? 2.5
  const len = lineLength(x1, y1, x2, y2)
  const offset = len * (1 - el.strokeProgress)
  const midX = (x1 + x2) / 2
  const maxY = Math.max(y1, y2)

  return (
    <g data-id={cmd.id} opacity={el.opacity}>
      {isHighlighted && <HighlightUnderline x={midX} y={maxY} width={len} />}
      <line
        x1={x1} y1={y1} x2={x2} y2={y2}
        stroke={color} strokeWidth={lw}
        strokeDasharray={len} strokeDashoffset={offset}
        strokeLinecap="round"
        markerEnd={cmd.arrowEnd ? `url(#${ARROW_MARKER_ID})` : undefined}
      />
    </g>
  )
})

// ---------------------------------------------------------------------------
// 3D primitives (SVG "fake 3D" — gradients + ellipses)
// ---------------------------------------------------------------------------

const CylinderElement = React.memo(function CylinderElement({ el }: ElementProps) {
  const cmd = el.command
  const stroke = cmd.strokeColor ?? DEFAULT_SHAPE_STROKE
  const fill = gradientFill(cmd.fillGradient)
  const w = cmd.width ?? 200
  const h = cmd.height ?? 260
  const rx = w / 2
  const ry = w * 0.15 // ellipse "depth"
  const cx = cmd.x + rx
  const topCy = cmd.y + ry
  const bottomCy = cmd.y + h - ry
  const bodyTop = topCy
  const bodyBottom = bottomCy

  const p = el.strokeProgress
  const o = el.fillOpacity

  return (
    <g data-id={cmd.id} opacity={el.opacity} filter={`url(#${SHADOW_ID})`}>
      {/* Body rectangle w/ gradient */}
      <rect
        x={cmd.x} y={bodyTop} width={w} height={bodyBottom - bodyTop}
        fill={fill} fillOpacity={o}
      />
      {/* Bottom ellipse (front-facing arc) */}
      <ellipse
        cx={cx} cy={bottomCy} rx={rx} ry={ry}
        fill={fill} fillOpacity={o}
        stroke={stroke} strokeWidth={2.5}
        strokeDasharray={2 * Math.PI * rx}
        strokeDashoffset={2 * Math.PI * rx * (1 - p)}
      />
      {/* Left and right side lines */}
      <line
        x1={cmd.x} y1={topCy} x2={cmd.x} y2={bottomCy}
        stroke={stroke} strokeWidth={2.5}
        strokeDasharray={bodyBottom - bodyTop}
        strokeDashoffset={(bodyBottom - bodyTop) * (1 - p)}
      />
      <line
        x1={cmd.x + w} y1={topCy} x2={cmd.x + w} y2={bottomCy}
        stroke={stroke} strokeWidth={2.5}
        strokeDasharray={bodyBottom - bodyTop}
        strokeDashoffset={(bodyBottom - bodyTop) * (1 - p)}
      />
      {/* Top ellipse (full, drawn last so it sits on top) */}
      <ellipse
        cx={cx} cy={topCy} rx={rx} ry={ry}
        fill={fill} fillOpacity={o * 1.2}
        stroke={stroke} strokeWidth={2.5}
        strokeDasharray={2 * Math.PI * rx}
        strokeDashoffset={2 * Math.PI * rx * (1 - p)}
      />
    </g>
  )
})

const ConeElement = React.memo(function ConeElement({ el }: ElementProps) {
  const cmd = el.command
  const stroke = cmd.strokeColor ?? DEFAULT_SHAPE_STROKE
  const fill = gradientFill(cmd.fillGradient)
  const w = cmd.width ?? 200
  const h = cmd.height ?? 260
  const rx = w / 2
  const ry = w * 0.15
  const apexX = cmd.x + rx
  const apexY = cmd.y
  const baseCy = cmd.y + h - ry
  const leftX = cmd.x
  const rightX = cmd.x + w
  const p = el.strokeProgress
  const o = el.fillOpacity

  // Cone body as a filled path (triangle silhouette to base)
  const bodyPath = `M ${apexX} ${apexY} L ${leftX} ${baseCy} L ${rightX} ${baseCy} Z`

  return (
    <g data-id={cmd.id} opacity={el.opacity} filter={`url(#${SHADOW_ID})`}>
      <path d={bodyPath} fill={fill} fillOpacity={o} stroke="none" />
      {/* Base ellipse */}
      <ellipse
        cx={apexX} cy={baseCy} rx={rx} ry={ry}
        fill={fill} fillOpacity={o * 1.2}
        stroke={stroke} strokeWidth={2.5}
        strokeDasharray={2 * Math.PI * rx}
        strokeDashoffset={2 * Math.PI * rx * (1 - p)}
      />
      {/* Slant lines */}
      <line
        x1={apexX} y1={apexY} x2={leftX} y2={baseCy}
        stroke={stroke} strokeWidth={2.5}
        strokeDasharray={h} strokeDashoffset={h * (1 - p)} strokeLinecap="round"
      />
      <line
        x1={apexX} y1={apexY} x2={rightX} y2={baseCy}
        stroke={stroke} strokeWidth={2.5}
        strokeDasharray={h} strokeDashoffset={h * (1 - p)} strokeLinecap="round"
      />
    </g>
  )
})

const SphereElement = React.memo(function SphereElement({ el }: ElementProps) {
  const cmd = el.command
  const stroke = cmd.strokeColor ?? DEFAULT_SHAPE_STROKE
  const r = cmd.radius ?? Math.min(cmd.width ?? 120, cmd.height ?? 120) / 2
  const cx = cmd.x + r
  const cy = cmd.y + r
  const fill = sphereFill(cmd.fillGradient)
  const p = el.strokeProgress
  const circ = 2 * Math.PI * r

  return (
    <g data-id={cmd.id} opacity={el.opacity} filter={`url(#${SHADOW_ID})`}>
      <circle
        cx={cx} cy={cy} r={r}
        fill={fill} fillOpacity={el.fillOpacity}
        stroke={stroke} strokeWidth={2.5}
        strokeDasharray={circ} strokeDashoffset={circ * (1 - p)}
      />
      {/* Equator arc — subtle depth cue */}
      <ellipse
        cx={cx} cy={cy} rx={r} ry={r * 0.28}
        fill="none"
        stroke={stroke} strokeWidth={1} strokeOpacity={0.35}
        strokeDasharray={2 * Math.PI * r}
        strokeDashoffset={2 * Math.PI * r * (1 - p)}
      />
    </g>
  )
})

const CuboidElement = React.memo(function CuboidElement({ el }: ElementProps) {
  const cmd = el.command
  const stroke = cmd.strokeColor ?? DEFAULT_SHAPE_STROKE
  const fill = gradientFill(cmd.fillGradient)
  const w = cmd.width ?? 200
  const h = cmd.height ?? 160
  const d = cmd.depth ?? Math.round(w * 0.5)
  const dx = d * 0.7 // isometric x-shift
  const dy = d * 0.5 // isometric y-shift
  const x = cmd.x
  const y = cmd.y
  const p = el.strokeProgress
  const o = el.fillOpacity

  // Front, top, right faces
  const front = `M ${x} ${y + dy} L ${x + w} ${y + dy} L ${x + w} ${y + h} L ${x} ${y + h} Z`
  const top   = `M ${x} ${y + dy} L ${x + dx} ${y} L ${x + w + dx} ${y} L ${x + w} ${y + dy} Z`
  const right = `M ${x + w} ${y + dy} L ${x + w + dx} ${y} L ${x + w + dx} ${y + h - dy} L ${x + w} ${y + h} Z`

  // rough perimeter for stroke reveal
  const perim = 2 * (w + h) + 2 * (dx + dy)

  return (
    <g data-id={cmd.id} opacity={el.opacity} filter={`url(#${SHADOW_ID})`}>
      {/* three-tone shading: front lightest via fillOpacity */}
      <path d={front} fill={fill} fillOpacity={o * 1.0} stroke={stroke} strokeWidth={2.5}
            strokeDasharray={perim} strokeDashoffset={perim * (1 - p)} strokeLinejoin="round" />
      <path d={top}   fill={fill} fillOpacity={o * 0.6} stroke={stroke} strokeWidth={2.5}
            strokeDasharray={perim} strokeDashoffset={perim * (1 - p)} strokeLinejoin="round" />
      <path d={right} fill={fill} fillOpacity={o * 0.35} stroke={stroke} strokeWidth={2.5}
            strokeDasharray={perim} strokeDashoffset={perim * (1 - p)} strokeLinejoin="round" />
    </g>
  )
})

// ---------------------------------------------------------------------------
// Annotation (leader line + label)
// ---------------------------------------------------------------------------

const AnnotationElement = React.memo(function AnnotationElement({ el }: ElementProps) {
  const cmd = el.command
  const color = cmd.color ?? '#60A5FA'
  const label = cmd.content ?? ''
  // Prefer resolved anchor over raw pixel coords — kills hallucinated arrows.
  const resolved = cmd.targetId && cmd.anchor ? resolveAnchor(cmd.targetId, cmd.anchor) : null
  const tx = resolved?.x ?? cmd.pointToX ?? cmd.x
  const ty = resolved?.y ?? cmd.pointToY ?? cmd.y
  const p = el.strokeProgress

  // Curved leader from (cmd.x - 10, cmd.y) to (tx, ty) via a control point
  const startX = cmd.x - 8
  const startY = cmd.y
  const ctrlX = (startX + tx) / 2
  const ctrlY = Math.min(startY, ty) - 20
  const pathD = `M ${startX} ${startY} Q ${ctrlX} ${ctrlY} ${tx} ${ty}`
  const approxLen = lineLength(startX, startY, ctrlX, ctrlY) + lineLength(ctrlX, ctrlY, tx, ty)

  return (
    <g data-id={cmd.id} opacity={el.opacity}>
      <path
        d={pathD}
        fill="none"
        stroke={color} strokeWidth={1.25}
        strokeOpacity={0.7}
        strokeDasharray={approxLen}
        strokeDashoffset={approxLen * (1 - p)}
        strokeLinecap="round"
      />
      <circle cx={tx} cy={ty} r={3} fill={color} opacity={p} />
      <text
        x={cmd.x} y={cmd.y}
        fontFamily={UI_FONT} fontWeight={500} fontSize={16}
        fill={DEFAULT_TEXT_COLOR} letterSpacing="-0.01em"
        textAnchor="middle"
      >
        {label}
      </text>
    </g>
  )
})

// ---------------------------------------------------------------------------
// Dimension (measurement line with ticks)
// ---------------------------------------------------------------------------

const DimensionElement = React.memo(function DimensionElement({ el }: ElementProps) {
  const cmd = el.command
  const color = cmd.color ?? HIGHLIGHT_COLOR
  const x1 = cmd.x1 ?? cmd.x
  const y1 = cmd.y1 ?? cmd.y
  const x2 = cmd.x2 ?? cmd.endX ?? cmd.x
  const y2 = cmd.y2 ?? cmd.endY ?? cmd.y
  const label = cmd.label ?? cmd.content ?? ''
  const p = el.strokeProgress
  const len = lineLength(x1, y1, x2, y2)

  const midX = (x1 + x2) / 2
  const midY = (y1 + y2) / 2

  // tick perpendicular direction (unit)
  const dx = x2 - x1
  const dy = y2 - y1
  const nx = -dy / (len || 1)
  const ny = dx / (len || 1)
  const tick = 6

  return (
    <g data-id={cmd.id} opacity={el.opacity}>
      <line
        x1={x1} y1={y1} x2={x2} y2={y2}
        stroke={color} strokeWidth={1.5}
        strokeDasharray={len} strokeDashoffset={len * (1 - p)}
        strokeLinecap="round"
      />
      {/* end ticks */}
      <line
        x1={x1 + nx * tick} y1={y1 + ny * tick}
        x2={x1 - nx * tick} y2={y1 - ny * tick}
        stroke={color} strokeWidth={1.5} opacity={p}
      />
      <line
        x1={x2 + nx * tick} y1={y2 + ny * tick}
        x2={x2 - nx * tick} y2={y2 - ny * tick}
        stroke={color} strokeWidth={1.5} opacity={p}
      />
      {/* label chip */}
      <g opacity={p}>
        <rect
          x={midX - (label.length * 4 + 8)} y={midY - 12}
          width={label.length * 8 + 16} height={20} rx={4}
          fill={BG_COLOR} stroke={color} strokeWidth={1}
        />
        <text
          x={midX} y={midY + 3}
          fontFamily={UI_FONT} fontWeight={600} fontSize={13}
          fill={color} textAnchor="middle" letterSpacing="-0.01em"
        >
          {label}
        </text>
      </g>
    </g>
  )
})

// ---------------------------------------------------------------------------
// Panel (rounded card container)
// ---------------------------------------------------------------------------

const PanelElement = React.memo(function PanelElement({ el }: ElementProps) {
  const cmd = el.command
  const w = cmd.width ?? 300
  const h = cmd.height ?? 120
  const title = cmd.title ?? ''
  const p = el.strokeProgress
  const perim = rectPerimeter(w, h)

  return (
    <g data-id={cmd.id} opacity={el.opacity}>
      <rect
        x={cmd.x} y={cmd.y} width={w} height={h} rx={10} ry={10}
        fill="rgba(148,163,184,0.05)"
        stroke="rgba(148,163,184,0.25)" strokeWidth={1}
        strokeDasharray={perim} strokeDashoffset={perim * (1 - p)}
      />
      {title && (
        <text
          x={cmd.x + 14} y={cmd.y + 22}
          fontFamily={UI_FONT} fontWeight={600} fontSize={11}
          fill={MUTED_COLOR} letterSpacing="0.08em"
          opacity={p}
        >
          {title.toUpperCase()}
        </text>
      )}
    </g>
  )
})

// ---------------------------------------------------------------------------
// Unfold animations — cylinder / cone / cuboid
// Phase timeline (all use el.strokeProgress p ∈ [0,1]):
//   0.00–0.15  dashed cut line reveals on the source shape
//   0.15–0.85  pieces morph/slide from source to target position
//   0.85–1.00  faint connector lines + piece labels fade in at target
// ---------------------------------------------------------------------------

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
}
function phase(p: number, start: number, end: number): number {
  if (p <= start) return 0
  if (p >= end) return 1
  return (p - start) / (end - start)
}

const UnfoldCylinderElement = React.memo(function UnfoldCylinderElement({ el }: ElementProps) {
  const cmd = el.command
  const stroke = cmd.strokeColor ?? DEFAULT_SHAPE_STROKE
  const fill = gradientFill(cmd.fillGradient)
  const w = cmd.width ?? 200
  const h = cmd.height ?? 260
  const rx = w / 2
  const ry = w * 0.15
  const cx = cmd.x + rx
  const bodyTop = cmd.y + ry
  const bodyBottom = cmd.y + h - ry
  const bodyH = bodyBottom - bodyTop

  // Unfold destination
  const tx = cmd.targetX ?? (cmd.x + w + 60)
  const ty = cmd.targetY ?? cmd.y
  // Unfolded rectangle: width = circumference (2πr), height = bodyH
  const unfoldW = Math.min(2 * Math.PI * rx, 380)
  const unfoldH = bodyH
  const rectTx = tx
  const rectTy = ty + ry + 20 // leave room for top circle above

  const p = el.strokeProgress
  const cutP    = phase(p, 0.00, 0.15)
  const rollP   = easeInOut(phase(p, 0.15, 0.65))   // rectangle roll-open
  const popP    = easeInOut(phase(p, 0.55, 0.90))   // circles scale-pop into place
  const labelP  = phase(p, 0.90, 1.00)

  // Circle destinations — pop into place, no long slide
  const topDstCx = rectTx + unfoldW / 2
  const topDstCy = rectTy - ry - 8
  const botDstCx = rectTx + unfoldW / 2
  const botDstCy = rectTy + unfoldH + ry + 8

  // Roll-open rectangle: starts at cylinder's front (width=w), unrolls to the right
  // to full unfolded width. Left edge anchors near source seam then translates to rectTx.
  const rectAnchorX = cmd.x        // seam / hinge
  const rectAnchorY = bodyTop
  const bodyCurW = w + (unfoldW - w) * rollP
  const bodyCurX = rectAnchorX + (rectTx - rectAnchorX) * rollP
  const bodyCurY = rectAnchorY + (rectTy - rectAnchorY) * rollP
  // Bend arch during roll — subtle vertical curvature to sell the unwrap
  const archLift = Math.sin(rollP * Math.PI) * 6

  return (
    <g data-id={cmd.id} opacity={el.opacity}>
      {/* Ghost source cylinder — stays visible faintly */}
      <g opacity={0.4} filter={`url(#${SHADOW_ID})`}>
        <rect x={cmd.x} y={bodyTop} width={w} height={bodyH} fill={fill} fillOpacity={0.5} />
        <ellipse cx={cx} cy={bodyBottom} rx={rx} ry={ry} fill={fill} fillOpacity={0.4} stroke={stroke} strokeWidth={1.5} />
        <line x1={cmd.x} y1={bodyTop} x2={cmd.x} y2={bodyBottom} stroke={stroke} strokeWidth={1.5} />
        <line x1={cmd.x + w} y1={bodyTop} x2={cmd.x + w} y2={bodyBottom} stroke={stroke} strokeWidth={1.5} />
        <ellipse cx={cx} cy={bodyTop} rx={rx} ry={ry} fill={fill} fillOpacity={0.5} stroke={stroke} strokeWidth={1.5} />
      </g>

      {/* Dashed cut line down the back seam of the cylinder */}
      <line
        x1={cmd.x} y1={bodyTop}
        x2={cmd.x} y2={bodyTop + bodyH * cutP}
        stroke={HIGHLIGHT_COLOR} strokeWidth={2}
        strokeDasharray="6 4" opacity={0.9}
      />

      {/* Roll-open body rectangle — hinges from cylinder seam, unfurls to the right.
          Subtle arch (translateY by archLift) makes the "peel" read as a bend, not a stretch. */}
      {rollP > 0 && (
        <g filter={`url(#${SHADOW_ID})`} transform={`translate(0, ${-archLift})`}>
          <rect
            x={bodyCurX} y={bodyCurY}
            width={bodyCurW} height={bodyH}
            fill={fill} fillOpacity={0.75}
            stroke={stroke} strokeWidth={2}
            rx={2}
          />
        </g>
      )}

      {/* Top circle — scale-pop into place (no slide). Anchors above the rectangle. */}
      {popP > 0 && (
        <g filter={`url(#${SHADOW_ID})`} opacity={popP}
           transform={`translate(${topDstCx} ${topDstCy}) scale(${0.4 + 0.6 * popP}) translate(${-topDstCx} ${-topDstCy})`}>
          <ellipse cx={topDstCx} cy={topDstCy} rx={rx} ry={rx} fill={fill} fillOpacity={0.7} stroke={stroke} strokeWidth={2} />
        </g>
      )}

      {/* Bottom circle — scale-pop into place */}
      {popP > 0 && (
        <g filter={`url(#${SHADOW_ID})`} opacity={popP}
           transform={`translate(${botDstCx} ${botDstCy}) scale(${0.4 + 0.6 * popP}) translate(${-botDstCx} ${-botDstCy})`}>
          <ellipse cx={botDstCx} cy={botDstCy} rx={rx} ry={rx} fill={fill} fillOpacity={0.7} stroke={stroke} strokeWidth={2} />
        </g>
      )}

      {/* Labels + connectors when unfolded */}
      {labelP > 0 && (
        <g opacity={labelP}>
          <text x={topDstCx} y={topDstCy + 4} fontFamily={UI_FONT} fontWeight={500} fontSize={13} fill={MUTED_COLOR} textAnchor="middle">Top (πr²)</text>
          <text x={rectTx + unfoldW / 2} y={rectTy + unfoldH / 2 + 5} fontFamily={UI_FONT} fontWeight={600} fontSize={14} fill={DEFAULT_TEXT_COLOR} textAnchor="middle">Side = 2πr × h</text>
          <text x={botDstCx} y={botDstCy + 4} fontFamily={UI_FONT} fontWeight={500} fontSize={13} fill={MUTED_COLOR} textAnchor="middle">Bottom (πr²)</text>
        </g>
      )}
    </g>
  )
})

const UnfoldConeElement = React.memo(function UnfoldConeElement({ el }: ElementProps) {
  const cmd = el.command
  const stroke = cmd.strokeColor ?? DEFAULT_SHAPE_STROKE
  const fill = gradientFill(cmd.fillGradient)
  const w = cmd.width ?? 200
  const h = cmd.height ?? 260
  const rx = w / 2
  const ry = w * 0.15
  const apexX = cmd.x + rx
  const apexY = cmd.y
  const baseCy = cmd.y + h - ry

  // slant = sqrt(r^2 + h^2), used as sector radius
  const slant = Math.sqrt(rx * rx + (baseCy - apexY) * (baseCy - apexY))
  const arcLen = 2 * Math.PI * rx
  // Sector angle θ = arcLen / slant (radians)
  const theta = Math.min(arcLen / slant, Math.PI * 1.9)

  const tx = cmd.targetX ?? (cmd.x + w + 60)
  const ty = cmd.targetY ?? cmd.y
  // Unfolded sector origin (apex of sector)
  const sectorCx = tx + slant + 10
  const sectorCy = ty + 20

  const p = el.strokeProgress
  const cutP  = phase(p, 0.00, 0.15)
  const peelP = easeInOut(phase(p, 0.15, 0.85))
  const labelP = phase(p, 0.85, 1.00)

  // Base circle moves from source base to below sector
  const baseSrcCx = apexX
  const baseSrcCy = baseCy
  const baseDstCx = sectorCx + slant * 0.4
  const baseDstCy = sectorCy + slant + rx + 20
  const baseCx = baseSrcCx + (baseDstCx - baseSrcCx) * peelP
  const baseCyLive = baseSrcCy + (baseDstCy - baseSrcCy) * peelP

  // Sector path — a pie slice at (sectorCx, sectorCy) with radius=slant sweeping angle θ
  const startAngle = -Math.PI / 2 - theta / 2
  const endAngle = -Math.PI / 2 + theta / 2
  const p1x = sectorCx + slant * Math.cos(startAngle)
  const p1y = sectorCy + slant * Math.sin(startAngle)
  const p2x = sectorCx + slant * Math.cos(endAngle)
  const p2y = sectorCy + slant * Math.sin(endAngle)
  const largeArc = theta > Math.PI ? 1 : 0
  const sectorPath = `M ${sectorCx} ${sectorCy} L ${p1x} ${p1y} A ${slant} ${slant} 0 ${largeArc} 1 ${p2x} ${p2y} Z`

  return (
    <g data-id={cmd.id} opacity={el.opacity}>
      {/* Ghost source cone */}
      <g opacity={0.4} filter={`url(#${SHADOW_ID})`}>
        <path d={`M ${apexX} ${apexY} L ${cmd.x} ${baseCy} L ${cmd.x + w} ${baseCy} Z`} fill={fill} fillOpacity={0.5} />
        <ellipse cx={apexX} cy={baseCy} rx={rx} ry={ry} fill={fill} fillOpacity={0.5} stroke={stroke} strokeWidth={1.5} />
        <line x1={apexX} y1={apexY} x2={cmd.x} y2={baseCy} stroke={stroke} strokeWidth={1.5} />
        <line x1={apexX} y1={apexY} x2={cmd.x + w} y2={baseCy} stroke={stroke} strokeWidth={1.5} />
      </g>

      {/* Dashed cut line down one slant edge */}
      <line
        x1={apexX} y1={apexY}
        x2={apexX + (cmd.x - apexX) * cutP} y2={apexY + (baseCy - apexY) * cutP}
        stroke={HIGHLIGHT_COLOR} strokeWidth={2}
        strokeDasharray="6 4" opacity={0.9}
      />

      {/* Sector fanning open */}
      {peelP > 0 && (
        <g opacity={peelP} filter={`url(#${SHADOW_ID})`}>
          <path
            d={sectorPath}
            fill={fill} fillOpacity={0.75}
            stroke={stroke} strokeWidth={2}
            transform={`rotate(${-30 * (1 - peelP)} ${sectorCx} ${sectorCy})`}
          />
        </g>
      )}

      {/* Base circle */}
      {peelP > 0 && (
        <g filter={`url(#${SHADOW_ID})`}>
          <ellipse cx={baseCx} cy={baseCyLive} rx={rx} ry={rx} fill={fill} fillOpacity={0.7} stroke={stroke} strokeWidth={2} />
        </g>
      )}

      {/* Labels */}
      {labelP > 0 && (
        <g opacity={labelP}>
          <text x={sectorCx} y={sectorCy + slant / 2} fontFamily={UI_FONT} fontWeight={600} fontSize={13} fill={DEFAULT_TEXT_COLOR} textAnchor="middle">Curved (πrl)</text>
          <text x={baseDstCx} y={baseDstCy + 4} fontFamily={UI_FONT} fontWeight={500} fontSize={13} fill={MUTED_COLOR} textAnchor="middle">Base (πr²)</text>
        </g>
      )}
    </g>
  )
})

const UnfoldCuboidElement = React.memo(function UnfoldCuboidElement({ el }: ElementProps) {
  const cmd = el.command
  const stroke = cmd.strokeColor ?? DEFAULT_SHAPE_STROKE
  const fill = gradientFill(cmd.fillGradient)
  const w = cmd.width ?? 180
  const h = cmd.height ?? 140
  const d = cmd.depth ?? Math.round(w * 0.5)
  const dx = d * 0.7
  const dy = d * 0.5
  const srcX = cmd.x
  const srcY = cmd.y

  const tx = cmd.targetX ?? (cmd.x + w + dx + 60)
  const ty = cmd.targetY ?? cmd.y

  // Cross net layout at target:
  //   [ top ]
  //   [ L ][ F ][ R ][ B ]
  //         [ bot ]
  // Face sizes: F/B = w × h, L/R = d × h, top/bot = w × d
  const netFx = tx + d
  const netFy = ty + d
  const p = el.strokeProgress
  const cutP  = phase(p, 0.00, 0.15)
  const peelP = easeInOut(phase(p, 0.15, 0.85))
  const labelP = phase(p, 0.85, 1.00)

  // Helper: interpolate a face from source position to net position
  function face(srcX0: number, srcY0: number, dstX: number, dstY: number, fw: number, fh: number, opacity: number, key: string) {
    const cx = srcX0 + (dstX - srcX0) * peelP
    const cy = srcY0 + (dstY - srcY0) * peelP
    return (
      <rect
        key={key}
        x={cx} y={cy} width={fw} height={fh}
        fill={fill} fillOpacity={opacity * 0.75}
        stroke={stroke} strokeWidth={2}
      />
    )
  }

  return (
    <g data-id={cmd.id} opacity={el.opacity}>
      {/* Ghost source cuboid */}
      <g opacity={0.4} filter={`url(#${SHADOW_ID})`}>
        <path d={`M ${srcX} ${srcY + dy} L ${srcX + w} ${srcY + dy} L ${srcX + w} ${srcY + h} L ${srcX} ${srcY + h} Z`}
              fill={fill} fillOpacity={0.5} stroke={stroke} strokeWidth={1.5} />
        <path d={`M ${srcX} ${srcY + dy} L ${srcX + dx} ${srcY} L ${srcX + w + dx} ${srcY} L ${srcX + w} ${srcY + dy} Z`}
              fill={fill} fillOpacity={0.3} stroke={stroke} strokeWidth={1.5} />
        <path d={`M ${srcX + w} ${srcY + dy} L ${srcX + w + dx} ${srcY} L ${srcX + w + dx} ${srcY + h - dy} L ${srcX + w} ${srcY + h} Z`}
              fill={fill} fillOpacity={0.2} stroke={stroke} strokeWidth={1.5} />
      </g>

      {/* Dashed cut lines along top edges */}
      <line
        x1={srcX} y1={srcY + dy}
        x2={srcX + w * cutP} y2={srcY + dy}
        stroke={HIGHLIGHT_COLOR} strokeWidth={2} strokeDasharray="6 4" opacity={0.9}
      />
      <line
        x1={srcX + w} y1={srcY + dy}
        x2={srcX + w + dx * cutP} y2={srcY + dy - dy * cutP}
        stroke={HIGHLIGHT_COLOR} strokeWidth={2} strokeDasharray="6 4" opacity={0.9}
      />

      {/* Net faces animating from source region → net position */}
      {peelP > 0 && (
        <g filter={`url(#${SHADOW_ID})`}>
          {face(srcX + dx * 0.5, srcY - 5,     netFx,             netFy - d,  w, d, 0.9, 'top')}
          {face(srcX - 20,        srcY + dy,   netFx - d,         netFy,      d, h, 0.7, 'left')}
          {face(srcX,             srcY + dy,   netFx,             netFy,      w, h, 1.0, 'front')}
          {face(srcX + w,         srcY + dy,   netFx + w,         netFy,      d, h, 0.7, 'right')}
          {face(srcX + w + 10,    srcY + dy,   netFx + w + d,     netFy,      w, h, 0.9, 'back')}
          {face(srcX + dx * 0.5,  srcY + h,    netFx,             netFy + h,  w, d, 0.9, 'bot')}
        </g>
      )}

      {/* Labels */}
      {labelP > 0 && (
        <g opacity={labelP}>
          <text x={netFx + w / 2}     y={netFy - d / 2 + 4}       fontFamily={UI_FONT} fontWeight={500} fontSize={12} fill={MUTED_COLOR} textAnchor="middle">Top (l × b)</text>
          <text x={netFx - d / 2}     y={netFy + h / 2 + 4}       fontFamily={UI_FONT} fontWeight={500} fontSize={11} fill={MUTED_COLOR} textAnchor="middle">L</text>
          <text x={netFx + w / 2}     y={netFy + h / 2 + 4}       fontFamily={UI_FONT} fontWeight={600} fontSize={13} fill={DEFAULT_TEXT_COLOR} textAnchor="middle">Front (l × h)</text>
          <text x={netFx + w + d / 2} y={netFy + h / 2 + 4}       fontFamily={UI_FONT} fontWeight={500} fontSize={11} fill={MUTED_COLOR} textAnchor="middle">R</text>
          <text x={netFx + w + d + w / 2} y={netFy + h / 2 + 4}   fontFamily={UI_FONT} fontWeight={500} fontSize={12} fill={MUTED_COLOR} textAnchor="middle">Back</text>
          <text x={netFx + w / 2}     y={netFy + h + d / 2 + 4}   fontFamily={UI_FONT} fontWeight={500} fontSize={12} fill={MUTED_COLOR} textAnchor="middle">Bottom</text>
        </g>
      )}
    </g>
  )
})

// ---------------------------------------------------------------------------
// Highlight underline
// ---------------------------------------------------------------------------

const HighlightUnderline = React.memo(function HighlightUnderline({
  x, y, width,
}: { x: number; y: number; width: number }) {
  return (
    <line
      x1={x - width / 2} y1={y + 4}
      x2={x + width / 2} y2={y + 4}
      stroke={HIGHLIGHT_COLOR}
      strokeWidth={2.5}
      strokeLinecap="round"
      opacity={0.9}
      style={{ animation: 'livecanvas-highlight-pulse 1.2s ease-in-out infinite' }}
    />
  )
})

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

const ANIMATED_TYPES = new Set<DrawType>([
  'shape', 'line', 'cylinder', 'cone', 'sphere', 'cuboid',
  'annotation', 'dimension', 'panel',
  'unfold_cylinder', 'unfold_cone', 'unfold_cuboid',
])
const UNFOLD_TYPES = new Set<DrawType>(['unfold_cylinder', 'unfold_cone', 'unfold_cuboid'])
const UNFOLD_DURATION_MS = 2200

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

  const processCommand = useCallback((cmd: DrawCommand) => {
    if (cmd.type === 'clear') {
      intervalsRef.current.forEach(clearInterval); intervalsRef.current.clear()
      if (animFrameRef.current !== null) { cancelAnimationFrame(animFrameRef.current); animFrameRef.current = null }
      _heroRegistry.clear()
      setElements((prev) => prev.map((el) => ({ ...el, fadingOut: true })))
      const t = setTimeout(() => { setElements([]) }, CLEAR_FADE_MS + 20)
      timeoutsRef.current.add(t)
      return
    }

    if (cmd.type === 'highlight') return

    registerHero(cmd)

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
      setElements((prev) =>
        prev.map((el) =>
          el.command.id === cmd.id ? { ...el, revealedChars: totalChars, complete: true } : el
        )
      )
    } else if (ANIMATED_TYPES.has(cmd.type)) {
      const isLineLike = cmd.type === 'line'
      const isUnfold = UNFOLD_TYPES.has(cmd.type)
      const duration = isUnfold
        ? UNFOLD_DURATION_MS
        : isLineLike ? LINE_STROKE_DURATION_MS : STROKE_DURATION_MS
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
    }
  }, [])

  useEffect(() => {
    const newCount = commands.length
    const oldCount = processedCountRef.current

    if (newCount < oldCount) {
      setElements([])
      _heroRegistry.clear()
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

  const isActive = !isPaused

  return (
    <>
      <style>
        {`
          @keyframes livecanvas-highlight-pulse {
            0%, 100% { opacity: 0.75; }
            50% { opacity: 1; }
          }
        `}
      </style>
      <div
        className={className}
        style={{
          position: 'relative',
          backgroundColor: BG_COLOR,
          border: `1px solid ${isActive ? BORDER_ACTIVE : BORDER_INACTIVE}`,
          borderRadius: 14,
          transition: 'border-color 0.3s ease',
          boxShadow: '0 10px 40px -12px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.03)',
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
            {/* Linear gradients — side-lit look */}
            <linearGradient id={GRADIENT_IDS.blue} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%"  stopColor="#1E3A5F" />
              <stop offset="50%" stopColor="#3B82F6" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#1E3A5F" />
            </linearGradient>
            <linearGradient id={GRADIENT_IDS.gray} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%"  stopColor="#1E293B" />
              <stop offset="50%" stopColor="#475569" stopOpacity="0.6" />
              <stop offset="100%" stopColor="#1E293B" />
            </linearGradient>
            <linearGradient id={GRADIENT_IDS.gold} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%"  stopColor="#78350F" />
              <stop offset="50%" stopColor="#FBBF24" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#78350F" />
            </linearGradient>
            <linearGradient id={GRADIENT_IDS.green} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%"  stopColor="#064E3B" />
              <stop offset="50%" stopColor="#34D399" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#064E3B" />
            </linearGradient>
            <linearGradient id={GRADIENT_IDS.red} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%"  stopColor="#7F1D1D" />
              <stop offset="50%" stopColor="#F87171" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#7F1D1D" />
            </linearGradient>

            {/* Radial gradients for spheres */}
            {(['blue', 'gray', 'gold', 'green', 'red'] as GradientName[]).map((name) => {
              const stops: Record<GradientName, { core: string; edge: string }> = {
                blue:  { core: '#93C5FD', edge: '#1E3A5F' },
                gray:  { core: '#CBD5E1', edge: '#1E293B' },
                gold:  { core: '#FDE68A', edge: '#78350F' },
                green: { core: '#A7F3D0', edge: '#064E3B' },
                red:   { core: '#FCA5A5', edge: '#7F1D1D' },
              }
              const s = stops[name]
              return (
                <radialGradient
                  key={name}
                  id={`${SPHERE_RADIAL_PREFIX}-${name}`}
                  cx="35%" cy="30%" r="70%"
                >
                  <stop offset="0%"   stopColor={s.core} stopOpacity="0.9" />
                  <stop offset="70%"  stopColor={s.edge} stopOpacity="0.6" />
                  <stop offset="100%" stopColor={s.edge} stopOpacity="0.9" />
                </radialGradient>
              )
            })}

            {/* Drop shadow */}
            <filter id={SHADOW_ID} x="-10%" y="-10%" width="120%" height="120%">
              <feGaussianBlur in="SourceAlpha" stdDeviation="4" />
              <feOffset dx="0" dy="6" result="offsetblur" />
              <feComponentTransfer>
                <feFuncA type="linear" slope="0.35" />
              </feComponentTransfer>
              <feMerge>
                <feMergeNode />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>

            {/* Subtle dot grid — reads "premium tool" */}
            <pattern id={DOTGRID_ID} width="24" height="24" patternUnits="userSpaceOnUse">
              <circle cx="1" cy="1" r="1" fill="#F8FAFC" opacity="0.04" />
            </pattern>

            <marker
              id={ARROW_MARKER_ID}
              viewBox="0 0 10 10"
              refX="9" refY="5"
              markerWidth={7} markerHeight={7}
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill={DEFAULT_LINE_COLOR} />
            </marker>
          </defs>

          {/* Background: solid + dot grid */}
          <rect x={0} y={0} width={VIEWBOX_W} height={VIEWBOX_H} fill={BG_COLOR} />
          <rect x={0} y={0} width={VIEWBOX_W} height={VIEWBOX_H} fill={`url(#${DOTGRID_ID})`} />

          <g>
            {elements.map((el) => {
              const highlighted = activeHighlightId === el.command.id
              const key = el.command.id
              switch (el.command.type) {
                case 'text':       return <TextElement       key={key} el={el} isHighlighted={highlighted} />
                case 'formula':    return <FormulaElement    key={key} el={el} isHighlighted={highlighted} />
                case 'shape':      return <ShapeElement      key={key} el={el} isHighlighted={highlighted} />
                case 'line':       return <LineElement       key={key} el={el} isHighlighted={highlighted} />
                case 'cylinder':   return <CylinderElement   key={key} el={el} isHighlighted={highlighted} />
                case 'cone':       return <ConeElement       key={key} el={el} isHighlighted={highlighted} />
                case 'sphere':     return <SphereElement     key={key} el={el} isHighlighted={highlighted} />
                case 'cuboid':     return <CuboidElement     key={key} el={el} isHighlighted={highlighted} />
                case 'annotation': return <AnnotationElement key={key} el={el} isHighlighted={highlighted} />
                case 'dimension':  return <DimensionElement  key={key} el={el} isHighlighted={highlighted} />
                case 'panel':      return <PanelElement      key={key} el={el} isHighlighted={highlighted} />
                case 'unfold_cylinder': return <UnfoldCylinderElement key={key} el={el} isHighlighted={highlighted} />
                case 'unfold_cone':     return <UnfoldConeElement     key={key} el={el} isHighlighted={highlighted} />
                case 'unfold_cuboid':   return <UnfoldCuboidElement   key={key} el={el} isHighlighted={highlighted} />
                default: return null
              }
            })}
          </g>
        </svg>
      </div>
    </>
  )
}
