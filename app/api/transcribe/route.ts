/**
 * Audio Transcription API — Sarvam saarika:v2.5
 *
 * POST /api/transcribe
 * Body: FormData with "audio" file (webm/ogg/wav)
 * Returns: { text: "transcribed text" }
 *
 * Sarvam accepts multipart with `file` + `model` + `language_code`. Handles
 * Hindi + English (Hinglish) natively — set language_code=unknown to auto-detect.
 */

import { NextRequest, NextResponse } from 'next/server';

export const maxDuration = 30;

const SARVAM_STT_URL = 'https://api.sarvam.ai/speech-to-text';

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const audioFile = formData.get('audio') as File | null;

    if (!audioFile) {
      return NextResponse.json({ error: 'No audio file provided' }, { status: 400 });
    }

    const key = process.env.SARVAM_API_KEY;
    if (!key) {
      return NextResponse.json({ error: 'SARVAM_API_KEY not set' }, { status: 503 });
    }

    // Sarvam rejects "audio/webm;codecs=opus" — strip the codec parameter
    // and re-wrap the file with a normalized MIME type.
    const rawType = audioFile.type || 'audio/webm';
    const normalizedType = rawType.split(';')[0].trim() || 'audio/webm';
    const buf = await audioFile.arrayBuffer();
    const normalizedFile = new File([buf], audioFile.name || 'recording.webm', { type: normalizedType });

    const fd = new FormData();
    fd.append('file', normalizedFile, normalizedFile.name);
    fd.append('model', 'saarika:v2.5');
    fd.append('language_code', 'unknown');

    const res = await fetch(SARVAM_STT_URL, {
      method: 'POST',
      headers: { 'api-subscription-key': key },
      body: fd,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error('Sarvam STT failed:', res.status, errText);
      return NextResponse.json({ error: 'Sarvam STT failed', status: res.status, detail: errText }, { status: 502 });
    }

    const data = await res.json();
    const text = (data?.transcript || '').trim();

    return NextResponse.json({ text });
  } catch (err: unknown) {
    console.error('Transcription error:', err);
    const message = err instanceof Error ? err.message : 'Transcription failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
