/**
 * Audio Transcription API — uses Gemini Flash to transcribe speech
 *
 * POST /api/transcribe
 * Body: FormData with "audio" file (webm/ogg/wav)
 * Returns: { text: "transcribed text" }
 */

import { NextRequest, NextResponse } from 'next/server';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { generateText } from 'ai';

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const audioFile = formData.get('audio') as File | null;

    if (!audioFile) {
      return NextResponse.json({ error: 'No audio file provided' }, { status: 400 });
    }

    const arrayBuffer = await audioFile.arrayBuffer();
    const base64Audio = Buffer.from(arrayBuffer).toString('base64');
    const mediaType = audioFile.type || 'audio/webm';

    const google = createGoogleGenerativeAI({
      apiKey: process.env.GOOGLE_API_KEY!,
    });

    const result = await generateText({
      model: google('gemini-2.5-flash'),
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Transcribe this audio clip exactly. Output ONLY the transcribed text, nothing else. If the audio is silent or unintelligible, output "...".',
            },
            {
              type: 'file',
              data: base64Audio,
              mediaType: mediaType,
            },
          ],
        },
      ],
    });

    const text = result.text?.trim() || '';

    return NextResponse.json({ text });
  } catch (err: unknown) {
    console.error('Transcription error:', err);
    const message = err instanceof Error ? err.message : 'Transcription failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
