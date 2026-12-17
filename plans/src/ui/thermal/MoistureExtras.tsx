// Lot 6 (17.12.2026) — humidité intérieure : chauffage à combustion raccordé à un conduit ou non, douches (nombre par
// jour, eau dégagée par douche saisie avec sa source — jamais supposée). Partagé par l'étude Viewbox (tableau des
// locaux) et le bâtiment saisi (ligne du local).
import type { ZoneMoisture } from '../../thermal/core/moisture';

export function MoistureExtras({ mo, onChange, testid }: { mo: ZoneMoisture | undefined; onChange: (m: ZoneMoisture | undefined) => void; testid: string }) {
  const m = mo ?? {};
  const set = (patch: Partial<ZoneMoisture>) => {
    const next = { ...m, ...patch };
    const empty = Object.values(next).every((x) => x === undefined || x === false);
    onChange(empty ? undefined : next);
  };
  const sh = m.showers;
  const setSh = (patch: Partial<NonNullable<ZoneMoisture['showers']>>) => {
    const next = { perDay: 0, ...(sh ?? {}), ...patch };
    set({ showers: next.perDay > 0 || next.gPerShower !== undefined || next.source ? next : undefined });
  };
  const num = (v: number | undefined, on: (n: number | undefined) => void, id: string, w = 52) => (
    <input type="number" min={0} style={{ width: w }} value={v ?? ''} onChange={(e) => on(e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)))} data-testid={id} />
  );
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
      {(m.gasKW ?? 0) > 0 && (
        <label title="Appareil étanche ou raccordé à un conduit : la vapeur de combustion part avec les fumées. Sans conduit : elle reste dans le local.">
          <input type="checkbox" checked={!!m.gasFlue} onChange={(e) => set({ gasFlue: e.target.checked || undefined })} data-testid={`${testid}-gasFlue`} /> conduit
        </label>
      )}
      <label title="Douches par jour dans ce local">douches / j {num(sh?.perDay, (v) => setSh({ perDay: v ?? 0 }), `${testid}-showers`, 44)}</label>
      {(sh?.perDay ?? 0) > 0 && (
        <>
          <label title="Eau dégagée dans le local par douche (g) — d'une source (fiche, norme, mesure) : jamais supposée">g / douche {num(sh?.gPerShower, (v) => setSh({ gPerShower: v }), `${testid}-showerG`)}</label>
          <label title="Heures sur lesquelles la production est moyennée (24 = moyenne de la journée ; les pointes ne sont pas couvertes)">sur (h) {num(sh?.hours, (v) => setSh({ hours: v }), `${testid}-showerH`, 40)}</label>
          <input placeholder="source (g / douche)" value={sh?.source ?? ''} onChange={(e) => setSh({ source: e.target.value || undefined })} style={{ width: 140 }} data-testid={`${testid}-showerSource`} />
          {sh?.gPerShower === undefined && <span style={{ color: '#b91c1c' }}>eau par douche à saisir</span>}
        </>
      )}
    </span>
  );
}
