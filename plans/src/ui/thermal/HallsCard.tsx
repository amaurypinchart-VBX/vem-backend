// Lot 5 (17.12.2026) — halls / tentes Spantech dans l'étude « bâtiment saisi » : longueur, portée, égout, faîtage,
// un ou deux pans, bandes translucides par pan, parois par face, plancher du hall. Les surfaces affichées viennent de
// `hallGeometry` (même calcul que l'étude) ; un hall garde son identifiant (H1, H2…) à côté des niveaux.
import type { ReactNode } from 'react';
import type { GenericStudyResult, GenericStudySettings } from '../../thermal/core/genericStudy';
import type { GenericFloorKind } from '../../thermal/core/genericBuilding';
import type { HallParams, HallStrip } from '../../thermal/core/hall';
import { exampleHall, hallGeometry } from '../../thermal/core/hall';
import type { UseKey } from '../../thermal/core/zones';
import { ZONE_USES } from '../../thermal/core/zones';
import { fmtNumber } from '../../thermal/core/units';
import type { ThermalLibrary } from '../../thermal/library/merge';

type Set = (f: (s: GenericStudySettings) => GenericStudySettings) => void;
const n2 = (v: number | undefined, d = 2) => (v === undefined || !Number.isFinite(v) ? '—' : fmtNumber(v, d));
const numIn = (v: number | undefined, on: (n: number | undefined) => void, testid: string, w = 64, step = 'any') => (
  <input type="number" step={step} style={{ width: w }} value={v ?? ''} onChange={(e) => on(e.target.value === '' ? undefined : Number(e.target.value))} data-testid={testid} />
);
const FLOOR_KINDS: Array<[GenericFloorKind, string]> = [
  ['ground', 'sur terre-plein'],
  ['crawl', 'sur vide sanitaire ventilé'],
  ['outside', 'sur air extérieur'],
  ['unheated', 'sur local non chauffé'],
];
const WALL_FACES: Array<[string, string]> = [
  ['long-A', 'long pan A'],
  ['long-B', 'long pan B'],
  ['pignon-A', 'pignon A'],
  ['pignon-B', 'pignon B'],
];

/** Prochain identifiant libre H1, H2… */
export function nextHallId(halls: HallParams[] | undefined): string {
  const used = new Set((halls ?? []).map((h) => h.id));
  let i = 1;
  while (used.has(`H${i}`)) i++;
  return `H${i}`;
}

