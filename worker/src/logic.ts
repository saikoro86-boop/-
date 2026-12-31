/**
 * 「手動更新ボタン」と「3時間おきの時計」の中継役(Cloudflare Worker)の、判断の部分。
 * 画面には GitHub の鍵を置けないので、鍵はこの中継役だけが持つ。
 *   画面のボタン → 中継役(合言葉・連続実行の確認) → GitHub Actions を起動
 *   時計(Cron Trigger) → 中継役(直近の実行が新しければ何もしない) → GitHub Actions を起動
 * GitHub の定期実行(schedule)は、混んでいると遅れたり飛ばされたりする(実際に8〜10時間おきになった)。
 * 時計は、それが予定どおり動かなかったときだけ、補う。
 */

export interface Env {
  GH_TOKEN: string; // 秘密: このリポジトリの Actions を起動できる鍵
  REFRESH_PASSCODE: string; // 秘密: 3人で共有する合言葉(12文字以上を推奨)
  GH_OWNER: string; // 例: saikoro86-boop
  GH_REPO: string; // 例: -
  GH_WORKFLOW: string; // 例: courts.yml
  GH_REF: string; // 例: claude/puppeteer-form-automation-dd1dmz(メインのブランチ)
  ALLOWED_ORIGIN: string; // 例: https://saikoro86-boop.github.io
  COOLDOWN_SEC?: string; // 前回の実行から、次の依頼を受け付けるまでの秒数(既定 600)
  INGEST?: KVLike; // 自宅PCから取り込んだ、奈良市・生駒市の空きを一時保存する KV(無ければ /ingest は使えない)
}

/** Cloudflare の KV のうち、使う分だけ(型のためだけに宣言。本物は Cloudflare が渡す) */
export interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

/** 自宅PCから届く、奈良市・生駒市の空き。合言葉で認証したあと、型と範囲を検査してから保存する */
export function validateIngest(body: unknown, allowedSites: string[], maxItems = 20000): null | {
  updatedAt: string; sites: string[];
  slots: { date: string; site: string; facility: string; court: string; start: number; end: number; offline?: true }[];
  status: { d: string; s: string; f: string; t: string; l?: string }[];
  contacts: Record<string, unknown>; courtCodes: Record<string, string>; facilityUrls: Record<string, string>;
} {
  const b = body as Record<string, unknown>;
  if (!b || typeof b !== "object") return null;
  const str = (v: unknown, n: number) => typeof v === "string" && v.length > 0 && v.length <= n;
  const sites = (Array.isArray(b.sites) ? b.sites : []).filter((x) => allowedSites.includes(x as string)) as string[];
  if (!sites.length) return null;
  const inSites = new Set(sites);
  const slots = (Array.isArray(b.slots) ? b.slots : [])
    .filter((s): s is Record<string, unknown> => !!s && typeof s === "object" && inSites.has((s as Record<string, unknown>).site as string)
      && /^\d{4}-\d{2}-\d{2}$/.test((s as Record<string, unknown>).date as string) && str((s as Record<string, unknown>).facility, 60) && str((s as Record<string, unknown>).court, 60)
      && typeof (s as Record<string, unknown>).start === "number" && typeof (s as Record<string, unknown>).end === "number"
      && (s as Record<string, unknown>).start as number >= 0 && (s as Record<string, unknown>).end as number <= 30 && (s as Record<string, unknown>).start as number < ((s as Record<string, unknown>).end as number))
    .slice(0, maxItems)
    .map((s) => ({ date: s.date as string, site: s.site as string, facility: s.facility as string, court: s.court as string, start: s.start as number, end: s.end as number, ...(s.offline === true ? { offline: true as const } : {}) }));
  const status = (Array.isArray(b.status) ? b.status : [])
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object" && inSites.has((r as Record<string, unknown>).s as string)
      && /^\d{4}-\d{2}-\d{2}$/.test((r as Record<string, unknown>).d as string) && str((r as Record<string, unknown>).f, 60) && str((r as Record<string, unknown>).t, 10))
    .slice(0, maxItems)
    .map((r) => ({ d: r.d as string, s: r.s as string, f: r.f as string, t: r.t as string, ...(str(r.l, 40) ? { l: r.l as string } : {}) }));
  const map = <T>(o: unknown, ok: (v: unknown) => v is T): Record<string, T> => {
    const out: Record<string, T> = {};
    if (o && typeof o === "object") for (const [k, v] of Object.entries(o as Record<string, unknown>).slice(0, 5000)) if (str(k, 120) && inSites.has(k.split("|")[0]) && ok(v)) out[k] = v;
    return out;
  };
  return {
    updatedAt: new Date().toISOString(), sites, slots, status,
    contacts: map(b.contacts, (v): v is unknown => !!v && typeof v === "object"),
    courtCodes: map(b.courtCodes, (v): v is string => str(v, 20)),
    facilityUrls: map(b.facilityUrls, (v): v is string => str(v, 300)),
  };
}

export interface RunInfo {
  status: string; // queued | in_progress | completed など
  conclusion?: string | null;
  created_at: string;
  updated_at: string;
}

