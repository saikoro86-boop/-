// 協会PDFの読み取り(通信なし)のテスト。実物のPDFで確かめる。実行: node --test team/tests/assoc-pdf.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { circuitKey, extractPdfItems, findTitles, findLeagueLabels, findPlayerMentions, findPlayerMentionsBySurname } from '../scripts/assoc-pdf.mjs';

const fixture = fileURLToPath(new URL('./fixtures/nara-tennis-u14-9sen-result.pdf', import.meta.url));
const buf = readFileSync(fixture);
const items = await extractPdfItems(buf);

test('文字と位置が取れる', () => {
  assert.ok(items.length > 100);
  assert.ok(items.some((it) => it.str === '久田 将維'));
});

test('大会名の見出しを、予選リーグ側・本選トーナメント側それぞれ見つける', () => {
  const titles = findTitles(items);
  assert.ok(titles.some((t) => t.str.includes('予選リーグ') && t.x < 450));
  assert.ok(titles.some((t) => t.str.includes('本選トーナメント') && t.x > 450));
});

test('リーグ名の見出し(A〜Dリーグ)が見つかる', () => {
  const names = findLeagueLabels(items).map((l) => l.str);
  assert.deepEqual(names, ['Aリーグ', 'Bリーグ', 'Cリーグ', 'Dリーグ']);
});

test('選手名から、大会名・リーグ名を特定できる(久田将維 → Dリーグ・予選リーグ)', () => {
  const mentions = findPlayerMentions(items, '久田 将維');
  assert.ok(mentions.length >= 1);
  assert.ok(mentions.every((m) => m.league === 'Dリーグ'));
  assert.ok(mentions.every((m) => m.title?.includes('予選リーグ')));
});

test('寺岡蒼大・樋口春真は、Bリーグの予選リーグ側で見つかる', () => {
  for (const name of ['寺岡 蒼大', '樋口 春真']) {
    const mentions = findPlayerMentions(items, name);
    assert.ok(mentions.length >= 1, name);
    assert.ok(mentions.every((m) => m.league === 'Bリーグ'), name);
  }
});

test('名簿にいない名前は見つからない', () => {
  assert.deepEqual(findPlayerMentions(items, '存在しない 選手'), []);
});

test('名字だけでも見つかる(緩い照合)。フルネームと同じ場所になる', () => {
  const bySurname = findPlayerMentionsBySurname(items, '久田');
  const byFullName = findPlayerMentions(items, '久田 将維');
  assert.deepEqual(bySurname, byFullName);
});

test('サーキット大会は、書き方が違っても、同じ大会だと分かる', () => {
  assert.equal(circuitKey('Ｕ14　奈良県ジュニアサーキット大会2026　第７戦【グレードB】予選リーグ'), 'U14-2026-7');
  assert.equal(circuitKey('U14サーキット2026 第7戦(グレードB)'), 'U14-2026-7');
  assert.notEqual(circuitKey('U14サーキット2026 第9戦(グレードD)'), circuitKey('U12サーキット2026 第9戦(グレードD)'));
  assert.equal(circuitKey('奈良県テニス協会の結果より'), null);
  assert.equal(circuitKey('U14サーキット 第7戦'), null); // 年が分からないときは、同じとは決めない
  assert.equal(circuitKey(null), null);
});
