// Groupes dessinés pour plusieurs Viewbox à la fois (Bern, A. Pinchart 14.12.2026) : ENVELOPPE, CLOISONS… de toute
// l'installation sont ouverts et chaque mur va dans sa box ; une poutre ou un escalier restent entiers ; un plancher seul
// de 5,9 × 2,5 m n'est jamais pris pour une Viewbox quand elles sont reconnues à leurs dimensions.
import { describe, expect, it } from 'vitest';
import { strToU8 } from 'fflate';
import { ingest } from '../src/ingest/pipeline';
import { inlineRunner } from '../src/ingest/cleanup';
import { DEFAULT_RULES } from '../src/core/classification';
import type { NodeInfo, SceneIndex } from '../src/core/types';

type V3 = [number, number, number];
interface Obj {
  name: string;
  boxes?: Array<[V3, V3]>; // mm, Z vers le haut
  children?: Obj[];
}

/** .dae minimal en mm (Z vers le haut) : une géométrie par objet qui a des boîtes. */
function dae(objs: Obj[]): string {
  const geoms: string[] = [];
  let n = 0;
  const node = (o: Obj): string => {
    let inst = '';
    if (o.boxes?.length) {
      const id = `g${n++}`;
      const pos: number[] = [];
      const idx: number[] = [];
      for (const [a, b] of o.boxes) {
        const k = pos.length / 3;
        const c: V3[] = [
          [a[0], a[1], a[2]], [b[0], a[1], a[2]], [b[0], b[1], a[2]], [a[0], b[1], a[2]],
          [a[0], a[1], b[2]], [b[0], a[1], b[2]], [b[0], b[1], b[2]], [a[0], b[1], b[2]],
        ];
        for (const p of c) pos.push(...p);
        for (const [i0, i1, i2, i3] of [[1, 2, 6, 5], [0, 4, 7, 3], [3, 7, 6, 2], [0, 1, 5, 4], [4, 5, 6, 7], [0, 3, 2, 1]])
          idx.push(k + i0, k + i1, k + i2, k + i0, k + i2, k + i3);
      }
      geoms.push(`<geometry id="${id}"><mesh>
        <source id="${id}-p"><float_array id="${id}-a" count="${pos.length}">${pos.join(' ')}</float_array>
          <technique_common><accessor source="#${id}-a" count="${pos.length / 3}" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
        <vertices id="${id}-v"><input semantic="POSITION" source="#${id}-p"/></vertices>
        <triangles count="${idx.length / 3}" material="M"><input semantic="VERTEX" source="#${id}-v" offset="0"/><p>${idx.join(' ')}</p></triangles>
      </mesh></geometry>`);
      inst = `<instance_geometry url="#${id}"><bind_material><technique_common><instance_material symbol="M" target="#mat"/></technique_common></bind_material></instance_geometry>`;
    }
    return `<node name="${o.name}">${inst}${(o.children ?? []).map(node).join('')}</node>`;
  };
  const scene = objs.map(node).join('');
  return `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset><unit meter="0.001" name="millimeter"/><up_axis>Z_UP</up_axis></asset>
  <library_effects><effect id="fx"><profile_COMMON><technique sid="t"><lambert><diffuse><color>0.8 0.8 0.8 1</color></diffuse></lambert></technique></profile_COMMON></effect></library_effects>
  <library_materials><material id="mat" name="gris"><instance_effect url="#fx"/></material></library_materials>
  <library_geometries>${geoms.join('')}</library_geometries>
  <library_visual_scenes><visual_scene id="s">${scene}</visual_scene></library_visual_scenes>
  <scene><instance_visual_scene url="#s"/></scene>
</COLLADA>`;
}

/** Une Viewbox 5900 × 2500 × 3000 posée en x0 : 4 poteaux, plancher, toit. */
function box(name: string, x0: number): Obj {
  const post = (x: number, y: number): [V3, V3] => [[x, y, 0], [x + 100, y + 100, 3000]];
  return {
    name,
    children: [
      { name: 'Poteaux', boxes: [post(x0, 0), post(x0 + 5800, 0), post(x0, 2400), post(x0 + 5800, 2400)] },
      { name: 'Plancher', boxes: [[[x0, 0, 0], [x0 + 5900, 2500, 200]]] },
      { name: 'Toit', boxes: [[[x0, 0, 2800], [x0 + 5900, 2500, 3000]]] },
    ],
  };
}

async function analyse(objs: Obj[]): Promise<SceneIndex> {
  const res = await ingest({ fileName: 'groupes.dae', data: strToU8(dae(objs)).buffer as ArrayBuffer, sha256: 't', rules: DEFAULT_RULES, runner: inlineRunner });
  return res.index;
}
const node = (ix: SceneIndex, name: string): NodeInfo => {
  const n = ix.nodes.find((x) => x.name === name);
  if (!n) throw new Error(`nœud ${name} absent`);
  return n;
};

