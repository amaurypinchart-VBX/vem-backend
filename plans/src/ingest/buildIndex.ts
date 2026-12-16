// Construction de l'index de scène : détection des Viewbox, classification, rattachement des
// accessoires, niveaux, avertissements. Le graphe three.js doit être normalisé (mm, Y-up) et à jour.
import { Box3, Matrix4, Mesh, Object3D, Quaternion, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import type {
  BBox,
  Category,
  CategorySource,
  IngestStats,
  LevelInfo,
  ModuleInfo,
  NodeInfo,
  SceneIndex,
  SourceInfo,
  Warning,
} from '../core/types';
import { ENGINE_VERSION } from '../core/types';
import type { CompiledRules } from '../core/classification';
import {
  articleRefFromName,
  categoryFromName,
  isCommonName,
  isContextName,
  isGlassMaterial,
  moduleIdFromName,
} from '../core/classification';
import { checkPlanDims, groupLevels, levelLabel, nearestSize, suspectScaleFactor } from '../core/units';
import type { Manifest, ManifestAssembly, ManifestEntry, ManifestModule } from '../core/manifest';
import { asCategory, BBoxLookup, cleanStructParams, cleanStructures, cleanTextileFrame, daeNameKey, manifestBBoxToYUp } from '../core/manifest';
import { stableId } from '../core/hash';

export interface CleanupStats {
  degenerate: number;
  duplicate: number;
  backToBack: number;
}

interface Rec {
  obj: Object3D;
  id: string;
  parent: Rec | null;
  children: Rec[];
  name: string;
  defName: string;
  kind: NodeInfo['kind'];
  box: Box3; // monde, mm (vide si pas de géométrie)
  triangles: number;
  materials: string[];
  context: boolean;
  moduleId: string | null; // pour le nœud module lui-même
  inModule: Rec | null; // module ancêtre (ou soi-même)
  category: Category | null;
  source: CategorySource | null;
  articleRef: string | null;
  glass: boolean;
  label: string | null; // désignation (manifest)
  sourceName: string | null; // nom d'origine SketchUp (manifest)
  textileFrame?: { ref?: string; visual?: string }; // cadre textile marqué dans SketchUp (manifest)
  // contient des Viewbox (ensemble, ex. « Escalier intérieur » fait de deux Viewbox) : jamais classé ni accessoire —
  // sinon son nom (« escalier… ») classerait aussi les pièces de ses Viewbox par héritage (categoryOf remonte les parents)
  assembly?: boolean;
}

const EXCESSIVE_ITEM_TRIANGLES = 150_000;
const EXCESSIVE_TOTAL_TRIANGLES = 3_000_000;
/** Viewbox reconnue à ses dimensions : au moins cette hauteur (un plancher seul de 5,9 × 2,5 m n'est pas une box). */
export const DIM_MODULE_MIN_HEIGHT = 2000;
/** Un objet libre est « dans » une Viewbox quand sa boîte tient dans celle de la box agrandie de cette marge. */
export const SPLIT_MARGIN = 300;
/** Un groupe libre « entre » dans une Viewbox quand il la recouvre d'au moins cette longueur dans les deux sens en plan. */
export const SPLIT_OVERLAP = 100;
/** Catégories d'objets qui restent d'une pièce même s'ils touchent plusieurs Viewbox (étude structure, escaliers…). */
const KEEP_WHOLE = ['STRUCTURE', 'ESCALIER', 'TERRASSE', 'GARDE-CORPS', 'PIED', 'VIEWBOX', 'FRAME', 'CALAGE'];

function toBBox(b: Box3): BBox | null {
  if (b.isEmpty()) return null;
  const r = (v: number) => Math.round(v * 10) / 10;
  return [r(b.min.x), r(b.min.y), r(b.min.z), r(b.max.x), r(b.max.y), r(b.max.z)];
}

function triangleCount(g: BufferGeometry): number {
  return Math.floor((g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3);
}

/** Boîte monde exacte d'un objet feuille (parcours de ses sommets). */
function worldBoxOf(obj: Object3D, out: Box3): void {
  const geom = (obj as Mesh).geometry as BufferGeometry | undefined;
  const pos = geom?.attributes?.position;
  if (!pos) return;
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
    out.expandByPoint(v);
  }
}

/**
 * Dimensions d'un module dans SON repère (indépendant de sa rotation dans l'assemblage) :
 * [plan long, plan court] + hauteur, en mm. L'axe vertical est l'axe local le plus aligné avec Y monde.
 */
function frameDims(moduleObj: Object3D, leaves: Object3D[]): { plan: [number, number]; height: number } | null {
  const p = new Vector3();
  const q = new Quaternion();
  const s = new Vector3();
  moduleObj.matrixWorld.decompose(p, q, s);
  const inv = new Matrix4().compose(p, q, new Vector3(1, 1, 1)).invert();
  const box = new Box3();
  const m = new Matrix4();
  const v = new Vector3();
  for (const leaf of leaves) {
    const pos = ((leaf as Mesh).geometry as BufferGeometry | undefined)?.attributes?.position;
    if (!pos) continue;
    m.multiplyMatrices(inv, leaf.matrixWorld);
    for (let i = 0; i < pos.count; i++) box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(m));
  }
  if (box.isEmpty()) return null;
  const size = box.getSize(new Vector3()).toArray();
  const up = new Vector3(0, 1, 0).applyQuaternion(q.clone().invert());
  const a = up.toArray().map(Math.abs);
  const upAxis = a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2;
  const planAxes = [0, 1, 2].filter((i) => i !== upAxis);
  const d1 = size[planAxes[0]];
  const d2 = size[planAxes[1]];
  return { plan: [Math.max(d1, d2), Math.min(d1, d2)], height: size[upAxis] };
}

