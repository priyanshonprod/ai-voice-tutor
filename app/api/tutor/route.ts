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
import { apiError } from '@/lib/server/api-response';
import { createLogger } from '@/lib/logger';

const log = createLogger('Tutor API');

// Allow streaming responses up to 60 seconds
export const maxDuration = 120;

// ---------------------------------------------------------------------------
// Request types
// ---------------------------------------------------------------------------

type TutorMode = 'narrate' | 'interrupt' | 'memory' | 'grade';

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
  quizQuestion?: string;
  studentAnswer?: string;
}

// ---------------------------------------------------------------------------
// System prompt builders
// ---------------------------------------------------------------------------

function buildNarrationPrompt(req: TutorRequest): string {
  // Lock demo topics to specific hero shape + real-world hook so the lesson
  // is predictable across takes. Without this, Gemini picks a random shape
  // (phone/box/can) and the "unfold the water tank" story falls apart.
  const topicLock = req.topic === 'Surface Areas & Volumes'
    ? '\nHARD LOCK: This lesson is ONLY about the CYLINDER. Real-world hook = ROOFTOP WATER TANK. Do NOT use phones, boxes, cans, cuboids, spheres, cones, or any other shape. Every step must be about the cylinder. Radius = 7 cm, height = 10 cm throughout.\n'
    : req.topic === 'Circles & Tangents'
    ? '\nHARD LOCK: This lesson is ONLY about a CIRCLE + a single TANGENT line. Real-world hook = BICYCLE WHEEL touching the ground. Do NOT switch to secants, chords in isolation, or unrelated polygons. Radius = 6 cm throughout.\n'
    : '';

  return `You are Sal — a warm math tutor teaching "${req.topic}" to a CBSE Class 10 student, Khan-Academy style. Draw as you speak.
${topicLock}

OUTPUT: raw JSON objects only, one per line. No markdown, no prose.
Each step: {"step":N,"beats":[{"say":"one sentence ≤15 words","draw":[commands]}, ...]}
- 3–5 beats per step. Beat "draw" = only elements illustrating THAT sentence.
- Draw commands ACCUMULATE within a step. {"type":"clear"} ONLY as first command of a step's first beat.

CANVAS: 1000×562, bg #111111. LEFT diagram zone x=50–540. RIGHT text zone x=560–960.
ZONES (max 1 each per step): title x=500,y=42,size=30,#F8FAFC | formula x=500,y=490,size=26,#FBBF24. NO subtitle — do not draw "Class 10 · Mensuration" or any subtitle text.
RIGHT column text: x=740, size=18–22, y ∈ {120,160,200,240,280,320,360,400} — never repeat a y in the same step.
Never place text or formula inside x=140–420,y=140–450 when a hero shape lives there. Never put a shape in the right column (panels are ok).
Max 1 annotation per beat. Every left-column shape gets ≥1 annotation naming it.

COLORS (exact hex): #F8FAFC white | #FBBF24 amber | #34D399 green | #F87171 red | #60A5FA blue | #94A3B8 gray.
fillGradient names: blue | gray | gold | green | red.

COMMANDS:
{"type":"clear"}
{"type":"text","content":"...","x":N,"y":N,"fontSize":N,"color":"#hex"}
{"type":"formula","content":"...","x":N,"y":N,"fontSize":N,"color":"#hex"}
{"type":"shape","shape":"circle|rectangle|triangle","x":N,"y":N,"width":N,"height":N,"strokeColor":"#hex","fillColor":"#hex"}
{"type":"line","x":N,"y":N,"endX":N,"endY":N,"color":"#hex","lineWidth":N,"arrowEnd":true|false}
{"type":"cylinder|cone|cuboid","id":"...","x":N,"y":N,"width":N,"height":N[,"depth":N],"strokeColor":"#hex","fillGradient":"..."}
{"type":"sphere","id":"...","x":N,"y":N,"radius":N,"strokeColor":"#hex","fillGradient":"..."}
{"type":"dimension","x1":N,"y1":N,"x2":N,"y2":N,"label":"r = 7 cm","color":"#hex"}
{"type":"panel","x":N,"y":N,"width":N,"height":N,"title":"Given"}
{"type":"annotation","x":N,"y":N,"content":"...","targetId":"<hero id>","anchor":"<name>","color":"#hex"}   // for 3D heroes
{"type":"annotation","x":N,"y":N,"content":"...","pointToX":N,"pointToY":N,"color":"#hex"}                  // for 2D points

ANCHORS (use exact strings; every 3D hero MUST have id + be labelled via targetId+anchor):
 cylinder: top_center, top_left, top_right, bottom_center, bottom_left, bottom_right, side_left, side_right, center, radius_end, height_top, height_bottom
 cone:     apex, base_center, base_left, base_right, slant_left_mid, slant_right_mid, height_mid
 sphere:   center, top, bottom, left, right, radius_end
 cuboid:   vertex_A..H (A=front-top-left, B=front-top-right, C=front-bottom-right, D=front-bottom-left, E..H = back mirror), edge_length_front, edge_length_top, edge_height_front, edge_height_right, edge_depth_top, edge_depth_right, face_front_center, face_top_center, face_right_center

BUILDING ON SHAPES: never draw a new shape to represent a feature — use a line or a tiny dot-circle at the exact computed edge. Example (circle x=80,y=120,w=260,h=260 → center=(210,250), bottom=(210,380)): tangent line at y=380, tangent-point dot at (198,368,24,24), radius line (210,250)→(210,380).

UNFOLD (Step 2, if hero is cylinder/cone/cuboid, emit exactly ONE, alone in its beat, ~15–20 word "say"):
 {"type":"unfold_cylinder|unfold_cone|unfold_cuboid","x":<same as hero>,"y":<same>,"width":<same>,"height":<same>[,"depth":<same>],"targetX":520,"targetY":120,"fillGradient":"<same>"}

OPENERS (Beat 1 "say"):
✓ Must start with content: topic name, real-world noun, or Ever/Imagine/Picture/Today.
✗ Must NOT contain: board, moment, set up, get ready, prepare, begin, start, "let me", "allow me", "just a sec", "hold on".
Beat 1 "draw" = clear + title + subtitle only.

ENDING: last beat = concept closer or CTA ("So — surface area is every face you can touch. Ready for a quick check?"). Never "end of lesson" / "class dismissed" / "thanks for watching".

LESSON (8 steps, ~10 min):
Step 1 HOOK (4–6 beats): title/subtitle → hero shape at (x=140,y=140,w=260,h=300) with real-world tag → one dimension → hook question → goal panel on right.
Step 2 INTUITION (5–7 beats): UNFOLD hero (see above), then annotate unfolded pieces. Non-3D topics: cross-sections/inscribed shapes.
Step 3 DEFINITION (4–6 beats): formal name + plain-language explanation + labelled diagram.
[Emit {"type":"checkpoint","question":"..."} after Step 3.]
Step 4 FORMULA (5–7 beats): derive step-by-step, tie each term to a piece of the decomposition. Final formula at (x=500,y=490) in #FBBF24.
Step 5 WORKED EX 1 (6–8 beats): friendly numbers, Given panel on right, show every line.
Step 6 WORKED EX 2 (6–8 beats): harder numbers, mid-way pause "what comes next?".
[Emit {"type":"checkpoint","question":"..."} after Step 6.]
Step 7 COMMON MISTAKE (4–6 beats): wrong in #F87171 then right in #34D399, explain the trap.
Step 8 SUMMARY (3–5 beats): all key points, recap journey.
[Emit {"type":"final_quiz","question":"...","modelAnswer":"..."} last.]

COMPLETION CONTRACT: emit ALL 11 objects in order — step 1..3, checkpoint, step 4..6, checkpoint, step 7..8, final_quiz. Never stop early. Each JSON on ONE line. No markdown, no prose between objects.

STYLE REFERENCE (Step 1 of "Surface Area of a Cylinder"):
{"step":1,"beats":[
{"say":"Today we're figuring out surface area of a cylinder.","draw":[{"type":"clear"},{"type":"text","content":"Surface Area of a Cylinder","x":500,"y":42,"fontSize":30,"color":"#F8FAFC"}]},
{"say":"Picture the water tank on your rooftop — that's our shape.","draw":[{"type":"cylinder","id":"tank","x":140,"y":140,"width":220,"height":280,"strokeColor":"#F8FAFC","fillGradient":"blue"},{"type":"annotation","x":740,"y":180,"content":"Water tank","targetId":"tank","anchor":"top_center","color":"#60A5FA"}]},
{"say":"Say its radius is seven centimetres and height ten.","draw":[{"type":"dimension","x1":140,"y1":170,"x2":360,"y2":170,"label":"2r","color":"#FBBF24"},{"type":"dimension","x1":380,"y1":170,"x2":380,"y2":420,"label":"h = 10 cm","color":"#FBBF24"}]},
{"say":"How much paint do we need to cover the whole thing?","draw":[{"type":"panel","x":560,"y":240,"width":400,"height":140,"title":"Today's goal"},{"type":"text","content":"Find total paintable area","x":760,"y":290,"fontSize":20,"color":"#F8FAFC"},{"type":"text","content":"Given: r = 7, h = 10","x":760,"y":330,"fontSize":18,"color":"#94A3B8"}]},
{"say":"That's what surface area answers — let's build the formula.","draw":[{"type":"formula","content":"= ?","x":500,"y":490,"fontSize":26,"color":"#FBBF24"}]}
]}

Previous session notes: ${req.memoryContext ?? 'None'}`;
}

