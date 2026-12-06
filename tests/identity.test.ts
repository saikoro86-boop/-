import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { BLOCK_LIMIT, TIMEOUT_MS, USER_AGENT } from "../src/courts/http";

/** dir 以下の .ts ファイルを集める */
const tsFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? tsFiles(p) : p.endsWith(".ts") ? [p] : [];
  });

test("名乗り: 個人用ツールだと分かる文字列で、ブラウザを装っていない", () => {
  assert.match(USER_AGENT, /tennis-court-finder/);
  assert.doesNotMatch(USER_AGENT, /Mozilla|Chrome|Safari|AppleWebKit|Firefox/i);
});

test("名乗り: 取得のコードに、ブラウザの User-Agent を書き込んでいない(偽装しない方針)", () => {
  const files = [...tsFiles("src/courts"), ...tsFiles("src/localbundle"), ...tsFiles("src/bookmarklet")];
  assert.ok(files.length > 10);
  for (const f of files) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /Mozilla\/\d|AppleWebKit|HeadlessChrome/, f);
  }
});

test("通信の既定値: 時間制限は有限で、断られたら数回で諦める", () => {
  assert.ok(TIMEOUT_MS > 0 && TIMEOUT_MS <= 60_000);
  assert.ok(BLOCK_LIMIT >= 1 && BLOCK_LIMIT <= 3);
});