function descendants(rec: Rec, pred?: (r: Rec) => boolean): Rec[] {
  const out: Rec[] = [];
  const stack = [...rec.children];
  while (stack.length) {
    const r = stack.pop()!;
    if (pred && !pred(r)) continue;
    out.push(r);
    stack.push(...r.children);
  }
  return out;
}

function fmt(n: number): string {
  return Math.round(n).toLocaleString('fr-FR').replace(/ | /g, ' ');
}

export interface BuildIndexInput {
  root: Object3D;
  rules: CompiledRules;
  manifest: Manifest | null;
  source: SourceInfo;
  cleanup: CleanupStats;
  extraWarnings?: Warning[];
  startedAt: number;
}

export interface BuildIndexResult {
  index: SceneIndex;
  objectsById: Map<string, Object3D>;
}

export function buildIndex(input: BuildIndexInput): BuildIndexResult {
  const { root, rules, manifest, source, cleanup } = input;
  const warnings: Warning[] = [...(input.extraWarnings ?? [])];
  root.updateMatrixWorld(true);

  // ─── 1. Enregistrements (parcours en profondeur, identifiants stables dérivés du chemin) ───
  const recs: Rec[] = [];
  const usedIds = new Set<string>();
  const objectsById = new Map<string, Object3D>();
  const build = (obj: Object3D, parent: Rec | null, parentPath: string): Rec[] => {
    const seenNames = new Map<string, number>();
    const out: Rec[] = [];
    for (const child of obj.children) {
      const c = child as Object3D & { isCamera?: boolean; isLight?: boolean; isLineSegments?: boolean; isLine?: boolean; isMesh?: boolean };
      if (c.isCamera || c.isLight) continue;
      const key = child.name || '∅';
      const n = seenNames.get(key) ?? 0;
      seenNames.set(key, n + 1);
      const path = parentPath + '/' + key + '#' + n;
      let id = stableId(path);
      for (let k = 2; usedIds.has(id); k++) id = stableId(path + '~' + k);
      usedIds.add(id);
      const rec: Rec = {
        obj: child,
        id,
        parent,
        children: [],
        name: child.name,
        defName: typeof child.userData?.definitionName === 'string' ? child.userData.definitionName : '',
        kind: c.isMesh ? 'mesh' : c.isLineSegments || c.isLine ? 'lines' : 'group',
        box: new Box3(),
        triangles: 0,
        materials: [],
        context: false,
        moduleId: null,
        inModule: null,
        category: null,
        source: null,
        articleRef: null,
        glass: false,
        label: null,
        sourceName: null,
      };
      child.userData = { ...child.userData, vbxId: id, originalName: child.name };
      objectsById.set(id, child);
      recs.push(rec);
      rec.children = build(child, rec, path);
      out.push(rec);
    }
    return out;
  };
  const top = build(root, null, '');

  // ─── 2. Boîtes monde, triangles, matériaux (feuilles puis agrégation vers le haut) ───
  let meshes = 0;
  let hasEdges = false;
  for (let i = recs.length - 1; i >= 0; i--) {
    const r = recs[i];
    if (r.kind === 'mesh') {
      meshes++;
      const g = (r.obj as Mesh).geometry as BufferGeometry;
      r.triangles = triangleCount(g);
      worldBoxOf(r.obj, r.box);
      const mats = (r.obj as Mesh).material;
      r.materials = (Array.isArray(mats) ? mats : [mats]).map((m) => m?.name ?? '').filter(Boolean);
      r.glass = r.materials.some((m) => isGlassMaterial(m, rules));
    } else if (r.kind === 'lines') {
      hasEdges = true;
      worldBoxOf(r.obj, r.box);
    }
    for (const c of r.children) {
      r.box.union(c.box);
      r.triangles += c.triangles;
    }
  }
  const candidates = (r: Rec) => [r.name, r.defName].filter((n, i, a) => n && a.indexOf(n) === i);

  // ─── 3. Contexte (CTX_…) : ignoré partout ───
  for (const r of recs) {
    if (r.context || !candidates(r).some((n) => isContextName(n, rules))) continue;
    r.context = true;
    for (const d of descendants(r)) d.context = true;
  }

  // ─── 4. Modules par leur nom (VBX-xx) ───
  const moduleRecs: Rec[] = [];
  const moduleIdCount = new Map<string, number>();
  const nested: Rec[] = [];
  const markModules = (list: Rec[], current: Rec | null) => {
    for (const r of list) {
      if (r.context) continue;
      let here = current;
      const mid = candidates(r).map((n) => moduleIdFromName(n, rules)).find(Boolean) ?? null;
      if (mid) {
        if (current) nested.push(r);
        else {
          const count = (moduleIdCount.get(mid) ?? 0) + 1;
          moduleIdCount.set(mid, count);
          r.moduleId = count > 1 ? `${mid} (${count})` : mid;
          moduleRecs.push(r);
          here = r;
        }
      }
      r.inModule = here;
      markModules(r.children, here);
    }
  };
  markModules(top, null);
  const markAssemblies = () => {
    for (const m of moduleRecs) {
      for (let p = m.parent; p; p = p.parent) {
        p.assembly = true;
        p.category = null;
        p.source = null;
      }
    }
  };
  markAssemblies();
  for (const [mid, count] of moduleIdCount) {
    if (count > 1) {
      warnings.push({
        code: 'DUPLICATE_MODULE_NAME',
        severity: 'warning',
        message: `Le nom ${mid} est utilisé ${count} fois : chaque Viewbox doit avoir un nom d'instance unique.`,
        nodeIds: moduleRecs.filter((m) => m.moduleId === mid || m.moduleId?.startsWith(mid + ' (')).map((m) => m.id),
      });
    }
  }
  if (nested.length) {
    warnings.push({
      code: 'NESTED_MODULE',
      severity: 'warning',
      message: `${nested.length} objet(s) nommé(s) comme une Viewbox se trouvent à l'intérieur d'une autre Viewbox (ignorés comme modules).`,
      nodeIds: nested.map((r) => r.id),
    });
  }

  // ─── 5. Classification (manifest > nom > définition > réf. article > matériau > héritage) ───
  // Correspondance manifest ↔ .dae : par le nom technique d'export (exportName), à défaut par le nom
  // d'instance tel que SketchUp le réécrit dans le .dae (daeNameKey), puis par boîte englobante.
  const manifestByKey = new Map<string, ManifestEntry>();
  const manifestGlobal = new Map<string, ManifestEntry | null>(); // null = nom ambigu
  const manifestMatched = new Set<ManifestEntry>();
  const allManifestEntries: ManifestEntry[] = [];
  // structures dessinées (extension ≥ 1.3.0) : barres relevées dans le composant de chaque type de module
  const structures = cleanStructures(manifest?.structures);
  const manifestModules = new Map<string, ManifestModule>();
  if (manifest) {
    const keyOf = (e: ManifestEntry) => daeNameKey(e.exportName || e.name || '');
    const addGlobal = (e: ManifestEntry) => {
      const k = keyOf(e);
      if (k) manifestGlobal.set(k, manifestGlobal.has(k) ? null : e);
      allManifestEntries.push(e);
    };
    for (const m of manifest.modules) {
      const mid = moduleIdFromName(m.id, rules);
      if (mid) manifestModules.set(mid, m);
      for (const e of m.accessories ?? []) {
        const k = keyOf(e);
        if (k && mid) manifestByKey.set(mid + '::' + k, e);
        addGlobal(e);
      }
    }
    for (const e of manifest.common ?? []) addGlobal(e);
  }
  // entrées des listes « accessoires » d'une box : leur cadre textile (repère F1…) ne vaut que pour cette box
  const moduleEntries = new Set(manifest ? manifest.modules.flatMap((m) => m.accessories ?? []) : []);
  const scopedHit = new Set<Rec>();
  const fromManifest = (r: Rec): ManifestEntry | null => {
    if (!manifest || !r.name) return null;
    const k = daeNameKey(r.name);
    const mid = r.inModule?.moduleId;
    const own = mid ? manifestByKey.get(mid + '::' + k) : undefined;
    if (own) scopedHit.add(r);
    return own ?? manifestGlobal.get(k) ?? null;
  };

  const applyEntry = (r: Rec, e: ManifestEntry, scoped = true) => {
    manifestMatched.add(e);
    const cat = asCategory(e.category ?? null);
    if (cat) {
      r.category = cat;
      r.source = 'manifest';
    }
    if (e.articleRef) r.articleRef = e.articleRef;
    if (e.label) r.label = e.label;
    if (e.name) r.sourceName = e.name;
    if (e.definition) r.defName = e.definition; // nom exact (le .dae le déforme)
    // repère / visuel d'un cadre : propres à une box — jamais repris d'une autre box par le nom seul
    const tf = scoped || !moduleEntries.has(e) ? cleanTextileFrame(e.textileFrame) : null;
    if (tf) r.textileFrame = tf;
  };

  // ensembles de Viewbox du manifest (extension ≥ 1.5.0) : nom d'origine et désignation du nœud qui les contient
  const assemblyByKey = new Map<string, ManifestAssembly>();
  const assemblyByExport = new Map<string, ManifestAssembly>();
  for (const x of manifest?.assemblies ?? []) {
    if (!x || typeof x !== 'object') continue;
    if (x.exportName) {
      assemblyByKey.set(daeNameKey(x.exportName), x);
      assemblyByExport.set(x.exportName, x);
    }
  }
  for (const r of recs) {
    if (!r.assembly || !r.name) continue;
    const x = assemblyByKey.get(daeNameKey(r.name));
    if (!x) continue;
    if (typeof x.label === 'string' && x.label.trim()) r.label = x.label.trim();
    if (typeof x.name === 'string' && x.name) r.sourceName = x.name;
    if (typeof x.definition === 'string' && x.definition) r.defName = x.definition;
  }

  for (const r of recs) {
    if (r.context || r.moduleId || r.assembly) continue;
    const e = fromManifest(r);
    if (e) applyEntry(r, e, scopedHit.has(r));
    const names = candidates(r);
    if (!r.articleRef) r.articleRef = names.map((n) => articleRefFromName(n, rules)).find(Boolean) ?? null;
    if (r.category) continue;
    const byName = r.name ? categoryFromName(r.name, rules) : null;
    const byDef = !byName && r.defName ? categoryFromName(r.defName, rules) : null;
    if (byName) {
      r.category = byName;
      r.source = 'name';
    } else if (byDef) {
      r.category = byDef;
      r.source = 'definition';
    } else if (r.articleRef && rules.articleCategories[r.articleRef]) {
      r.category = rules.articleCategories[r.articleRef];
      r.source = 'article';
    } else if (r.glass) {
      r.category = 'VITRE';
      r.source = 'material';
    }
  }

  // Repli du manifest par boîte englobante (tolérance 1 mm) pour les entrées non trouvées par leur nom.
  if (manifest) {
    const lookup = new BBoxLookup<Rec>(1);
    for (const r of recs) {
      const b = toBBox(r.box);
      if (b && !r.context && !r.moduleId && !r.assembly && r.source !== 'manifest') lookup.add(b, r);
    }
    for (const e of allManifestEntries) {
      if (manifestMatched.has(e) || !e.bboxWorld) continue;
      const r = lookup.find(manifestBBoxToYUp(e.bboxWorld));
      if (r) applyEntry(r, e);
    }
  }

  // Héritage : les pièces d'un accessoire prennent sa catégorie.
  for (const r of recs) {
    if (r.category || r.context || r.moduleId || r.assembly) continue;
    for (let p = r.parent; p && !p.moduleId; p = p.parent) {
      if (p.category) {
        r.category = p.category;
        r.source = 'inherited';
        break;
      }
    }
    if (r.category?.startsWith('VITRE')) r.glass = true;
  }
  for (const r of recs) if (r.category?.startsWith('VITRE')) r.glass = true;

  // ─── 6. Modules par leurs dimensions, si aucun nom VBX-xx n'a été trouvé ───
  const sizes = rules.moduleSizes;
  const tol = rules.moduleToleranceMm;
  const sizesText = sizes.map((z) => `${z.long} × ${z.short}`).join(' ou ');
  let detectedBy: ModuleInfo['detectedBy'] = 'name';
  if (moduleRecs.length === 0) {
    detectedBy = 'dimensions';
    const leavesOf = (r: Rec) => descendants(r, (d) => !d.context).filter((d) => d.kind === 'mesh').map((d) => d.obj);
    const scan = (list: Rec[], depth: number) => {
      for (const r of list) {
        if (r.context || r.kind !== 'group') continue;
        const fd = frameDims(r.obj, leavesOf(r));
        if (fd && fd.height >= DIM_MODULE_MIN_HEIGHT && nearestSize(fd.plan[0], fd.plan[1], sizes, tol).check.ok) {
          moduleRecs.push(r);
          continue;
        }
        if (depth < 6) scan(r.children, depth + 1);
      }
    };
    scan(top, 0);
    moduleRecs.sort((a, b) => a.box.min.y - b.box.min.y || a.box.min.x - b.box.min.x || a.box.min.z - b.box.min.z);
    moduleRecs.forEach((r, i) => {
      r.moduleId = 'AUTO-' + String(i + 1).padStart(2, '0');
      r.inModule = r;
      for (const d of descendants(r)) d.inModule = r;
    });
    if (moduleRecs.length) {
      warnings.push({
        code: 'MODULES_BY_DIMENSIONS',
        severity: 'warning',
        message: `${moduleRecs.length} Viewbox reconnue(s) uniquement à leurs dimensions (${sizesText} mm) et nommée(s) AUTO-xx. Dans SketchUp, donne à chaque Viewbox un nom d'instance VBX-01, VBX-02… (l'extension Viewbox le fait pour toi).`,
        nodeIds: moduleRecs.map((r) => r.id),
      });
    }
  }
  // ─── 6 bis. Viewbox sans nom à côté de Viewbox nommées ───
  // Bern 16.12.2026 : 14 box nommées VBX-01…14 et 8 autres (VB01…VB06, VB21, VB22) dans le même groupe SketchUp, sans
  // nom VBX-xx — l'extension (≤ 1.6.0) ne numérotait dans un ensemble que les Viewbox nommées ou marquées : les 8 box
  // arrivaient comme objets communs et aucune étude (thermique, structure, loading) ne les voyait.
  // Un groupe hors de toute Viewbox, sans catégorie (ou marqué VIEWBOX), de taille Viewbox et d'au moins 2 m de haut,
  // qui ne recouvre pas une Viewbox déjà trouvée, en est une : numérotée à la suite (numéros libres, triées par niveau
  // puis X puis Y de SketchUp, comme le fait l'extension en numérotant).
  const byDimensions = new Set<Rec>(detectedBy === 'dimensions' ? moduleRecs : []);
  if (detectedBy === 'name' && moduleRecs.length && sizes.length) {
    const leavesOf = (r: Rec) => descendants(r, (d) => !d.context).filter((d) => d.kind === 'mesh').map((d) => d.obj);
    // tri rapide sur la boîte monde avant de mesurer dans le repère de l'objet : un rectangle L × l tourné en plan
    // a une boîte dont chaque côté est entre l et √(L² + l²)
    const maxDiag = Math.max(...sizes.map((z) => Math.hypot(z.long, z.short))) + tol;
    const minShort = Math.min(...sizes.map((z) => z.short)) - tol;
    const roughSize = (r: Rec) => {
      if (r.box.isEmpty()) return false;
      const s = r.box.getSize(new Vector3());
      return s.y >= DIM_MODULE_MIN_HEIGHT && Math.min(s.x, s.z) >= minShort && Math.max(s.x, s.z) <= maxDiag;
    };
    const planOverlap = (a: Box3, b: Box3) =>
      Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y) > 0
        ? Math.max(0, Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x)) * Math.max(0, Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z))
        : 0;
    const extra: Rec[] = [];
    // posée sur (ou dans) une Viewbox déjà trouvée : une copie, pas une box de plus
    const doubles = (r: Rec) => {
      const own = (r.box.max.x - r.box.min.x) * (r.box.max.z - r.box.min.z);
      return [...moduleRecs, ...extra].some((m) => planOverlap(r.box, m.box) > 0.5 * Math.min(own, (m.box.max.x - m.box.min.x) * (m.box.max.z - m.box.min.z)));
    };
    const scanExtra = (list: Rec[], depth: number) => {
      for (const r of list) {
        if (r.context || r.inModule || r.kind !== 'group') continue;
        if (!r.assembly) {
          // objet classé (mobilier, enveloppe, terrasse…), cadre textile ou COMMUN_ : ni une box, ni à ouvrir
          if ((r.category && r.category !== 'VIEWBOX') || r.textileFrame || candidates(r).some((n) => isCommonName(n, rules))) continue;
          if (roughSize(r)) {
            const fd = frameDims(r.obj, leavesOf(r));
            if (fd && fd.height >= DIM_MODULE_MIN_HEIGHT && nearestSize(fd.plan[0], fd.plan[1], sizes, tol).check.ok && !doubles(r)) {
              extra.push(r);
              continue;
            }
          }
        }
        if (depth < 6) scanExtra(r.children, depth + 1);
      }
    };
    scanExtra(top, 0);
    if (extra.length) {
      const all = [...moduleRecs, ...extra];
      const lv = groupLevels(all.map((m) => m.box.min.y));
      const levelOfRec = new Map(all.map((m, i) => [m, lv[i]]));
      // repère SketchUp : X = x, Y = −z (Z en haut) ; arrondi au cm pour que deux box alignées se trient par Y
      const key = (m: Rec) => [levelOfRec.get(m)!, Math.round(m.box.min.x / 10), Math.round(-m.box.max.z / 10)];
      extra.sort((a, b) => {
        const ka = key(a);
        const kb = key(b);
        return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2];
      });
      // numéros pris : Viewbox nommées du .dae et du manifest (une box du manifest absente du .dae garde le sien)
      const used = new Set([...moduleRecs.map((m) => m.moduleId ?? ''), ...manifestModules.keys()].map((id) => Number(/(\d+)/.exec(id)?.[1] ?? 0)));
      let n = 0;
      for (const r of extra) {
        do n++;
        while (used.has(n));
        r.moduleId = 'VBX-' + String(n).padStart(2, '0');
        r.inModule = r;
        for (const d of descendants(r)) d.inModule = r;
        moduleRecs.push(r);
        byDimensions.add(r);
        // ce qu'elle contient sans catégorie en fait partie (comme une Viewbox marquée « C'est une Viewbox », extension
        // 1.5.1) : à Berne, ses UPN, raccords, EPDM… sont classés « Viewbox » à la main dans les 14 box nommées, pas
        // dans le composant des 8 autres — l'étude structure les aurait demandés un par un
        for (const d of descendants(r)) {
          if (d.context || d.category) continue;
          d.category = 'VIEWBOX';
          d.source = 'inherited';
        }
      }
      markAssemblies();
      const names = extra.map((r) => r.sourceName || r.name).filter((s) => s && !/^VBXE-\d+$/.test(s));
      const ids = extra.length === 1 ? extra[0].moduleId : `${extra[0].moduleId} à ${extra[extra.length - 1].moduleId}`;
      warnings.push({
        code: 'MODULES_BY_DIMENSIONS',
        severity: 'warning',
        message:
          `${extra.length} Viewbox sans nom VBX-xx${names.length ? ` (${names.slice(0, 8).join(', ')}${names.length > 8 ? '…' : ''})` : ''} reconnue(s) à leurs dimensions (${sizesText} mm, au moins ${fmt(DIM_MODULE_MIN_HEIGHT)} mm de haut) et numérotée(s) ${ids} dans VEM. ` +
          `Pour garder ces numéros, réexporte avec l'extension SketchUp Viewbox 1.6.1 ou plus récente (elle les numérote de la même façon), ou donne-leur ces noms dans SketchUp.`,
        nodeIds: extra.map((r) => r.id),
      });
    }
  }
  // Viewbox reconnues à leurs dimensions : leurs conteneurs aussi sont des ensembles (pas classés)
  if (detectedBy === 'dimensions') markAssemblies();
  // Géométrie brute directement dans la définition d'un module (sans nom) = sa structure.
  for (const m of moduleRecs) {
    for (const c of m.children) {
      if (!c.category && !c.name && c.kind === 'mesh') {
        c.category = 'STRUCTURE';
        c.source = 'inherited';
      }
    }
  }
  if (moduleRecs.length === 0) {
    warnings.push({
      code: 'NO_MODULES',
      severity: 'blocking',
      message: `Aucune Viewbox détectée : aucun objet nommé VBX-xx et aucun ensemble de ${sizesText} mm (± ${tol}) trouvé. Ajoute la taille de tes Viewbox dans Réglages si elle n'y est pas.`,
    });
  }

  // ─── 7. Dimensions des modules (dans leur repère), contrôle d'unités ───
  const moduleInfos: ModuleInfo[] = [];
  const structureMinY = new Map<Rec, number>();
  for (const m of moduleRecs) {
    // Mesure sur tout le module sauf les pieds (ils débordent souvent de l'emprise).
    const all = descendants(m, (d) => !d.context).filter((d) => d.kind === 'mesh');
    const noFeet = all.filter((d) => d.category !== 'PIED');
    const leaves = noFeet.length ? noFeet : all;
    const fd = frameDims(m.obj, leaves.map((d) => d.obj)) ?? { plan: [0, 0] as [number, number], height: 0 };
    const sBox = new Box3();
    for (const l of leaves) sBox.union(l.box);
    structureMinY.set(m, sBox.isEmpty() ? m.box.min.y : sBox.min.y);
    const mm = manifestModules.get(m.moduleId!);
    const nominal = mm?.nominalPlanMm?.[0] && mm.nominalPlanMm[1] ? mm.nominalPlanMm : null;
    const near = nearestSize(fd.plan[0], fd.plan[1], sizes, tol);
    const expected: ModuleInfo['expected'] = nominal
      ? { label: mm?.type || 'dimensions nominales', long: Math.max(...nominal), short: Math.min(...nominal), source: 'nominal' }
      : { label: near.size.label, long: near.size.long, short: near.size.short, source: 'standard' };
    const check = checkPlanDims(fd.plan[0], fd.plan[1], expected, tol);
    const info: ModuleInfo = {
      id: m.moduleId!,
      nodeId: m.id,
      // box reconnue à ses dimensions : son nom d'origine dans SketchUp (« VB06 »), pas le nom technique d'export
      name: (byDimensions.has(m) && m.sourceName) || m.name || m.defName,
      level: 0,
      planDimsMm: [Math.round(fd.plan[0] * 10) / 10, Math.round(fd.plan[1] * 10) / 10],
      heightMm: Math.round(fd.height * 10) / 10,
      expected,
      dimsOk: check.ok,
      bboxMm: toBBox(m.box) ?? [0, 0, 0, 0, 0, 0],
      itemIds: [],
      detectedBy: byDimensions.has(m) ? 'dimensions' : 'name',
    };
    if (mm?.type) info.type = mm.type;
    // désignation (« Escalier intérieur ») et ensemble de la Viewbox (extension ≥ 1.5.0)
    if (typeof mm?.label === 'string' && mm.label.trim()) {
      info.label = mm.label.trim().slice(0, 120);
      m.label = info.label;
    }
    const asm = typeof mm?.assembly === 'string' ? assemblyByExport.get(mm.assembly) : undefined;
    if (asm) info.assembly = (typeof asm.label === 'string' && asm.label.trim()) || asm.name || mm!.assembly!;
    else if (!mm) {
      // box sans entrée « module » du manifest : l'ensemble SketchUp qui la contient, s'il en est un
      for (let p = m.parent; p; p = p.parent) {
        const x = p.name ? assemblyByKey.get(daeNameKey(p.name)) : undefined;
        if (!x) continue;
        const a = (typeof x.label === 'string' && x.label.trim()) || (typeof x.name === 'string' && x.name) || '';
        if (a) info.assembly = a;
        break;
      }
    }
    const sp = cleanStructParams(mm?.structParams);
    if (sp) info.structParams = sp;
    if (mm?.structSource === 'template' || mm?.structSource === 'drawn') info.structSource = mm.structSource;
    if (mm?.structureRef && structures[mm.structureRef] && Array.isArray(mm.transform) && mm.transform.length === 16 && mm.transform.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      info.structureRef = mm.structureRef;
      info.skpTransform = [...mm.transform];
    }
    moduleInfos.push(info);
  }
  const badDims = moduleInfos.filter((m) => !m.dimsOk);
  if (badDims.length) {
    const med = (arr: number[]) => arr.slice().sort((a, b) => a - b)[Math.floor(arr.length / 2)];
    const suspect =
      badDims.length === moduleInfos.length
        ? suspectScaleFactor(med(badDims.map((m) => m.planDimsMm[0])), med(badDims.map((m) => m.planDimsMm[1])), sizes)
        : null;
    if (suspect) {
      warnings.push({
        code: 'UNIT_SUSPECT',
        severity: 'blocking',
        message: `Problème d'unités : les Viewbox mesurent ~${fmt(badDims[0].planDimsMm[0])} × ${fmt(badDims[0].planDimsMm[1])} mm au lieu de ${sizesText}. Facteur suspecté ${suspect.label}. Vérifie les unités du modèle SketchUp (Fenêtre › Infos sur le modèle › Unités) avant de réexporter.`,
        nodeIds: badDims.map((m) => m.nodeId),
      });
    } else {
      for (const m of badDims) {
        const e = m.expected;
        warnings.push({
          code: 'MODULE_DIMS',
          severity: 'warning',
          message: `${m.id} mesure ${fmt(m.planDimsMm[0])} × ${fmt(m.planDimsMm[1])} mm en plan, pieds exclus (attendu ${e.long} × ${e.short} ± ${tol} : ${e.source === 'nominal' ? `dimensions nominales « ${e.label} » saisies dans SketchUp` : `taille standard la plus proche, ${e.label}`}). Si c'est un autre type de Viewbox, saisis ses dimensions nominales dans l'extension SketchUp ou ajoute la taille dans Réglages.`,
          nodeIds: [m.nodeId],
        });
      }
    }
  }

  // ─── 8. Niveaux (min Y de la structure, tolérance 200 mm) ───
  const levelOf = groupLevels(moduleRecs.map((m) => structureMinY.get(m)!));
  const levelMap = new Map<number, LevelInfo>();
  moduleRecs.forEach((m, i) => {
    const lv = levelOf[i];
    moduleInfos[i].level = lv;
    let li = levelMap.get(lv);
    if (!li) levelMap.set(lv, (li = { level: lv, label: levelLabel(lv), minYmm: Math.round(structureMinY.get(m)!), moduleIds: [] }));
    li.minYmm = Math.min(li.minYmm, Math.round(structureMinY.get(m)!));
    li.moduleIds.push(m.moduleId!);
  });
  const levels = [...levelMap.values()].sort((a, b) => a.level - b.level);
  const levelForY = (y: number): number | null => {
    let best: number | null = null;
    for (const l of levels) if (y >= l.minYmm - 200) best = l.level;
    return best ?? (levels.length ? levels[0].level : null);
  };
  const moduleLevel = new Map<Rec, number>(moduleRecs.map((m, i) => [m, levelOf[i]]));

  // ─── 9. Rattachement : hiérarchie, puis position (boîte du module + 50 mm), sinon éléments communs ───
  const assignment = new Map<Rec, { moduleId: string | null; how: NonNullable<NodeInfo['assignment']>; level: number | null }>();
  const assignSubtree = (r: Rec, v: { moduleId: string | null; how: NonNullable<NodeInfo['assignment']>; level: number | null }) => {
    assignment.set(r, v);
    for (const d of descendants(r)) assignment.set(d, v);
  };
  for (const m of moduleRecs) {
    const lv = moduleLevel.get(m) ?? null;
    assignSubtree(m, { moduleId: m.moduleId, how: 'hierarchy', level: lv });
  }
  const containsModule = (r: Rec): boolean => r.moduleId !== null || r.children.some(containsModule);
  const freeRoots: Rec[] = [];
  // Un groupe libre dessiné pour plusieurs Viewbox à la fois (ENVELOPPE, CLOISONS, FACADE… de toute l'installation) est
  // ouvert : chacun de ses sous-groupes est rattaché à la box où il se trouve, au lieu que tout le groupe aille à la box
  // qui contient son centre (Bern 14.12.2026 : une box montrait tous les murs du bâtiment, les 21 autres aucun).
  // Ouvert seulement s'il entre vraiment dans au moins deux box (un escalier ou un décor posé à côté reste entier) ;
  // jamais pour un objet qui doit rester d'une pièce (structure, escalier, terrasse, garde-corps, cadre textile) ni COMMUN_.
  const inBox = moduleRecs.map((m) => m.box.clone().expandByScalar(SPLIT_MARGIN));
  const fitsOneBox = (r: Rec) => inBox.some((b) => b.containsBox(r.box));
  const moduleLong = Math.max(0, ...moduleRecs.map((m) => {
    const s = m.box.getSize(new Vector3());
    return Math.max(s.x, s.z);
  }));
  const overlapsBox = (r: Rec, m: Rec) =>
    Math.min(r.box.max.x, m.box.max.x) - Math.max(r.box.min.x, m.box.min.x) >= SPLIT_OVERLAP &&
    Math.min(r.box.max.z, m.box.max.z) - Math.max(r.box.min.z, m.box.min.z) >= SPLIT_OVERLAP &&
    Math.min(r.box.max.y, m.box.max.y) - Math.max(r.box.min.y, m.box.min.y) > 0;
  const spansBoxes = (r: Rec): boolean => {
    if (moduleRecs.length < 2 || r.box.isEmpty() || fitsOneBox(r)) return false;
    if (r.textileFrame || (r.category && KEEP_WHOLE.some((k) => r.category === k || r.category!.startsWith(k + '-')))) return false;
    if (!r.children.some((c) => c.kind === 'group' && !c.context && !c.box.isEmpty())) return false;
    if (candidates(r).some((n) => isCommonName(n, rules))) return false;
    let n = 0;
    for (const m of moduleRecs) if (overlapsBox(r, m) && ++n >= 2) return true;
    return false;
  };
  const splitRoots = new Set<Rec>();
  const collectFree = (list: Rec[], split = false) => {
    for (const r of list) {
      if (r.context || r.moduleId) continue;
      if (containsModule(r)) collectFree(r.children);
      else if (r.box.isEmpty() && r.children.length === 0) continue;
      else if (spansBoxes(r)) collectFree(r.children, true);
      else {
        freeRoots.push(r);
        if (split) splitRoots.add(r);
      }
    }
  };
  collectFree(top);
  const expanded = moduleRecs.map((m) => ({ m, box: m.box.clone().expandByScalar(50) }));
  const commonIds: string[] = [];
  const orphans: Rec[] = [];
  for (const r of freeRoots) {
    const lv = r.box.isEmpty() ? null : levelForY(r.box.min.y);
    if (candidates(r).some((n) => isCommonName(n, rules))) {
      assignSubtree(r, { moduleId: null, how: 'common', level: lv });
      commonIds.push(r.id);
      continue;
    }
    const center = r.box.getCenter(new Vector3());
    // morceau d'un groupe ouvert plus long qu'une Viewbox et dans aucune (sol du couloir sur 35 m) : commun
    const size = r.box.getSize(new Vector3());
    const tooLong = splitRoots.has(r) && !r.box.isEmpty() && !fitsOneBox(r) && Math.max(size.x, size.z) > moduleLong + SPLIT_MARGIN;
    const hits = r.box.isEmpty() || tooLong ? [] : expanded.filter((e) => e.box.containsPoint(center));
    if (hits.length) {
      const vol = (b: Box3) => {
        const s = b.getSize(new Vector3());
        return s.x * s.y * s.z;
      };
      const best = hits.sort((a, b) => vol(a.m.box) - vol(b.m.box))[0].m;
      assignSubtree(r, { moduleId: best.moduleId, how: 'spatial', level: moduleLevel.get(best) ?? null });
      continue;
    }
    assignSubtree(r, { moduleId: null, how: 'common', level: lv });
    commonIds.push(r.id);
    // (un morceau d'un groupe ouvert, ex. le bardage extérieur, n'est pas un accessoire égaré)
    if (r.category && rules.accessoryKeys.has(r.category) && !splitRoots.has(r)) orphans.push(r);
  }

  // ─── 10. Rôles, articles (items = plus haut nœud classé), non classés ───
  const role = new Map<Rec, NodeInfo['role']>();
  const unclassified: Rec[] = [];
  const itemsByModule = new Map<string, string[]>();
  const walkItems = (list: Rec[], moduleId: string | null) => {
    for (const r of list) {
      if (r.context) {
        role.set(r, 'context');
        continue;
      }
      if (r.category) {
        role.set(r, 'item');
        for (const d of descendants(r)) role.set(d, d.context ? 'context' : 'part');
        if (moduleId) {
          const l = itemsByModule.get(moduleId) ?? [];
          l.push(r.id);
          itemsByModule.set(moduleId, l);
        }
        continue;
      }
      const hasClassifiedBelow = descendants(r).some((d) => d.category && !d.context);
      if (hasClassifiedBelow) {
        role.set(r, 'wrapper');
        walkItems(r.children, moduleId);
      } else if (r.triangles > 0) {
        role.set(r, 'item');
        for (const d of descendants(r)) role.set(d, 'part');
        unclassified.push(r);
        if (moduleId) {
          const l = itemsByModule.get(moduleId) ?? [];
          l.push(r.id);
          itemsByModule.set(moduleId, l);
        }
      } else {
        role.set(r, 'wrapper');
      }
    }
  };
  for (const m of moduleRecs) {
    role.set(m, 'module');
    walkItems(m.children, m.moduleId);
  }
  for (const r of freeRoots) {
    const a = assignment.get(r);
    walkItems([r], a?.how === 'spatial' ? a.moduleId : null);
  }
  moduleInfos.forEach((mi) => (mi.itemIds = itemsByModule.get(mi.id) ?? []));

  // ─── 11. Avertissements complémentaires ───
  if (unclassified.length) {
    warnings.push({
      code: 'UNCLASSIFIED',
      severity: 'warning',
      message: `${unclassified.length} objet(s) non classé(s) : leur nom ne correspond à aucune catégorie (VITRE-SEAMLESS, MUR-LEGER, PORTE-SIMPLE, STRUCTURE…). Renomme-les dans SketchUp ou ajoute une règle dans Réglages.`,
      nodeIds: unclassified.map((r) => r.id),
    });
  }
  if (orphans.length) {
    warnings.push({
      code: 'ORPHAN_ACCESSORY',
      severity: 'warning',
      message: `${orphans.length} accessoire(s) (vitres, murs, portes) hors de toute Viewbox : place-les à l'intérieur du composant de leur Viewbox, ou préfixe-les COMMUN_ s'ils sont partagés.`,
      nodeIds: orphans.map((r) => r.id),
    });
  }
  if (cleanup.backToBack > 0) {
    warnings.push({
      code: 'TWO_SIDED_FACES',
      severity: 'info',
      message: `${fmt(cleanup.backToBack)} faces doublées dos à dos supprimées (faces peintes des deux côtés dans SketchUp, ou option « Export Two-Sided Faces » activée).`,
    });
  }
  if (cleanup.duplicate - cleanup.backToBack > 0) {
    warnings.push({ code: 'DUPLICATE_TRIANGLES', severity: 'info', message: `${fmt(cleanup.duplicate - cleanup.backToBack)} triangles en double supprimés.` });
  }
  if (cleanup.degenerate > 0) {
    warnings.push({ code: 'DEGENERATE_TRIANGLES', severity: 'info', message: `${fmt(cleanup.degenerate)} triangles dégénérés (aire nulle) supprimés.` });
  }
  const totalTriangles = top.reduce((s, r) => s + (r.context ? 0 : r.triangles), 0);
  if (totalTriangles > EXCESSIVE_TOTAL_TRIANGLES) {
    warnings.push({
      code: 'TRIANGLES_TOTAL',
      severity: 'warning',
      message: `Modèle très lourd : ${fmt(totalTriangles)} triangles. Les vues 2D seront lentes ; purge le modèle et simplifie les objets très détaillés.`,
    });
  }
  const heavy = [...role.entries()].filter(([r, ro]) => ro === 'item' && r.triangles > EXCESSIVE_ITEM_TRIANGLES).map(([r]) => r);
  if (heavy.length) {
    warnings.push({
      code: 'TRIANGLES_ITEM',
      severity: 'warning',
      message: `${heavy.length} objet(s) de plus de ${fmt(EXCESSIVE_ITEM_TRIANGLES)} triangles (vis, textes 3D, objets importés ?).`,
      nodeIds: heavy.map((r) => r.id),
    });
  }
  if (source.format === 'dae' && !hasEdges) {
    warnings.push({
      code: 'NO_EDGES',
      severity: 'info',
      message: "Le .dae ne contient pas les arêtes SketchUp (option « Export Edges » désactivée) : elles seront recalculées.",
    });
  }
  if (!manifest) {
    warnings.push({
      code: 'NO_MANIFEST',
      severity: 'info',
      message: "Pas de manifest.json : classement par les noms uniquement (les balises/tags SketchUp sont perdus dans le .dae). Utilise l'extension Viewbox pour exporter.",
    });
  } else {
    const unmatchedModules = manifest.modules.filter((m) => !moduleRecs.some((r) => r.moduleId === moduleIdFromName(m.id, rules)));
    const unmatchedEntries = allManifestEntries.filter((e) => !manifestMatched.has(e));
    if (unmatchedModules.length || unmatchedEntries.length) {
      const names = [...unmatchedModules.map((m) => m.id), ...unmatchedEntries.map((e) => e.name)];
      warnings.push({
        code: 'MANIFEST_UNMATCHED',
        severity: 'warning',
        message: `${names.length} élément(s) du manifest introuvable(s) dans le .dae (${names.slice(0, 8).join(', ')}${names.length > 8 ? '…' : ''}). Réexporte le .dae et le manifest ensemble.`,
      });
    }
  }

  // ─── 12. Sortie ───
  const nodes: NodeInfo[] = recs.map((r) => {
    const a = assignment.get(r);
    const info: NodeInfo = {
      id: r.id,
      name: r.name,
      parentId: r.parent?.id ?? null,
      kind: r.kind,
      role: r.context ? 'context' : (role.get(r) ?? 'wrapper'),
      category: r.context ? null : r.category,
      categorySource: r.context ? null : r.source,
      moduleId: r.context ? null : (a?.moduleId ?? null),
      assignment: r.context ? null : (a?.how ?? null),
      level: r.context ? null : (a?.level ?? null),
      bboxMm: toBBox(r.box),
      triangles: r.triangles,
    };
    if (r.defName && r.defName !== r.name) info.definition = r.defName;
    if (r.sourceName && r.sourceName !== r.name) info.sourceName = r.sourceName;
    if (r.label) info.label = r.label;
    if (r.materials.length) info.materialNames = r.materials;
    if (r.articleRef) info.articleRef = r.articleRef;
    if (r.glass) info.glass = true;
    if (r.textileFrame && !r.context) info.textileFrame = r.textileFrame;
    return info;
  });
  const contextIds = recs.filter((r) => r.context && !r.parent?.context).map((r) => r.id);
  const items = nodes.filter((n) => n.role === 'item').length;
  const stats: IngestStats = {
    nodes: recs.length,
    meshes,
    triangles: totalTriangles,
    degenerateRemoved: cleanup.degenerate,
    duplicateRemoved: cleanup.duplicate,
    backToBackRemoved: cleanup.backToBack,
    modules: moduleInfos.length,
    levels: levels.length,
    items,
    unclassified: unclassified.length,
    durationMs: Math.round(performance.now() - input.startedAt),
  };
  const severityOrder = { blocking: 0, warning: 1, info: 2 };
  warnings.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  return {
    index: {
      schema: 'vem-plans-index/1',
      engineVersion: ENGINE_VERSION,
      createdAt: new Date().toISOString(),
      source: { ...source, hasEdges },
      stats,
      nodes,
      modules: moduleInfos,
      levels,
      commonIds,
      contextIds,
      warnings,
      ...(Object.keys(structures).length ? { structures } : {}),
    },
    objectsById,
  };
}
