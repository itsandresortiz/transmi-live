/**
 * Dónde se guarda la historia: archivos adjuntos a un «borrador de versión» de GitHub por mes (`historia-2026-12`).
 *
 * Por qué ahí: es un almacén de objetos gratuito que ya viene con el repositorio; los archivos se agregan sin reescribir los anteriores (una
 * rama obliga a volver a subir todo) y un borrador solo lo ve quien puede escribir en el repositorio, así que la historia no queda pública.
 */
import { createHash } from "node:crypto";

const API = "https://api.github.com";
const REPO = process.env.GITHUB_REPOSITORY ?? "itsandresortiz/transmi-live", TOKEN = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? "";

export interface Asset { id: number; name: string; size: number; /** Huella SHA-256 que calcula GitHub de lo que recibió. */ digest?: string | null; label: string | null; created_at: string; state: string }
export const sha256 = (b: Buffer) => `sha256:${createHash("sha256").update(b).digest("hex")}`;
interface Release { id: number; name: string | null; draft: boolean; upload_url: string }

/** Pide a GitHub con reintentos. Un error que no se arregla solo se lanza: nunca se da por guardado lo que no se guardó. */
async function gh(url: string, init: RequestInit = {}, tries = 5): Promise<Response> {
  let err = "";
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, 2000 * 2 ** i));
    try {
      const r = await fetch(url, { ...init, headers: { authorization: `Bearer ${TOKEN}`, accept: "application/vnd.github+json", "user-agent": "transmi-live", ...init.headers }, signal: AbortSignal.timeout(120_000) });
      if (r.ok) return r;
      err = `HTTP ${r.status} ${(await r.text()).slice(0, 200)}`;
      if (r.status < 500 && r.status !== 429 && r.status !== 403) break;
    } catch (e) { err = (e as Error).message; }
  }
  throw new Error(`GitHub ${init.method ?? "GET"} ${url.split("?")[0]}: ${err}`);
}

export class MonthStore {
  private constructor(private readonly rel: Release, readonly month: string) {}
  private static readonly known = new Map<string, Promise<MonthStore | null>>();
  /** Abre el borrador del mes (AAAA-MM); lo crea si `create`. Dentro de un proceso se busca una sola vez. */
  static open(month: string, create = false): Promise<MonthStore | null> {
    const next = (MonthStore.known.get(month) ?? Promise.resolve(null)).catch(() => null).then((st) => st ?? MonthStore.find(month, create));
    MonthStore.known.set(month, next);
    return next;
  }
  private static async find(month: string, create: boolean): Promise<MonthStore | null> {
    const name = `historia-${month}`;
    const first = async () => (await MonthStore.all()).filter((s) => s.month === month).sort((a, b) => a.rel.id - b.rel.id)[0] ?? null;
    const old = await first();
    if (old || !create) return old;
    const body = "Historia de los buses (uso interno). La escribe el proceso «Historial de buses»: no publicar ni borrar. Formato en docs/HISTORIAL.md.";
    await gh(`${API}/repos/${REPO}/releases`, { method: "POST", body: JSON.stringify({ tag_name: name, name, draft: true, prerelease: true, body }) });
    // si otro proceso lo creó en el mismo instante quedan dos: se espera un momento y todos usan el primero (si no, los archivos quedarían repartidos)
    await new Promise((r) => setTimeout(r, 5000));
    const st = await first();
    if (!st) throw new Error(`no se pudo crear el borrador ${name}`);
    return st;
  }
  /** Todos los meses guardados. */
  static async all(): Promise<MonthStore[]> {
    const out: MonthStore[] = [];
    for (let page = 1; page < 20; page++) {
      const list = (await (await gh(`${API}/repos/${REPO}/releases?per_page=100&page=${page}`)).json()) as Release[];
      for (const r of list) if (r.draft && r.name?.startsWith("historia-")) out.push(new MonthStore(r, r.name.slice(9)));
      if (list.length < 100) break;
    }
    return out.sort((a, b) => (a.month < b.month ? -1 : 1));
  }
  async list(): Promise<Asset[]> {
    const out: Asset[] = [];
    for (let page = 1; page < 20; page++) {
      const l = (await (await gh(`${API}/repos/${REPO}/releases/${this.rel.id}/assets?per_page=100&page=${page}`)).json()) as Asset[];
      out.push(...l);
      if (l.length < 100) break;
    }
    return out;
  }
  async get(a: Asset): Promise<Buffer> {
    const b = Buffer.from(await (await gh(`${API}/repos/${REPO}/releases/assets/${a.id}`, { headers: { accept: "application/octet-stream" } })).arrayBuffer());
    if (b.length !== a.size) throw new Error(`${a.name}: bajó incompleto (${b.length} de ${a.size} bytes)`);
    if (a.digest && a.digest !== sha256(b)) throw new Error(`${a.name}: el contenido no coincide con su huella`);
    return b;
  }
  /** Cambia el texto del borrador (el cuadro de control diario). Sigue siendo borrador. */
  async describe(body: string): Promise<void> { await gh(`${API}/repos/${REPO}/releases/${this.rel.id}`, { method: "PATCH", body: JSON.stringify({ body, draft: true }) }); }
  async remove(a: Asset): Promise<void> { await gh(`${API}/repos/${REPO}/releases/assets/${a.id}`, { method: "DELETE" }); }
  /** Guarda un archivo que nunca se reemplaza (versiones de lo aprendido): si ya existe uno con ese nombre, no lo toca y falla. */
  async create(name: string, data: Buffer, label = ""): Promise<void> {
    if ((await this.list()).some((a) => a.name === name)) throw new Error(`${name}: ya existe y no se reemplaza`);
    await this.put(name, data, label);
  }
  /** Guarda un archivo y comprueba que GitHub recibió todos los bytes. Si ya había uno con ese nombre (reintento), se reemplaza. */
  async put(name: string, data: Buffer, label = ""): Promise<void> {
    const old = (await this.list()).find((a) => a.name === name);
    if (old) await this.remove(old);
    const url = `${this.rel.upload_url.replace(/\{.*$/, "")}?name=${encodeURIComponent(name)}${label ? `&label=${encodeURIComponent(label)}` : ""}`;
    let a: Asset;
    try { a = (await (await gh(url, { method: "POST", headers: { "content-type": "application/gzip" }, body: new Uint8Array(data) }, 1)).json()) as Asset; }
    catch {
      // la subida pudo quedar a medias: se quita lo que haya y se intenta de nuevo
      const half = (await this.list()).find((x) => x.name === name);
      if (half) await this.remove(half);
      a = (await (await gh(url, { method: "POST", headers: { "content-type": "application/gzip" }, body: new Uint8Array(data) }, 3)).json()) as Asset;
    }
    if (a.size !== data.length || (a.digest && a.digest !== sha256(data))) {
      // un archivo dañado no se deja puesto: el cierre siguiente lo leería y no podría terminar nunca
      await this.remove(a);
      throw new Error(`${name}: lo que guardó GitHub (${a.size} bytes) no coincide con lo enviado (${data.length})`);
    }
  }
}
