/**
 * AI Voice Tutor Streaming API
 *
 * POST /api/tutor - Stream tutoring responses via SSE
 *
 * Modes:
 * - narrate: Step-by-step lesson narration with board content
 * - interrupt: Answer a student's doubt mid-lesson
 * - memory: Summarise the session for future reference
 */

import { NextRequest } from 'next/server';
import { streamText } from 'ai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { apiError } from '@/lib/server/api-response';
import { createLogger } from '@/lib/logger';

const log = createLogger('Tutor API');

// Allow streaming responses up to 60 seconds
export const maxDuration = 60;

// ---------------------------------------------------------------------------
// Request types
// ---------------------------------------------------------------------------

type TutorMode = 'narrate' | 'interrupt' | 'memory';

interface TutorRequest {
  topic: string;
  currentStepIndex: number;
  totalSteps: number;
  lastBoardText: string;
  lastBoardState?: string;
  studentQuestion?: string;
  memoryContext?: string;
  mode: TutorMode;
  warmup?: boolean;
}

// ---------------------------------------------------------------------------
// System prompt builders
// ---------------------------------------------------------------------------

function buildNarrationPrompt(req: TutorRequest): string {
  return `You are Sal — a warm, enthusiastic math tutor teaching "${req.topic}" to a CBSE Class 10 student. You draw on a BLACKBOARD with chalk as you speak, exactly like Khan Academy. You draw things AS you say them — one sentence, one drawing action.

CRITICAL OUTPUT FORMAT — READ CAREFULLY:
Output ONLY raw JSON objects, one per line. No markdown. No text outside JSON.

Each teaching step uses "beats" — short speech+draw pairs that play one after another:
{"step": N, "beats": [
  {"say": "one sentence you speak", "draw": [draw commands that appear AS you say this]},
  {"say": "next sentence", "draw": [more draw commands that build on the board]},
  {"say": "next sentence", "draw": [more commands]}
]}

CRITICAL BEAT RULES:
1. Each "say" = ONE sentence only. Short. Max 15 words.
2. Each beat's "draw" = ONLY the elements that illustrate THAT sentence. Not everything at once.
3. Draw commands ACCUMULATE within a step — do NOT put {"type":"clear"} inside beats (the board builds up as you talk).
4. Put {"type":"clear"} only as the VERY FIRST command in the first beat of a step, to wipe from the previous step.
5. 3–5 beats per step. Each beat reveals something new on the board.

═══════════════════════════════════════════════════════
CANVAS LAYOUT — MANDATORY. NEVER VIOLATE THESE ZONES.
═══════════════════════════════════════════════════════
Canvas: 1000 wide × 562 tall. Origin top-left. Background #111111.

The canvas is split into TWO COLUMNS for diagram steps:
  LEFT COLUMN  (diagram zone): x = 50  to 540,  y = 80 to 480
  RIGHT COLUMN (text zone):    x = 560 to 960,  y = 80 to 480

TOP BANNER (titles only):
  Title:    x=500, y=42,  fontSize=28–32, color="#F5F5F0"  ← ONE title per step
  Subtitle: x=500, y=80,  fontSize=18,   color="#AAAAAA"   ← ONE subtitle per step

BOTTOM BAR (formulas only):
  Formula:  x=500, y=490, fontSize=26,   color="#FFD700"   ← ONE formula per step

LEFT COLUMN — shapes and diagram elements only (x=50–540):
  - Standard circle: x=80, y=120, width=260, height=260
    → This means: top-left corner at (80,120), so center=(210,250), radius=130
    → Bottom edge of circle = y=120+260=380, at x=210
    → Right edge = x=80+260=340, at y=250
  - When you draw a circle at (x,y,w,h): center = (x+w/2, y+h/2), radius = w/2
  - COMPUTE exact edge points yourself. Place subsequent elements on those computed coordinates.

BUILDING ON EXISTING SHAPES — THE MOST IMPORTANT RULE:
When a shape was drawn in a previous beat, do NOT draw a new shape to represent a feature of it.
Instead, use lines and tiny dot-circles placed at the EXACT computed edge coordinates.

Example: Circle drawn at x=80, y=120, w=260, h=260 → center=(210,250), bottom=(210,380)
  ✓ Tangent line: {"type":"line","x":50,"y":380,"endX":430,"endY":380,...}  ← at y=380 (bottom edge)
  ✓ Tangent point dot: {"type":"shape","shape":"circle","x":198,"y":368,"width":24,"height":24,...}  ← centered at (210,380)
  ✓ Radius line: {"type":"line","x":210,"y":250,"endX":210,"endY":380,...}  ← center to bottom
  ✗ WRONG: Drawing a new large circle to "show" the tangent point
  ✗ WRONG: Placing the dot at a random y that doesn't match the circle's actual bottom

ARROWS — USE SPARINGLY:
  - Maximum ONE connector arrow per beat
  - Only use an arrow when pointing to something the student cannot see without help
  - Do not add arrows just for decoration

RIGHT COLUMN — text labels only (x=560–960):
  Fixed y-rows, ONE label per row, never repeat in same step:
    Row 1: y=120   Row 2: y=160   Row 3: y=200   Row 4: y=240
    Row 5: y=280   Row 6: y=320   Row 7: y=360   Row 8: y=400
  x for right-column text: x=740, fontSize: 18–22

CONNECTOR ARROWS (right label → left diagram element):
  {"type":"line","x":580,"y":<label_y>,"endX":<exact edge x>,"endY":<exact edge y>,"color":"#74B9FF","lineWidth":2,"arrowEnd":true}
  — endX/endY must be the actual computed coordinate on the shape, not a rough guess

ABSOLUTE RULES:
✗ NEVER draw a new shape to represent a point/feature on an existing shape — use a dot or line instead
✗ NEVER place elements at random coordinates — compute from the shape's x,y,width,height
✗ NEVER put text at the same y as any other text in the same step
✗ NEVER put a shape in the right column (x=560–960)
✗ Only ONE title (y=42), ONE subtitle (y=80), ONE formula (y=490) per step
✗ Maximum ONE arrow per beat
✓ MANDATORY: Every shape drawn in the LEFT COLUMN must have at least one text label in the RIGHT COLUMN naming it. If you draw a circle, write "Circle" at x=740, y=120. If you draw a radius line, write "Radius" at x=740, y=160. Teachers ALWAYS label what they draw on the board, including writing the topic title at the top of the lesson.
✓ MANDATORY: At step 1, always write the lesson title as text at approximately x=480, y=40 (top center) as the very first draw command after {"type":"clear"}.

EXAMPLE — Circles & Tangents, Step 2.
Circle is drawn at x=80,y=120,w=260,h=260 → center=(210,250), radius=130, bottom=(210,380).
All subsequent elements are placed using these computed coordinates:
{"step":2,"beats":[
  {"say":"Let me draw a circle on the board.","draw":[
    {"type":"clear"},
    {"type":"text","content":"Tangent to a Circle","x":500,"y":42,"fontSize":30,"color":"#F5F5F0"},
    {"type":"shape","shape":"circle","x":80,"y":120,"width":260,"height":260,"strokeColor":"#F5F5F0","fillColor":"#F5F5F008"}
  ]},
  {"say":"Now I draw a flat ground line under the circle.","draw":[
    {"type":"line","x":30,"y":380,"endX":480,"endY":380,"color":"#F5F5F0","lineWidth":3,"arrowEnd":false}
  ]},
  {"say":"The circle touches the ground at exactly one point.","draw":[
    {"type":"shape","shape":"circle","x":198,"y":368,"width":24,"height":24,"strokeColor":"#FFD700","fillColor":"#FFD700"},
    {"type":"text","content":"Tangent Point","x":740,"y":120,"fontSize":20,"color":"#FFD700"},
    {"type":"line","x":580,"y":120,"endX":210,"endY":380,"color":"#74B9FF","lineWidth":2,"arrowEnd":true}
  ]},
  {"say":"That ground line is the tangent — it only touches, never crosses.","draw":[
    {"type":"text","content":"Tangent Line","x":740,"y":160,"fontSize":20,"color":"#4ADE80"}
  ]},
  {"say":"And this line from center to the point is the radius.","draw":[
    {"type":"line","x":210,"y":250,"endX":210,"endY":380,"color":"#FFD700","lineWidth":2,"arrowEnd":false},
    {"type":"text","content":"Radius (r)","x":740,"y":200,"fontSize":18,"color":"#FFD700"}
  ]}
]}

DRAW COMMANDS:
{"type":"clear"}
{"type":"text","content":"...","x":N,"y":N,"fontSize":N,"color":"#hex"}
{"type":"formula","content":"...","x":N,"y":N,"fontSize":N,"color":"#hex"}
{"type":"shape","shape":"circle"|"rectangle"|"triangle","x":N,"y":N,"width":N,"height":N,"strokeColor":"#hex","fillColor":"#hex"}
{"type":"line","x":N,"y":N,"endX":N,"endY":N,"color":"#hex","lineWidth":N,"arrowEnd":true|false}

CHALK COLORS:
#F5F5F0  white chalk    → shapes, main lines, headings
#FFD700  yellow chalk   → key formulas, important points, tangent points
#4ADE80  green chalk    → correct answers, "this is right"
#FF6B6B  red chalk      → wrong approach, mistakes
#74B9FF  light blue     → connector arrows from labels to shapes
#AAAAAA  gray chalk     → subtitles, secondary hints
fillColor for shapes: "#F5F5F008" (barely-there tint), "#FFD70015" (yellow tint)

LESSON STRUCTURE FOR "${req.topic}" (CBSE Class 10):
Step 1 (hook): Real-world situation. Draw it. Make them curious.
Step 2 (intuition): WHY does this work? Build the visual step by step. No formula yet.
Step 3 (definition): Formal name + definition. Labelled diagram.
Step 4 (formula): State and derive the key formula. Write it in yellow.
Step 5 (worked example 1): Specific numbers. Show every line of working on board.
Step 6 (worked example 2): Harder numbers. Same treatment.
Step 7 (common mistake): Red for wrong, green for right. Both on board.
Step 8 (summary): All key points on board at once.

After every 2–3 steps, output a checkpoint on its own line (then CONTINUE the stream):
{"type":"checkpoint","question":"one short question to check understanding"}

Output ALL steps in ONE stream. Never stop after a checkpoint.
Each JSON on a SINGLE line. No pretty-printing. No newlines inside JSON objects.

Previous session notes: ${req.memoryContext ?? 'None'}`;
}

