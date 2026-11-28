// Voice: browser speech recognition (your answers) + interviewer audio (Polly, with a browser fallback).
import { useCallback, useEffect, useRef, useState } from 'react';

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((e: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}

function createRecognition(): Recognition | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

export const speechRecognitionSupported = () => createRecognition() !== null;

/** Live speech-to-text. Keeps listening across pauses until stop() is called. */
export function useSpeechRecognition() {
  const [listening, setListening] = useState(false);
  const [finalText, setFinalText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const wantListening = useRef(false);

  const start = useCallback(() => {
    const rec = createRecognition();
    if (!rec) {
      setError('Speech recognition is not supported in this browser. Use Chrome, or type your answer.');
      return;
    }
    setFinalText('');
    setInterimText('');
    setError(null);
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    rec.onresult = (e) => {
      let interim = '';
      let finalChunk = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalChunk += `${r[0].transcript} `;
        else interim += r[0].transcript;
      }
      if (finalChunk) setFinalText((t) => `${t}${finalChunk}`);
      setInterimText(interim);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed') {
        wantListening.current = false;
        setError('Microphone access was blocked. Allow the microphone, or type your answer.');
      }
    };
    // Chrome stops after a pause; restart automatically while the user is still answering.
    rec.onend = () => {
      if (wantListening.current) {
        try {
          rec.start();
        } catch {
          /* already started */
        }
      } else {
        setListening(false);
      }
    };
    recognition.current = rec;
    wantListening.current = true;
    rec.start();
    setListening(true);
  }, []);

  const stop = useCallback(() => {
    wantListening.current = false;
    recognition.current?.stop();
    setListening(false);
  }, []);

  useEffect(() => () => {
    wantListening.current = false;
    recognition.current?.stop();
  }, []);

  const transcript = `${finalText}${interimText}`.trim();
  return { listening, transcript, error, start, stop, setTranscript: setFinalText };
}

/** Plays the interviewer's voice. Uses Polly audio when available, otherwise the browser's voice. */
export function playInterviewerAudio(base64Mp3: string | null, text: string): Promise<void> {
  return new Promise((resolve) => {
    if (base64Mp3) {
      const audio = new Audio(`data:audio/mpeg;base64,${base64Mp3}`);
      audio.onended = () => resolve();
      audio.onerror = () => resolve();
      audio.play().catch(() => speakWithBrowser(text).then(resolve));
      return;
    }
    speakWithBrowser(text).then(resolve);
  });
}

function speakWithBrowser(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return resolve();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1;
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  });
}

export function stopInterviewerAudio() {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}
