// Qualification des moteurs numériques (lot 3, 16.12.2026). Un détail n'est « validé sur référence » qu'avec un
// rapport de test : cas de référence de l'annexe C de l'édition utilisée d'EN ISO 10211, version du moteur, tolérance
// de la source autorisée, résultat. Tant que ces pièces manquent, le statut reste « non validé sur cas de référence »
// et le rapport dit ce qui est vérifié autrement (bilan d'énergie, convergence du maillage, conditions limites,
// étendue du domaine). Pur.
import { THERMAL_ENGINE_VERSION } from './audit';

export type EngineId = 'fv2d' | 'fv3d' | 'layers' | 'glaser' | 'iso13370';

export interface ValidationReport {
  /** cas de référence (ex. « EN ISO 10211:2017 annexe C, cas 1 ») */
  reference: string;
  /** édition de la norme dont viennent les cas et les tolérances */
  edition: string;
  engine: string;
  /** tolérance de la source autorisée (texte de la norme), pas une tolérance choisie ici */
  tolerance: string;
  /** écarts obtenus, cas par cas */
  results: Array<{ case: string; expected: number; obtained: number; unit: string; ok: boolean }>;
  date: string;
  by?: string;
}

export interface EngineQualification {
  engine: EngineId;
  name: string;
  status: 'validated-reference' | 'not-validated';
  /** ce qui est vérifié par les tests du dépôt (exécutés), sans être une validation sur cas de référence */
  checks: string[];
  /** conditions limites et domaine appliqués */
  boundary: string;
  /** pièce qui manque pour passer « validé sur référence » */
  missing?: string;
  report?: ValidationReport;
}

/** Ce qui est vérifié aujourd'hui, moteur par moteur (tests du dépôt, `plans/tests/thermal/`). */
export const ENGINE_QUALIFICATION: EngineQualification[] = [
  {
    engine: 'fv2d',
    name: 'Détails 2D (volumes finis, EN ISO 10211)',
    status: 'not-validated',
    checks: [
      'exactitude 1D : paroi multicouche, flux identique à la solution analytique (fv2d.test.ts)',
      'bilan d’énergie de chaque détail Viewbox < 1e-6 (fv2d.test.ts)',
      'convergence du maillage : maillage deux fois plus fin ⇒ flux L2D et ψ changent de moins de 1 % (fv2d.test.ts)',
      'convergence des températures de surface : fRsi change de moins de 0,01 avec un maillage deux fois plus fin (contributions.test.ts)',
      'invariance par rotation et symétrie (fv2d.test.ts)',
    ],
    boundary: 'Rsi 0,13 / 0,10 / 0,17 selon le sens du flux, Rse 0,04 (EN ISO 6946 tableau 7) ; Rsi 0,25 pour fRsi (EN ISO 13788) ; bords coupés adiabatiques ; étendue du domaine = celle du détail dessiné (préréglage ou saisie) — la distance minimale des plans de coupe demandée par la norme n’est pas contrôlée automatiquement ; air intérieur / extérieur repéré par un point dans chaque air',
    missing: 'EN ISO 10211:2017 annexe C (cas de référence 2D et tolérances) : texte non disponible dans le dépôt — à fournir pour exécuter les cas et produire le rapport de validation',
  },
  {
    engine: 'fv3d',
    name: 'Ponts ponctuels 3D (volumes finis)',
    status: 'not-validated',
    checks: ['dalle 1D exacte en 3D ; modèle extrudé ⇒ χ = 0 ; angles Viewbox symétriques, bilan équilibré (point3d.test.ts)'],
    boundary: 'mêmes coefficients de surface que le 2D ; χ = L3D − Σ L2D·l + Σ U·A (EN ISO 10211 § 10.4)',
    missing: 'EN ISO 10211:2017 annexe C (cas de référence 3D et tolérances) : texte non disponible dans le dépôt',
  },
  {
    engine: 'layers',
    name: 'Parois en couches (EN ISO 6946)',
    status: 'not-validated',
    checks: ['résistances des couches, lames d’air (annexe D), méthode combinée et ses limites (layers.test.ts)'],
    boundary: 'Rsi / Rse du tableau 7 ; lame très ventilée : couches extérieures ignorées et Rse = Rsi',
    missing: 'exemples chiffrés de la norme (annexes) non disponibles dans le dépôt',
  },
  {
    engine: 'glaser',
    name: 'Diffusion de vapeur (EN ISO 13788 § 7)',
    status: 'not-validated',
    checks: ['plans de condensation, cumul mensuel et séchage sur climats synthétiques (glaser.test.ts)'],
    boundary: 'régime permanent par mois ; ne remplace pas une simulation EN 15026',
    missing: 'exemple de calcul de l’annexe de la norme non disponible dans le dépôt',
  },
  {
    engine: 'iso13370',
    name: 'Planchers sur sol (EN ISO 13370)',
    status: 'not-validated',
    checks: ['dalle sur terre-plein, vide sanitaire, plancher sur air extérieur (iso13370.test.ts)'],
    boundary: 'λ du sol 2,0 W/mK par défaut (à vérifier) ; formules relues sur sources secondaires',
    missing: 'texte d’EN ISO 13370 et ses exemples non disponibles dans le dépôt',
  },
];

/**
 * Marque un moteur « validé sur référence » : refusé sans rapport complet (cas, édition, version du moteur égale à
 * la version courante, tolérance de la source, au moins un résultat, tous dans la tolérance).
 */
export function markValidated(q: EngineQualification, report: ValidationReport): EngineQualification {
  if (!report.reference?.trim() || !report.edition?.trim() || !report.tolerance?.trim()) throw new Error('rapport de validation incomplet : cas de référence, édition et tolérance de la source sont obligatoires');
  if (report.engine !== THERMAL_ENGINE_VERSION) throw new Error(`rapport fait avec la version ${report.engine} du moteur, pas avec la version courante ${THERMAL_ENGINE_VERSION}`);
  if (!report.results.length) throw new Error('rapport de validation sans résultat');
  if (report.results.some((r) => !r.ok)) throw new Error('un cas de référence sort de la tolérance : pas de validation');
  return { ...q, status: 'validated-reference', report, missing: undefined };
}

export function qualificationOf(engine: EngineId): EngineQualification {
  return ENGINE_QUALIFICATION.find((q) => q.engine === engine) as EngineQualification;
}
