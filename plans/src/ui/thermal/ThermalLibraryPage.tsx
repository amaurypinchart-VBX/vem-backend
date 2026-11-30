// Réglages › « Bibliothèque thermique » (étude thermique, phases T1–T2) : parois types (U en direct), détails 2D
// (ψ, fRsi, champ de températures), matériaux et produits. Utilisable sans modèle ; l'onglet « 🌡 Étude thermique »
// d'un modèle (T3+) s'appuiera sur la même bibliothèque.
import { useState } from 'react';
import { useThermalLibrary } from './useThermalLibrary';
import { ConstructionsPanel } from './ConstructionsPanel';
import { DetailsPanel } from './DetailEditor';
import { MaterialsPanel } from './MaterialsPanel';

type Sub = 'constructions' | 'details' | 'materials';

export function ThermalLibraryPage() {
  const state = useThermalLibrary();
  const [sub, setSub] = useState<Sub>('constructions');
  return (
    <div style={{ maxWidth: 1400, margin: '0 auto' }} data-testid="thermal-library">
      <nav className="tabs subtabs" style={{ marginBottom: 10 }}>
        <button className={`tab ${sub === 'constructions' ? 'active' : ''}`} onClick={() => setSub('constructions')} data-testid="thermal-tab-constructions">
          🧱 Parois types
        </button>
        <button className={`tab ${sub === 'details' ? 'active' : ''}`} onClick={() => setSub('details')} data-testid="thermal-tab-details">
          📐 Détails 2D (ponts thermiques)
        </button>
        <button className={`tab ${sub === 'materials' ? 'active' : ''}`} onClick={() => setSub('materials')} data-testid="thermal-tab-materials">
          🧪 Matériaux et produits
        </button>
      </nav>
      {state.error && sub !== 'materials' && <div className="warning" style={{ marginBottom: 8 }}>{state.error}</div>}
      {sub === 'constructions' && <ConstructionsPanel state={state} />}
      {sub === 'details' && <DetailsPanel state={state} />}
      {sub === 'materials' && <MaterialsPanel state={state} />}
    </div>
  );
}