describe('groupes dessinés pour plusieurs Viewbox', async () => {
  // deux box côte à côte : VBX-01 en x 0…5900, VBX-02 en x 5900…11800
  const ix = await analyse([
    box('VBX-01', 0),
    box('VBX-02', 5900),
    {
      name: 'ENVELOPPE',
      children: [
        { name: 'MUR-LEGER A', children: [{ name: 'Montant', boxes: [[[100, 50, 200], [5800, 190, 2800]]] }] },
        { name: 'MUR-LEGER B', children: [{ name: 'Montant', boxes: [[[6000, 50, 200], [11700, 190, 2800]]] }] },
        // sol du couloir sur toute la longueur : dans aucune box seule
        { name: 'Sol couloir', children: [{ name: 'Lame', boxes: [[[0, 1000, 200], [11800, 1100, 210]]] }] },
      ],
    },
    // poutre sur les deux toits : une seule pièce pour l'étude structure
    { name: 'POUTRE transfert', children: [{ name: 'Profil', boxes: [[[1000, 1200, 2800], [10800, 1300, 2900]]] }, { name: 'Platine', boxes: [[[1000, 1150, 2900], [1200, 1350, 2910]]] }] },
    // escalier posé contre les deux box : reste entier
    { name: 'ESCALIER exterieur', children: [{ name: 'Limon', boxes: [[[4000, -1500, 0], [8000, -1400, 1500]]] }, { name: 'Marche', boxes: [[[4000, -1500, 500], [8000, -1000, 540]]] }] },
  ]);

  it('chaque mur du groupe ENVELOPPE va dans la box où il se trouve', () => {
    expect(ix.modules.map((m) => m.id).sort()).toEqual(['VBX-01', 'VBX-02']);
    expect(node(ix, 'MUR-LEGER A')).toMatchObject({ role: 'item', moduleId: 'VBX-01', assignment: 'spatial', category: 'MUR-LEGER' });
    expect(node(ix, 'MUR-LEGER B')).toMatchObject({ role: 'item', moduleId: 'VBX-02', assignment: 'spatial', category: 'MUR-LEGER' });
    expect(node(ix, 'ENVELOPPE').role).toBe('wrapper');
  });

  it('un morceau plus long qu’une box et dans aucune reste un élément commun', () => {
    const sol = node(ix, 'Sol couloir');
    expect(sol.assignment).toBe('common');
    expect(ix.commonIds).toContain(sol.id);
  });

  it('une poutre et un escalier qui touchent les deux box restent d’une pièce', () => {
    const poutre = node(ix, 'POUTRE transfert');
    expect(poutre).toMatchObject({ role: 'item', category: 'STRUCTURE' });
    expect(node(ix, 'Profil').role).toBe('part');
    const esc = node(ix, 'ESCALIER exterieur');
    expect(esc).toMatchObject({ role: 'item', category: 'ESCALIER' });
    expect(node(ix, 'Limon').role).toBe('part');
  });

  it('un groupe qui tient dans une seule box n’est pas ouvert', async () => {
    const one = await analyse([box('VBX-01', 0), box('VBX-02', 5900), { name: 'CLOISONS', children: [{ name: 'MUR-LEGER C', boxes: [[[500, 500, 200], [600, 2000, 2800]]] }, { name: 'MUR-LEGER D', boxes: [[[1500, 500, 200], [1600, 2000, 2800]]] }] }]);
    expect(node(one, 'CLOISONS')).toMatchObject({ moduleId: 'VBX-01', assignment: 'spatial' });
    expect(node(one, 'MUR-LEGER C')).toMatchObject({ moduleId: 'VBX-01', assignment: 'spatial' });
    expect(node(one, 'MUR-LEGER D')).toMatchObject({ moduleId: 'VBX-01', assignment: 'spatial' });
  });
});

describe('Viewbox reconnues à leurs dimensions', () => {
  it('un plancher seul de 5,9 × 2,5 m (20 cm de haut) n’est pas une Viewbox', async () => {
    const a = box('instance_1', 0);
    const b = box('instance_2', 5900);
    const ix = await analyse([
      { name: 'STRUCTURE', children: [a, b, { name: 'Planchers', children: [{ name: 'Plancher_N01', boxes: [[[0, 0, 0], [5900, 2500, 195]]] }] }] },
    ]);
    expect(ix.modules.length).toBe(2);
    expect(ix.modules.every((m) => m.detectedBy === 'dimensions' && m.heightMm > 2000)).toBe(true);
    // le plancher va dans la box où il se trouve
    expect(node(ix, 'Plancher_N01').moduleId).toBe(ix.modules.find((m) => m.name === 'instance_1')?.id);
  });
});
