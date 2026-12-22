import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { kashikanPageDate, kashikanSiteOf, parseKashikanPage } from "../src/courts/kashikan-page";

const html = readFileSync(__dirname + "/fixtures/nara-city-20261222.html", "utf-8");

test("サイトの住所からエリア名を決める", () => {
  assert.equal(kashikanSiteOf("https://k6.p-kashikan.jp/nara-city/SrchMkt"), "奈良市");
  assert.equal(kashikanSiteOf("https://k6.p-kashikan.jp/ikoma-city/SrchMkt"), "生駒市");
  assert.equal(kashikanSiteOf("https://example.com/"), null);
});

test("UseDate が空でも UseYM・UseDay から日付を組み立てる", () => {
  assert.equal(kashikanPageDate(html), "2026-12-22");
});

test("UseDate が入っていれば、そちらを優先する", () => {
  const withUseDate = html.replace('name="UseDate" value=""', 'name="UseDate" value="20261222"');
  assert.equal(kashikanPageDate(withUseDate), "2026-12-22");
});

test("検索結果の画面(1日表示)から空きを読み取る", () => {
  const r = parseKashikanPage(html, "奈良市");
  assert.ok(r);
  assert.equal(r!.date, "2026-12-22");
  assert.equal(r!.courts, 2);
  assert.ok(r!.slots.some((s) => s.facility === "奈良市南部生涯スポーツセンター" && s.court === "コートB" && s.start === 9));
});

test("1週間・1か月表示は読まない(null)", () => {
  const week = html.replace('id="span_day" checked=""', 'id="span_day"').replace('id="span_week"', 'id="span_week" checked=""');
  assert.equal(parseKashikanPage(week, "奈良市"), null);
});
