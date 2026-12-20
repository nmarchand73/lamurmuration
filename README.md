# La murmuration

Simulation 3D temps réel d'une murmuration d'étourneaux sansonnets (*Sturnus vulgaris*) avec three.js.

- [01-comportement.md](01-comportement.md) : ce que les observations montrent
- [02-simulation.md](02-simulation.md) : modèle, paramètres, architecture three.js

Recherche faite le 16/12/2026.

**Application en ligne : <https://nmarchand73.github.io/lamurmuration/>** (ordinateur ; installable depuis Chrome, ou Safari « Ajouter au Dock »). Chaque envoi sur `main` lance les tests et la republie (`.github/workflows/pages.yml`).

## Fiabilité des données

| Source | Ce qui a été lu |
|---|---|
| [Ballerini 2008, interaction topologique](https://arxiv.org/abs/0709.1916) | texte du PDF arXiv |
| [Ballerini 2008, étude empirique des vols](https://arxiv.org/abs/0802.1667) | texte du PDF arXiv |
| [Cavagna 2010, corrélations sans échelle](https://arxiv.org/abs/0911.4393) | texte du PDF arXiv |
| [Attanasi 2014, propagation des virages](https://arxiv.org/abs/1303.7097) | prépublication arXiv |
| [Hemelrijk & Hildenbrandt 2011, modèle StarDisplay](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0022479) | article ; tableau des paramètres vérifié à l'écran. Les équations (images) n'ont pas été lues |
| [Goodenough 2017, science participative](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0179277) | article (la fin seulement en résumé automatique) |
| [Storms 2019, fuite face au prédateur](https://link.springer.com/article/10.1007/s00265-018-2609-0) | **non lu** (accès restreint) : seulement des extraits de recherche web |
| [Hildenbrandt 2010, article d'origine du modèle](https://ideas.repec.org/a/oup/beheco/v21y2010i6p1349-1359.html) | résumé seulement |

## Le commentaire

En haut de l'écran, chaque étape (soir, aube, trajet, champs, retour, grande murmuration, coucher, nuit, chasse) a son titre et quelques faits qui défilent (un clic passe au suivant), avec une frise de la journée (`src/story.js`). Case « Explications en haut » dans les réglages. Sources : [01-comportement.md](01-comportement.md), et les fiches [RSPB](https://www.rspb.org.uk/birds-and-wildlife/starling), [BTO](https://www.bto.org/understanding-birds/birdfacts/starling) et [Wikipédia](https://en.wikipedia.org/wiki/Common_starling) pour la biologie (lues le 20/12/2026 ; le sondage à bec ouvert vient d'un résumé automatique de la page).

## Le faucon

Il vient dès qu'on l'appelle (bouton ou touche F), à toute heure : au champ, au départ, pendant le coucher. Seuls les oiseaux en vol le fuient.

Il fixe sa proie par saccades, la tête à l'horizontale quand le corps s'incline ; cligne, crie, respire. La queue s'éventaille pour virer, et à moins de 22 m en piqué il jette ses serres en avant, ouvre le bec et les ailes (`src/falcon.js`). Ces gestes sont une mise en scène : ils n'ont pas été calés sur des mesures.

## Heure et film

Cliquer sur « Cinéma » lance la journée depuis l'aube (sauf si une journée ou un coucher est en cours). L'heure en haut à droite est une estimation pour une journée d'hiver, saison des grands dortoirs : la simulation comprime 8 h → 17 h 45 en six minutes environ (`src/clock.js`).

## Écran d'ambiance

« Plein écran sans fin » joue la journée sans fin en vue Cinéma, sans boutons, en plein écran, écran maintenu allumé : après 25 s de nuit, l'aube suivante. Bouger la souris fait paraître « Quitter la boucle » (ou touches H, Échap).

## Lancer la simulation

```bash
npm install
npm run dev       # puis ouvrir l'adresse affichée (http://localhost:5173 par défaut)
npm run metrics   # mesures hors écran : npm run metrics -- 2000 60
npm test          # les tests clés : vol, forme, voisins répartis (30 000), virage, faucon, journée, ondes
npm run waves     # vitesse des ondes : npm run waves -- <oiseaux> <initiateurs> <tirage>
npm run smoketest # parcours UI Playwright (demande `npx playwright install`)
```

Le modèle de vol reste celui du prototype (voisins topologiques, roulis, faucon), et les virages viennent du dortoir, du vent et du faucon. Les rubans, vides et scissions sont des forces chorégraphiées, qui ne sont plus accessibles depuis l'interface (`p.spectacle`). La simulation tourne dans un worker ; le rendu lit position, vitesse et roulis dans le shader.

Autour du lac, des collines boisées, des montagnes et un arrière-pays planté d'arbres sur environ 2,4 km (arbres simplifiés au loin).

**Journée** (bouton « Toute la journée ») : une journée d'étourneaux en accéléré, en six minutes environ. Le dortoir se vide à l'aube par cinq vagues qui partent dans des directions différentes, chaque bande gagne son champ, fouille l'herbe en faisant passer l'arrière devant, rentre, puis tout le vol fait sa murmuration et se couche. Ce qui est documenté : le départ par vagues rayonnant du dortoir, vu au radar ([Griffiths, « Ring Angels »](https://discovery.ucl.ac.uk/id/eprint/10183870/1/Ring_Angels.pdf), d'après Eastwood et al. 1962), une vitesse d'environ 19 m/s au départ (résumé de la même étude, texte non lu), des trajets de quelques kilomètres à quelques dizaines, l'herbe rase et le « roller feeding » ([RSPB](https://www.rspb.org.uk/birds-and-wildlife/starling), [Wikipédia](https://en.wikipedia.org/wiki/Common_starling)). Ce qui ne l'est pas : les durées sont compressées, les distances réduites à 1 à 1,5 km, le nombre de vagues, leur écart et le temps au champ sont des réglages (`src/config.js`, `day…`), et les bandes ne s'arrêtent pas en route ni sur des fils avant le dortoir. La migration saisonnière n'est pas représentée.

Le décor utilise un ciel photographique de coucher de soleil et des textures de marais de [Poly Haven](https://polyhaven.com), en licence CC0. Les crédits sont dans `public/env/CREDITS.txt`.

Caméra : chaque vue déroule son propre scénario (`src/cinema.js`), qui change avec la scène (vol calme, chasse, coucher, étapes de la journée). On passe d'une vue à l'autre en glissant (`src/director.js`) ; tourner à la souris arrête le scénario jusqu'à ce qu'on rechoisisse la vue (en « Cinéma », jusqu'au plan suivant).

| Vue | Point de vue | Plans en vol calme |
|---|---|---|
| Sol | un observateur à pied sur la berge | guet, jumelles, reflet, sous le vol, lever depuis les roseaux |
| Proche | parmi les oiseaux | trois quarts arrière, travelling, de face, dans le vol, contre-plongée |
| Dessus | la forme du vol sur le paysage | à la verticale, oblique, grue, spirale |
| Faucon | le prédateur | à l'épaule, de trois quarts, piqué, profil serré |
| Oiseau | les yeux d'un étourneau (`src/ride.js`) | devant, le voisin, le couchant, le sol, puis un autre oiseau |
| Cinéma | montage de documentaire en 2,39:1, ouvert au noir | tous, avec contre-jour, longues focales et coupes franches |

Au champ, les plans sont ancrés sur la pâture (sans arbres) : la pose, vue depuis le fond du champ, le ras de l'herbe, le champ entier, puis l'envol vu du côté du lac. Les plans tournés de loin cherchent à la coupe une trouée entre les arbres, et montent au-dessus des cimes s'il n'y en a pas.

Lumière (`src/light.js`) : l'étalonnage dépend du moment (heure dorée, chasse froide, embrasement du coucher, aube, plein jour), du plan et de l'angle avec le soleil. À contre-jour les hautes lumières sont retenues et le soleil laisse un voile dans l'objectif ; soleil dans le dos, les couleurs du paysage sont pleines.

## Inertie de virage

La case **Inertie** ajoute une inertie de virage, d'après Attanasi 2014. Elle est cochée par défaut. Avec elle, un virage lancé par 10 oiseaux se propage à environ 10 à 14 m/s (10 à 20 m/s observés). En contrepartie : l'onde s'atténue dans les grands vols, l'alignement monte à 1,00, le vol reste plus large que haut et l'inclinaison des oiseaux sous l'effet de l'inertie est seulement visuelle. L'échange réciproque entre voisins est une adaptation propre à ce projet.

À un pas de 50 ms, l'inertie disloque le vol : le pas est donc limité à 33 ms quand le calcul ne suit pas.

Au-delà de 1/60 s de pas, un tiers des oiseaux au plus revoit ses voisins à chaque pas : le coût d'un pas reste stable, mais le temps de réaction dépasse les 50 ms de l'article.

## Forme du vol

Les vols réels reconstruits en 3D ([Ballerini 2008](https://arxiv.org/abs/0802.1667), dix vols de 450 à 2 600 oiseaux) ont des proportions épaisseur : largeur : longueur proches de 1 : 2,8 : 5,6, un plan à peu près horizontal qui penche en virage, et des oiseaux plus serrés au bord qu'au centre.

| Oiseaux | Proportions simulées | Plus proche voisin, cœur → bord |
|---|---|---|
| 400 | 1 : 2,5 : 3,7 | 1,03 → 0,94 m |
| 2 000 | 1 : 3 : 5,5 | 1,07 → 0,97 m |
| 30 000 (hors étude) | 1 : 1,9 : 5,6 | 0,91 → 0,92 m (bord pas plus dense) |

En virage, le plan du vol penche à peu près autant que les oiseaux (4 à 5°). Les vols réels penchent davantage en moyenne (environ 20°), parce qu'ils virent plus serré. Surveillé par `test/shape.test.js`.

Ce qui l'obtient (`src/config.js`) :

- **plan des ailes** (`wingPlane`) : chaque oiseau rappelle ses voisins dans le plan de ses ailes, qui s'incline en virage. C'est l'hypothèse avancée par l'étude, mise en force par ce projet ;
- **bord** : au-delà d'une centralité de 0,55 (`criticalCentrality`, 0,35 dans l'article), un oiseau a la cohésion entière et se sépare moins (`edgeSeparation`) ;
- **épaisseur** : rappel d'altitude porté pour moitié sur le centre du vol (`heightShare`), cohésion verticale 1,45 (`flatten`), frein vertical 0,2, inertie de virage plus amortie (`spinDamping` 1,5).

## Virages et battement d'ailes

En moyenne toutes les 9 s, quelques oiseaux d'une extrémité (3 % du vol) changent de cap ; le virage se transmet ensuite de voisin en voisin ([Attanasi 2015](https://arxiv.org/abs/1410.3330), vu en extraits de recherche). Le programme ne fait que désigner les premiers (`turnEvery`, `turnShare`, `turnRate` dans `src/config.js`). Rien pendant une chasse ni les 75 s qui suivent. À 30 000 oiseaux, la forme varie ainsi environ deux fois et demie plus qu'auparavant.

Chaque oiseau alterne des salves de battements et des pauses ([Tobalske 1995](https://doi.org/10.1242/jeb.198.6.1259), étourneau en soufflerie, résumé seul) : plané, le plus fréquent et le plus long, demi-repli, ou bond ailes fermées, plus courant à grande vitesse. Il bat plus longtemps à faible vitesse, sans pause quand il monte, vire sec ou fuit, et ferme les ailes en plongeant. La cadence monte avec la vitesse, [13,3 battements par seconde à 12 m/s](https://arxiv.org/pdf/1503.00166), avec 28 cm d'amplitude en bout d'aile. Les durées des phases, et les seuils de montée, de virage et de plongeon, sont des réglages du projet : voir `src/flight.js`.

## Trous et scissions

Les oiseaux fuient le faucon dès 30 m (`alarmRadius`), avec une force de 16 N au plus près (`fleeForce`) : le vol s'ouvre autour de lui et se coupe parfois en deux. Mesuré sur une chasse à 30 000 : un vide jusqu'à 28 m autour du faucon, le vol scindé 60 % du temps, puis entièrement reformé. Avec peu d'oiseaux, un groupe détaché peut mettre jusqu'à 4 minutes à rentrer. Le faucon approche aussi ses proies moins souvent : 1 à 3 passes à moins de 3 m par chasse, au lieu de 4 ou 5. Ces valeurs sont des réglages du projet, choisis pour l'effet, pas des mesures de terrain.

## Explosion et cordon

Deux figures décrites dans les chasses au faucon ([Storms et al. 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6404399/)).

- **Explosion :** quand le faucon pique vite et d'en haut, les oiseaux à moins de 30 m s'écartent droit de sa trajectoire et ne tiennent presque plus compte de leurs voisins pendant 0,6 s. C'est une règle de chaque oiseau. Mesuré à 8 000 : le nuage des oiseaux proches grossit de 2,3 fois en 1 s, contre 1,7 avec la seule fuite.
- **Cordon :** quand le faucon a coupé le vol en deux, 1 % des oiseaux se répartit entre les deux parties. **C'est une consigne écrite**, pas une figure qui naît des règles entre voisins. Il reste discret : quelques secondes par chasse à 8 000, environ une seconde à 30 000. `cordonShare: 0` le supprime.

Rayons, forces et fréquences sont des réglages du projet.

## Mesures

Le vol compte 30 000 oiseaux, l'ordre de grandeur d'un dortoir d'hiver moyen. Sous l'heure, un compteur dit combien sont en vol, au champ ou au dortoir.

À 30 000 dans Chrome sur un Mac M5 : 60 images/s et 54 à 59 pas de simulation par seconde, machine pourtant chargée par ailleurs. Avec un seul cœur, on tombait à 15 à 26 pas, soit un vol au ralenti (le temps réel en demande 30).

Ce qui le permet :

- la recherche des voisins range les oiseaux case par case en mémoire et saute les cases trop lointaines ;
- à partir de 20 000 oiseaux, elle est répartie sur jusqu'à 4 workers auxiliaires ([src/neighbour-worker.js](src/neighbour-worker.js)). Le vol ne les attend pas : chaque oiseau suit des voisins repérés un pas plus tôt. Aucune mémoire partagée, donc pas d'en-têtes spéciaux à demander à l'hébergeur ;
- au-delà de 40 m, un oiseau est dessiné par une silhouette de 18 sommets au lieu de 62, et ceux qui dorment ne sont pas dessinés.

Les bornes vérifiées par `npm test` (alignement, plus proche voisin, vitesse, plus grand groupe) sont dans [test/behaviour.js](test/behaviour.js).
