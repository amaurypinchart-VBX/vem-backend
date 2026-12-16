// Saisie d'un jeu d'exigences (T17) — U max par paroi, U moyen, ψ max, fRsi min, avec le nom et la source du texte
// (aucune valeur réglementaire n'est fournie par l'outil). Partagé par l'étude Viewbox (Bilan) et le bâtiment saisi.
import type { RequirementSet } from '../../thermal/core/requirements';
import { SEED_REQUIREMENTS } from '../../thermal/core/requirements';

const numIn = (v: number | undefined, on: (n: number | undefined) => void, testid: string, w = 56, step = '0.01') => (
  <input type="number" step={step} style={{ width: w }} value={v ?? ''} onChange={(e) => on(e.target.value === '' ? undefined : Number(e.target.value))} data-testid={testid} />
);

export function RequirementFields({ req, onChange, testid = 'requirement' }: { req?: RequirementSet; onChange: (r: RequirementSet | undefined) => void; testid?: string }) {
  const setReq = (patch: Partial<RequirementSet>) =>
    onChange({ id: req?.id ?? `REQ-${Date.now().toString(36)}`, name: '', source: { kind: 'user', ref: '', date: new Date().toISOString().slice(0, 10) }, status: 'suggested', ...req, ...patch });
  return (
    <details open={!!req} data-testid={testid}>
      <summary>Exigences (U max par paroi, avec leur source) — T17</summary>
      <div className="row" style={{ flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
        <label>
          jeu connu{' '}
          <select
            value={SEED_REQUIREMENTS.some((x) => x.id === req?.id) ? req?.id : ''}
            onChange={(e) => {
              const x = SEED_REQUIREMENTS.find((y) => y.id === e.target.value);
              if (x) onChange(JSON.parse(JSON.stringify(x)) as RequirementSet);
            }}
            style={{ width: 'auto', maxWidth: 360 }}
            data-testid="req-preset"
          >
            <option value="">— saisi à la main —</option>
            {SEED_REQUIREMENTS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          nom <input value={req?.name ?? ''} onChange={(e) => setReq({ name: e.target.value })} placeholder="ex. exigence du canton / de la ville" style={{ width: 220 }} data-testid="req-name" />
        </label>
        <label>
          source (texte, article) <input value={req?.source.ref ?? ''} onChange={(e) => setReq({ source: { ...(req?.source ?? { kind: 'user', date: new Date().toISOString().slice(0, 10) }), ref: e.target.value } as RequirementSet['source'] })} style={{ width: 260 }} data-testid="req-source" />
        </label>
        {(['wall', 'roof', 'floor', 'window', 'door'] as const).map((k) => (
          <label key={k}>
            {{ wall: 'Murs', roof: 'Toiture', floor: 'Plancher', window: 'Fenêtres', door: 'Portes' }[k]} U ≤ {numIn(req?.umax?.[k], (v) => setReq({ umax: { ...(req?.umax ?? {}), [k]: v } }), `req-${k}`, 56, '0.01')}
          </label>
        ))}
        <label>U moyen ≤ {numIn(req?.umean, (v) => setReq({ umean: v }), 'req-umean', 56, '0.01')}</label>
        <label>ψ ≤ {numIn(req?.psiMax, (v) => setReq({ psiMax: v }), 'req-psi', 56, '0.01')}</label>
        <label>fRsi ≥ {numIn(req?.fRsiMin, (v) => setReq({ fRsiMin: v }), 'req-frsi', 56, '0.01')}</label>
        <label>
          <input type="checkbox" checked={req?.status === 'known'} onChange={(e) => setReq({ status: e.target.checked ? 'known' : 'suggested' })} /> vérifié sur le texte
        </label>
        {req?.source.quote && (
          <div className="hint" style={{ flexBasis: '100%' }} data-testid="req-quote">
            Texte : « {req.source.quote} »{req.source.page ? ` (p. ${req.source.page})` : ''}
          </div>
        )}
        {req?.note && (
          <div className="hint" style={{ flexBasis: '100%' }} data-testid="req-note">
            {req.note}
          </div>
        )}
        {req && (
          <button className="btn small ghost" onClick={() => onChange(undefined)}>
            ✕ Retirer
          </button>
        )}
      </div>
    </details>
  );
}
