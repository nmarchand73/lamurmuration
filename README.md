# La murmuration

Simulation 3D temps réel d'une murmuration d'étourneaux sansonnets (*Sturnus vulgaris*) avec three.js.

- [01-comportement.md](01-comportement.md) : ce que les observations montrent
- [02-simulation.md](02-simulation.md) : modèle, paramètres, architecture three.js

Recherche faite le 16/12/2026.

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

## Lancer la simulation

```bash
npm install
npm run dev       # puis ouvrir l'adresse affichée (http://localhost:5173 par défaut)
npm run metrics   # mesures hors écran : npm run metrics -- 2000 60
npm test          # comportement du vol à 2 000 et 16 000 oiseaux
npm run waves     # vitesse des ondes : npm run waves -- <oiseaux> <initiateurs> <tirage>
npm run smoketest # parcours UI Playwright (demande `npx playwright install`)
```

Le modèle de vol reste celui du prototype (voisins topologiques, roulis, faucon), et les virages viennent du dortoir, du vent et du faucon. Les rubans, vides et scissions sont des forces chorégraphiées, actives seulement en mode Spectacle. La simulation tourne dans un worker ; le rendu lit position, vitesse et roulis dans le shader.

Autour du lac, des collines boisées, des montagnes et un arrière-pays planté d'arbres sur environ 2,4 km (arbres simplifiés au loin).

