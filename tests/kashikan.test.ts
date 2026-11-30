import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseAvailability, isOpen } from "../src/courts/kashikan";

const html = readFileSync(__dirname + "/fixtures/nara-city-20261114.html", "utf-8");

test("施設とコートを抽出できる", () => {
  const r = parseAvailability(html);
  assert.ok(r.length > 10);
  assert.ok(r.some((c) => c.facility === "奈良市柏木コート" && c.court === "コートA"));
});

test("時間帯は 9時から途切れず並ぶ", () => {
  for (const c of parseAvailability(html)) {
    assert.equal(c.slots[0].start, 9);
    c.slots.slice(1).forEach((s, i) => assert.equal(s.start, c.slots[i].end));
  }
});

test("空き(〇)は時間枠つきで取れる", () => {
  const a = parseAvailability(html).find((c) => c.facility === "奈良市柏木コート" && c.court === "コートB")!;
  const open = a.slots.filter(isOpen);
  assert.deepEqual(open.map((s) => [s.start, s.end]), [[9, 12], [13, 17]]);
});

// ---- 「テニス」検索で返るものは、部屋を除いて、すべてコートとして扱う ----
import { isTennisCourt } from "../src/courts/kashikan";
test("庭球場・球技場・運動場はコート、会議室・研修室は除く", () => {
  const c = (court: string) => ({ facility: "F", court, slots: [] });
  for (const ok of ["庭球場A", "球技場", "運動場全面", "テニスコートA", "多目的コートA", "コートB(砂入り人工芝)"]) assert.ok(isTennisCourt(c(ok)), ok);
  for (const ng of ["会議室", "研修室", "第1トレーニング室", "控室"]) assert.ok(!isTennisCourt(c(ng)), ng);
});

test("isOpen: 〇・○・◯ の表記ゆれは空き。×・△・●・空欄・複数文字は空きではない", () => {
  const slot = (mark: string) => ({ start: 9, end: 10, mark });
  for (const m of ["〇", "○", "◯"]) assert.equal(isOpen(slot(m)), true, m);
  for (const m of ["×", "△", "●", "", "〇〇", " 〇"]) assert.equal(isOpen(slot(m)), false, JSON.stringify(m));
});

test("parseAvailability: 施設の区画がない HTML や空文字は、例外にせず空で返す", () => {
  assert.deepEqual(parseAvailability(""), []);
  assert.deepEqual(parseAvailability("<html><body>メンテナンス中</body></html>"), []);
});
