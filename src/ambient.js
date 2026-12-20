// « Plein écran sans fin » : la journée recommence sans fin, sans boutons, écran maintenu allumé.
// Et, dès que l'interface est cachée, la souris fait paraître un bouton pour en sortir.
const NIGHT = 25; // s entre le dernier oiseau couché et l'aube suivante
const SHOW = 3000; // ms d'affichage du bouton après le dernier mouvement

export function createAmbient({ exit, onStart, onStop, dawn }) {
  const button = document.getElementById('reveal');
  let looping = false, night = 0, timer = 0, lock = null, wasFullscreen = false;

  const hidden = () => document.body.classList.contains('ui-hidden');
  const keepAwake = () => navigator.wakeLock?.request('screen').then((l) => {
    if (looping) lock = l;
    else l.release();
  }).catch(() => {}); // refusé : la boucle tourne quand même

  function rest() {
    button.hidden = true;
    document.body.classList.remove('pointing');
  }

  function stop() {
    if (!looping) return;
    looping = false;
    lock?.release();
    lock = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    wasFullscreen = false;
    document.body.classList.remove('looping', 'ui-hidden');
    rest();
    onStop();
  }

  addEventListener('pointermove', () => {
    if (!hidden()) return;
    button.textContent = looping ? 'Quitter la boucle' : 'Afficher les boutons';
    button.hidden = false;
    document.body.classList.add('pointing');
    clearTimeout(timer);
    timer = setTimeout(rest, SHOW);
  });
  button.addEventListener('click', () => {
    if (looping) stop();
    else exit();
    rest();
  });
  // Échap quitte le plein écran sans que la page voie la touche
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) wasFullscreen = true;
    else if (wasFullscreen) stop();
  });
  document.addEventListener('visibilitychange', () => {
    if (looping && !document.hidden) keepAwake(); // le verrou tombe quand l'onglet est masqué
  });

  return {
    get looping() { return looping; },
    stop,
    start() {
      looping = true;
      night = 0;
      onStart();
      document.body.classList.add('looping', 'ui-hidden');
      document.documentElement.requestFullscreen?.().catch(() => {});
      keepAwake();
    },
    update(dt, state) {
      if (!looping) return;
      const asleep = !state.day && state.roost.on && state.roost.landed >= state.n;
      night = asleep ? night + dt : 0;
      if (night > NIGHT) {
        night = 0;
        dawn();
      }
    },
  };
}
