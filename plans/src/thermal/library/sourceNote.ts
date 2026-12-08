// Note de la source d'une valeur de la bibliothèque thermique quand quelqu'un la confirme : « vérifié sur la source
// par X le … (avant : note d'origine) ». Confirmer plusieurs fois ne doit pas empiler les « (avant : vérifié …) ».

const HEAD = /^((?:vérifié sur la source|saisi) par .+? le \d{4}-\d{2}-\d{2})(?: \(avant : ([\s\S]*)\))?$/;

/** Note d'origine sous les « vérifié sur la source par … (avant : …) » empilés ; undefined s'il n'y en a pas. */
export function originalNote(note?: string): string | undefined {
  let n = note?.trim();
  for (let i = 0; i < 50 && n; i++) {
    const m = HEAD.exec(n);
    if (!m) break;
    n = m[2]?.trim();
  }
  return n || undefined;
}

/** Note d'une valeur confirmée sur la source : qui, quand, et la note d'origine une seule fois. */
export function verifiedNote(old: string | undefined, who: string, date: string): string {
  const base = originalNote(old);
  return `vérifié sur la source par ${who} le ${date}${base ? ` (avant : ${base})` : ''}`;
}

/** Note à afficher : la dernière confirmation et la note d'origine, sans les confirmations intermédiaires. */
export function shortNote(note?: string): string | undefined {
  if (!note) return note;
  const m = HEAD.exec(note.trim());
  if (!m) return note;
  const base = originalNote(note);
  return `${m[1]}${base ? ` (avant : ${base})` : ''}`;
}
