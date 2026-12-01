// src/services/aiService.ts
// Point d'entrée unique pour les appels à l'API Anthropic (Claude).
// Centralise ce qui était dupliqué dans routes/ai.ts, projectFromEmail.ts et
// bookingFromEmail.ts : gestion de la clé API, timeout, retry sur erreurs
// transitoires, extraction du JSON depuis la réponse et validation par zod.

import { z } from 'zod';
import { AppError } from '../utils/AppError';
import { logger } from '../utils/logger';

export const DEFAULT_MODEL = process.env.ANTHROPIC_MODEL || 'claude-haiku-4-5-20251001';

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';

function getApiKey(): string {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new AppError('Clé API Anthropic non configurée', 500);
  return apiKey;
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Appel bas niveau : renvoie le corps JSON complet de la réponse (utile pour
// le tool-use de l'assistant, qui a besoin des blocs `tool_use`, pas juste du texte).
export async function anthropicRequest(
  body: Record<string, any>,
  opts: { timeoutMs?: number; retries?: number; betas?: string[]; signal?: AbortSignal } = {}
): Promise<any> {
  const { timeoutMs = 30000, retries = 1, betas, signal } = opts;
  const apiKey = getApiKey();

  let lastErr: any;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(ANTHROPIC_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          ...(betas?.length ? { 'anthropic-beta': betas.join(',') } : {}),
        },
        body: JSON.stringify({ model: DEFAULT_MODEL, ...body }),
        // annulation par l'appelant (bouton « Annuler ») en plus du délai maximal
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const errText = await response.text();
        // 429 (rate limit) et 5xx sont transitoires → on retente une fois.
        if ((response.status === 429 || response.status >= 500) && attempt < retries) {
          logger.warn(`[aiService] Anthropic ${response.status}, retry (${attempt + 1}/${retries})`);
          await sleep(500 * (attempt + 1));
          continue;
        }
        throw new AppError(`Erreur API Anthropic (${response.status}) : ${errText.slice(0, 300)}`, 502);
      }

      return await response.json();
    } catch (e: any) {
      lastErr = e;
      if (signal?.aborted) throw new AppError('Analyse annulée', 499);
      if (e.name === 'AbortError' || e.name === 'TimeoutError') {
        lastErr = new AppError('Délai dépassé en attendant la réponse de Claude', 504);
      }
      if (e instanceof AppError) throw e;
      if (attempt < retries) {
        logger.warn(`[aiService] échec réseau, retry (${attempt + 1}/${retries}) : ${e.message || e}`);
        await sleep(500 * (attempt + 1));
        continue;
      }
    }
  }
  throw lastErr instanceof AppError ? lastErr : new AppError(`Appel Anthropic échoué : ${lastErr?.message || lastErr}`, 502);
}

export interface CallClaudeParams {
  messages: Array<{ role: 'user' | 'assistant'; content: any }>;
  // string classique, ou bloc(s) explicites pour activer le cache Anthropic
  // (cache_control) sur un system prompt réutilisé sur plusieurs appels.
  system?: string | Array<{ type: 'text'; text: string; cache_control?: { type: 'ephemeral' } }>;
  maxTokens?: number;
  model?: string;
  timeoutMs?: number;
}

// Concatène uniquement les blocs de type "text" de la réponse — certains modèles
// (notamment en raisonnement étendu) renvoient un bloc "thinking" avant le texte,
// or content[0] n'est alors pas la réponse : la lire en dur donnait une chaîne
// vide et un "JSON introuvable" trompeur (voir callClaudeJSON ci-dessous).
function extractText(data: any): string {
  return (data.content || [])
    .filter((b: any) => b.type === 'text')
    .map((b: any) => b.text)
    .join('\n');
}

