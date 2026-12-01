// Paroi décrite en texte (IA) : contrôle de la réponse — matériaux de la liste seulement, nombres venant du texte
// (mm, cm × 10, m × 1000), films sans épaisseur. Lancer : npm run test:thermal-wall-ai
import { checkWallAnswer, wallTextNumbers } from '../src/services/thermalAi';

let fails = 0;
let n = 0;
function ok(name: string, cond: boolean, info?: unknown) {
  n++;
  if (!cond) {
    fails++;
    console.log(`✗ ${name}${info !== undefined ? `\n   ${JSON.stringify(info)}` : ''}`);
  }
}
const inp = {
  text: 'Mur bois 140mm avec de la laine de roche dedans, pare vapeur, puis un vide de 4 cm technique, puis un MDF en couche de fermeture',
  materials: [
    { key: 'LAINE-ROCHE-035', name: 'Laine de roche', family: 'insulation' },
    { key: 'PARE-VAPEUR', name: 'Pare-vapeur', family: 'membrane' },
    { key: 'MDF-600', name: 'MDF', family: 'board' },
  ],
};
ok('nombres collés aux unités', JSON.stringify(wallTextNumbers('60x140mm, 4cm, 12,5 mm')) === JSON.stringify([60, 140, 4, 12.5]));
const r = checkWallAnswer(
  {
    system: 'timber',
    stud: { width: 60, spacing: 625, wall: null },
    layers: [
      { kind: 'board', material: 'MDF-600', t: 12, label: 'MDF' },
      { kind: 'air', material: 'AIR', t: 40, label: 'vide technique' },
      { kind: 'vapour', material: 'PARE-VAPEUR', t: 0.2, label: 'pare vapeur' },
      { kind: 'insulation', material: 'LAINE-ROCHE-035', t: 140, framed: true, label: 'laine de roche' },
      { kind: 'cladding', material: 'INCONNU', t: 20, label: 'bardage' },
    ],
    questions: [],
    notes: '',
  },
  inp,
);
ok('ossature bois', r.system === 'timber');
ok('largeur et entraxe absents du texte : retirés et demandés', r.stud?.width === null && r.stud?.spacing === null && r.questions.some((q) => /largeur des montants/.test(q)) && r.questions.some((q) => /entraxe/.test(q)), r);
ok('MDF : 12 mm absent du texte ⇒ retiré', r.layers[0].t === null && r.layers[0].material === 'MDF-600');
ok('vide 4 cm ⇒ 40 mm accepté, pas de matériau', r.layers[1].t === 40 && r.layers[1].material === null);
ok('pare-vapeur : film, pas d’épaisseur', r.layers[2].t === null && r.layers[2].material === 'PARE-VAPEUR');
ok('laine 140 entre montants', r.layers[3].t === 140 && r.layers[3].framed === true);
ok('matériau hors liste retiré et demandé', r.layers[4].material === null && r.questions.some((q) => /INCONNU/.test(q)));
ok('valeurs retirées listées', r.removed.length === 4, r.removed);
console.log(fails ? `\n${fails} / ${n} en échec` : `✓ ${n} vérifications`);
process.exit(fails ? 1 : 0);
