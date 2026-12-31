import { test } from "node:test";
import assert from "node:assert/strict";
import { publishers, xWeightedLength } from "../src/sns/publishers";
import type { Draft } from "../src/sns/types";

test("xWeightedLength: 半角英数は1文字=1", () => {
  assert.equal(xWeightedLength("hello"), 5);
  assert.equal(xWeightedLength(""), 0);
});

test("xWeightedLength: 日本語などの全角文字は1文字=2", () => {
  assert.equal(xWeightedLength("こんにちは"), 10);
  assert.equal(xWeightedLength("aあ"), 3);
});

test("xWeightedLength: サロゲートペア(絵文字)は1文字=2として数える", () => {
  assert.equal(xWeightedLength("😀"), 2);
});

function withEnv<T>(vars: Record<string, string>, fn: () => T): T {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    prev[k] = process.env[k];
    process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test("postToThreads: access_token を URL に含めず、Authorization ヘッダーで送る", async () => {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const originalFetch = global.fetch;
  global.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    calls.push({ url, headers });
    return new Response(JSON.stringify({ id: "123" }), { status: 200 });
  }) as typeof fetch;

  try {
    await withEnv(
      { THREADS_USER_ID: "u1", THREADS_ACCESS_TOKEN: "secret-token" },
      () =>
        publishers.threads({
          id: "threads-1",
          platform: "threads",
          theme: "t",
          text: "本文",
          status: "approved",
          createdAt: new Date().toISOString(),
        } as Draft)
    );
  } finally {
    global.fetch = originalFetch;
  }

  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.ok(!call.url.includes("secret-token"), `URL に access_token が含まれてはいけない: ${call.url}`);
    assert.equal(call.headers.authorization, "Bearer secret-token");
  }
});