**Journée** (bouton « Journée ») : une journée d'étourneaux en accéléré, en six minutes environ. Le dortoir se vide à l'aube par cinq vagues qui partent dans des directions différentes, chaque bande gagne son champ, fouille l'herbe en faisant passer l'arrière devant, rentre, puis tout le vol fait sa murmuration et se couche. Ce qui est documenté : le départ par vagues rayonnant du dortoir, vu au radar ([Griffiths, « Ring Angels »](https://discovery.ucl.ac.uk/id/eprint/10183870/1/Ring_Angels.pdf), d'après Eastwood et al. 1962), une vitesse d'environ 19 m/s au départ (résumé de la même étude, texte non lu), des trajets de quelques kilomètres à quelques dizaines, l'herbe rase et le « roller feeding » ([RSPB](https://www.rspb.org.uk/birds-and-wildlife/starling), [Wikipédia](https://en.wikipedia.org/wiki/Common_starling)). Ce qui ne l'est pas : les durées sont compressées, les distances réduites à 1 à 1,5 km, le nombre de vagues, leur écart et le temps au champ sont des réglages (`src/config.js`, `day…`), et les bandes ne s'arrêtent pas en route ni sur des fils avant le dortoir. La migration saisonnière n'est pas représentée.

Le décor utilise un ciel photographique de coucher de soleil et des textures de marais de [Poly Haven](https://polyhaven.com), en licence CC0. Les crédits sont dans `public/env/CREDITS.txt`.

Caméra : « Sol », « Proche », « Dessus » et « Faucon » (`src/director.js`) glissent de l'une à l'autre et cadrent selon l'étendue du vol. « Sol » est un observateur qui reste en place, se retourne et zoome ; « Proche » suit de trois quarts arrière. Tourner à la souris reprend la main jusqu'au prochain choix de vue ou au prochain plan.

« Cinéma » (`src/cinema.js`) est un montage à la manière d'un documentaire animalier, en format 2,39:1 et ouvert par un fondu depuis le noir : contre-jour face au couchant, longues focales pour tasser le vol, grands angles à l'intérieur, vol sur le tiers supérieur, coupes franches. La suite de plans change avec la scène : vol calme, chasse du faucon (traque de près, piqué face caméra, vol qui se déchire), coucher au dortoir, et chaque étape de la journée.

Commandes : souris pour tourner et zoomer, survol du vol pour écarter les oiseaux, **F** pour le faucon, **V** ou la vue « Oiseau » pour voler à la place d'un étourneau (souris : tourner la tête ; second clic : changer d'oiseau), le bouton « Coucher » pour la fin de soirée (le vol descend par paquets dans les roseaux et la nuit tombe, en une minute environ ; « Nouvelle soirée » le relance), **espace** pour la pause, **S** pour le mode spectacle, **H** pour masquer l'interface, **M** pour les mesures. Le panneau « Réglages » règle le nombre d'oiseaux, la vitesse, le vent, le suivi et l'inertie ; la barre du bas porte les points de vue, les actions et le son. Le son et la musique démarrent au premier clic ; « Son » coupe tout, « Musique » seulement le morceau. Musique : « Gymnopedie No 1 » de Satie par Kevin MacLeod, CC BY 4.0. Cris : deux enregistrements d'étourneaux (M.-L. Taÿ Pamart, R. Hodnett, CC BY-SA 4.0), plus forts pendant le coucher. Le sifflement du faucon en piqué est synthétisé, pas enregistré. Détails dans `public/audio/CREDITS.txt`.

Écarts connus par rapport à la fiche [02-simulation.md](02-simulation.md) et à l'article :

- l'angle mort s'applique aussi à la séparation (sauf au contact) ;
- dortoir d'environ 96 m au lieu de 150 m, avec une dérive lente et une force de virage plus forte ;
- cohésion verticale renforcée (`flatten`) et vitesses de roulis choisies à la main ;
- le voisinage reste une grille spatiale CPU, déportée dans un worker plutôt qu'en compute shader ;
- **un virage ne se propage pas** : des initiateurs qui tournent de 90° ne sont pas suivis (écart médian d'environ 10° près d'eux, presque nul au loin dans les grands vols), alors qu'on observe une propagation à 10 à 20 m/s avec très peu d'atténuation ;
- l'onde d'alarme atteint tout le vol à environ 16 à 36 m/s, mais elle vient d'une règle de contagion écrite dans le code, pas des interactions de vol ;
- le vol s'allonge trop (environ 1 : 2,5 : 11 après 30 s, pour 1 : 2,8 : 5,6 observé) ; baisser la cohésion à 0,7 et renforcer le rappel au dortoir le réduit sans le résoudre, au prix d'un écart à l'article ;
- les ondes sombres suivent le mécanisme proposé par Hemelrijk et al. 2015 ([résumé et extraits lus](https://link.springer.com/article/10.1007/s00265-015-1891-3), pas le texte intégral) : un coup de roulis recopié de voisin en voisin, qui montre un instant le plat des ailes. Mesurée à 14,6 m/s sur 2000 oiseaux, contre 13,4 m/s observés (Procaccini et al. 2011, chiffre repris de Hemelrijk, article non lu). Ici le roulis ne change pas la trajectoire, la surface gagnée et un léger assombrissement sont ajoutés pour le dessin : la densité de la bande est calée sur une photo réelle (figure 3 de [Hemelrijk et al. 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4564680), image de C. Carere), où le vol ordinaire couvre environ 28 % du ciel et la bande 55 à 70 % ; ici, sur un vol déjà plus serré, on passe d'environ 50 % à 70 %, et des ondes naissent aussi sans faucon (réglage `waveCalm`) ;
- le coucher (paquets, entonnoir, durée, baisse de lumière) est une mise en scène du projet, sans observations à l'appui ; pendant qu'il a lieu, pas de chasse ;
- formes et couleurs des étourneaux calées à l'œil sur des photos de Wikimedia Commons ([en vol](https://commons.wikimedia.org/wiki/File:European_starling_(Sturnus_vulgaris)_in_flight_Almoloya_composite.jpg), [plumage moucheté](https://commons.wikimedia.org/wiki/File:Sturnus_vulgaris_-California-8.jpg)) ; aucune n'est incluse dans le projet. Le bec reste sombre, comme en hiver ;
- formes et plumage du faucon calés à l'œil sur des photos de pèlerins de Wikimedia Commons ([dessous, ailes ouvertes](https://commons.wikimedia.org/wiki/File:Falco_peregrinus_-Morro_Rock,_Morro_Bay,_California,_USA_-flying-8.jpg), [dessous](https://commons.wikimedia.org/wiki/File:Falco_peregrinus_-England_-flying-8_(2).jpg), [dos et pattes](https://commons.wikimedia.org/wiki/File:A_Peregrine_Falcon_in_Flight_(49524987411).jpg), [profil, un jeune](https://commons.wikimedia.org/wiki/File:Falco_peregrinus_flight_Humber_Bay_Park_Toronto.jpg)) ; aucune n'est incluse dans le projet. Le modèle vise l'adulte ; les rayures sont calculées dans `src/falcon.js` et ne se distinguent que de près ;
- le faucon (touche F, ou la vue « Faucon » pour l'accompagner) chasse pendant 30 s : il monte en battant des ailes, pique ailes repliées sur un oiseau du bord, puis remonte sur son élan. En simulation il passe d'environ 15 à 36 m/s. Poussée, traînée et hauteur d'attaque sont des réglages du projet (`src/config.js`), pas des mesures, et il ne capture rien. Il est dessiné plus grand que nature. Il détache parfois une partie du vol, qui met jusqu'à 75 s à revenir ;
- un faucon finit par alarmer presque tout le vol ; rien n'a été lu qui permette de dire si c'est réaliste.

## Inertie de virage (expérimentale)

La case **Inertie** ajoute une inertie de virage, d'après Attanasi 2014. Elle est décochée par défaut. Cochée, un virage lancé par 10 oiseaux se propage à environ 10 à 15 m/s (10 à 20 m/s observés). En contrepartie : l'onde s'atténue dans les grands vols, l'alignement monte à 1,00, le vol s'aplatit beaucoup (vers 1 : 10 : 12 à 2 000 oiseaux) et l'inclinaison des oiseaux sous l'effet de l'inertie est seulement visuelle. L'échange réciproque entre voisins est une adaptation propre à ce projet.

À un pas de 50 ms, l'inertie disloque le vol : le pas est donc limité à 33 ms quand le calcul ne suit pas.

Au-delà de 1/60 s de pas, un tiers des oiseaux au plus revoit ses voisins à chaque pas : le coût d'un pas reste stable, mais le temps de réaction dépasse les 50 ms de l'article.

## Mesures

À 16 000 oiseaux dans Chrome sur un Mac M5 : 60 images/s et 60 pas de simulation par seconde, en temps réel. Le calcul reste donc sur CPU, dans un worker.

Les bornes vérifiées par `npm test` (alignement, plus proche voisin, vitesse, plus grand groupe) sont dans [test/behaviour.js](test/behaviour.js).
