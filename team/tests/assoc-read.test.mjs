// 協会の結果PDF(実物)から、相手とスコアを正しく読めるか。期待する答えは、表を目で読んだもの
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pdfDate, readPdf } from '../scripts/assoc-pdf.mjs';
import { eventKey, readBracket, readLeagues, sameOpponent } from '../scripts/assoc-read.mjs';
import { planDrafts } from '../scripts/assoc-plan.mjs';

const load = (f) => readPdf(readFileSync(new URL(`./fixtures/${f}`, import.meta.url)));
const bd13 = await load('nara-tennis-2026autumn-bd13-result.pdf');
const bs13 = await load('nara-tennis-2026autumn-bs13-result.pdf');
const r7 = await load('nara-tennis-u14-7sen-result.pdf');
const r9 = await load('nara-tennis-u14-9sen-result.pdf');
const short = (r) => r.matches.map((m) => `${m.opponent.join('・')} ${m.score} ${m.result}`);
const P = (id, name, full_name) => ({ id, name, full_name });
const plan = (pdf, roster, existing = []) => planDrafts({ items: pdf.items, roster, existing, date: pdf.date, url: 'https://example.com/a.pdf' });

test('ダブルスの勝ち上がり表: ペア・相手・スコアを読む。負けた試合は、本人から見た数字にする', () => {
  const r = readBracket(bd13.items).forPlayer('長瀬 恒平');
  assert.deepEqual(short(r), ['折野 正弥・青柳 仁太郎 6-0 勝', '浦上 健太・澤田 仁 6-0 勝', '松井 瑠良・柴田 藍之介 4-1, 1-4, 5-10 負']);
  assert.equal(r.matches[0].partner, '藤川 慶');
  assert.equal(r.unread, false);
});

test('名簿の「山﨑」で、表の「山崎」が見つかる', () => {
  const r = readBracket(bd13.items).forPlayer('山﨑 尽');
  assert.deepEqual(short(r), ['久保 慶真・山本 泰誠 6-0 勝', '中窪 歩・山下 碧仁 6-4 勝', '中村 勇心・津田 隼弥 4-6 負']);
});

test('65番以降が同じページに重なって刷られた表も読む。不戦敗は試合に入れず、「読めなかった」にもしない', () => {
  const b = readBracket(bs13.items);
  const r = b.forPlayer('長瀬 恒平');
  assert.deepEqual(short(r), ['井阪 起也 6-0 勝', '川本 直弥 7-5 勝', '山崎 尽 6-0 勝', '津田 隼弥 6-2 勝']);
  assert.equal(r.unread, false);
  assert.deepEqual(short(b.forPlayer('中山 大喜')).slice(-2), ['柴田 藍之介 2-4, 5-3, 10-8 勝', '松井 瑠良 2-4, 2-4 負']);
});

test('数字が抜けた・勝者が負けている表は、その試合を入れずに「読めなかった」とする', () => {
  const at = bd13.items.findIndex((i) => i.str === '4-1 1-4 [5-10]' || i.str.includes('[10-5]'));
  for (const str of ['', '1-4 1-4']) {
    const items = bd13.items.map((i, n) => (n === at ? { ...i, str } : i));
    const r = readBracket(items).forPlayer('長瀬 恒平');
    assert.equal(r.matches.length, 2);
    assert.equal(r.unread, true);
  }
});

test('予選リーグ: 総当たりの相手とスコアを読む', () => {
  const r = readLeagues(r7.items).map((l) => l.forPlayer('沢井 義生')).find(Boolean);
  assert.deepEqual(short(r), ['山﨑 尽 0-4 負', '有岡 真志 4-1 勝', '井阪 起也 2-4 負', '吉田 琉玖 3-4 負']);
  assert.equal(r.matches[1].school, 'まほろばテニススクール');
  const h = readLeagues(r9.items).map((l) => l.forPlayer('久田 将維')).find(Boolean);
  assert.deepEqual(h.matches.map((m) => m.score), ['0-4', '1-4', '0-4', '4-3']);
});

