// Amazon Polly: turns interviewer text into speech (MP3, base64).
// Voice and engine come from Lambda environment variables so they can change without a redeploy.
// Note: in us-east-2 Polly only offers the "standard" engine; neural/generative voices need another region.
import { PollyClient, SynthesizeSpeechCommand, type Engine, type VoiceId } from '@aws-sdk/client-polly';
import { log, metric } from './util.js';

const polly = new PollyClient({});
const VOICE = (process.env.POLLY_VOICE || 'Matthew') as VoiceId;
const ENGINE = (process.env.POLLY_ENGINE || 'standard') as Engine;

export async function synthesize(text: string): Promise<string> {
  const start = Date.now();
  const attempts: Engine[] = ENGINE === 'standard' ? ['standard'] : [ENGINE, 'standard'];
  for (const engine of attempts) {
    try {
      const out = await polly.send(
        new SynthesizeSpeechCommand({ Text: text, VoiceId: VOICE, Engine: engine, OutputFormat: 'mp3' }),
      );
      const bytes = await out.AudioStream!.transformToByteArray();
      metric('PollyLatency', Date.now() - start);
      return Buffer.from(bytes).toString('base64');
    } catch (err) {
      log('warn', 'polly synthesis failed', { voice: VOICE, engine, error: String(err) });
    }
  }
  throw new Error('Speech synthesis failed');
}
