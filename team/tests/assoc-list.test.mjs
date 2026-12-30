// 大会一覧ページのリンク抽出(通信なし)のテスト。実行: node --test team/tests/assoc-list.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractResultPdfLinks } from '../scripts/assoc-list.mjs';

const BASE = 'https://nara-tennis.com/tournament_category/junior/';

test('ラベルに「結果」があれば拾う', () => {
  const html = '<a href="/wp/uploads/2026-u14-9sen.pdf">第9戦 結果</a>';
  assert.deepEqual(extractResultPdfLinks(html, BASE), ['https://nara-tennis.com/wp/uploads/2026-u14-9sen.pdf']);
});

test('URL に「結果」があれば、ラベルが空でも拾う(日本語部分はURLエンコードされる)', () => {
  const html = '<a href="/wp/uploads/2026-u14-9sen-結果.pdf"></a>';
  assert.deepEqual(extractResultPdfLinks(html, BASE), ['https://nara-tennis.com/wp/uploads/2026-u14-9sen-%E7%B5%90%E6%9E%9C.pdf']);
});

test('「結果」が無いPDF(組み合わせ・要項など)は拾わない', () => {
  const html = '<a href="/wp/uploads/2026-u14-9sen-組合せ.pdf">組み合わせ</a>';
  assert.deepEqual(extractResultPdfLinks(html, BASE), []);
});

test('PDF以外のリンクは拾わない', () => {
  const html = '<a href="/wp/uploads/2026-u14-9sen-結果.html">結果</a>';
  assert.deepEqual(extractResultPdfLinks(html, BASE), []);
});

test('相対URLは一覧ページを基準に解決する', () => {
  const html = '<a href="../2026/9sen-結果.pdf">結果</a>';
  assert.deepEqual(extractResultPdfLinks(html, BASE), ['https://nara-tennis.com/tournament_category/2026/9sen-%E7%B5%90%E6%9E%9C.pdf']);
});

test('同じリンクが複数あっても重複しない', () => {
  const html = '<a href="/a-結果.pdf">結果(1)</a><a href="/a-結果.pdf">結果(2)</a>';
  assert.deepEqual(extractResultPdfLinks(html, BASE), ['https://nara-tennis.com/a-%E7%B5%90%E6%9E%9C.pdf']);
});

test('複数の大会が並んでいれば、順にすべて拾う', () => {
  const html = `
    <li><a href="/a-結果.pdf">第8戦 結果</a></li>
    <li><a href="/b-組合せ.pdf">第9戦 組み合わせ</a></li>
    <li><a href="/c-結果.pdf">第9戦 結果</a></li>
  `;
  assert.deepEqual(extractResultPdfLinks(html, BASE), [
    'https://nara-tennis.com/a-%E7%B5%90%E6%9E%9C.pdf',
    'https://nara-tennis.com/c-%E7%B5%90%E6%9E%9C.pdf',
  ]);
});

test('リンクが無ければ空配列', () => {
  assert.deepEqual(extractResultPdfLinks('<p>大会情報は近日公開</p>', BASE), []);
});
