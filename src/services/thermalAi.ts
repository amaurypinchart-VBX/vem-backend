// src/services/thermalAi.ts
// Étude thermique (Plans Viewbox, T9) — recherche d'une fiche produit sur internet par l'IA : isolant, panneau
// sandwich, membrane, porte, fenêtre… L'IA ne calcule rien et n'invente rien : elle recopie les valeurs de la fiche
// du fabricant / de la DoP (λD, épaisseurs, U déclaré par épaisseur, μ, masse volumique, Euroclasse, Ud / Uw) avec
// l'adresse de la page et un extrait exact ; chaque valeur est contrôlée contre les citations de la recherche
// (verifyExtract). Le produit proposé entre dans la bibliothèque avec le statut « à vérifier » : un éditeur le
// confirme sur la source. Appels journalisés comme ceux de la structure (table struct_ai_calls).
import { z } from 'zod';
import { AppError } from '../utils/AppError';
import { anthropicRequest } from './aiService';
import type { CallContext, Usage } from './structureAi';
import { aiEnabled, logAiCall, parseJson, STRUCTURE_MODEL, webSearchTool } from './structureAi';
import type { Citation } from './structureAiGuard';
import { costOf, numbersIn, verifyExtract } from './structureAiGuard';

export const THERMAL_MODEL = process.env.ANTHROPIC_MODEL_THERMAL || STRUCTURE_MODEL;

const KINDS = ['insulation', 'sandwich', 'membrane', 'board', 'cladding', 'door', 'window', 'thermal-break', 'other'] as const;
const FAMILIES = ['insulation', 'steel', 'aluminium', 'stainless', 'timber', 'board', 'membrane', 'glass', 'air', 'concrete', 'polymer', 'other'] as const;

export const ThermalProductInput = z.object({
  query: z.string().trim().min(2).max(500),
  kind: z.enum(KINDS).optional(),
  thickness: z.number().positive().max(1000).optional(),
});
export type ThermalProductInputT = z.infer<typeof ThermalProductInput>;

const Src = {
  url: z.string().max(800).default(''),
  title: z.string().max(400).default(''),
  quote: z.string().max(2000).default(''),
};
const nul = <T>(v: T | null | undefined) => v ?? null;
const NumField = z
  .object({ value: z.number().nullable().optional().transform(nul), ...Src })
  .nullable()
  .optional()
  .transform(nul);

const ProductOut = z.object({
  brand: z.string().max(120).default(''),
  name: z.string().max(200),
  kind: z.enum(KINDS).catch('other'),
  family: z.enum(FAMILIES).nullable().optional().catch(null).transform(nul),
  thicknesses: z
    .object({ values: z.array(z.number()).max(60).default([]), ...Src })
    .nullable()
    .optional()
    .transform(nul),
  lambdaD: NumField,
  lambdaDesign: NumField,
  declaredU: z
    .array(z.object({ t: z.number(), U: z.number(), rs: z.number().nullable().optional().transform(nul), ...Src }))
    .max(30)
    .default([]),
  Ud: NumField,
  Uw: NumField,
  mu: NumField,
  rho: NumField,
  euroclass: z
    .object({ text: z.string().max(30), ...Src })
    .nullable()
    .optional()
    .transform(nul),
  questions: z.array(z.string().max(400)).max(10).default([]),
  notes: z.string().max(3000).default(''),
});

