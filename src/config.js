// Valeurs « article » : Hemelrijk & Hildenbrandt 2011, tableau 1.
// Valeurs « réglage » : choisies pour ce prototype (voir 02-simulation.md).
// vitesse d'onde visée quand l'inertie de virage est activée (m/s)
export const INERTIA_WAVE_SPEED = 12;

export const PARAMS = {
  // article
  cruiseSpeed: 10, // m/s
  mass: 0.08, // kg
  speedTau: 1, // s
  reactionTime: 0.05, // s
  neighbours: 7, // n_c = 6,5 arrondi
  hardRadius: 0.2, // m
  separationRadius: 4, // m
  sigma: 1.37, // m
  blindAngle: 45, // demi-angle mort arrière, degrés
  alignWeight: 0.5, // N
  cohesionWeight: 1, // N
  noiseWeight: 0.02, // N
  roostH: 0.01, // N/m
  roostV: 0.2, // N
  // réglage
  roostRadius: 96, // m (150 dans l'article ; assez large pour laisser le vol se tordre)
  separationWeight: 1, // N
  separationGain: 3, // la séparation effective vaut separationWeight × separationGain
  noiseGain: 5, // le bruit effectif vaut noiseWeight × noiseGain
  rollInRate: 10, // 1/s
  rollOutRate: 4, // 1/s
  maxRoll: 75, // degrés
  roostHeight: 46, // m
  // forme du vol : réglés pour approcher les proportions observées (voir test/shape.test.js)
  flatten: 1.45, // poids de la cohésion verticale (1 = comme à l'horizontale)
  criticalCentrality: 0.55, // au-delà, un oiseau est « au bord » (0,35 dans l'article)
  edgeSeparation: 0.45, // séparation des oiseaux du bord : ils se serrent davantage
  wingPlane: 0.5, // rappel des voisins dans le plan des ailes, qui penche en virage
  verticalDamping: 0.2, // 1/s, frein sur les montées et descentes
  heightShare: 0.5, // part du rappel d'altitude prise sur l'oiseau, le reste sur le centre du vol
  // vol du faucon : choix du projet, pas des mesures
  falconThrust: 12, // m/s², poussée des battements d'ailes
  falconDrag: 0.01, // 1/m, ailes ouvertes (≈ 35 m/s au plus en palier)
  falconDiveDrag: 0.0032, // 1/m, ailes repliées (piqué limité à 55 m/s)
  falconAccel: 60, // m/s², limite de virage du faucon
  falconHeight: 65, // m au-dessus de la cible avant de piquer
  huntTime: 30, // s, durée d'une chasse
  // coucher du soir : réglages du projet, pas des mesures
  roostInterval: 0.8, // s entre deux paquets qui plongent
  roostShare: 0.02, // part du vol dans chaque paquet
  roostSpeed: 15, // m/s en approche
  // ondes sombres (Hemelrijk 2015 : un coup de roulis recopié de voisin en voisin)
  waveDelay: 0.1, // s avant d'imiter un voisin ; règle la vitesse de l'onde
  waveDuration: 0.8, // s, roulis aller et retour ; règle l'épaisseur de la bande
  waveRefractory: 2.5, // s avant de pouvoir recommencer : l'onde ne revient pas en arrière
  waveCalm: 8, // s en moyenne entre deux ondes sans faucon ; 0 les supprime
  alarmRadius: 30, // m, distance à laquelle on fuit le faucon
  // virages spontanés
  turnEvery: 9, // s en moyenne entre deux virages ; 0 les supprime
  turnShare: 0.03, // part du vol qui lance le virage
  turnRate: 2, // rad/s imposés aux initiateurs
  turnTime: 1, // s
  splitShare: 0, // part des virages lancés par les deux bouts en sens contraires
  fleeForce: 16, // N, fuite au plus près du faucon
  // explosion : le faucon pique vite, d'en haut, tout près ; réglages du projet
  flashRadius: 30, // m ; 0 la supprime
  flashSpeed: 28, // m/s du faucon
  flashForce: 6, // N, écart à la trajectoire du faucon
  // cordon : quand le faucon a scindé le vol, quelques oiseaux tendent un fil entre les deux
  // parties. Consigne écrite, pas une règle entre voisins ; réglages du projet
  cordonShare: 0.01, // part du vol qui forme le fil ; 0 le supprime
  cordonTime: 12, // s avant de relâcher le fil
  cordonForce: 0.8, // N au plus, rappel vers sa place dans le fil
  spectacle: false, // formes chorégraphiées (ruban, vide, scission)
  waveSpeed: INERTIA_WAVE_SPEED, // inertie de virage (case « Inertie ») ; 0 = sans
  spinDamping: 1.5, // 1/s, amortissement du taux de virage
  spinDampingAlarm: 4, // 1/s, pendant et juste après une fuite
  speedScale: 1, // multiplicateur de la vitesse de croisière
  cruiseSpread: 0.04, // écart des vitesses de croisière entre oiseaux (0,04 = ± 2 %)
  envelopePull: 0.01, // N/m, rappel vers le centre pour les oiseaux égarés loin du vol
  envelopeMax: 0.18, // N
  wind: 0.35, // intensité du vent (0 = calme)
  pointerRadius: 26, // m
  pointerStrength: 1.4, // N, écartement doux au passage du pointeur
  roostWander: 34, // m, dérive lente du dortoir
  // journée complète, en accéléré (schéma documenté, durées et distances réduites : voir README)
  dayWaves: 5, // vagues de départ à l'aube, chacune vers son champ
  dayWaveGap: 9, // s entre deux vagues
  dayFeed: 45, // s au champ
  dayShow: 45, // s de murmuration une fois tout le monde rentré
  travelSpeed: 17, // m/s en trajet (environ 19 m/s mesurés au radar au départ du dortoir)
  travelForce: 0.17, // N, force qui fait virer vers la destination
};
