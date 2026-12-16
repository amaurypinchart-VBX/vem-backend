// « Données du contrat de Berne » (lot C, 16.12.2026) : applique d'un clic l'exigence du LV K02001, 22 °C dans les
// vestiaires et douches, la halle voisine à 16 °C, 8 volumes/h, θe −7 °C et les portes U 1,0 du dossier du permis,
// chacune avec sa source ; montre ce qui a changé (ou pourquoi rien) et permet d'annuler.
import { useState } from 'react';
import type { ThermalStudySettings } from '../../thermal/core/study';
import type { PresetChange } from '../../thermal/core/projectPresets';
import { BERNE_CONTRACT, BERNE_SOURCES, applyBernContract } from '../../thermal/core/projectPresets';

export interface ContractUndo {
  before: ThermalStudySettings;
  changes: PresetChange[];
}

/** `undo` / `setUndo` tenus par la page : « Annuler » reste possible après être passé à une autre étape. */
export function ContractCard({
  settings,
  set,
  moduleIds,
  undo,
  setUndo,
}: {
  settings: ThermalStudySettings;
  set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void;
  moduleIds: string[];
  undo?: ContractUndo | null;
  setUndo?: (u: ContractUndo | null) => void;
}) {
  const [own, setOwn] = useState<ContractUndo | null>(null);
  const done = setUndo ? (undo ?? null) : own;
  const setDone = setUndo ?? setOwn;
  const C = BERNE_CONTRACT;
  const applied = settings.projectPreset?.id === 'berne-lv-k02001';
  return (
    <details className="card" style={{ padding: '8px 12px' }} open={!!done} data-testid="bern-contract">
      <summary>
        <b>📄 Données d’un contrat connu : Gymnasium Neufeld, Berne (LV K02001)</b>
        {applied && <span className="hint"> — appliquées le {settings.projectPreset!.at.slice(0, 10).split('-').reverse().join('.')}</span>}
      </summary>
      <div className="hint" style={{ margin: '6px 0' }}>
        Seulement pour une étude de ce projet-là (un autre projet de Berne a d’autres conditions). Reprend les conditions écrites dans le contrat ({BERNE_SOURCES.lv}) et dans le {BERNE_SOURCES.permit} : exigence U ≤ 0,20 par paroi opaque (lecture à confirmer), vestiaires et douches à {C.roomTheta} °C,{' '}
        {C.ach} renouvellements d’air par heure, halle voisine à {C.hallTheta} °C, θe {String(C.thetaE).replace('-', '−')} °C, portes U {String(C.doorU).replace('.', ',')}. L’usage des box n’est pas changé : régler d’abord
        quelles box sont des vestiaires ou des douches.
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button
          className="btn small"
          onClick={() => {
            const before = settings;
            const { changes } = applyBernContract(settings, moduleIds);
            set((s) => applyBernContract(s, moduleIds).settings);
            setDone({ before, changes });
          }}
          data-testid="bern-contract-apply"
        >
          {applied ? '↻ Réappliquer' : 'Appliquer à cette étude'}
        </button>
        {done && (
          <button
            className="btn small ghost"
            onClick={() => {
              const prev = done.before;
              set(() => prev);
              setDone(null);
            }}
            data-testid="bern-contract-undo"
          >
            ↩ Annuler
          </button>
        )}
      </div>
      {done && (
        <table className="list" style={{ marginTop: 8 }} data-testid="bern-contract-changes">
          <thead>
            <tr>
              <th>Donnée</th>
              <th>Avant</th>
              <th>Maintenant</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {done.changes.map((c) => (
              <tr key={c.id} data-testid={`bern-change-${c.id}`} data-skipped={c.skipped ? '1' : '0'}>
                <td>
                  {c.skipped ? '·' : '✔'} {c.label}
                  {c.skipped && <div className="hint">{c.skipped}</div>}
                </td>
                <td className="hint">{c.before}</td>
                <td>{c.after}</td>
                <td className="hint">{c.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}