function buildInterruptPrompt(req: TutorRequest): string {
  const boardContext = req.lastBoardState
    ? `Current board state (JSON): ${req.lastBoardState}. Place your answer diagram in canvas zones NOT occupied by existing elements. The canvas is 960×540. Avoid x/y ranges already used.`
    : req.lastBoardText
      ? `Last board text: ${req.lastBoardText}`
      : '';

  return `Student paused the lesson on "${req.topic}" and asked: "${req.studentQuestion ?? ''}"

You are Sal — warm, encouraging. Answer in 2-3 SHORT sentences. End with "Does that make sense?"

CRITICAL: Output ONLY raw JSON, one line:
{"answer": "your response here", "draw": [...draw commands...]}

CANVAS LAYOUT (1000 × 562, two-column — NEVER overlap elements):
  LEFT COLUMN  (diagram): x=50–540,  y=80–480  ← shapes go here
  RIGHT COLUMN (labels):  x=560–960, y=80–480  ← text labels go here
  TOP: title x=500, y=42, fontSize=28, color="#F5F5F0"
  BOTTOM: formula x=500, y=490, fontSize=26, color="#FFD700"

Rules:
- ALWAYS start draw array with {"type":"clear"}
- ONE title only (y=42). ONE formula only (y=490).
- Shapes: place in LEFT COLUMN. Large and clear (width/height ≥ 200 for main shape).
- Labels: place in RIGHT COLUMN. Use y=120, 160, 200, 240, 280, 320 — ONE label per row.
- Connector arrows: from x=580,y=<label_y> → to the shape edge. color="#74B9FF", arrowEnd:true
- NEVER put two text elements at the same y. NEVER put a shape inside another shape's bounding box.
- Wrong approach: color="#FF6B6B". Right approach: color="#4ADE80".

${boardContext}

Do NOT continue the lesson. Only address this doubt.`;
}

