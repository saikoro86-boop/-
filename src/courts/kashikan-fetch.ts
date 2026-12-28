/**
 * 「いつでも貸館」方式(奈良市・生駒市)の取得(通信あり)。
 * 読む側の純粋関数(parseAvailability など)は ./kashikan に分けてある
 * (ブックマークレットには、この取得の部分を含めない。通信をしないため)
 */
import { fetchChecked, TIMEOUT_MS, USER_AGENT } from "./http";
import { parseAvailability, type CourtAvailability, type KashikanSite } from "./kashikan";

// 硬式テニス・軟式テニスの目的コード(奈良市)。サイトごとに異なるので config で上書き可能にする。
const DEFAULT_PURPOSE = { type: "7", codes: ["035", "036"] };

const request = (url: string, body: URLSearchParams, cookie: string) =>
  fetchChecked(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": USER_AGENT, cookie }, body });

/** 指定日(YYYY-MM-DD)・目的コードの空きを取得する */
export async function fetchDay(
  site: KashikanSite,
  date: string,
  purpose = DEFAULT_PURPOSE,
): Promise<CourtAvailability[]> {
  const [y, m, d] = date.split("-");
  // 最初のアクセスは Cookie をもらうだけ。応答コードは見ない(本当に拒まれていれば、次の検索で失敗する)。待つ時間にだけ上限を付ける
  const top = await fetch(site.url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const cookie = (top.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const out: CourtAvailability[] = [];
  for (const code of purpose.codes) {
    const body = new URLSearchParams({
      op: "srch_mkt",
      UseYM: `${y}${m}`,
      UseDay: String(Number(d)),
      UseDate: `${y}${m}${d}`,
      Type: purpose.type,
      MokutekiCode: code,
      disp_span: "0",
      searchBtn: "",
    });
    const res = await request(site.url, body, cookie);
    out.push(...parseAvailability(await res.text()).map((c) => ({ ...c, code })));
  }
  // 硬式・軟式で同じコートが重複するので統合
  const seen = new Set<string>();
  return out.filter((c) => {
    const k = `${c.facility}/${c.court}`;
    return seen.has(k) ? false : (seen.add(k), true);
  });
}
