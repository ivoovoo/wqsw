import type { MusicCompositionResult } from '../types';

function writeWavString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i += 1) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export function renderCompositionToWavBlob(comp: MusicCompositionResult): Blob {
  const sampleRate = 22050;
  const steps = Math.max(comp.melodyHz.length, 16);
  const stepDur = 60 / comp.bpm / 2; // eighth-note grid
  const loops = 2;
  const totalSec = steps * stepDur * loops + 0.5;
  const totalSamples = Math.floor(sampleRate * totalSec);
  const buffer = new Float32Array(totalSamples);

  for (let loop = 0; loop < loops; loop += 1) {
    for (let s = 0; s < steps; s += 1) {
      const startTime = (loop * steps + s) * stepDur;
      const startIdx = Math.floor(startTime * sampleRate);
      const durSamples = Math.floor(stepDur * 0.95 * sampleRate);
      const melFreq = comp.melodyHz[s % comp.melodyHz.length] || 440;
      const bassFreq = comp.bassHz[s % comp.bassHz.length] || 110;
      const drum = comp.drumPattern[s % comp.drumPattern.length] || 0;

      for (let i = 0; i < durSamples; i += 1) {
        const idx = startIdx + i;
        if (idx >= totalSamples) break;
        const t = i / sampleRate;
        const env = Math.min(1, t / 0.015) * Math.exp(-t * 4.2);
        const bassEnv = Math.min(1, t / 0.01) * Math.exp(-t * 3.0);

        const lead =
          (Math.sin(2 * Math.PI * melFreq * t) * 0.65 +
            Math.sin(2 * Math.PI * melFreq * 2 * t) * 0.15) *
          env *
          0.26;
        const bass = Math.sin(2 * Math.PI * bassFreq * t) * bassEnv * 0.28;

        let perc = 0;
        if (drum === 1 && t < 0.14) {
          const kickFreq = 130 * Math.exp(-t * 28) + 42;
          perc = Math.sin(2 * Math.PI * kickFreq * t) * Math.exp(-t * 18) * 0.34;
        } else if (drum === 2 && t < 0.12) {
          const noise = Math.sin(i * 12.9898) * 43758.5453;
          const rand = (noise - Math.floor(noise)) * 2 - 1;
          perc = rand * Math.exp(-t * 24) * 0.16;
        } else if (drum === 3 && t < 0.05) {
          const noise = Math.sin(i * 78.233) * 43758.5453;
          const rand = (noise - Math.floor(noise)) * 2 - 1;
          perc = rand * Math.exp(-t * 45) * 0.08;
        }

        buffer[idx] = Math.max(-0.95, Math.min(0.95, buffer[idx] + lead + bass + perc));
      }
    }
  }

  const wavBuffer = new ArrayBuffer(44 + totalSamples * 2);
  const view = new DataView(wavBuffer);
  writeWavString(view, 0, 'RIFF');
  view.setUint32(4, 36 + totalSamples * 2, true);
  writeWavString(view, 8, 'WAVE');
  writeWavString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeWavString(view, 36, 'data');
  view.setUint32(40, totalSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < totalSamples; i += 1) {
    const sample = Math.max(-1, Math.min(1, buffer[i]));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    offset += 2;
  }

  return new Blob([wavBuffer], { type: 'audio/wav' });
}
