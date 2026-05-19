/**
 * Tutor TTS API — streams audio directly from Deepgram to browser
 *
 * POST /api/tutor/tts
 * Body: { text: string }
 * Returns: audio/mpeg stream (piped directly, no buffering)
 *
 * Streaming means first audio bytes arrive in ~90ms instead of ~1500ms
 */

import { NextRequest } from 'next/server';

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const text = body?.text;

    if (!text || typeof text !== 'string' || text.trim().length === 0) {
      return new Response(JSON.stringify({ error: 'Missing text' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const cleanText = text.trim().slice(0, 4000);

    // --- Deepgram Aura-2: pipe stream directly to browser ---
    const deepgramKey = process.env.DEEPGRAM_API_KEY;
    if (deepgramKey) {
      const dgRes = await fetch('https://api.deepgram.com/v1/speak?model=aura-2-thalia-en', {
        method: 'POST',
        headers: {
          Authorization: `Token ${deepgramKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text: cleanText }),
      });

      if (dgRes.ok && dgRes.body) {
        // Pipe Deepgram's response stream straight to the client — zero buffering
        return new Response(dgRes.body, {
          headers: {
            'Content-Type': dgRes.headers.get('Content-Type') || 'audio/mpeg',
            'Cache-Control': 'no-store',
            'Transfer-Encoding': 'chunked',
          },
        });
      }

      const errText = await dgRes.text().catch(() => '');
      console.error('Deepgram TTS failed:', dgRes.status, errText);
    }

    // --- Fallback: OpenAI TTS (also streamed) ---
    const openaiKey = process.env.OPENAI_API_KEY;
    if (openaiKey) {
      const oaiRes = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openaiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'tts-1',
          input: cleanText,
          voice: 'nova',
          response_format: 'mp3',
          speed: 0.95,
          stream: true,
        }),
      });

      if (oaiRes.ok && oaiRes.body) {
        return new Response(oaiRes.body, {
          headers: {
            'Content-Type': 'audio/mpeg',
            'Cache-Control': 'no-store',
            'Transfer-Encoding': 'chunked',
          },
        });
      }
      console.error('OpenAI TTS failed:', oaiRes.status, await oaiRes.text().catch(() => ''));
    }

    return new Response(
      JSON.stringify({ error: 'No TTS provider available. Set DEEPGRAM_API_KEY or OPENAI_API_KEY.' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    );
  } catch (err) {
    console.error('TTS route error:', err);
    return new Response(JSON.stringify({ error: 'TTS failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