export type Decision =
  | { result: "go" }
  | { result: "running"; since: string }
  | { result: "cooldown"; waitSec: number };

const ACTIVE = new Set(["queued", "in_progress", "waiting", "requested", "pending"]);

/** 直近の実行の状態から、新しく起動してよいかを決める(純粋関数) */
export function decideRefresh(last: RunInfo | undefined, nowMs: number, cooldownSec = 600): Decision {
  if (!last) return { result: "go" };
  if (ACTIVE.has(last.status)) return { result: "running", since: last.created_at };
  const finished = Date.parse(last.updated_at);
  const wait = Math.ceil(cooldownSec - (nowMs - finished) / 1000);
  return wait > 0 ? { result: "cooldown", waitSec: wait } : { result: "go" };
}

/** 時計が、起動を見送る目安(分)。直近の実行が終わってから、これより新しければ何もしない */
export const FRESH_MIN = 150;

/**
 * 時計(3時間おき)が起動してよいかを決める(純粋関数)。
 *   実行中 → 見送る(GitHub の定期実行が動いている)
 *   直近の実行が終わってから freshMin 分未満 → 見送る(GitHub の定期実行が、予定どおり動いた)
 *   それより古い(または実行の記録がない) → 起動する(GitHub の定期実行が飛ばされた)
 */
export function decideScheduled(last: RunInfo | undefined, nowMs: number, freshMin = FRESH_MIN): Decision {
  if (!last) return { result: "go" };
  if (ACTIVE.has(last.status)) return { result: "running", since: last.created_at };
  const ageMin = (nowMs - Date.parse(last.updated_at)) / 60000;
  return ageMin < freshMin ? { result: "cooldown", waitSec: Math.ceil((freshMin - ageMin) * 60) } : { result: "go" };
}

/** 呼び出し元(画面を置いているサイト)だけを許可する */
export function isAllowedOrigin(origin: string | null, allowed: string): boolean {
  return !!origin && !!allowed && origin === allowed;
}

/** 合言葉の比較。長さや一致の速さから、中身を推測されないように、ハッシュにして比べる */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** スマホで取り込んだ空きの保存の形(画面の app-logic.js の validateImport が、そのまま読める形) */
export interface PhoneData {
  source: "import"; importedAt: string;
  slots: { date: string; site: string; facility: string; court: string; start: number; end: number; offline?: true }[];
  at: Record<string, string>;   // エリア → 最後に取り込んだ時刻
  days: Record<string, string>; // 「エリア|日付」→ 取り込んだ時刻
}
const PHONE_KEEP_MS = 24 * 3600e3;
const PHONE_MAX = 10000;

/**
 * スマホから届いた取り込みを、保存してある分に重ねる。届いた範囲(covers)だけを入れ替え、ほかのエリア・日は残す。
 * 24時間より前に取り込んだ分は捨てる。時刻は、送ってきた側ではなく、受け取った時刻にする。使えない中身なら null
 */
export function mergePhone(stored: PhoneData | null, body: unknown, allowedSites: string[], nowMs = Date.now()): PhoneData | null {
  const b = body as { slots?: unknown; covers?: unknown } | null;
  if (!b || typeof b !== "object" || !Array.isArray(b.covers) || !b.covers.length || b.covers.length > 40) return null;
  const covers: { s: string; d?: string }[] = [];
  for (const c of b.covers as { s?: unknown; d?: unknown }[]) {
    if (!c || typeof c.s !== "string" || !allowedSites.includes(c.s)) return null;
    if (c.d !== undefined && !(typeof c.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.d))) return null;
    covers.push(c.d ? { s: c.s, d: c.d as string } : { s: c.s });
  }
  const covered = (site: string, date: string) => covers.some((c) => c.s === site && (!c.d || c.d === date));
  const valid = validateIngest({ sites: covers.map((c) => c.s), slots: b.slots }, allowedSites, PHONE_MAX);
  if (!valid) return null;

  const now = new Date(nowMs).toISOString();
  const fresh = (t: string | undefined) => !!t && nowMs - Date.parse(t) < PHONE_KEEP_MS;
  const old = stored ?? { slots: [], at: {}, days: {} };
  const at: Record<string, string> = Object.fromEntries(Object.entries(old.at).filter(([, t]) => fresh(t)));
  const days: Record<string, string> = Object.fromEntries(Object.entries(old.days).filter(([k, t]) => fresh(t) && !covered(k.split("|")[0], k.split("|")[1])));
  const kept = old.slots.filter((s) => !covered(s.site, s.date) && (days[`${s.site}|${s.date}`] || (at[s.site] && !Object.keys(old.days).some((k) => k.startsWith(s.site + "|")))));
  for (const c of covers) { at[c.s] = now; if (c.d) days[`${c.s}|${c.d}`] = now; }
  const slots = [...kept, ...valid.slots.filter((s) => covered(s.site, s.date))];
  return slots.length > PHONE_MAX ? null : { source: "import", importedAt: now, slots, at, days };
}

export const ghHeaders = (token: string) => ({
  authorization: `Bearer ${token}`,
  accept: "application/vnd.github+json",
  "x-github-api-version": "2022-11-28",
  "user-agent": "tennis-court-refresh-worker",
});
