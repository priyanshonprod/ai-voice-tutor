/**
 * Tutor TTS API — Sarvam bulbul:v2
 *
 * POST /api/tutor/tts
 * Body: { text: string }
 * Returns: audio/wav (base64-decoded from Sarvam response)
 *
 * Sarvam returns JSON { audios: [base64_wav] } — we decode and stream bytes.
 */

import { NextRequest } from 'next/server';

export const maxDuration = 30;

const SARVAM_TTS_URL = 'https://api.sarvam.ai/text-to-speech';

/**
 * Respell R-heavy English words for Sarvam bulbul:v2 (vidya speaker).
 * The Indian-English model swallows post-vocalic 'r' — "curved" comes out
 * as "cuhved", "surface" as "suhface". We insert phonetic hints that force
 * a rhotic pronunciation without changing the on-screen text.
 *
 * Whole-word, case-insensitive, boundary-safe. Applied AFTER trim, BEFORE Sarvam.
 */
const RHOTIC_MAP: Record<string, string> = {
  curved:         'curvvd',
  curve:          'curvv',
  curves:         'curvvs',
  surface:        'sur-face',
  surfaces:       'sur-faces',
  circumference:  'ser-cumference',
  perimeter:      'per-rimeter',
  parameter:      'pa-rameter',
  formula:        'for-mula',
  formulas:       'for-mulas',
  cylinder:       'sillinderr',
  cylinders:      'sillinderrs',
  cylindrical:    'silin-drical',
  sphere:         'sfeer',
  spheres:        'sfeers',
  spherical:      'sfer-ical',
  cone:           'kohn',
  cones:          'kohns',
  conical:        'kon-ical',
  radius:         'ray-dius',
  radii:          'ray-dee-eye',
  vertex:         'ver-teks',
  vertices:       'ver-tisees',
  triangle:       'try-angle',
  rectangle:      'rek-tangle',
  rectangular:    'rek-tangular',
  perpendicular:  'per-pendicular',
  chord:          'kord',
  arc:            'ark',
  sector:         'sek-ter',
  tangent:        'tan-jent',
  tangents:       'tan-jents',
  quarter:        'kwor-ter',
  quarters:       'kwor-ters',
  area:           'ay-ria',
  areas:          'ay-rias',
  square:         'skwair',
  squares:        'skwairs',
  meter:          'mee-ter',
  meters:         'mee-ters',
  centimeter:     'centi-mee-ter',
  centimeters:    'centi-mee-ters',
  Pythagorean:    'pi-thag-orian',
};

function respellForSarvam(input: string): string {
  // Build one regex with all keys, case-insensitive, word-boundary
  const keys = Object.keys(RHOTIC_MAP).sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`\\b(${keys.join('|')})\\b`, 'gi');
  return input.replace(pattern, (match) => {
    const key = match.toLowerCase();
    const replacement = RHOTIC_MAP[key];
    if (!replacement) return match;
    // Preserve leading capitalization of the original word
    if (match[0] === match[0].toUpperCase()) {
      return replacement[0].toUpperCase() + replacement.slice(1);
    }
    return replacement;
  });
}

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

    const key = process.env.SARVAM_API_KEY;
    if (!key) {
      return new Response(JSON.stringify({ error: 'SARVAM_API_KEY not set' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Sarvam TTS input cap ~1500 chars per request
    const cleanText = respellForSarvam(text.trim()).slice(0, 1500);

    const res = await fetch(SARVAM_TTS_URL, {
      method: 'POST',
      headers: {
        'api-subscription-key': key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: cleanText,
        target_language_code: 'en-IN',
        speaker: 'anushka',
        model: 'bulbul:v2',
        pitch: -0.05,
        pace: 0.95,
        loudness: 1.2,
        speech_sample_rate: 22050,
        enable_preprocessing: true,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error('Sarvam TTS failed:', res.status, errText);
      return new Response(JSON.stringify({ error: 'Sarvam TTS failed', status: res.status, detail: errText }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const data = await res.json();
    const b64 = Array.isArray(data?.audios) ? data.audios[0] : null;
    if (!b64) {
      return new Response(JSON.stringify({ error: 'Sarvam returned no audio' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const audioBytes = Buffer.from(b64, 'base64');
    return new Response(audioBytes, {
      headers: {
        'Content-Type': 'audio/wav',
        'Cache-Control': 'no-store',
        'Content-Length': String(audioBytes.length),
      },
    });
  } catch (err) {
    console.error('TTS route error:', err);
    return new Response(JSON.stringify({ error: 'TTS failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