// Appel haut niveau pour un tour simple : renvoie le texte de la réponse.
export async function callClaude(params: CallClaudeParams): Promise<string> {
  const { messages, system, maxTokens = 1500, model, timeoutMs } = params;
  const data = await anthropicRequest(
    {
      model: model || DEFAULT_MODEL,
      max_tokens: maxTokens,
      ...(system ? { system } : {}),
      messages,
    },
    { timeoutMs }
  );
  if (data.stop_reason === 'max_tokens') {
    logger.warn(`[aiService] réponse tronquée (max_tokens=${maxTokens} atteint)`);
  }
  return extractText(data);
}

// Cherche le premier bloc JSON équilibré ({...} ou [...]) dans un texte,
// en ignorant d'éventuels ``` ou ```json autour.
function extractJsonBlock(text: string): string {
  const cleaned = text.replace(/```json|```/g, '').trim();
  const firstObj = cleaned.indexOf('{');
  const firstArr = cleaned.indexOf('[');
  const openChar = firstArr === -1 || (firstObj !== -1 && firstObj < firstArr) ? '{' : '[';
  const closeChar = openChar === '{' ? '}' : ']';
  const first = openChar === '{' ? firstObj : firstArr;
  const last = cleaned.lastIndexOf(closeChar);
  if (first === -1 || last <= first) {
    throw new AppError('Aucun JSON trouvé dans la réponse IA', 502);
  }
  return cleaned.slice(first, last + 1);
}

export interface CallClaudeJSONParams<T> extends CallClaudeParams {
  // z.ZodType<T, any, any> plutôt que ZodSchema<T> : accepte les schémas dont
  // l'input diffère de l'output (ex: champs avec .catch(), input `unknown`).
  schema: z.ZodType<T, any, any>;
}

// Appel haut niveau pour une extraction structurée : parse + valide avec zod.
// Appelle anthropicRequest directement (plutôt que via callClaude) pour avoir
// accès à stop_reason : une réponse coupée par max_tokens produit un JSON
// incomplet qui échoue au parsing avec un message trompeur ("impossible de
// parser") alors que la vraie cause est un maxTokens trop bas pour la taille
// du prompt/de la sortie demandée (ex: rapports journaliers volumineux).
export async function callClaudeJSON<T>(params: CallClaudeJSONParams<T>): Promise<T> {
  const { schema, messages, system, maxTokens = 1500, model, timeoutMs } = params;
  const data = await anthropicRequest(
    {
      model: model || DEFAULT_MODEL,
      max_tokens: maxTokens,
      ...(system ? { system } : {}),
      messages,
    },
    { timeoutMs }
  );
  const text = extractText(data);
  logger.info(`[aiService] réponse brute (${text.length} car, stop_reason=${data.stop_reason}) : ${text.slice(0, 300)}`);

  let raw: any;
  try {
    raw = JSON.parse(extractJsonBlock(text));
  } catch (e: any) {
    if (data.stop_reason === 'max_tokens') {
      logger.error(`[aiService] réponse tronquée (max_tokens=${maxTokens} atteint) — JSON incomplet`);
      throw new AppError(`La réponse IA a été coupée car elle dépassait la limite de ${maxTokens} tokens — réduis la quantité de texte envoyée (ex: une période plus courte) ou réessaie.`, 502);
    }
    // On garde le message d'origine (ex: "Aucun JSON trouvé...") plutôt qu'un
    // message générique — sinon on perd la vraie cause en logs (texte vide,
    // bloc "thinking" seul, etc.) au profit d'un "Impossible de parser" opaque.
    logger.error(`[aiService] JSON introuvable/invalide (${e.message}) — contenu complet : ${text}`);
    throw new AppError(e instanceof AppError ? e.message : 'Impossible de parser la réponse IA', 502);
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    logger.error(`[aiService] Réponse IA hors schéma : ${parsed.error.message} — contenu : ${text.slice(0, 500)}`);
    throw new AppError('Réponse IA invalide (hors schéma attendu)', 502);
  }
  return parsed.data;
}
