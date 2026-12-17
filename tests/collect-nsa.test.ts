import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { collectNsaTargets } from "../src/courts/collect/nsa";
import { Collected, type CollectContext } from "../src/courts/collect/collected";
import type { NsaConfig } from "../src/courts/config";

// 実サイトには繋がない。保存してある実物の応答(JSON)を返す fetch に差し替えて、
// 建物を手で指定したとき(type: "nsa")も、断られ続けたら残りをやめることを確かめる
const kashiba = readFileSync(__dirname + "/fixtures/nsa-kashiba-20261106.json", "utf-8");
const DATE = "2026-11-16"; // kashiba 実データに含まれる最初の日付
const ctxOf = (dates: string[]): CollectContext => ({ dates, first: dates[0], last: dates[dates.length - 1], purpose: { type: "7", codes: ["035"] } });

const siteOf = (n: number): NsaConfig => ({
  type: "nsa",
  id: "test",
  name: "テスト地域",
  targets: Array.from({ length: n }, (_, i) => ({ facilityId: `f${i}`, buildingId: `b${i}`, note: `建物${i}` })),
});

/** fetch・待ち時間・ログを差し替えて collectNsaTargets を動かす。resp は、通信のたびに(1回目から)呼ばれる */
async function run(n: number, resp: (nth: number) => Response) {
  const real = { fetch: global.fetch, setTimeout: global.setTimeout, error: console.error };
  let calls = 0;
  global.fetch = (async () => {
    calls++;
    return resp(calls);
  }) as unknown as typeof fetch;
  global.setTimeout = ((fn: () => void) => real.setTimeout(fn, 0)) as unknown as typeof setTimeout; // 待ち時間・やり直しの間隔を飛ばす
  console.error = () => {};
  const acc = new Collected();
  try {
    await collectNsaTargets(siteOf(n), ctxOf([DATE]), acc);
  } finally {
    global.fetch = real.fetch;
    global.setTimeout = real.setTimeout;
    console.error = real.error;
  }
  return { acc, calls };
}

const ok = () => new Response(kashiba);
const status = (code: number) => new Response("x", { status: code });

test("collectNsaTargets: 続けて2回断られたら(403)、残りの建物は取りに行かない", async () => {
  const { acc, calls } = await run(5, () => status(403));
  assert.equal(calls, 2); // 4xx はやり直さないので、建物1つにつき1回だけ
  assert.deepEqual(acc.failures, [{ s: "テスト地域" }, { s: "テスト地域" }, { s: "テスト地域" }]); // 1件目・2件目の失敗 + 中止の記録
  assert.equal(acc.errors.length, 3);
  // 公開されるので、建物のID・応答コードは入れない
  for (const m of acc.errors) assert.ok(!/b0|b1|403/.test(m), m);
});

test("collectNsaTargets: 断られたのが続かなければ、最後の建物まで取りに行く", async () => {
  const { acc, calls } = await run(3, (nth) => (nth === 2 ? status(403) : ok()));
  assert.equal(calls, 3);
  assert.deepEqual(acc.failures, [{ s: "テスト地域" }]);
});

test("collectNsaTargets: 一時的な不調(503)は3回までやり直し、だめならその建物だけ失敗にして先へ進む", async () => {
  const { acc, calls } = await run(2, (nth) => (nth <= 3 ? status(503) : ok()));
  assert.equal(calls, 4); // 1件目: 3回やり直して失敗、2件目: 1回で成功
  assert.deepEqual(acc.failures, [{ s: "テスト地域" }]);
  assert.ok(acc.slots.length > 0);
});

test("collectNsaTargets: 成功した建物の空きを積む", async () => {
  const { acc } = await run(1, ok);
  assert.ok(acc.slots.length > 0);
  assert.ok(acc.slots.every((s) => s.site === "テスト地域" && s.date === DATE));
  assert.deepEqual(acc.failures, []);
  assert.deepEqual(acc.errors, []);
});
