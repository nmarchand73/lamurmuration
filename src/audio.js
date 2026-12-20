// Musique et cris d'étourneaux enregistrés (crédits dans public/audio), vent, bruissement
// d'ailes et sifflement du faucon synthétisés. Rien ne démarre avant un geste de l'utilisateur.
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
  let nextCall = 0;
  let chatter = null; // jacassement en boucle
  let call = null; // cri isolé
  let whistle = null;
  let whistleLevel = 0;
  let musicOn = true;
  const music = new Audio(`${import.meta.env.BASE_URL}audio/gymnopedie.mp3`);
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

    whistle = createWhistle();
    loadBirds().catch((error) => console.warn('cris indisponibles :', error.message));
    master.gain.linearRampToValueAtTime(enabled ? 0.55 : 0, ctx.currentTime + 1.2);
    applyMusic();
  }

  // enregistrements décodés, ramenés au même niveau sans modifier les fichiers
  async function loadCall(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} : ${response.status}`);
    const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
    const data = buffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < data.length; i += 16) sum += data[i] ** 2;
    const level = Math.min(8, 0.08 / (Math.sqrt(sum / (data.length / 16)) || 1));
    return { buffer, level };
  }

  function play({ buffer, level }, { loop = false, gain = 1, rate = 1, offset = 0, duration }) {
    const source = ctx.createBufferSource();
    const volume = ctx.createGain();
    source.buffer = buffer;
    source.loop = loop;
    source.playbackRate.value = rate;
    volume.gain.value = gain * level;
    source.connect(volume);
    volume.connect(master);
    source.start(0, offset, duration);
    return volume;
  }

  async function loadBirds() {
    const [group, single] = await Promise.all([
      loadCall(`${import.meta.env.BASE_URL}audio/etourneaux-groupe.mp3`),
      loadCall(`${import.meta.env.BASE_URL}audio/etourneau-cri.mp3`),
    ]);
    chatter = { gain: play(group, { loop: true, gain: 0 }).gain, level: group.level };
    call = single;
  }

  // sifflement de l'air autour du faucon qui pique : un souffle filtré, d'autant plus aigu qu'il va vite
  function createWhistle() {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx, 2);
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 9;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start();
    return { frequency: filter.frequency, gain: gain.gain };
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
    get effects() { return { calls: chatter !== null && call !== null, whistle: whistleLevel }; },
    // roosting : part des oiseaux posés ; falcon : { speed, fold, distance } ou null
    update({ birds, wind, paused, time, roosting = 0, falcon = null }) {
      if (!music.paused) music.volume = Math.min(MUSIC_VOLUME, music.volume + 0.002);
      if (!ctx || !windGain || !wingGain) return;
      const density = Math.min(1, birds / 16000);
      // le vent et les ailes restent en retrait sous la musique
      windGain.gain.value = (0.08 + wind * 0.16) * (musicOn ? 0.5 : 1);
      wingGain.gain.value = paused ? 0.008 : 0.02 + density * 0.05;
      // le dortoir est bruyant : le jacassement monte à mesure que les oiseaux se posent
      if (chatter) {
        const loud = paused ? 0.02 : 0.05 + roosting * 0.35;
        chatter.gain.setTargetAtTime(loud * chatter.level, ctx.currentTime, 0.5);
      }
      if (call && enabled && !paused && roosting < 0.95 && time > nextCall) {
        play(call, {
          gain: 0.09 + Math.random() * 0.09,
          rate: 0.92 + Math.random() * 0.16,
          offset: Math.random() * (call.buffer.duration - 1.2),
          duration: 1.2,
        });
        nextCall = time + 2.5 + Math.random() * 4;
      }
      whistleLevel = 0;
      if (falcon && !paused) {
        const fast = Math.min(1, Math.max(0, (falcon.speed - 18) / 18));
        const near = 1 / (1 + (falcon.distance / 60) ** 2);
        whistleLevel = fast * (0.3 + 0.7 * falcon.fold) * near * 1.6;
        whistle.frequency.setTargetAtTime(600 + fast * 1900, ctx.currentTime, 0.08);
      }
      whistle.gain.setTargetAtTime(whistleLevel, ctx.currentTime, 0.12);
    },
  };
}
