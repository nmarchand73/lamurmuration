// Le commentaire du film : à chaque étape un titre et quelques faits, tirés des sources du projet
// (01-comportement.md et README). Ce qui vient d'un modèle ou reste une hypothèse le dit.
const READ = 12; // s de lecture par texte ; un clic passe au suivant

export const CHAPTERS = {
  calme: ['Le ballet du soir', [
    'De novembre à février, au coucher du soleil, les étourneaux tournoient avant de se poser : 26 minutes en moyenne au Royaume-Uni.',
    'Pas de chef. Chaque oiseau suit ses 6 ou 7 plus proches voisins, quelle que soit leur distance : la forme naît de ces seuls liens.',
    'Un virage lancé par quelques oiseaux traverse le vol à 10 ou 20 m/s, presque sans s’affaiblir. L’information va plus vite que le groupe.',
    'Un étourneau mesure environ 20 cm et pèse 85 g. Son plus proche voisin vole à 0,7 à 1,5 m de lui.',
    'Le vol n’est pas une boule : il est mince comme une galette, et plus dense sur ses bords qu’au centre.',
  ]],
  faucon: ['Le faucon pèlerin', [
    'Il prend de la hauteur, pique, puis remonte sur son élan. Le vol se creuse, s’étire, parfois se coupe en deux.',
    'Les bandes sombres qui fuient le rapace sont surtout un effet de vue : les oiseaux basculent et montrent davantage leurs ailes, selon les modèles.',
    'Des rapaces sont signalés dans près de 30 % des murmurations. Voler par milliers serait d’abord une défense.',
    'L’étourneau se défend aussi par la voix : son larynx d’oiseau, la syrinx, produit des sons qui déroutent les prédateurs.',
  ]],
  aube: ['L’aube au dortoir', [
    'Le dortoir ne part pas d’un bloc : il se vide par vagues successives, dans toutes les directions.',
    'Au radar, ces départs dessinent des anneaux qui s’élargissent : les « anges en anneau », longtemps restés un mystère.',
    'En hiver, leur plumage sombre aux reflets verts et violets est piqueté de blanc.',
    'Les grands dortoirs peuvent dépasser le million d’oiseaux, grossis en hiver par des migrateurs venus du nord de l’Europe.',
  ]],
  aller: ['En route vers les champs', [
    'Chaque bande gagne ses pâtures, à quelques kilomètres ou quelques dizaines du dortoir.',
    'Au départ, on les a mesurés au radar à environ 19 m/s, près de 70 km/h.',
    'Les étourneaux britanniques sont là toute l’année ; l’hiver, ceux de Scandinavie les rejoignent.',
  ]],
  champs: ['Le repas dans l’herbe rase', [
    'Leur mets préféré : les larves de tipules (les « cousins ») et les vers, cachés sous l’herbe courte.',
    'Ils plantent le bec fermé dans la terre puis l’ouvrent, ce qui écarte le sol et découvre les proies.',
    'Ceux de l’arrière sautent devant les autres : la troupe avance comme si elle roulait sur le champ.',
    'L’herbe rase compte : ils y attrapent plus de proies. Ils mangent aussi des graines et des fruits.',
    'Ce sont de grands imitateurs : sonnerie de téléphone, sirène, cri du courlis… Leur répertoire surprend.',
  ]],
  retour: ['Le retour au dortoir', [
    'En fin d’après-midi, les bandes reviennent de tous les horizons vers la même roselière.',
    'Ils choisissent des abris à l’écart : roselières, marais côtiers, et jusqu’aux jetées en bord de mer.',
    'Leur bec est noir en hiver et devient jaune à la belle saison.',
  ]],
  soir: ['La grande murmuration', [
    'Tous réunis, ils tournoient au-dessus des roseaux avant de s’y poser.',
    'En Grande-Bretagne, ces vols comptent environ 30 000 oiseaux en moyenne, et jusqu’à 750 000.',
    'On a longtemps cru qu’ils lisaient dans les pensées les uns des autres. Leur secret : des réflexes très rapides.',
    'Les vols grossissent d’octobre à début février, puis diminuent jusqu’en mars.',
    'Le spectacle se raréfie : au Royaume-Uni, l’espèce a perdu plus de la moitié de ses effectifs depuis 1995.',
  ]],
  coucher: ['Le coucher', [
    'Le vol se vide par paquets : les oiseaux plongent dans les roseaux.',
    'Au-dessus d’un grand dortoir, le bruit des ailes rappelle celui des vagues qui se brisent.',
    'Dormir à des milliers offrirait un peu de chaleur, et beaucoup d’yeux pour guetter.',
  ]],
  nuit: ['La nuit', [
    'Serrés dans les roseaux, au-dessus de l’eau, ils attendent l’aube.',
    'Un étourneau adulte vit en moyenne cinq ans. Le record connu, grâce aux bagues, est de 17 ans.',
  ]],
};

// les étapes d'une journée, pour la frise
export const DAY = ['aube', 'aller', 'champs', 'retour', 'soir', 'coucher', 'nuit'];

export function createStory(root) {
  const title = root.querySelector('#subtitle');
  const text = root.querySelector('#caption');
  const frieze = root.querySelector('#frieze');
  const count = root.querySelector('#count');
  const marks = DAY.map((step) => {
    const mark = document.createElement('i');
    mark.title = CHAPTERS[step][0];
    frieze.append(mark);
    return mark;
  });
  let chapter = '', age = 0, line = 0, day = false;

  function show() {
    title.textContent = CHAPTERS[chapter][0];
    text.textContent = CHAPTERS[chapter][1][line];
    const total = CHAPTERS[chapter][1].length;
    count.textContent = total > 1 ? `${line + 1}/${total}` : '';
    // relance le fondu d'entrée
    text.classList.remove('enter');
    void text.offsetWidth;
    text.classList.add('enter');
  }

  root.addEventListener('click', () => { age = READ + 1; });

  // moment : l'étape en cours ; inDay : une journée se déroule (ou vient de finir)
  return (dt, moment, hunting, inDay) => {
    const next = hunting ? 'faucon' : moment;
    day = moment === 'calme' ? false : day || inDay;
    frieze.hidden = !day;
    const at = DAY.indexOf(moment);
    marks.forEach((mark, i) => mark.className = i < at ? 'done' : i === at ? 'now' : '');
    age += dt;
    if (next !== chapter) {
      chapter = next;
      line = 0;
    } else if (age > READ && CHAPTERS[chapter][1].length > 1) {
      line = (line + 1) % CHAPTERS[chapter][1].length;
    } else return;
    age = 0;
    show();
  };
}
