import { audioCtx, outputNode } from './audio';

/** Records sound while you play: the piano through the microphone, Pianist's own sound, or both. */
export type CaptureSource = 'mic' | 'app' | 'both';

let mic: MediaStream | null = null;

async function openMic(): Promise<MediaStream> {
  if (mic?.getAudioTracks().some((t) => t.readyState === 'live')) return mic;
  mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  return mic;
}

/** Lets go of the microphone (the browser's recording light goes out). */
export function releaseCaptureMic(): void {
  mic?.getTracks().forEach((t) => t.stop());
  mic = null;
}

export interface Capture {
  startedAt: number;
  stop: () => Promise<Blob | null>;
  cancel: () => void;
}

export const canCapture = (): boolean => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

export async function startCapture(source: CaptureSource): Promise<Capture> {
  const ctx = audioCtx();
  const dest = ctx.createMediaStreamDestination();
  const nodes: AudioNode[] = [];
  if (source !== 'app') {
    const node = ctx.createMediaStreamSource(await openMic());
    node.connect(dest);
    nodes.push(node);
  }
  const out = outputNode();
  if (source !== 'mic') out.connect(dest);
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(dest.stream, { ...(type && { mimeType: type }), audioBitsPerSecond: 128000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start(1000);
  let over = false;
  const end = () => {
    over = true;
    nodes.forEach((n) => n.disconnect());
    if (source !== 'mic') out.disconnect(dest);
  };
  return {
    startedAt: performance.now(),
    stop: () =>
      new Promise((resolve) => {
        if (over) return resolve(null);
        rec.onstop = () => {
          end();
          resolve(chunks.length ? new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' }) : null);
        };
        rec.stop();
      }),
    cancel: () => {
      if (over) return;
      rec.onstop = null;
      rec.stop();
      end();
    },
  };
}
