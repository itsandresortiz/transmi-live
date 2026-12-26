/** Letra sin tilde y en minúscula, siempre de un solo carácter (para que las posiciones coincidan con el texto original). */
const plain = (s: string) => [...s].map((ch) => ch.normalize("NFD")[0]!.toLowerCase()[0] ?? ch);

/** Parte un nombre en trozos para resaltar lo que la persona escribió: «Portal Suba» con «suba» → «Portal » y «Suba» (resaltado).
 *  No distingue tildes ni mayúsculas. Si lo escrito no aparece tal cual, se busca palabra por palabra; si nada coincide, un solo trozo. */
export function matchParts(text: string, query: string): { text: string; hit: boolean }[] {
  const chars = [...text], hay = plain(text).join(""), hits = new Array<boolean>(chars.length).fill(false);
  const q = plain(query.trim()).join("");
  const mark = (w: string, wordStart: boolean) => {
    for (let at = hay.indexOf(w); at >= 0; at = hay.indexOf(w, at + 1)) {
      if (wordStart && at > 0 && /[\p{L}\p{N}]/u.test(hay[at - 1]!)) continue;
      hits.fill(true, at, at + w.length);
      return true;
    }
    return false;
  };
  if (q.length >= 2 && !mark(q, false)) for (const w of q.split(/\s+/)) if (w.length >= 2) mark(w, true);
  const out: { text: string; hit: boolean }[] = [];
  chars.forEach((ch, i) => { const l = out[out.length - 1]; if (l && l.hit === hits[i]) l.text += ch; else out.push({ text: ch, hit: hits[i]! }); });
  return out.length ? out : [{ text, hit: false }];
}