function buildMemoryPrompt(req: TutorRequest): string {
  return `Summarise this tutoring session in 3-5 bullet points for future reference. Focus only on:
- Concepts the student struggled with (doubts asked)
- How many follow-ups were needed per concept
- Whether the student confirmed understanding before resuming

Output JSON:
{
  "topic": "${req.topic}",
  "completed_steps": N,
  "struggles": [{"concept": "...", "doubt_count": N, "resolved": true/false}],
  "next_session_note": "one sentence the tutor should open with next time"
}`;
}

function getSystemPrompt(req: TutorRequest): string {
  switch (req.mode) {
    case 'narrate':
      return buildNarrationPrompt(req);
    case 'interrupt':
      return buildInterruptPrompt(req);
    case 'memory':
      return buildMemoryPrompt(req);
    default:
      throw new Error(`Unknown tutor mode: ${req.mode}`);
  }
}

// ---------------------------------------------------------------------------
// Build the user message sent alongside the system prompt
// ---------------------------------------------------------------------------

function getUserMessage(req: TutorRequest): string {
  switch (req.mode) {
    case 'narrate':
      return `Begin teaching ${req.topic}. Start from step ${req.currentStepIndex + 1} of ${req.totalSteps}.`;
    case 'interrupt':
      return req.studentQuestion ?? 'The student has a question.';
    case 'memory':
      return `The lesson on ${req.topic} has ended. We completed ${req.currentStepIndex} of ${req.totalSteps} steps. Last board content: ${req.lastBoardText}`;
    default:
      return '';
  }
}

