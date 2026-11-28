// Amazon Polly: turns interviewer text into natural speech (MP3, base64).
import { PollyClient, SynthesizeSpeechCommand, type Engine } from '@aws-sdk/client-polly';
import { log, metric } from './util.js';

const polly = new PollyClient({});

export async function synthesize(text: string): Promise<string> {
  const start = Date.now();
  for (const engine of ['neural', 'standard'] as Engine[]) {
    try {
      const out = await polly.send(
        new SynthesizeSpeechCommand({ Text: text, VoiceId: 'Matthew', Engine: engine, OutputFormat: 'mp3' }),
      );
      const bytes = await out.AudioStream!.transformToByteArray();
      metric('PollyLatency', Date.now() - start);
      return Buffer.from(bytes).toString('base64');
    } catch (err) {
      log('warn', 'polly synthesis failed', { engine, error: String(err) });
    }
  }
  throw new Error('Speech synthesis failed');
}
