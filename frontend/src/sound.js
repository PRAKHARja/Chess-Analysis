// Subtle Web Audio API synthesizer for authentic chess SFX (zero external audio files)
let audioCtx = null;
let soundEnabled = true;

export function setSoundEnabled(v) {
  soundEnabled = Boolean(v);
}

export function isSoundEnabled() {
  return soundEnabled;
}

function getCtx() {
  if (!soundEnabled) return null;
  if (!audioCtx) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    audioCtx = new AudioContext();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, duration, type = 'sine', volume = 0.08, endFreq = null, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== null) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function playNoiseBurst(duration, filterFreq, volume = 0.09, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.28));
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = filterFreq;
  filter.Q.value = 1.6;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
}

export function playMoveSound({ isCapture, isCastle, isCheck, isCheckmate, classification } = {}) {
  if (!soundEnabled) return;
  if (isCheckmate) {
    playTone(392, 0.22, 'triangle', 0.09, 392, 0);
    playTone(523.25, 0.26, 'triangle', 0.09, 523.25, 0.09);
    playTone(659.25, 0.45, 'triangle', 0.09, 659.25, 0.19);
    return;
  }
  if (isCapture) {
    playNoiseBurst(0.065, 1100, 0.13);
    playTone(210, 0.07, 'triangle', 0.08, 95);
  } else if (isCastle) {
    playNoiseBurst(0.045, 700, 0.09, 0);
    playTone(170, 0.05, 'sine', 0.07, 110, 0);
    playNoiseBurst(0.045, 760, 0.1, 0.09);
    playTone(190, 0.05, 'sine', 0.07, 120, 0.09);
  } else {
    playNoiseBurst(0.045, 620, 0.085);
    playTone(165, 0.045, 'sine', 0.07, 105);
  }

  if (isCheck) {
    playTone(740, 0.14, 'triangle', 0.055, 620, 0.03);
  } else if (classification === 'brilliant') {
    playTone(784, 0.14, 'sine', 0.06, 784, 0.05);
    playTone(1046.5, 0.24, 'sine', 0.065, 1046.5, 0.12);
  } else if (classification === 'blunder') {
    playTone(165, 0.18, 'sawtooth', 0.03, 98, 0.04);
  }
}

export function playRetryFeedback(correct) {
  if (!soundEnabled) return;
  if (correct) {
    playTone(523.25, 0.12, 'triangle', 0.08, 523.25, 0);
    playTone(659.25, 0.2, 'triangle', 0.08, 659.25, 0.09);
  } else {
    playTone(220, 0.14, 'triangle', 0.07, 165, 0);
  }
}
