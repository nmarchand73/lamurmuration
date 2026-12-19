# Préparer la simulation

## 1. Paramètres de référence (StarDisplay)
Tableau 1 de [Hemelrijk & Hildenbrandt 2011](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0022479).

| Paramètre | Valeur |
|---|---|
| Pas d'intégration | 5 ms |
| Temps de réaction | 50 ms |
| Vitesse de croisière v0 | 10 m/s |
| Masse | 0,08 kg |
| Finesse portance/traînée | 3,3 |
| Portance par défaut | 0,78 N |
| Traînée et poussée par défaut | 0,24 N |
| Rappel vers v0 (temps de relaxation) | 1 s |
| Voisins topologiques n_c | 6,5 |
| Rayon de perception max | 100 m |
| Sphère dure r_h | 0,2 m |
| Rayon de séparation | 4 m |
| Sigma gaussien de séparation | 1,37 m |
| Angle mort arrière (cohésion, alignement) | 2 × 45° |
| Poids séparation / alignement / cohésion | 1 / 0,5 / 1 N |
| Force aléatoire | 0,01 N |
| Centralité critique (bord ou intérieur) | 0,35 |
| Inclinaison en virage, entrée / sortie | 10 / 1 |
| Rayon du dortoir | 150 m |
| Rappel dortoir horizontal / vertical | 0,01 N/m / 0,2 N |

## 2. Modèle proposé
Les équations de l'article n'ont pas été lues. Ce qui suit est **ma formulation**, qui suit leur description.

Pour chaque oiseau, avec ses 7 plus proches voisins :

1. **Séparation** : poussée maximale sous r_h, puis décroissance gaussienne jusqu'au rayon de séparation. Sans angle mort.
2. **Alignement** : vers la direction moyenne des voisins visibles.
3. **Cohésion** : vers leur centre, renforcée pour les oiseaux du bord.
4. **Vitesse** : `F = (M / τ) (v0 - |v|) · avant`.
5. **Dortoir** : rappel doux au-delà du rayon, et vers une altitude préférée.
6. **Bruit** : petit vecteur aléatoire.
7. **Vol** : l'accélération latérale incline l'oiseau (roulis), et le virage découle de la portance inclinée.

Le roulis et le temps de réaction comptent : sans eux on obtient des « boids » qui ressemblent plus à des poissons ou des insectes.

**Prédateur** (ajout, non issu du tableau) : un agent qui attaque ; les oiseaux proches s'écartent et déclenchent un zigzag de roulis, que les voisins recopient avec un délai. C'est ce qui doit produire les ondes.

## 3. Critères de réussite
Tirés de [01-comportement.md](01-comportement.md), à afficher en mode debug :

- distance au plus proche voisin entre 0,7 et 1,5 m ;
- proportions proches de 1 : 2,8 : 5,6, vol aplati ;
- vitesse entre 7 et 15 m/s ;
- virage qui traverse le groupe à 10 à 20 m/s ;
- bord plus dense que le centre.

## 4. Bibliothèque : three.js
Téléchargements npm du 09/12 au 15/12/2026 : [`three`](https://api.npmjs.org/downloads/point/last-week/three) 44,3 M, [`@babylonjs/core`](https://api.npmjs.org/downloads/point/last-week/@babylonjs/core) 480 k, [`playcanvas`](https://api.npmjs.org/downloads/point/last-week/playcanvas) 205 k. Version actuelle : **0.187.0** (licence MIT).

Exemples officiels à étudier :

| Exemple | Oiseaux | Technique |
|---|---|---|
| [webgpu_compute_birds](https://github.com/mrdoob/three.js/blob/dev/examples/webgpu_compute_birds.html) | 8 192 | compute shaders TSL, `InstancedMesh`, WebGPU obligatoire |
| [webgl_gpgpu_birds](https://github.com/mrdoob/three.js/blob/dev/examples/webgl_gpgpu_birds.html) | 1 024 | `GPUComputationRenderer`, WebGL |

Les deux comparent **chaque oiseau à tous les autres** (O(n²), environ 67 millions de paires à 8 192) et utilisent des zones métriques, pas des voisins topologiques. Ils servent de base de rendu, pas de modèle.

## 5. Architecture proposée
Mes recommandations, non mesurées.

- `WebGPURenderer` et TSL, avec Vite.
- **Voisinage** : grille spatiale sur GPU (hachage, tri par comptage), puis recherche des 7 plus proches parmi les cellules voisines. C'est la partie la plus difficile.
- **Fréquences** : voisins recalculés environ toutes les 50 ms (temps de réaction), en décalant les oiseaux ; physique à chaque image avec sous-pas.
- **Rendu** : `InstancedMesh` d'un oiseau très simple, ailes animées dans le shader, orientation avec roulis (la surface visible crée les ondes sombres). Ciel de crépuscule, silhouettes noires, brume de distance.
- **Interface** : réglage des paramètres, caméra au sol et orbitale, lancement d'un faucon.

## 6. Étapes
1. Prototype CPU, environ 1 000 oiseaux, pour régler le comportement.
2. Passage sur GPU avec grille spatiale, objectif 20 000 oiseaux à 60 images/s (à mesurer).
3. Prédateur et ondes.
4. Ambiance visuelle.
