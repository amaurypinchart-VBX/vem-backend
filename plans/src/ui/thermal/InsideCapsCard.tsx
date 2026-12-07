// « Réisolation par l'intérieur » (A. Pinchart 07.12.2026 : « je vais tout faire via l'intérieur, à fleur ; à tous
// les coins intérieurs on revient avec un PIR de 60 mm, de 40 mm dans les coins — il faut que je puisse le dire, pas
// oublier à ce niveau-là ») : dans la carte « Pose de la paroi », le capot intérieur de chaque type d'endroit présent
// (poteaux entre box, angles, rives, jonctions), et deux raccourcis « PIR 40 / 60 partout par l'intérieur ». Même
// réglage que l'étape 3 Capots (capot du type) ; les endroits réglés un par un sont signalés.
import type { Envelope } from '../../thermal/core/envelope';
import type { Cap, JunctionClass } from '../../thermal/core/presets';
import type { StudyResult, ThermalStudySettings } from '../../thermal/core/study';
import { BRIDGE_LABEL } from '../../thermal/core/study';
import { CAP_VARIANTS, capKeyOf, capText, customCapsFor, insideCapsEverywhere, setClassCap } from '../../thermal/core/caps';
import { fmtNumber } from '../../thermal/core/units';

/** Types d'endroits, dans l'ordre de la carte. */
const ORDER: JunctionClass[] = ['box-junction', 'corner-out', 'corner-in', 'roof-edge', 'floor-edge', 'roof-junction', 'floor-junction', 'stack-edge'];

export function InsideCapsBlock({ settings, set, env, result }: { settings: ThermalStudySettings; set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void; env: Envelope; result: StudyResult | null }) {
  const classes = ORDER.filter((c) => (settings.overrides.lengths?.[c] ?? env.lengths[c] ?? 0) > 0);
  if (!classes.length) return null;
  const optionsOf = (cls: JunctionClass): Cap[] => {
    const list = [...CAP_VARIANTS[cls], ...customCapsFor(cls, settings)].filter((c) => c.side === 'inside');
    const cur = settings.caps[cls];
    return cur && !list.some((c) => capKeyOf(c) === capKeyOf(cur)) ? [...list, cur] : list;
  };
  return (
    <div data-testid="inside-caps" style={{ marginTop: 8, padding: 8, border: '1px solid var(--line, #e5e7eb)', borderRadius: 6 }}>
      <b>Réisolation par l’intérieur</b> <span className="hint">— ce qu’on revient poser à l’intérieur sur les poteaux, les angles et les rives (calculé dans chaque coupe)</span>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
        <button className="btn small" onClick={() => set((s) => insideCapsEverywhere(s, classes, 40))} data-testid="inside-caps-40">
          PIR 40 mm partout
        </button>
        <button className="btn small" onClick={() => set((s) => insideCapsEverywhere(s, classes, 60))} data-testid="inside-caps-60">
          PIR 60 mm partout
        </button>
        <button className="btn small" onClick={() => set((s) => insideCapsEverywhere(s, classes, null))} data-testid="inside-caps-none">
          Retirer
        </button>
      </div>
      <table className="list" style={{ marginTop: 6 }}>
        <tbody>
          {classes.map((cls) => {
            const cur = settings.caps[cls] ?? null;
            const outside = cur && cur.side !== 'inside';
            const apart = Object.keys(settings.capsAt?.[cls] ?? {}).length;
            const b = result?.bridges.find((x) => x.cls === cls);
            return (
              <tr key={cls} data-testid={`inside-caps-${cls}`}>
                <td>
                  {BRIDGE_LABEL[cls]}
                  <div className="hint">
                    {fmtNumber(settings.overrides.lengths?.[cls] ?? env.lengths[cls] ?? 0, 1)} m{b?.psi !== undefined ? ` · ψ ${fmtNumber(b.psi, 3)} W/mK` : ''}
                    {b && b.risk > 0 ? ` · ⚠ ${b.risk} endroit${b.risk > 1 ? 's' : ''} à risque de moisissure` : b?.mould?.ok ? ' · ✔ pas de moisissure' : ''}
                  </div>
                </td>
                <td>
                  <select
                    value={capKeyOf(cur)}
                    onChange={(e) => {
                      const c = optionsOf(cls).find((x) => capKeyOf(x) === e.target.value) ?? null;
                      set((s) => setClassCap(s, cls, c));
                    }}
                    style={{ maxWidth: 300 }}
                    data-testid={`inside-caps-${cls}-select`}
                  >
                    <option value="">rien</option>
                    {optionsOf(cls).map((c) => (
                      <option key={capKeyOf(c)} value={capKeyOf(c)}>
                        {capText(cls, c)}
                      </option>
                    ))}
                  </select>
                  {outside && <div className="hint">capot par l’extérieur choisi à l’étape 3</div>}
                  {apart > 0 && <div className="hint">+ {apart} endroit{apart > 1 ? 's' : ''} réglé{apart > 1 ? 's' : ''} un par un (étape 3)</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="hint">Une paroi plus épaisse que les poteaux passe déjà derrière eux : le capot est alors une cornière posée dans l’angle de la pièce, sur la face intérieure des murs.</div>
    </div>
  );
}
