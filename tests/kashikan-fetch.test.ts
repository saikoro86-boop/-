import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_PURPOSE, fetchDay, type KashikanSite } from "../src/courts/kashikan";
import { HttpError, USER_AGENT } from "../src/courts/http";

const realFetch = global.fetch;
const html = readFileSync(__dirname + "/fixtures/ikoma-20261109.html", "utf-8");
const site = { url: "https://kashikan.example/top" } as KashikanSite;

type Call = { url: string; init: RequestInit };
/** fetch を差し替える(実サイトには繋がない)。応答は handler が決める */
function stubFetch(handler: (c: Call, n: number) => Response) {
  const calls: Call[] = [];
  global.fetch = (async (url: any, init: RequestInit = {}) => {
    const c = { url: String(url), init };
    calls.push(c);
    return handler(c, calls.length);
  }) as typeof fetch;
  return calls;
}
const topResponse = () => new Response("", { headers: { "set-cookie": "SID=abc123; Path=/; HttpOnly" } });

test("fetchDay: 最初に Cookie をもらい、目的コードごとに、日付つきで検索し、正直な名乗りを付ける", async () => {
  const calls = stubFetch((_c, n) => (n === 1 ? topResponse() : new Response(html)));
  try {
    await fetchDay(site, "2026-11-09");
  } finally { global.fetch = realFetch; }
  assert.equal(calls.length, 1 + DEFAULT_PURPOSE.codes.length);
  assert.equal((calls[0].init.headers as Record<string, string>)["user-agent"], USER_AGENT);
  const search = calls[1];
  assert.equal(search.init.method, "POST");
  const headers = search.init.headers as Record<string, string>;
  assert.equal(headers.cookie, "SID=abc123"); // 属性(Path など)は付けない
  assert.equal(headers["user-agent"], USER_AGENT);
  const body = search.init.body as URLSearchParams;
  assert.equal(body.get("UseDate"), "20261109");
  assert.equal(body.get("UseYM"), "202611");
  assert.equal(body.get("UseDay"), "9"); // 先頭の 0 は付けない
  assert.deepEqual(calls.slice(1).map((c) => (c.init.body as URLSearchParams).get("MokutekiCode")), DEFAULT_PURPOSE.codes);
});

test("fetchDay: 硬式・軟式など、目的コードが違っても同じコートは1つにまとめる", async () => {
  stubFetch((_c, n) => (n === 1 ? topResponse() : new Response(html)));
  let courts;
  try {
    courts = await fetchDay(site, "2026-11-09");
  } finally { global.fetch = realFetch; }
  const keys = courts.map((c) => `${c.facility}/${c.court}`);
  assert.ok(keys.length > 0);
  assert.equal(new Set(keys).size, keys.length);
});

test("fetchDay: 検索が 403 で断られたら、HttpError(=断られた)として投げる。最初のアクセスの応答コードは見ない", async () => {
  const calls = stubFetch(() => new Response("", { status: 403 }));
  try {
    await assert.rejects(fetchDay(site, "2026-11-09"), (e) => e instanceof HttpError && e.status === 403);
  } finally { global.fetch = realFetch; }
  assert.equal(calls.length, 2); // 断られたあと、次の目的コードへは進まない
});