const SYSTEM = [
  'Tu assistes VEM, l’outil interne de Viewbox International SA, pour la pré-étude thermique de constructions modulaires temporaires (Viewbox : modules acier, panneaux sandwich, isolants, portes, vitrages).',
  'Règle absolue : tu ne calcules rien et tu n’inventes aucun chiffre. Les U, ψ et bilans sont calculés par l’outil.',
  'Tâche : trouver sur internet la fiche technique du produit décrit — de préférence la fiche du fabricant ou sa déclaration des performances (DoP / DdP / LE) — et recopier ses données thermiques :',
  '- « lambdaD » : conductivité thermique déclarée λD en W/(m·K) (EN 13162 à 13171…) ; « lambdaDesign » seulement si la fiche donne une autre valeur de calcul ;',
  '- « thicknesses » : épaisseurs disponibles en mm ;',
  '- « declaredU » : pour un panneau sandwich (EN 14509), le U déclaré en W/(m²·K) pour chaque épaisseur t en mm ; « rs » = Rsi + Rse de la déclaration si la fiche le dit, sinon null ;',
  '- « Ud » (porte) / « Uw » (fenêtre) en W/(m²·K) ; « mu » = facteur de résistance à la diffusion de vapeur μ ; « rho » = masse volumique en kg/m³ ; « euroclass » = classe de réaction au feu (texte, ex. A1, B-s1,d0).',
  'Recopie chaque valeur exactement comme la source l’écrit (convertis seulement mW/(m·K) en W/(m·K) en le disant dans « notes »). Pour chaque valeur : « url » de la page, son « title » et un extrait exact de la page qui contient la valeur (« quote »). Laisse null ce que tu ne trouves pas et pose la question dans « questions ». Ne confonds pas deux produits ou deux épaisseurs. Cite les sources.',
  'Réponds uniquement par un objet JSON, sans texte autour :',
  '{"brand": "...", "name": "...", "kind": "insulation|sandwich|membrane|board|cladding|door|window|thermal-break|other", "family": "insulation|steel|aluminium|timber|board|membrane|glass|polymer|other" ou null,',
  ' "thicknesses": {"values": [100, 120], "url": "...", "title": "...", "quote": "..."} ou null,',
  ' "lambdaD": {"value": 0.022, "url": "...", "title": "...", "quote": "..."} ou null, "lambdaDesign": null,',
  ' "declaredU": [{"t": 100, "U": 0.21, "rs": null, "url": "...", "title": "...", "quote": "..."}],',
  ' "Ud": null, "Uw": null, "mu": null, "rho": null, "euroclass": {"text": "B-s1,d0", "url": "...", "title": "...", "quote": "..."} ou null,',
  ' "questions": ["..."], "notes": "..."}',
].join('\n');

export interface CheckedNum {
  value: number | null;
  url: string;
  title: string;
  quote: string;
  check: { verified: 'citation' | 'quote' | 'no'; missing: number[] };
}

/** Recherche d'une fiche produit : valeurs recopiées + contrôle de chaque valeur contre les extraits des pages. */
export async function searchThermalProduct(inp: ThermalProductInputT, ctx: CallContext) {
  if (!aiEnabled()) throw new AppError('IA non configurée (clé API absente) : saisir le produit à la main.', 503);
  const t0 = Date.now();
  const ask = [`Produit cherché : ${inp.query}`, inp.kind ? `Genre : ${inp.kind}` : '', inp.thickness ? `Épaisseur qui nous intéresse : ${inp.thickness} mm` : ''].filter(Boolean).join('\n');
  const messages: any[] = [{ role: 'user', content: [{ type: 'text', text: ask }] }];
  let data: any;
  let usage = { input_tokens: 0, output_tokens: 0 };
  let searches = 0;
  try {
    // la recherche peut demander plusieurs tours (« pause_turn ») : on relance avec la réponse partielle
    for (let turn = 0; turn < 4; turn++) {
      data = await anthropicRequest({ model: THERMAL_MODEL, max_tokens: 16000, system: SYSTEM, messages, tools: [webSearchTool(THERMAL_MODEL)] }, { timeoutMs: 300000, retries: 1 });
      usage = { input_tokens: usage.input_tokens + (data.usage?.input_tokens ?? 0), output_tokens: usage.output_tokens + (data.usage?.output_tokens ?? 0) };
      searches += data.usage?.server_tool_use?.web_search_requests ?? 0;
      if (data.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: data.content });
    }
  } catch (e: any) {
    await logAiCall('thermal-product', ctx, { model: THERMAL_MODEL, durationMs: Date.now() - t0 }, false, e.message);
    if (/web search/i.test(e.message ?? '') && /not enabled|disabled/i.test(e.message ?? ''))
      throw new AppError('Recherche internet désactivée pour votre organisation dans la console Anthropic (platform.claude.com › Settings › Capabilities) : l’activer, ou saisir le produit à la main.', 400);
    throw e;
  }
  const model = data.model ?? THERMAL_MODEL;
  // recherches facturées en plus des jetons : 10 $ les 1 000 (tarif Anthropic)
  const tokens = costOf(model, usage);
  const u: Usage = { model, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, costUsd: tokens === null ? null : tokens + searches * 0.01, durationMs: Date.now() - t0 };
  await logAiCall('thermal-product', ctx, u, data.stop_reason !== 'refusal', data.stop_reason === 'refusal' ? 'stop_reason=refusal' : undefined);
  if (data.stop_reason === 'refusal') throw new AppError('L’IA a refusé de répondre à cette demande : saisir le produit à la main.', 422);
  if (data.stop_reason === 'max_tokens') throw new AppError('Réponse de l’IA coupée (trop longue) : préciser le produit.', 502);
  return checkProductAnswer(data, inp, u);
}

