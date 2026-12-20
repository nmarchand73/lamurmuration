// L'heure qu'il serait dans la vraie vie : une journée d'hiver (saison des grands dortoirs),
// lever vers 8 h 30, coucher vers 17 h. La simulation la comprime en six minutes environ.
// [début, fin, secondes simulées] ; les durées ont été mesurées sur une journée complète.
const STEPS = {
  aube: [8, 9, 54],
  aller: [9, 9.5, 15],
  champs: [9.5, 15.5, 45],
  retour: [15.5, 16.5, 143],
  soir: [16.5, 17, 45],
  coucher: [17, 17.5, 60],
  nuit: [17.75, 17.75, 1],
  calme: [16.5, 16.5, 1], // hors journée : le crépuscule de la scène d'accueil
};

export function format(hour) {
  const minutes = Math.round((hour * 60) / 5) * 5; // l'estimation ne prétend pas à la minute
  return `≈ ${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}

export function createClock() {
  let step = '', age = 0, shown = STEPS.calme[0];
  return (dt, next) => {
    age = next === step ? age + dt : 0;
    step = next;
    const [from, to, seconds] = STEPS[step];
    const hour = from + (to - from) * Math.min(1, age / seconds);
    // le temps avance en glissant ; il ne recule qu'en repartant de zéro
    shown = hour < shown ? hour : shown + (hour - shown) * Math.min(1, dt * 1.5);
    return format(shown);
  };
}

// « 18 000 en vol · 12 000 au champ » : on ne cite que les lieux occupés
export function formatCensus({ flying, field, roost }) {
  return [[flying, 'en vol'], [field, 'au champ'], [roost, 'au dortoir']]
    .filter(([count]) => count > 0)
    .map(([count, place]) => `${count.toLocaleString('fr-FR')} ${place}`)
    .join(' · ');
}
