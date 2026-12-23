import { audioCtx } from './audio';

/** Listens for claps and taps: sudden loud moments on the microphone. Returns a stop function. */
export async function listenForClaps(onClap: (time: number) => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
  const ctx = audioCtx();
  const src = ctx.createMediaStreamSource(stream);
  // Claps are bright; cutting the lows ignores rumble and voices.
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1200;
  const an = ctx.createAnalyser();
  an.fftSize = 4096;
  src.connect(hp).connect(an);
  const buf = new Float32Array(an.fftSize);
  let seen = ctx.currentTime;
  let last = -1e9;
  let floor = 0.01;
  const timer = window.setInterval(() => {
    const now = ctx.currentTime;
    const at = performance.now();
    const fresh = Math.min(buf.length, Math.round((now - seen) * ctx.sampleRate));
    seen = now;
    if (fresh <= 0) return;
    an.getFloatTimeDomainData(buf);
    const step = Math.round(ctx.sampleRate / 500); // 2 ms
    for (let i = buf.length - fresh; i < buf.length; i += step) {
      let peak = 0;
      for (let k = i; k < Math.min(buf.length, i + step); k++) peak = Math.max(peak, Math.abs(buf[k]));
      const t = at - ((buf.length - i) / ctx.sampleRate) * 1000;
      if (peak > Math.max(0.06, floor * 6) && t - last > 90) {
        last = t;
        onClap(t);
      }
      floor = floor * 0.995 + Math.min(peak, 0.05) * 0.005;
    }
  }, 20);
  return () => {
    window.clearInterval(timer);
    src.disconnect();
    stream.getTracks().forEach((t) => t.stop());
  };
}