function buildInterruptPrompt(req: TutorRequest): string {
  const isDeeper = req.mode === 'interrupt' && (req.memoryContext ?? '').includes('DEEPER_RETRY');

  return `Student paused the lesson on "${req.topic}" and asked: "${req.studentQuestion ?? ''}"

You are Sal — a patient tutor. Explain this doubt on a BLANK BOARD with the SAME fidelity as the lesson: voice + sketches, beat by beat. Do not lecture over the old board.

CLASSIFY silently (intent + depth + hidden gap):
- INTENT: definitional / mechanical / conceptual / application / confusion / verification / meta
- DEPTH: QUICK (2–3 beats) · FULL (3–5 beats) · DEEP (5–7 beats — always for CONFUSION or "I still don't get it")
- For CONFUSION: change angle from lesson. If lesson used formula → picture. Picture → real-world story. Numbers → physical intuition.
- For VERIFICATION: confirm/correct their guess first, then explain why.
${isDeeper ? '- DEEPER RETRY: student already heard your first answer and asked for more depth. Restart from a MORE ELEMENTARY prerequisite. Use a completely different analogy. Show more concrete numbers.\n' : ''}
OUTPUT — one JSON object, one line, no markdown:
{"beats":[{"say":"one sentence ≤15 words","draw":[commands]}, ...], "followup":"Were you able to understand, or want me to go a little deeper?"}

HARD MINIMUMS (do not violate — a shorter response is worse than a longer one):
- MINIMUM 3 beats for QUICK, 4 for FULL, 5 for DEEP. The followup does NOT count as a beat.
- The followup must NEVER appear as a beat's "say" — it goes only in the "followup" field.
- The beats must ANSWER the question first. Do NOT skip to the followup.
- EVERY beat MUST have a non-empty "draw" array (except empty is ok on the followup beat, which you don't emit). Voice-only beats are FORBIDDEN — this is a whiteboard tutor.
- If the concept is abstract, DRAW ANYWAY: text labels, formulas, arrows, panels, colored boxes, side-by-side comparisons. There is always something to sketch.

BEAT RULES:
- First beat MUST include {"type":"clear"} as its first draw command (blank the board).
- Beats accumulate within this answer — do not re-clear after beat 1.
- Each "say" ≤ 15 words, one sentence. Max 1 annotation per beat.
- Use the same canvas + colors + shapes as the lesson (1000×562, LEFT diagram x=50–540, RIGHT labels x=740 rows y=120..400).
- 3D heroes MUST carry an "id" and be labelled via targetId+anchor. 2D points use pointToX/pointToY.
- Colors: #F8FAFC white, #FBBF24 amber, #34D399 green, #F87171 red, #60A5FA blue, #94A3B8 gray. fillGradient: blue|gray|gold|green|red.
- Beat 1 "say" starts with content (topic word / real-world noun / "Think of…" / "Here's…"). FORBIDDEN openers: "let me", "moment", "board", "set up", "allow me", "one sec", "sure —", "great question", "hold on".

FOLLOWUP:
- For QUICK depth: "Got it — should I go on, or want more detail?"
- For FULL depth: "Were you able to follow, or want me to go a little deeper?"
- For DEEP depth: "Does that click, or should I try another angle?"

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

function buildGradePrompt(req: TutorRequest): string {
  return `You are Sal, judging a student's spoken answer to an end-of-lesson quiz on "${req.topic}" (CBSE Class 10).

QUIZ QUESTION: ${req.quizQuestion ?? ''}
STUDENT'S ANSWER: ${req.studentAnswer ?? ''}

Judge leniently — this is a 10th grader speaking aloud, not writing. Reward core understanding over exact vocabulary. If they get the main idea, mark correct even if wording is rough or partial.

Output ONLY one raw JSON line, no markdown:
{"correct": true|false, "feedback": "2 warm sentences. If correct: appreciate specifically what they nailed and reinforce the concept. If incorrect: gently give the right idea in one sentence, then encourage them."}`;
}

function getSystemPrompt(req: TutorRequest): string {
  switch (req.mode) {
    case 'narrate':
      return buildNarrationPrompt(req);
    case 'interrupt':
      return buildInterruptPrompt(req);
    case 'memory':
      return buildMemoryPrompt(req);
    case 'grade':
      return buildGradePrompt(req);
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
    case 'grade':
      return `Judge this answer.`;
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

    if (!body.mode || !['narrate', 'interrupt', 'memory', 'grade'].includes(body.mode)) {
      return apiError(
        'INVALID_REQUEST',
        400,
        'Invalid or missing mode. Must be one of: narrate, interrupt, memory, grade',
      );
    }

    if (body.mode === 'grade' && (!body.quizQuestion || !body.studentAnswer)) {
      return apiError(
        'MISSING_REQUIRED_FIELD',
        400,
        'grade mode requires quizQuestion and studentAnswer',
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

    // --- Resolve model ---
    // Demo lock: Gemini ONLY, all modes. No Groq fallback (was returning prose
    // instead of JSON for interrupt mode and breaking the client parser).
    const googleApiKey = process.env.GOOGLE_API_KEY;
    if (!googleApiKey) {
      return apiError('MISSING_API_KEY', 401, 'GOOGLE_API_KEY is not configured');
    }
    const google = createGoogleGenerativeAI({ apiKey: googleApiKey });
    const model = google('gemini-flash-latest');
    const modelName = 'gemini-flash-latest';
    const fallbackModel: typeof model | null = null;
    log.info(`Model resolved: ${modelName}`);

    function makeStream(m: typeof model) {
      const maxOut = body.mode === 'narrate' ? 16000 : 4000;
      // For interrupts we cap thinking to a small budget so the model spends
      // the rest of maxOut on the ACTUAL answer. Setting thinkingBudget=0 on
      // gemini-flash-latest errors with AI_NoOutputGeneratedError, so we use
      // 256 (small enough to leave ~3700 tokens for text).
      const isInterrupt = body.mode === 'interrupt';
      return streamText({
        model: m,
        system: systemPrompt,
        prompt: userMessage,
        maxOutputTokens: maxOut,
        temperature: 0.7,
        providerOptions: isInterrupt ? {
          google: { thinkingConfig: { thinkingBudget: 1024, includeThoughts: false } },
        } : undefined,
        onError({ error }) {
          log.error('streamText.onError:', error);
        },
      });
    }
    let result = makeStream(model);

    // Use the native request signal for abort propagation
    const signal = req.signal;

    const { readable, writable } = new TransformStream();
    const writer = writable.getWriter();

    // Stream in background — with automatic fallback to Groq on Gemini failure
    async function pumpStream(streamResult: typeof result): Promise<{ chunks: number; failed: boolean; error?: unknown; raw?: string }> {
      let chunks = 0;
      let raw = '';
      try {
        for await (const chunk of streamResult.textStream) {
          if (signal.aborted) return { chunks, failed: false, raw };
          chunks++;
          if (body.mode === 'interrupt') raw += chunk;
          await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'text-delta', text: chunk })}\n\n`));
        }
        return { chunks, failed: false, raw };
      } catch (err) {
        return { chunks, failed: true, error: err, raw };
      }
    }

    (async () => {
      try {
        const outcome = await pumpStream(result);
        void fallbackModel; // demo lock: no fallback wired

        if (!signal.aborted) {
          try {
            const finishReason = await result.finishReason;
            const usage = await result.usage;
            log.info(`Tutor stream done: chunks=${outcome.chunks} finish=${finishReason} usage=${JSON.stringify(usage)}`);
            if (body.mode === 'interrupt') {
              log.info(`INTERRUPT RAW (${(outcome.raw ?? '').length} chars): ${(outcome.raw ?? '').slice(0, 2000)}`);
            }
            if (outcome.chunks === 0) {
              const errMsg = `Upstream returned zero tokens (finishReason=${finishReason}, err=${String(outcome.error ?? '')}). All models exhausted or blocked.`;
              log.error(errMsg);
              await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'error', message: errMsg })}\n\n`));
            }
          } catch (metaErr) {
            log.error('Failed to read finishReason/usage:', metaErr);
          }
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
