// Rayon de la berge selon l'angle : partagé par le décor et par le coucher des oiseaux.
export function shoreRadius(a) {
  return 168 + Math.sin(a * 3.0) * 16 + Math.sin(a * 7.0 + 1.2) * 9 + Math.sin(a * 13.0) * 4;
}