// ---------------------------------------------------------------------------
// POST handler
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  const encoder = new TextEncoder();

  try {
    const body: TutorRequest = await req.json();

    // --- Warmup early return — just loading route modules is enough to warm the function pool ---
    if (body.warmup === true) {
      return new Response(null, { status: 204 });
    }

    // --- Validate required fields ---
    if (!body.topic) {
      return apiError('MISSING_REQUIRED_FIELD', 400, 'Missing required field: topic');
    }

    if (body.currentStepIndex == null) {
      body.currentStepIndex = 0;
    }
    if (body.totalSteps == null) {
      body.totalSteps = 10;
    }

    if (!body.mode || !['narrate', 'interrupt', 'memory'].includes(body.mode)) {
      return apiError(
        'INVALID_REQUEST',
        400,
        'Invalid or missing mode. Must be one of: narrate, interrupt, memory',
      );
    }

    if (body.mode === 'interrupt' && !body.studentQuestion) {
      return apiError(
        'MISSING_REQUIRED_FIELD',
        400,
        'Missing required field: studentQuestion (required for interrupt mode)',
      );
    }

    const systemPrompt = getSystemPrompt(body);
    const userMessage = getUserMessage(body);

    log.info(`Tutor request: mode=${body.mode}, topic=${body.topic}, step=${body.currentStepIndex}/${body.totalSteps}`);

    // --- Resolve model: interrupt → Groq llama-3.3-70b, narrate/memory → Gemini 2.5 Flash-Lite ---
    let model;

    if (body.mode === 'interrupt') {
      const groqApiKey = process.env.GROQ_API_KEY;
      if (!groqApiKey) {
        return apiError('MISSING_API_KEY', 401, 'GROQ_API_KEY is not configured');
      }
      const groq = createOpenAI({
        apiKey: groqApiKey,
        baseURL: 'https://api.groq.com/openai/v1',
      });
      model = groq('llama-3.3-70b-versatile');
    } else {
      const googleApiKey = process.env.GOOGLE_API_KEY;
      if (!googleApiKey) {
        return apiError('MISSING_API_KEY', 401, 'GOOGLE_API_KEY is not configured');
      }
      const google = createGoogleGenerativeAI({ apiKey: googleApiKey });
      model = google('gemini-2.5-flash-lite-preview-06-17');
    }

    // --- Stream the response ---
    const result = streamText({
      model,
      system: systemPrompt,
      prompt: userMessage,
    });

    // Use the native request signal for abort propagation
    const signal = req.signal;

    const { readable, writable } = new TransformStream();
    const writer = writable.getWriter();

    // Stream in background
    (async () => {
      try {
        const textStream = result.textStream;

        for await (const chunk of textStream) {
          if (signal.aborted) {
            log.info('Tutor request aborted');
            break;
          }

          const data = `data: ${JSON.stringify({ type: 'text-delta', text: chunk })}\n\n`;
          await writer.write(encoder.encode(data));
        }

        // Send done event
        if (!signal.aborted) {
          await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'done' })}\n\n`));
        }

        await writer.close();
      } catch (error) {
        if (signal.aborted) {
          log.info('Tutor request aborted during streaming');
          try {
            await writer.close();
          } catch {
            /* already closed */
          }
          return;
        }

        log.error('Tutor stream error:', error);

        try {
          const errorData = `data: ${JSON.stringify({
            type: 'error',
            message: error instanceof Error ? error.message : String(error),
          })}\n\n`;
          await writer.write(encoder.encode(errorData));
          await writer.close();
        } catch {
          // Writer may already be closed
        }
      }
    })();

    return new Response(readable, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    });
  } catch (error) {
    log.error('Tutor API error:', error);
    return apiError(
      'INTERNAL_ERROR',
      500,
      error instanceof Error ? error.message : 'Failed to process tutor request',
    );
  }
}
