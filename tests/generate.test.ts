import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadBrandGuide, parseGeneratedPosts, type GeneratedPosts } from "../src/sns/generate";

const posts: GeneratedPosts = { x: "xの本文", threads: "threadsの本文", instagram: "instagramの本文" };

test("parseGeneratedPosts: 断られたら理由つきでエラー", () => {
  assert.throws(
    () => parseGeneratedPosts({ stop_reason: "refusal", stop_details: { explanation: "暴力的な表現" } }),
    /投稿文の生成が断られました: 暴力的な表現/,
  );
});

test("parseGeneratedPosts: 断られたが理由が無ければ「理由不明」", () => {
  assert.throws(() => parseGeneratedPosts({ stop_reason: "refusal" }), /理由不明/);
});

test("parseGeneratedPosts: 断られていないのに parsed_output が無ければエラー", () => {
  assert.throws(() => parseGeneratedPosts({ stop_reason: "max_tokens" }), /読み取れませんでした \(stop_reason: max_tokens\)/);
});

test("parseGeneratedPosts: 断られておらず parsed_output があれば、それを返す", () => {
  assert.deepEqual(parseGeneratedPosts({ stop_reason: "end_turn", parsed_output: posts }), posts);
});

test("loadBrandGuide: ファイルが無ければ空文字", () => {
  assert.equal(loadBrandGuide(join(tmpdir(), "存在しないはずのブランドガイド.md")), "");
});

test("loadBrandGuide: ファイルがあれば中身を返す", () => {
  const dir = mkdtempSync(join(tmpdir(), "brand-"));
  const path = join(dir, "brand.md");
  writeFileSync(path, "うちのブランドは落ち着いたトーンで。", "utf-8");
  try {
    assert.equal(loadBrandGuide(path), "うちのブランドは落ち着いたトーンで。");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