export function HallsCard({ s, set, lib, result, zoneRow }: { s: GenericStudySettings; set: Set; lib: ThermalLibrary; result: GenericStudyResult | null; zoneRow: (id: string, use: UseKey) => ReactNode }) {
  const b = s.building;
  const halls = b.halls ?? [];
  const setHalls = (f: (h: HallParams[]) => HallParams[]) => set((x) => ({ ...x, building: { ...x.building, halls: f(x.building.halls ?? []) } }));
  const setHall = (id: string, patch: Partial<HallParams>) => setHalls((hs) => hs.map((h) => (h.id === id ? { ...h, ...patch } : h)));
  const consOf = (el: 'wall' | 'roof' | 'floor') => [...lib.constructions.values()].filter((c) => c.element === el).sort((a, c) => a.name.localeCompare(c.name));
  const sel = (el: 'wall' | 'roof' | 'floor', value: string | undefined, on: (k: string) => void, testid: string, empty?: string) => (
    <select value={value ?? ''} onChange={(e) => on(e.target.value)} style={{ maxWidth: 360 }} data-testid={testid}>
      {empty !== undefined && <option value="">{empty}</option>}
      {consOf(el).map((c) => (
        <option key={c.key} value={c.key}>
          {c.name}
          {result?.U[c.key] !== undefined ? ` — U ${n2(result.U[c.key], 3)}` : ''}
        </option>
      ))}
    </select>
  );
  const add = () =>
    setHalls((hs) => {
      const id = nextHallId(hs);
      const h = exampleHall(id, b.walls.construction, b.roof.construction, b.floor.construction);
      // plancher du hall : le λ du sol et le b se saisissent pour ce hall (jamais repris d'office)
      return [...hs, { ...h, floor: { kind: 'ground', construction: b.floor.construction } }];
    });
  return (
    <div className="card" data-testid="halls-card">
      <div className="card-head">
        <h2>Halls et tentes</h2>
        <button className="btn small" onClick={add} data-testid="hall-add">
          ＋ Hall
        </button>
      </div>
      <div className="card-body" style={{ display: 'grid', gap: 10 }}>
        <div className="hint">
          Hall ou tente à un ou deux pans, en dimensions extérieures (mètres). Chaque hall garde son identifiant (H1, H2…) : ses faces, son plancher et ses jonctions sont comptés à part des niveaux, même s’il porte le même nom.
        </div>
        {!halls.length && <div className="hint">Aucun hall.</div>}
        {halls.map((h, i) => {
          const g = hallGeometry(h);
          const two = h.roof === 'two';
          const face = (id: string) => g.faces.find((f) => f.id === `${h.id}:${id}`)?.area;
          const setSlope = (k: number, patch: Partial<HallParams['slopes'][number]>) => setHall(h.id, { slopes: [0, 1].slice(0, two ? 2 : 1).map((j) => (j === k ? { ...(h.slopes[j] ?? {}), ...patch } : (h.slopes[j] ?? {}))) });
          const setStrip = (k: number, sid: string, patch: Partial<HallStrip>) => setSlope(k, { strips: (h.slopes[k]?.strips ?? []).map((x) => (x.id === sid ? { ...x, ...patch } : x)) });
          const setFloor = (patch: Partial<HallParams['floor']>) => setHall(h.id, { floor: { ...h.floor, ...patch } });
          const pitch = (Math.atan2(h.rise, two ? h.span / 2 : h.span) * 180) / Math.PI;
          const refused = new Map(g.refused.map((x) => [x.id, x.text]));
          return (
            <div key={h.id} style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: 8, display: 'grid', gap: 6 }} data-testid={`hall-${i}`}>
              <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
                <span className="badge" data-testid={`hall-${i}-id`}>
                  {h.id}
                </span>
                <input value={h.name} onChange={(e) => setHall(h.id, { name: e.target.value })} style={{ width: 160 }} data-testid={`hall-${i}-name`} />
                <label>longueur {numIn(h.length / 1000, (v) => v && setHall(h.id, { length: v * 1000 }), `hall-${i}-L`, 60, '0.05')}</label>
                <label>portée {numIn(h.span / 1000, (v) => v && setHall(h.id, { span: v * 1000 }), `hall-${i}-span`, 60, '0.05')}</label>
                <label>égout {numIn(h.eaves / 1000, (v) => v && setHall(h.id, { eaves: v * 1000 }), `hall-${i}-eaves`, 56, '0.05')}</label>
                <label title="hauteur du faîtage au-dessus de l’égout (un pan : différence entre les deux égouts)">faîtage + {numIn(h.rise / 1000, (v) => setHall(h.id, { rise: (v ?? 0) * 1000 }), `hall-${i}-rise`, 56, '0.05')}</label>
                <select value={h.roof} onChange={(e) => setHall(h.id, { roof: e.target.value as HallParams['roof'], slopes: e.target.value === 'two' ? [h.slopes[0] ?? {}, h.slopes[1] ?? {}] : [h.slopes[0] ?? {}] })} data-testid={`hall-${i}-roof`}>
                  <option value="two">deux pans</option>
                  <option value="mono">un pan</option>
                </select>
                <label title="azimut de la normale extérieure du long pan A, 0 = nord, 90 = est">azimut (°) {numIn(h.azimuth, (v) => setHall(h.id, { azimuth: v }), `hall-${i}-azimuth`, 50)}</label>
                <select value={h.use ?? 'sport'} onChange={(e) => setHall(h.id, { use: e.target.value as UseKey })} data-testid={`hall-${i}-use`}>
                  {ZONE_USES.map((u) => (
                    <option key={u.key} value={u.key}>
                      {u.label}
                    </option>
                  ))}
                </select>
                <button className="btn small ghost" onClick={() => setHalls((hs) => hs.filter((x) => x.id !== h.id))} data-testid={`hall-${i}-del`}>
                  ✕
                </button>
              </div>
              {zoneRow(h.id, h.use ?? 'sport')}
              <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
                <label>Murs longs {sel('wall', h.walls.long, (k) => setHall(h.id, { walls: { ...h.walls, long: k } }), `hall-${i}-wall`)}</label>
                <label>Pignons {sel('wall', h.walls.gable, (k) => setHall(h.id, { walls: { ...h.walls, gable: k || undefined } }), `hall-${i}-gable`, '— comme les murs longs —')}</label>
                <label>Toiture {sel('roof', h.roofConstruction, (k) => setHall(h.id, { roofConstruction: k }), `hall-${i}-roofc`)}</label>
              </div>
              {[0, 1].slice(0, two ? 2 : 1).map((k) => {
                const tag = String.fromCharCode(65 + k);
                const strips = h.slopes[k]?.strips ?? [];
                return (
                  <div key={k} style={{ paddingLeft: 8, borderLeft: '3px solid #e5e7eb' }} data-testid={`hall-${i}-slope-${k}`}>
                    <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
                      <b>Pan {tag}</b>
                      {sel('roof', h.slopes[k]?.construction, (c) => setSlope(k, { construction: c || undefined }), `hall-${i}-slope-${k}-c`, '— comme la toiture du hall —')}
                      <span className="hint">
                        {n2(face(`pan-${tag}`), 2)} m² opaques · largeur dans la pente {n2(g.slopeWidth, 3)} m
                      </span>
                      <button className="btn small ghost" onClick={() => setSlope(k, { strips: [...strips, { id: `${tag}${strips.length + 1}`, width: 1000, length: Math.max(1000, h.length - 2000) }] })} data-testid={`hall-${i}-strip-add-${k}`}>
                        ＋ Bande translucide
                      </button>
                    </div>
                    {strips.map((st) => (
                      <div key={st.id} className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 4 }} data-testid={`hall-${i}-strip-${st.id}`}>
                        <span>bande {st.id}</span>
                        <label>largeur (m) {numIn(st.width / 1000, (v) => v && setStrip(k, st.id, { width: v * 1000 }), `hall-${i}-strip-${st.id}-w`, 56, '0.05')}</label>
                        <label>longueur (m) {numIn(st.length / 1000, (v) => v && setStrip(k, st.id, { length: v * 1000 }), `hall-${i}-strip-${st.id}-l`, 56, '0.05')}</label>
                        <label>U (W/m²K) {numIn(st.U, (v) => setStrip(k, st.id, { U: v }), `hall-${i}-strip-${st.id}-u`, 54, '0.01')}</label>
                        <input placeholder="source du U (fiche, page)" value={st.source ?? ''} onChange={(e) => setStrip(k, st.id, { source: e.target.value || undefined })} style={{ width: 200 }} data-testid={`hall-${i}-strip-${st.id}-source`} />
                        <button className="btn small ghost" onClick={() => setSlope(k, { strips: strips.filter((x) => x.id !== st.id) })} data-testid={`hall-${i}-strip-${st.id}-del`}>
                          ✕
                        </button>
                        {refused.get(st.id) && (
                          <span style={{ color: '#dc2626' }} data-testid={`hall-${i}-strip-${st.id}-refused`}>
                            refusée : {refused.get(st.id)}
                          </span>
                        )}
                        {st.U === undefined && <span className="hint">U à saisir depuis la fiche du produit</span>}
                      </div>
                    ))}
                  </div>
                );
              })}
              <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
                <label>
                  Plancher du hall{' '}
                  <select value={h.floor.kind} onChange={(e) => setHall(h.id, { floor: { kind: e.target.value as GenericFloorKind, construction: h.floor.construction } })} data-testid={`hall-${i}-floor-kind`}>
                    {FLOOR_KINDS.map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                {sel('floor', h.floor.construction, (k) => setFloor({ construction: k }), `hall-${i}-floor`)}
                {(h.floor.kind === 'ground' || h.floor.kind === 'crawl') && (
                  <>
                    <label>λ du sol (W/mK) {numIn(h.floor.lambdaGround, (v) => setFloor({ lambdaGround: v }), `hall-${i}-lambda`, 50, '0.1')}</label>
                    <input placeholder="source (étude de sol…)" value={h.floor.lambdaGroundSource ?? ''} onChange={(e) => setFloor({ lambdaGroundSource: e.target.value || undefined })} style={{ width: 180 }} data-testid={`hall-${i}-lambda-source`} />
                  </>
                )}
                {h.floor.kind === 'crawl' && (
                  <>
                    <label>hauteur (mm) {numIn(h.floor.h, (v) => setFloor({ h: v }), `hall-${i}-h`, 56)}</label>
                    <label>ouvertures (m²/m) {numIn(h.floor.eps, (v) => setFloor({ eps: v }), `hall-${i}-eps`, 56, '0.001')}</label>
                  </>
                )}
                {h.floor.kind === 'unheated' && (
                  <>
                    <label>b {numIn(h.floor.b, (v) => setFloor({ b: v }), `hall-${i}-b`, 50, '0.05')}</label>
                    <input placeholder="source de b" value={h.floor.bSource ?? ''} onChange={(e) => setFloor({ bSource: e.target.value || undefined })} style={{ width: 160 }} data-testid={`hall-${i}-b-source`} />
                  </>
                )}
              </div>
              <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                {WALL_FACES.map(([f, label]) => {
                  const id = `${h.id}:${f}`;
                  const n = b.openings.filter((o) => o.edge === id).reduce((a, o) => a + o.count, 0);
                  const none = (b.walls.noOpenings ?? []).includes(id);
                  return (
                    <span key={f} style={{ border: '1px solid #e5e7eb', borderRadius: 6, padding: '2px 6px' }} data-testid={`hall-${i}-face-${f}`}>
                      {label} {n2(face(f), 2)} m²{n ? ` · ${n} baie${n > 1 ? 's' : ''}` : ''}{' '}
                      <button
                        className="btn small ghost"
                        onClick={() => set((x) => ({ ...x, building: { ...x.building, openings: [...x.building.openings, { id: `B${x.building.openings.length + 1}`, edge: id, kind: f.startsWith('pignon') ? 'door' : 'window', w: f.startsWith('pignon') ? 4000 : 1200, h: f.startsWith('pignon') ? Math.min(3500, h.eaves - 200) : 1400, count: 1, frame: 100, position: 'middle' }] } }))}
                        data-testid={`hall-${i}-face-${f}-opening`}
                      >
                        ＋ Baie
                      </button>
                      {!n && (
                        <label className="hint">
                          <input
                            type="checkbox"
                            checked={none}
                            onChange={(e) => set((x) => ({ ...x, building: { ...x.building, walls: { ...x.building.walls, noOpenings: e.target.checked ? [...(x.building.walls.noOpenings ?? []), id] : (x.building.walls.noOpenings ?? []).filter((k) => k !== id) } } }))}
                            data-testid={`hall-${i}-face-${f}-none`}
                          />{' '}
                          aucune baie
                        </label>
                      )}
                    </span>
                  );
                })}
              </div>
              <div className="hint" data-testid={`hall-${i}-areas`}>
                Pans {n2(g.faces.filter((f) => f.element === 'roof' || f.strip).reduce((a, f) => a + f.area, 0), 2)} m² (pente {n2(pitch, 1)}°) · longs pans {n2((face('long-A') ?? 0) + (face('long-B') ?? 0), 2)} m² · pignons {n2((face('pignon-A') ?? 0) + (face('pignon-B') ?? 0), 2)} m² · sol {n2(g.floorArea, 2)} m² · volume {n2(g.volume, 1)} m³ · égouts {n2(g.lengths.eaves, 2)} m · rives {n2(g.lengths.rake, 2)} m{two ? ` · faîtage ${n2(g.lengths.ridge, 2)} m` : ''}
              </div>
              {g.warnings.map((w) => (
                <div key={w} className="hint" style={{ color: '#b45309' }}>
                  {w}
                </div>
              ))}
            </div>
          );
        })}
        {halls.length > 0 && (
          <div className="hint">
            Égouts et rives : calculés avec la coupe « mur ↔ toiture » d’une toiture plate (à vérifier). Faîtage et bords des bandes translucides : pas de coupe 2D dans l’outil — ψ à saisir depuis un catalogue (onglet Parois & baies), sinon l’étude reste incomplète.
          </div>
        )}
      </div>
    </div>
  );
}