const norm = (t: string) => t.toLowerCase().replace(/[\s\u00a0\u202f]+/g, ' ').replace(/[’`]/g, "'").trim();

/**
 * Citations qui parlent de la même chose que l'extrait recopié par l'IA : l'extrait y figure (ou elles y figurent),
 * ou elles partagent un passage de 20 caractères. Une valeur n'est « trouvée dans la page » que dans ces citations —
 * pas parce que le même nombre apparaît ailleurs (un 60 d'épaisseur ne confirme pas un μ de 60).
 */
export function relevantCitations(quote: string, cites: Citation[]): Citation[] {
  const q = norm(quote);
  if (!q) return [];
  const w = Math.min(20, q.length);
  return cites.filter((c) => {
    const t = norm(c.text);
    if (!t) return false;
    if (t.includes(q) || q.includes(t)) return true;
    for (let i = 0; i + w <= q.length; i += 5) if (t.includes(q.slice(i, i + w))) return true;
    return false;
  });
}

/** Lecture et contrôle de la réponse (séparé pour les tests). */
export function checkProductAnswer(data: any, inp: ThermalProductInputT, usage: Usage) {
  const blocks: any[] = data?.content ?? [];
  const lastTool = blocks.map((b) => b.type).lastIndexOf('web_search_tool_result');
  const text = blocks
    .slice(lastTool + 1)
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  const cites: Citation[] = [];
  const sources = new Map<string, string>();
  for (const b of blocks)
    for (const c of b?.citations ?? []) {
      if (typeof c?.cited_text === 'string') cites.push({ text: c.cited_text });
      if (typeof c?.url === 'string') sources.set(c.url, c.title ?? c.url);
    }
  const out = parseJson(text, ProductOut);
  // une épaisseur donnée par l'utilisateur n'a pas à figurer dans la source
  const given = [...numbersIn(inp.query), ...(inp.thickness ? [inp.thickness] : [])];
  const check = (values: Array<number | null>, quote: string) =>
    verifyExtract(
      values.filter((v): v is number => v !== null && !given.some((g) => Math.abs(g - v) < 1e-9)),
      quote,
      relevantCitations(quote, cites),
    );
  const num = (f: z.infer<typeof NumField>): CheckedNum | null =>
    f && f.value !== null ? { value: f.value, url: f.url ?? '', title: f.title ?? '', quote: f.quote ?? '', check: check([f.value], f.quote ?? '') } : null;
  return {
    brand: out.brand,
    name: out.name,
    kind: out.kind,
    family: out.family,
    thicknesses: out.thicknesses ? { ...out.thicknesses, check: check(out.thicknesses.values, out.thicknesses.quote) } : null,
    lambdaD: num(out.lambdaD),
    lambdaDesign: num(out.lambdaDesign),
    declaredU: out.declaredU.map((d) => ({ ...d, check: check([d.t, d.U, d.rs], d.quote) })),
    Ud: num(out.Ud),
    Uw: num(out.Uw),
    mu: num(out.mu),
    rho: num(out.rho),
    euroclass: out.euroclass,
    questions: out.questions,
    notes: out.notes,
    sources: [...sources].map(([url, title]) => ({ url, title })),
    usage,
  };
}
