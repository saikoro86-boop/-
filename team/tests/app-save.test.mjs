// 画面(app.js)の「保存」が、本当に送信されるかのテスト。
// supabase-js の問い合わせは、await(または .then)するまで送信されない。付け忘れると、画面は変わるのに保存されない。
// それを見逃さないように、app.js をそのまま読み込み、本物の supabase-js を使って、通信(fetch)だけを差し替える。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createClient } = require('@supabase/supabase-js');
const TeamLogic = require('../web/logic.js');

// app.js が使う分だけの、画面の部品のまね
class FakeNode {
  constructor() { this.kids = []; this.on = {}; this.style = {}; this.classList = { add() {}, remove() {} }; this.textContent = ''; }
  addEventListener(type, fn) { (this.on[type] ??= []).push(fn); }
  append(...kids) { this.kids.push(...kids); }
  prepend(...kids) { this.kids.unshift(...kids); }
  replaceChildren(...kids) { this.kids = kids; }
  setAttribute() {}
  fire(type) { for (const fn of this.on[type] || []) fn({ preventDefault() {} }); }
  all() { return [this, ...this.kids.flatMap((k) => (k instanceof FakeNode ? k.all() : []))]; }
  text() { return this.all().map((n) => n.textContent).join(' '); }
}

// 書き込みの通信を writes に記録する。返事は respond で変えられる(既定は成功)
function loadApp(respond = async () => new Response(null, { status: 201 })) {
  const writes = [], byId = {};
  const fetch = async (url, init = {}) => {
    if ((init.method || 'GET') === 'GET') return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    const w = { table: new URL(url).pathname.split('/').pop(), body: JSON.parse(init.body) };
    writes.push(w);
    return respond(w, writes.length);
  };
  const document = { getElementById: (id) => (byId[id] ??= new FakeNode()), createElement: () => new FakeNode(), createElementNS: () => new FakeNode(), createTextNode: (t) => Object.assign(new FakeNode(), { textContent: t }) };
  const window = {
    TEAM_CONFIG: { SUPABASE_URL: 'http://team.invalid', SUPABASE_ANON_KEY: 'test' }, TeamLogic, addEventListener() {},
    supabase: { createClient: (url, key) => createClient(url, key, { global: { fetch }, auth: { persistSession: false, autoRefreshToken: false } }) },
  };
  const ctx = vm.createContext({ window, document, location: { hash: '' }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, setTimeout, clearTimeout, console, URL, scrollTo() {} });
  vm.runInContext(fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8') + '\n;globalThis.app = { state, trainingRow, viewTests };', ctx);
  ctx.app.state.me = { id: 'p1', name: '選手', role: 'player' };
  return { ...ctx.app, writes, FakeNode };
}
const settle = () => new Promise((r) => setTimeout(r, 50));
const plus = (row) => row.all().find((n) => n['aria-label'] === '増やす');

test('トレーニング: ＋を押すと、回数が保存される', async () => {
  const { trainingRow, writes } = loadApp();
  plus(trainingRow({ id: 3, label: '縄跳び' }, null, '2026-12-30')).fire('click');
  await settle();
  assert.deepEqual(writes, [{ table: 'training_logs', body: { option_id: 3, done_on: '2026-12-30', count: 1, memo: null } }]);
});

test('トレーニング: メモを書き換えると、保存される', async () => {
  const { trainingRow, writes } = loadApp();
  const row = trainingRow({ id: 3, label: '縄跳び' }, { count: 2, memo: '' }, '2026-12-30');
  const memo = row.all().find((n) => n.placeholder === 'メモ(任意)');
  memo.value = 'きつかった'; memo.fire('change');
  await settle();
  assert.deepEqual(writes.map((w) => w.body), [{ option_id: 3, done_on: '2026-12-30', count: 2, memo: 'きつかった' }]);
});

test('トレーニング: 続けて押しても同時には送らず、最後の回数が最後に届く', async () => {
  let inFlight = 0, most = 0;
  const { trainingRow, writes } = loadApp(async () => {
    most = Math.max(most, ++inFlight); await new Promise((r) => setTimeout(r, 5)); inFlight--;
    return new Response(null, { status: 201 });
  });
  const btn = plus(trainingRow({ id: 3, label: '縄跳び' }, null, '2026-12-30'));
  for (let i = 0; i < 5; i++) btn.fire('click');
  await settle();
  assert.equal(most, 1);
  assert.equal(writes.at(-1)?.body.count, 5);
});

test('トレーニング: 保存できなかったら知らせ、次に保存できたら消す', async () => {
  const { trainingRow } = loadApp(async (w, n) => (n === 1 ? new Response('{"message":"x"}', { status: 500 }) : new Response(null, { status: 201 })));
  const row = trainingRow({ id: 3, label: '縄跳び' }, null, '2026-12-30');
  plus(row).fire('click'); await settle();
  assert.match(row.text(), /保存できませんでした/);
  plus(row).fire('click'); await settle();
  assert.doesNotMatch(row.text(), /保存できませんでした/);
});

const finishedRun = () => ({ level: 'ルール', qs: [{}, {}, {}, {}], i: 4, ok: 3 });

test('テスト: 結果が保存される。同じ結果の画面を描き直しても、1件だけ', async () => {
  const { viewTests, state, writes, FakeNode } = loadApp();
  state.quiz = finishedRun();
  const main = new FakeNode();
  await Promise.all([viewTests(main), viewTests(new FakeNode())]); // 「結果を見る」を2回押したとき
  await viewTests(new FakeNode());
  await settle();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].table, 'tests');
  assert.equal(writes[0].body.score, 75);
  assert.equal(writes[0].body.player_id, 'p1');
  assert.match(main.text(), /に残りました/);
});

test('テスト: 保存できなかったら「残りました」とは出さず、もう一度保存できる', async () => {
  const { viewTests, state, writes, FakeNode } = loadApp(async (w, n) => (n === 1 ? new Response('{"message":"x"}', { status: 500 }) : new Response(null, { status: 201 })));
  state.quiz = finishedRun();
  const first = new FakeNode(); await viewTests(first);
  assert.match(first.text(), /保存できませんでした/);
  assert.doesNotMatch(first.text(), /に残りました/);
  const second = new FakeNode(); await viewTests(second);
  assert.match(second.text(), /に残りました/);
  assert.equal(writes.length, 2);
});
