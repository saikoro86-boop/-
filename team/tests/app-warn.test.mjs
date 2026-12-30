// 出欠・承認・却下・削除が、失敗したときに黙っていないかのテスト。
// app.js をそのまま読み込み、本物の supabase-js を使って、通信(fetch)だけを差し替える。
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
  constructor() { this.children = []; this.on = {}; this.style = {}; this.classList = { add() {}, remove() {} }; this.textContent = ''; }
  addEventListener(type, fn) { (this.on[type] ??= []).push(fn); }
  append(...kids) { for (const k of kids) { if (k instanceof FakeNode) k.parentNode = this; this.children.push(k); } }
  prepend(...kids) { this.append(...kids); }
  replaceChildren(...kids) { this.children = []; this.append(...kids); }
  setAttribute() {}
  click() { if (!this.disabled) for (const fn of this.on.click || []) fn({ currentTarget: this, preventDefault() {} }); } // 本物と同じく、押せないボタンは反応しない
  all() { return [this, ...this.children.flatMap((k) => (k instanceof FakeNode ? k.all() : []))]; }
  button(label) { return this.all().find((n) => n.type === 'button' && n.textContent === label); }
}

// ok: 書き込みが成功するか。confirmed: 「削除しますか?」への答え
function loadApp({ role = 'coach', ok = true, confirmed = true } = {}) {
  const writes = [], alerts = [], byId = {}, result = { ok };
  const fetch = async (url, init = {}) => {
    if ((init.method || 'GET') === 'GET') return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    const u = new URL(url);
    writes.push({ method: init.method, table: u.pathname.split('/').pop(), query: decodeURIComponent(u.search), body: init.body ? JSON.parse(init.body) : null });
    if (!result.ok) throw new TypeError('Failed to fetch'); // 電波がないとき
    return new Response(null, { status: 204 });
  };
  const document = { getElementById: (id) => (byId[id] ??= new FakeNode()), createElement: () => new FakeNode(), createElementNS: () => new FakeNode(), createTextNode: (t) => Object.assign(new FakeNode(), { textContent: t }) };
  const window = {
    TEAM_CONFIG: { SUPABASE_URL: 'http://team.invalid', SUPABASE_ANON_KEY: 'test' }, TeamLogic, addEventListener() {},
    supabase: { createClient: (url, key) => createClient(url, key, { global: { fetch }, auth: { persistSession: false, autoRefreshToken: false } }) },
  };
  const ctx = vm.createContext({
    window, document, location: { hash: '#account' }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, setTimeout, clearTimeout, console, URL, scrollTo() {},
    alert: (m) => alerts.push(m), confirm: () => confirmed,
  });
  // 描き直し(render)は、回数だけを数える
  vm.runInContext(fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
    + '\n;globalThis.app = { state, SECTIONS, matchCard, genericCard, liveCard, attendanceBlock, renders: 0 }; render = async () => { app.renders++; };', ctx);
  ctx.app.state.me = { id: 'p1', name: '選手', role, team_id: 1 };
  return { app: ctx.app, writes, alerts, result };
}
const settle = () => new Promise((r) => setTimeout(r, 20));

const live = { id: 7, status: 'finished', winner: 'us', sets: [{ us: 6, them: 4 }], points: [], opponent: '相手' };
const news = { id: 5, title: '記事', approved: false, created_at: '2026-12-30' };
const pendingMatch = { id: 9, pending: true, opponent: '相手', played_on: '2026-12-30' };
const CASES = [
  ['試合の承認', (a) => a.matchCard(pendingMatch, a.SECTIONS.matches), '✓ 承認(全員に表示)', { method: 'PATCH', table: 'matches', query: '?id=eq.9', body: { pending: false } }],
  ['試合の「違う(削除)」', (a) => a.matchCard(pendingMatch, a.SECTIONS.matches), '違う(削除)', { method: 'DELETE', table: 'matches', query: '?id=eq.9', body: null }],
  ['ニュースの承認', (a) => a.genericCard('news', news, a.SECTIONS.news), '承認して公開', { method: 'PATCH', table: 'news', query: '?id=eq.5', body: { approved: true } }],
  ['ニュースの却下', (a) => a.genericCard('news', news, a.SECTIONS.news), '却下', { method: 'DELETE', table: 'news', query: '?id=eq.5', body: null }],
  ['ライブスコアの削除', (a) => a.liveCard(live, true), '削除', { method: 'DELETE', table: 'live_matches', query: '?id=eq.7', body: null }],
  ['出欠の回答', (a) => a.attendanceBlock({ id: 3, starts_on: '2999-01-01' }, []), '遅れる',
    { method: 'POST', table: 'attendance', query: '?on_conflict=event_id,player_id', body: { event_id: 3, player_id: 'p1', status: 'late' } }, 'player'],
];

for (const [name, build, label, expected, role] of CASES) {
  test(`${name}: 成功したら描き直し、何も出さない`, async () => {
    const { app, writes, alerts } = loadApp({ role });
    await settle(); app.renders = 0;
    build(app).button(label).click(); await settle();
    assert.deepEqual(writes, [expected]);
    assert.equal(app.renders, 1);
    assert.deepEqual(alerts, []);
  });
  test(`${name}: 失敗したら知らせ、画面は残して、もう一度押せる`, async () => {
    const { app, writes, alerts, result } = loadApp({ role, ok: false });
    await settle(); app.renders = 0;
    const btn = build(app).button(label);
    btn.click(); await settle();
    assert.equal(alerts.length, 1);
    assert.match(alerts[0], /できませんでした。電波を確かめて/);
    assert.equal(app.renders, 0);
    result.ok = true;
    btn.click(); await settle();
    assert.equal(writes.length, 2);
    assert.equal(app.renders, 1);
  });
}

test('送っている間は、同じボタンも隣のボタンも押せない', async () => {
  const { app, writes } = loadApp();
  const c = app.genericCard('news', news, app.SECTIONS.news);
  c.button('承認して公開').click(); c.button('承認して公開').click(); c.button('却下').click();
  await settle();
  assert.deepEqual(writes.map((w) => w.method), ['PATCH']);
});

test('「削除しますか?」で取り消したら、送信しない', async () => {
  const { app, writes } = loadApp({ confirmed: false });
  app.liveCard(live, true).button('削除').click();
  app.matchCard(pendingMatch, app.SECTIONS.matches).button('違う(削除)').click();
  await settle();
  assert.deepEqual(writes, []);
});
