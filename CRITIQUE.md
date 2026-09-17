# AI Voice Tutor -- Design & Product Critique

**Date:** 2026-04-11
**Prepared by:** Kavya Nair (Design), Priya Menon (Analyst), Vikram Rao (Product)
**For:** Priyansh -- The Forge

---

## Executive Summary

This is a promising prototype with a genuinely compelling core mechanic: AI speaks while drawing on a live canvas, simulating a private tutor at a blackboard. The Khan Academy-inspired dark board, animated handwriting reveal, and voice narration create a moment of real magic when they work together.

But the current build has significant gaps across onboarding, voice quality, interaction design, and progress systems that would prevent a Class 10 student from actually completing a session -- let alone coming back for a second one. This critique breaks down every issue we found, grounded in the actual component code, and ends with the five changes that would move the needle most.

---

## 1. Onboarding & First Run

**Verdict: Non-existent. The student is dropped cold into a topic grid.**

### What happens today

The `/tutor` page loads and shows "AI Voice Tutor" as an h1, "Hi there" on the right, and immediately a 2x2 grid of topic cards. There is zero explanation of:

- What happens when you click a topic (will it start talking? will it quiz me?)
- That this is a voice-based experience (mic permission is needed)
- That there is a live whiteboard the AI draws on
- How long a session actually takes
- Who or what the "tutor" is

A Class 10 student in India -- likely 14-16 years old, possibly on a parent's phone, possibly in a noisy environment -- clicks "Quadratic Equations" and is immediately thrown into a full-dark session with AI voice blaring from the speaker. There is no transition, no permission prompt, no "here is what will happen."

### Specific problems in the code

1. **No permission pre-check.** The mic permission flow (`navigator.mediaDevices.getUserMedia`) only fires when the student clicks the mic button mid-session (`session/page.tsx` line 668). If permission is denied, they get a 3-second transcript flash: "Mic access denied." That is the entire error handling. No guidance on how to fix it.

2. **No TTS readiness check at entry.** `getBestVoice()` is called on mount (`session/page.tsx` line 463), but `speechSynthesis.getVoices()` returns an empty array in many browsers until `voiceschanged` fires. The session starts narrating immediately (`startNarration(0)` on line 467) -- if voices haven't loaded yet, `speakText` will use whatever default the browser picks, which on many Android devices is a harsh, robotic Indian English voice.

3. **No warm-up or "ready" state.** The session page shows a spinner ("Preparing your session...") only for the React Suspense boundary. The actual loading -- fetching from `/api/tutor`, waiting for Gemini's first SSE chunk, loading TTS voices -- happens after the component mounts with no visible feedback on the canvas itself. The student sees a blank dark board for 2-5 seconds before anything appears.

### What is missing

- A 2-3 screen onboarding flow on first visit (stored in localStorage): "Meet your AI tutor" / "They'll explain on a whiteboard while talking" / "You can interrupt anytime with your voice or text" / "Let's check your mic"
- A mic + speaker permission check before the session starts, with clear fallback if denied
- A brief "ready?" interstitial between topic selection and session start: show the topic name, estimated time, what they'll learn, and a "Start" button
- A warm greeting from the tutor on the canvas itself (e.g., "Hey! Let's work through Quadratic Equations together." drawn on the board before the first step loads)

---

## 2. Home Page UX

**Verdict: Functional but lifeless. Zero personalization, zero motivation.**

### Layout review

```
+--------------------------------------------------+
|  AI Voice Tutor                      Hi there     |
+--------------------------------------------------+
|  PICK UP WHERE YOU LEFT OFF                       |
|  [Continue Card - blue border, progress bar]      |
+--------------------------------------------------+
|  CHOOSE A TOPIC                                   |
|  [Card] [Card]                                    |
|  [Card] [Card]                                    |
|  [Card] [Card]                                    |
|  [Card] [Card]                                    |
+--------------------------------------------------+
```

### Problems

1. **"Hi there" is a wasted greeting.** The code (`page.tsx` line 109) literally says "Hi there" with a wave emoji. This is Scaler's platform -- you have the student's name. Use it. "Hi Aarav" or even "Good evening" based on time of day would cost nothing and feel dramatically more personal.

