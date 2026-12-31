// 個人コード・仮パスワード・応答の共通部分(team/supabase/functions/_shared/common.ts)のテスト。
// common.ts は Deno 向け(Deno.env を使う)なので、型チェックなしで読み込む。
// 実行: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test team/supabase/tests/common.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { normalizeCode, newCode, newPassword, json, cors } = createRequire(import.meta.url)('../functions/_shared/common.ts');

test('normalizeCode: 全角・小文字・空白・区切りをそろえる', () => {
  assert.equal(normalizeCode('ab-cd'), 'ABCD');
  assert.equal(normalizeCode('ＡＢ１２'), 'AB12', '全角(NFKC)を半角に');
  assert.equal(normalizeCode(' a b c ３ '), 'ABC3', '空白は除く');
  assert.equal(normalizeCode('あ-AB_12'), 'AB12', 'アルファベット・数字以外(ひらがな・アンダースコア)は除く');
  assert.equal(normalizeCode(''), '');
  assert.equal(normalizeCode(null), '');
  assert.equal(normalizeCode(undefined), '');
  assert.equal(normalizeCode(1234), '1234', '数値で渡されても文字列として扱う');
});

test('newCode: 指定した長さで、紛らわしい文字(0 O 1 I L)を含まない', () => {
  for (let i = 0; i < 200; i++) {
    const c = newCode();
    assert.equal(c.length, 8);
    assert.ok(/^[A-Z0-9]+$/.test(c));
    assert.ok(!/[0O1IL]/.test(c), `紛らわしい文字が入っている: ${c}`);
  }
  assert.equal(newCode(12).length, 12, '長さを指定できる');
});

test('newCode: 毎回ちがうコードになる(衝突しない)', () => {
  const seen = new Set(Array.from({ length: 500 }, () => newCode()));
  assert.equal(seen.size, 500);
});

test('newPassword: 指定した長さで、英大小文字・数字を含み、紛らわしい文字(0 1 I L O i l o)を含まない', () => {
  for (let i = 0; i < 200; i++) {
    const p = newPassword();
    assert.equal(p.length, 16);
    assert.ok(/^[A-Za-z0-9]+$/.test(p));
    assert.ok(!/[01ILOilo]/.test(p), `紛らわしい文字が入っている: ${p}`);
  }
  assert.equal(newPassword(20).length, 20, '長さを指定できる');
});

test('json: 応答コード・CORS・本文を組み立てる', async () => {
  const res = json({ ok: true });
  assert.equal(res.status, 200, '既定は200');
  assert.equal(res.headers.get('content-type'), 'application/json');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
  assert.deepEqual(await res.json(), { ok: true });

  const err = json({ error: 'invalid' }, 401);
  assert.equal(err.status, 401, '応答コードを指定できる');
});

test('cors: すべてのオリジンを許し、呼び出しに必要なヘッダーを許可する', () => {
  assert.equal(cors['Access-Control-Allow-Origin'], '*');
  assert.match(cors['Access-Control-Allow-Headers'], /authorization/);
});
