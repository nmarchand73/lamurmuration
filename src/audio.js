// Musique (crédits dans public/audio) et paysage sonore procédural : vent, bruissement
// d'ailes, appels lointains. Rien ne démarre avant un geste de l'utilisateur.
const MUSIC_VOLUME = 0.55;

function noiseBuffer(ctx, seconds = 2) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    last = last * 0.96 + white * 0.04;
    data[i] = last;
  }
  return buffer;
}

export function createSoundscape() {
  let ctx = null;
  let master = null;
  let windGain = null;
  let wingGain = null;
  let enabled = true;
  let nextChirp = 0;
  let musicOn = true;
  const music = new Audio('/audio/gymnopedie.mp3');
  music.loop = true;
  music.volume = 0;

  // lecture avec fondu d'entrée, silence si le son ou la musique est coupé
  function applyMusic() {
    if (!ctx) return;
    if (!enabled || !musicOn) {
      music.pause();
      music.volume = 0;
    } else if (music.paused) {
      music.play().catch((error) => console.warn('musique indisponible :', error.message));
    }
  }

  function unlock() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.0;
    master.connect(ctx.destination);

    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer(ctx, 3);
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.7;
    windGain = ctx.createGain();
    windGain.gain.value = 0.18;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    windSrc.start();

    const wingSrc = ctx.createBufferSource();
    wingSrc.buffer = noiseBuffer(ctx, 2);
    wingSrc.loop = true;
    const wingFilter = ctx.createBiquadFilter();
    wingFilter.type = 'highpass';
    wingFilter.frequency.value = 1400;
    wingGain = ctx.createGain();
    wingGain.gain.value = 0.04;
    wingSrc.connect(wingFilter);
    wingFilter.connect(wingGain);
    wingGain.connect(master);
    wingSrc.start();

    master.gain.linearRampToValueAtTime(enabled ? 0.55 : 0, ctx.currentTime + 1.2);
    applyMusic();
  }

  function chirp() {
    if (!ctx || !enabled) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const f = 1800 + Math.random() * 1400;
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * (0.7 + Math.random() * 0.5), t + 0.12);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.035, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  return {
    unlock,
    get enabled() { return enabled; },
    get music() { return { playing: !music.paused, time: music.currentTime, volume: music.volume }; },
    setEnabled(value) {
      enabled = value;
      applyMusic();
      if (master && ctx) {
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.linearRampToValueAtTime(enabled ? 0.55 : 0, ctx.currentTime + 0.25);
      }
    },
    setMusic(value) {
      musicOn = value;
      applyMusic();
    },
    update({ birds, wind, paused, time }) {
      if (!music.paused) music.volume = Math.min(MUSIC_VOLUME, music.volume + 0.002);
      if (!ctx || !windGain || !wingGain) return;
      const density = Math.min(1, birds / 16000);
      // le vent et les ailes restent en retrait sous la musique
      windGain.gain.value = (0.08 + wind * 0.16) * (musicOn ? 0.5 : 1);
      wingGain.gain.value = paused ? 0.008 : 0.02 + density * 0.05;
      if (!paused && time > nextChirp) {
        if (Math.random() < 0.55) chirp();
        nextChirp = time + 1.8 + Math.random() * 3.4;
      }
    },
  };
}