2. **No visual identity for the tutor.** The header says "AI Voice Tutor" -- that is a feature description, not a character. The API prompt names the tutor "Sal" (`route.ts` line 44). But nowhere in the UI does the student meet Sal, see Sal, or know Sal exists. The tutor has a personality in the backend prompt but is invisible in the frontend.

3. **8 hardcoded topics with no user context.** The `TOPICS` array (line 22-31) is a static list. There is no concept of: which topics the student has completed, where they struggle, what their upcoming exam covers, or what the Scaler curriculum recommends next. Every student sees the same 8 cards in the same order.

4. **The "continue" card requires localStorage.** If the student switches devices (common in India -- school computer, parent's phone, own phone), they lose their progress. The `STORAGE_KEY` pattern (`ai-tutor-last-session`) is device-bound with no server sync.

5. **TopicCard is clean but information-sparse.** Each card shows: topic name, difficulty dot, estimated time. Missing: what concepts are inside (e.g., "discriminant, roots, sum & product"), number of steps, whether they've attempted it before, a thumbnail preview of what the board will look like.

6. **No search or custom topic input.** If a student is studying for a specific exam problem -- say "word problems on quadratic equations" -- there is no way to request that. The hardcoded list is all they get.

7. **Padding collapses poorly.** The page uses `padding: 48px 64px` (line 79) which is overridden to `24px 16px` on mobile via a `style` attribute selector hack (line 179). This is fragile -- any change to the inline style string breaks the media query. The 2-column grid becomes 1-column on mobile, which is correct, but the section headers and card spacing don't adjust proportionally.

### What it should do

- Show the student's name, a streak count or session count, and a contextual greeting
- Surface the tutor's identity: "Sal is ready to help" with even a small avatar/illustration
- Prioritize topics based on the student's history (weak areas first)
- Allow "I need help with..." free-text input that generates a custom session topic
- Show completion state on topic cards (not started / in progress / completed)

---

## 3. Session UX

**Verdict: The core canvas experience is strong. Everything around it needs work.**

### What works

- **LiveCanvas rendering.** The SVG-based approach with animated character reveal (25ms per char), stroke drawing with easing, and the sketch-roughness SVG filter (`feTurbulence` + `feDisplacementMap`) creates a genuinely satisfying "hand-drawn" feel. This is the best part of the product.
- **Zone layout system.** The API prompt defines clear zones (title at y=45, diagram at center, formula at y=480). When the AI follows this, the board is legible and well-organized.
- **Color palette on dark.** Cyan for formulas, yellow for labels, pink for annotations, white for text -- this is a solid, accessible palette on #1C1C1C.

### What breaks

1. **Canvas is an SVG with a fixed viewBox of 1000x562.5.** This is a 16:9 aspect ratio. On a phone in portrait orientation, this means the canvas is very short -- roughly 200px tall on a 375px-wide screen. The student is looking at a squished blackboard with text potentially overlapping. There is no portrait-mode adaptation, no pinch-to-zoom, no scroll.

2. **110px bottom padding for InstructorBar.** The session page applies `paddingBottom: 110` (line 802) to make room for the fixed InstructorBar. On a short mobile viewport, this eats 25% or more of the usable canvas space. The board effectively becomes a narrow strip between the top bar + progress dots (approximately 70px total) and the instructor bar (approximately 110px).

3. **No "thinking" indicator on the canvas.** When status is `thinking`, the StatusChip in the InstructorBar pulses. But the canvas itself shows nothing. The student is staring at a static dark board while the API streams. A simple pulsing dot or "Sal is thinking..." text drawn on the canvas would bridge this gap.

4. **ProgressDots communicate almost nothing.** The component renders N dots, 6-8px each, with three states: upcoming (dark gray), active (cyan, 8px), completed (semi-transparent cyan, 6px). Problems:
   - The student cannot see step titles or topics. A dot labeled "2" means nothing.
   - `totalExpectedSteps` is initially 0 and only updates when the first step with `chunk.totalSteps` arrives. Before that, the fallback is `Math.max(stepRecords.length, 5)`, meaning the dots jump around as steps stream in.
   - There is no indication of checkpoints in the progress dots. The student does not know a quiz/question is coming.

5. **No ability to replay or go back.** `stepRecords` accumulates all steps in state, but there is no UI to revisit step 2 when you are on step 6. The board is write-only: new commands push on top, and `clear` wipes everything. If the student missed something, their only option is to ask a doubt, which triggers a new API call and a completely different explanation.

6. **DoubtSidebar creates context switching.** The sidebar is 380px wide on desktop, hidden by default. Opening it shrinks the canvas area. On mobile, it becomes a 70vh bottom sheet with a backdrop, completely obscuring the canvas. The student asks a question about what they see on the board -- then the board disappears behind the doubt panel. This is a fundamental layout conflict.

7. **Exit has no confirmation.** `handleExit` (line 623) immediately aborts everything, stops media recording, and navigates to `/tutor`. No "Are you sure? You'll lose your progress." A mis-tap on the X button destroys a 15-minute session.

8. **SessionTopBar shows "Chapter 1" always.** The `chapterNumber` prop is hardcoded to 1 on line 766. This is meaningless metadata that wastes top bar space.

9. **The TeachingBoard component exists but is unused.** `TeachingBoard.tsx` is a completely separate scrollable text-based board (white background, serif fonts, no SVG). It appears to be an earlier design iteration that was replaced by LiveCanvas. It is dead code that should be removed to avoid confusion.

### Canvas ASCII wireframe (current state, mobile portrait)

```
+---------------------------+ 0px
| Quadratic Eq.   Ch 1  X  | 48px  (SessionTopBar)
+---------------------------+
| . o . . . . . . .        | ~20px (ProgressDots)
+---------------------------+
|                           |
|   [LiveCanvas - squished  |
|    ~200px tall on mobile] | ~200px
|                           |
+------ 110px gap ----------+
|                           |
+---------------------------+
| "Let's look at..." text   |
| [status] [||] [wave] [mic]| ~110px (InstructorBar)
+---------------------------+ bottom
```

That is roughly 45% of the viewport consumed by UI chrome on mobile, leaving a tiny strip for the actual teaching surface.

---

## 4. Voice Interaction

**Verdict: The weakest link. Voice is the headline feature but feels like a v0 prototype.**

### TTS: Web Speech API is a dealbreaker

The code uses `window.speechSynthesis` (browser-native TTS). Specific issues:

1. **Voice quality varies wildly by device.** The `getBestVoice()` function (line 166) has a priority list: Samantha, Daniel, Karen, Google UK English, Microsoft voices. On a Chromebook (common in Indian schools), you might get a decent Google voice. On a budget Android phone (the real target device), you get whatever the OEM bundled -- often a harsh, choppy, heavily-accented voice with no natural prosody.

2. **No Indic accent or tone.** The prompt says the tutor is teaching CBSE Class 10 students in India. But the voice selection prioritizes Samantha (Apple US), Daniel (Apple UK), Karen (Apple AU). None of these sound like a tutor an Indian student would be comfortable with. "Rishi" is in the list but at position 5 -- it will only be selected if the first 4 are unavailable.

3. **Rate is set to 0.95, pitch to 1.0.** These are sensible defaults but there is no student control. A student who wants the tutor to speak slower (common for non-native English speakers) or faster (revisiting material) cannot adjust this mid-session.

4. **TTS has no sentence-level chunking.** The entire `speechText` for a step is spoken as one utterance. If a step has 3 sentences, there is no pause between them. The tutor rushes through "Now here's something interesting. See this line? That's the tangent." as one continuous stream.

5. **No lip-sync or visual feedback tied to speech position.** The VoiceWaveform component is a simple 4-bar equalizer animation that toggles on/off. It does not respond to actual audio amplitude. The student cannot tell where in the sentence the tutor currently is.

### STT: Click-to-record flow is hostile to voice-first UX

The mic flow (`handleMicToggle`, line 648):

1. Student notices they have a question
2. Student looks for the mic button in the InstructorBar
3. Student taps mic (recording starts, narration pauses)
4. Student speaks their question
5. Student taps mic again to stop (or waits for 30s auto-timeout)
6. Audio blob is sent to `/api/transcribe` (Gemini transcription)
7. Student sees "Transcribing..." for 1-3 seconds
8. If transcription succeeds, it triggers `handleInterrupt`
9. AI thinks, streams answer, speaks answer

That is a **9-step process** with at least 3-5 seconds of dead air between "I have a question" and "the AI starts responding." For a "voice-first" experience, this feels like a walkie-talkie from the 1990s.

**Specific code issues:**

- The 30-second `micTimeoutRef` (line 735) is dangerously long. A student who accidentally taps mic and walks away will record 30 seconds of ambient noise, submit it for transcription, and potentially trigger a nonsensical interrupt.
- The "Recording... click mic to stop" text (line 732) appears in the transcript area, which is the same area that shows the AI's speech. There is no visual distinction between "the AI is talking" and "you are recording."
- If the blob is under 1000 bytes (line 695), it silently discards the recording with no user feedback.
- The "No speech detected. Try again." message (line 713) flashes for 3 seconds and disappears. On a noisy environment (Indian classroom, home with TV), this will happen frequently with no guidance on how to fix it.

### What voice-first should actually feel like

- Push-to-talk is acceptable, but the activation should be a hardware-level gesture (hold the bottom of the screen, or a floating mic button that is always visible and large)
- There should be real-time transcription shown as the student speaks, not post-hoc
- The AI should start "thinking" the moment speech stops, not after a manual mic-off tap
- Latency target should be under 1 second from speech-end to AI-response-start
- Consider always-listening with wake word as a v2 option (e.g., "Hey Sal")

---

## 5. Progress & Motivation

**Verdict: There is almost no reward system. The session ends with a generic card.**

### During the session

- **ProgressDots** are the only progress indicator. As discussed, they communicate nothing beyond "you are on dot N of M."
- **Checkpoints** (every 2-3 steps per the prompt) pause the session and show a question in the transcript. But there is no quiz mechanic. The student cannot answer on the board, and there is no "correct/incorrect" feedback. The checkpoint question appears, the student reads it, and... taps Play to continue. It is a rhetorical question with no scoring.
- **No streak, no XP, no "you got it right" moment.** Compare this to Khan Academy (which this explicitly mimics): KA has mastery points, energy bars, streaks, badges, and immediate visual/audio feedback on correct answers.

### Session end

The `SessionEndCard` (line 841-851) renders with:
- `lessonName`: the topic name
- `duration`: elapsed time from `sessionStartTimeRef`
- `covered`: first 3 text commands from `coveredTopicsRef` (line 415 -- this grabs the first 80 chars of the first text draw command per step, which is often a title like "Quadratic Equations" repeated across steps)
- `didWell`: hardcoded string "You stayed engaged and asked great questions throughout the lesson." -- always the same, regardless of whether the student asked zero questions or twenty
- `nextLesson`: hardcoded `{ name: 'Next Topic', time: '~15 min' }` -- literally the string "Next Topic"

Both "Start next lesson" and "Go home" buttons route to `/tutor`. There is no actual "next lesson" logic.

The "You did well" section is a green box that is identical for every student in every session. This is the opposite of personalized feedback. A student who struggled through every checkpoint and asked 8 doubts gets the same message as one who breezed through.

### What a Class 10 student needs

- Visible progress: "3 of 8 concepts mastered" or a progress ring filling up
- Checkpoint questions that accept answers (text or multiple choice) with immediate feedback
- A score or mastery percentage at session end
- Session summary that reflects actual performance: "You struggled with the discriminant formula -- we should revisit that"
- Streak tracking across sessions: "3 sessions this week" or "5 topics completed"
- Next lesson should be intelligently chosen based on the dependency graph of Class 10 math topics

---

## 6. Mobile Experience

**Verdict: Technically responsive, but fundamentally broken as a learning experience on phone.**

### Specific gaps

1. **Canvas aspect ratio.** 1000x562.5 viewBox means the canvas is landscape-optimized. On a 375x812 phone in portrait, the canvas renders at approximately 375x211px. Text at fontSize 20 in the SVG viewBox maps to roughly 7.5px on screen -- below readable threshold. Formulas at fontSize 28 map to approximately 10.5px. This is illegible.

2. **Touch targets.** InstructorBar buttons are 44x44px (Pause, Mic) and 40x40px (MessageSquare). The 40px chat button is below the 48px minimum recommended by Apple HIG and Google Material (44px is borderline). These are tightly packed with 12px gap in a bar that is `calc(100% - 48px)` wide. On a 375px screen, that is 327px for StatusChip + Pause + Waveform + Mic + Chat. It will be cramped.

3. **DoubtSidebar as 70vh bottom sheet.** On a 812px phone, that is approximately 568px tall. The InstructorBar is fixed at z-index 60, the sidebar backdrop is z-index 65, the sidebar itself is z-index 70. When the doubt panel opens, it covers the InstructorBar and the canvas. The student cannot see the board while typing their doubt about the board.

4. **No landscape lock or suggestion.** If this is a whiteboard experience, landscape mode is dramatically better on mobile. There is no prompt to rotate the phone.

5. **Responsive CSS uses `style` attribute selectors.** The home page (line 179) targets `div[style*="padding: 48px 64px"]` and `div[style*="gridTemplateColumns: repeat(2, 1fr)"]`. These are exceptionally fragile selectors that will break on any style refactor. The session page uses CSS class names for responsiveness, which is correct -- but the home page does not.

6. **Font loading.** DM Sans is loaded via a Google Fonts `@import` inside a `<style jsx global>` tag (line 175). On slow Indian mobile networks (2G/3G is still common), this will cause a flash of unstyled text or a layout shift. The Caveat font for the canvas is presumably loaded elsewhere (or it is not and falls back to Kalam or generic cursive).

7. **No offline or low-bandwidth mode.** The entire experience requires: a stable connection to stream SSE from Gemini, the ability to play TTS audio, and potentially mic access for STT. On a flaky Indian mobile connection, any SSE interruption will break the narration flow with no recovery mechanism.

---

## 7. Top 5 Highest-Impact Improvements

Ranked by the combination of user impact, implementation feasibility, and how much they would change the student's experience.

---

### 1. Replace Web Speech API TTS with a real voice service

**Why it is #1:** Voice is the core product differentiator. If it sounds bad, nothing else matters. Web Speech API is a demo-quality solution shipping in what aims to be a production product.

**What to do:**
- Integrate a streaming TTS API: ElevenLabs, Google Cloud TTS, or Azure Cognitive Services
- Select or fine-tune a warm, natural-sounding voice with slight Indian English characteristics
- Give the voice a name and consistent identity that matches the "Sal" persona in the prompt
- Implement sentence-level chunking: break `speechText` at sentence boundaries, speak each sentence as a separate audio clip, with natural pauses between them
- Allow the student to control speed (0.75x / 1x / 1.25x) via a long-press on the Pause button or a settings gear

**Effort:** Medium (API integration, audio streaming, UI for speed control)
**Impact:** Transformative. This is the difference between "novel demo" and "product I would use."

---

### 2. Add a pre-session interstitial with permission checks

**Why it is #2:** The current cold-start into a dark session with voice is jarring and will cause immediate drop-off, especially for first-time users.

**What to do:**
- After clicking a topic card, show a full-screen interstitial:
  - Topic name and what it covers (3-4 bullet points)
  - Estimated time
  - "Your tutor Sal will explain this on a whiteboard while talking you through it"
  - Mic permission check (request early, show clear status)
  - Speaker/audio check (play a short "Hi, I'm Sal!" clip)
  - Large "Start Session" button
- On first-ever visit, prepend a 3-slide onboarding carousel (skippable, stored in localStorage)
- Canvas should show a greeting state ("Ready to start?" with Sal's name drawn) before the API call fires

**Effort:** Low-medium (1 new page/modal component, permission API calls, localStorage flag)
**Impact:** High. This is the difference between a confused bounce and an engaged session start.

---

### 3. Redesign the mobile canvas experience for portrait mode

**Why it is #3:** The real target user is a student on a phone. If the canvas is illegible on mobile, you have lost the majority of your audience.

**What to do:**
- Detect portrait orientation and switch to a vertical board layout: viewBox of approximately 600x900, with zones re-mapped for vertical flow (title at top, diagram in middle, formula at bottom)
- Alternatively, prompt to rotate to landscape with a full-screen nudge
- Increase minimum font sizes in the SVG: no text below fontSize 24 in the viewBox (maps to approximately 15px on a 375px screen in landscape)
- Make the InstructorBar thinner on mobile: collapse the waveform, make StatusChip a small icon, and reduce height to approximately 60px
- Move the DoubtSidebar interaction inline: instead of a separate panel, show doubt Q&A as an overlay card on the canvas itself, so the student never loses board context

**Effort:** Medium-high (canvas layout refactor, responsive zone system, InstructorBar redesign)
**Impact:** High. This makes or breaks whether the product works on the actual target device.

---

### 4. Make checkpoints interactive (real quiz moments)

**Why it is #4:** Passive learning (listen + watch) has poor retention. The checkpoint system is already in the API prompt but has no interactive frontend.

**What to do:**
- When a checkpoint arrives, show it as a card overlaid on the canvas with 2-4 multiple choice options (generated by the AI as part of the checkpoint JSON)
- Student taps an answer. Correct: green flash, encouraging Sal voiceline ("That's it!"), move on. Incorrect: orange flash, Sal explains why not, then re-asks or moves on.
- Track correct/incorrect per session. Feed this into the SessionEndCard for real performance data.
- Extend the API prompt to output: `{"type": "checkpoint", "question": "...", "options": ["A", "B", "C", "D"], "correct": 1}`
- Show a mini score badge in the ProgressDots area: "2/3 correct"

**Effort:** Medium (API prompt change, new CheckpointCard component, scoring state)
**Impact:** High. This is the single biggest lever for learning effectiveness and student engagement.

---

### 5. Give the tutor a visible identity and emotional presence

**Why it is #5:** The backend prompt builds "Sal" as a warm, encouraging character. The frontend gives zero visual representation of this character. Students (especially younger ones) engage more with a perceived personality.

**What to do:**
- Design a simple illustrated avatar for Sal (does not need to be animated -- a static friendly illustration works)
- Show the avatar in: the home page ("Sal is ready"), the session top bar (small 28px circle), the InstructorBar (next to the status chip), doubt responses (as the sender avatar), and the SessionEndCard ("Sal says: great session!")
- The StatusChip should reflect Sal's state: "Sal is teaching" / "Sal is thinking" / "Sal is paused"
- On the canvas, when the AI is "thinking", draw a small animated pencil or hand icon in the corner to show Sal is preparing the next step
- In the SessionEndCard, replace the hardcoded "You stayed engaged and asked great questions" with a personality-infused message that reflects the session: "You nailed the discriminant section! The area formula needs a bit more practice -- want to revisit it?"

**Effort:** Low-medium (illustration asset, component updates, personalized end-card logic)
**Impact:** Medium-high. This is the difference between "using a tool" and "learning with someone."

---

## Appendix: Additional Issues (Lower Priority)

| Issue | Component | Severity |
|---|---|---|
| `onMouseLeave` on SessionEndCard "Start next lesson" button resets to `#1A56DB` instead of `#18D0EB` (the actual initial color) | `SessionEndCard.tsx` line 224 | Bug |
| `InteractionPanel` and `QuickChips` components exist but are not used in the session page -- dead code | `InteractionPanel.tsx`, `QuickChips.tsx` | Cleanup |
| `TeachingBoard.tsx` is a legacy component not referenced anywhere in the active flow | `TeachingBoard.tsx` | Cleanup |
| `chapterNumber` is hardcoded to 1, serving no purpose | `session/page.tsx` line 766 | Cleanup |
| Session data is saved to localStorage but never actually restored on resume (the "continue" card starts a fresh session, not a resumed one) | `page.tsx` line 57 | Feature gap |
| No keyboard shortcuts for Pause (spacebar), Mic (M), Exit (Esc) | `session/page.tsx` | Accessibility |
| No `aria-live` region for the live transcript, making it invisible to screen readers | `InstructorBar.tsx` | Accessibility |
| Color contrast: StatusChip "TEACHING" (#18D0EB on #0D3331) passes WCAG AA but "PAUSED" (#FFD93D on #332B00) is borderline at 4.3:1 -- test at small size | `StatusChip.tsx` | Accessibility |
| No error boundary around the session. If the API call to `/api/tutor` fails, the student sees a blank board forever. | `session/page.tsx` | Reliability |
| Gemini model is `gemini-2.5-flash` -- confirm this is the intended model for production quality vs. cost tradeoff | `route.ts` line 231 | Product decision |

---

## Summary for the Team

Priyansh, the core idea is right and the canvas execution is genuinely good. But right now this is an engineer's prototype, not a student's product. The five changes above -- real TTS, pre-session flow, mobile canvas, interactive checkpoints, and tutor identity -- would transform this from a tech demo into something a Class 10 student would actually want to come back to.

The biggest risk is voice quality. If a student's first experience is a robotic browser voice mispronouncing "quadratic," they will never open it again. Fix that first.

-- Kavya, Priya, Vikram