test('予選リーグ: 相手の行と数字が食いちがうときは、その試合を入れない', () => {
  const at = r7.items.findIndex((i) => i.str === '0-4' && Math.abs(i.y - 331.4) < 1);
  const items = r7.items.map((i, n) => (n === at ? { ...i, str: '1-4' } : i));
  const r = readLeagues(items).map((l) => l.forPlayer('沢井 義生')).find(Boolean);
  assert.equal(r.unread, true);
  assert.ok(!r.matches.some((m) => m.opponent[0] === '山﨑 尽'));
});

test('下書き: チームの2人のペアは1件にまとめ、チーム内の対戦は両方の側で出す', () => {
  const d = plan(bd13, [P('h', '久田', '久田 将維'), P('y', '吉岡', '吉岡 陽稀'), P('g', '八神', '八神 和司'), P('k', '岸田', '岸田 晃宗')]);
  assert.deepEqual(d.map((m) => [m.player_id, m.partner_id, m.opponent, m.score, m.result]), [
    ['h', 'y', '八神・岸田', '4-6', '負'], ['g', 'k', '久田・吉岡', '6-4', '勝'], ['g', 'k', '南・郷', '2-6', '負']]);
  assert.ok(d.every((m) => m.pending && m.source === 'assoc' && /日付は仮/.test(m.memo) && m.played_on === '2026-12-21'));
  assert.equal(d[0].tournament, '奈良県ジュニアテニス選手権 秋季大会(13歳以下男子D)');
});

test('下書き: すでに入っている試合は出さず、足りない試合だけを、同じ大会名・日付で出す', () => {
  const roster = [P('n', '長瀬', '長瀬 恒平')];
  const have = plan(bd13, roster).map((m) => ({ ...m, played_on: '2026-11-22' }));
  assert.equal(have.length, 3);
  assert.deepEqual(plan(bd13, roster, have), []);
  const d = plan(bd13, roster, have.slice(0, 2));
  assert.deepEqual(d.map((m) => [m.opponent, m.played_on]), [['松井・柴田', '2026-11-22']]);
  // 去年の同じ大会は、別の大会
  assert.equal(plan(bd13, roster, have.map((m) => ({ ...m, played_on: '2025-11-22' }))).length, 3);
});

test('下書き: 本選にも名前があるのに読めないときは、そのことを書く。名字だけの選手は候補にとどめる', () => {
  const d = plan(r7, [P('j', '山﨑', '山﨑 尽'), P('s', '沢井', '沢井 義生'), P('a', '有岡', null)]);
  assert.ok(d.filter((m) => m.player_id === 'j').every((m) => /読めなかった試合/.test(m.memo)));
  assert.ok(d.filter((m) => m.player_id === 's').every((m) => !/読めなかった試合/.test(m.memo)));
  assert.equal(d[0].tournament, 'U14サーキット2026 第7戦(グレードB)');
  const c = d.filter((m) => m.player_id === 'a');
  assert.equal(c.length, 1);
  assert.match(c[0].opponent, /確認してください/); // アプリは、この言葉で「まだ承認できない」と見分ける
});

test('相手の名前・大会名は、書き方がちがっても同じと分かる', () => {
  assert.ok(sameOpponent(['渡邊 光祐', '木村 将太'], '木村・渡辺'));
  assert.ok(sameOpponent(['中窪 歩', '山下 碧仁'], '中窪・山下(碧)'));
  assert.ok(!sameOpponent(['山下 碧仁'], '中窪・山下(碧)'));
  assert.equal(eventKey('2026 全日本ジュニア奈良県予選(U14男子S)'), eventKey('全日本ジュニア奈良県予選(14歳以下男子S)'));
  assert.notEqual(eventKey('秋季大会(13歳以下男子S)'), eventKey('秋季大会(13歳以下男子D)'));
});

test('PDFの作成日を、日本時間の日付にする', () => {
  assert.equal(pdfDate("D:20261221164507+09'00'"), '2026-12-21');
  assert.equal(pdfDate('D:20260318200000Z'), '2026-03-19');
  assert.equal(pdfDate('なし'), null);
});
