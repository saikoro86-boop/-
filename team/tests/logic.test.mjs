// 試合記録の、画面に触らない処理のテスト。実行: node --test team/tests/logic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { normalizeScore, guessResult, isValidDate, validateMatchRow, blankMatchRow, toMatchPayload } = createRequire(import.meta.url)('../web/logic.js');

test('スコアの表記を半角にそろえる', () => {
  assert.equal(normalizeScore('６－４、３ー６  7-5'), '6-4, 3-6 7-5');
  assert.equal(normalizeScore('６‐４，７−５'), '6-4, 7-5');
  assert.equal(normalizeScore('6-4,3-6 ,7-5'), '6-4, 3-6, 7-5', '区切りの前後の空白をそろえる');
  assert.equal(normalizeScore(null), '');
  assert.equal(normalizeScore('  6-4  '), '6-4');
});

test('スコアから勝敗を提案する', () => {
  assert.equal(guessResult('6-4, 3-6, 7-5'), '勝');
  assert.equal(guessResult('4-6, 2-6'), '負');
  assert.equal(guessResult('6-4'), '勝');
  assert.equal(guessResult('7-6(5), 6-4'), '勝');
  assert.equal(guessResult('6-7(3), 6-4, 8-10'), '負');
  assert.equal(guessResult('６－４、３－６、７－５'), '勝', '全角でも読める');
  assert.equal(guessResult('6-4, 4-6'), '', '1セットずつで、決められない');
  assert.equal(guessResult(''), '');
  assert.equal(guessResult('不戦勝'), '', '数字が無ければ、提案しない');
  assert.equal(guessResult(undefined), '');
});

test('日付は、実在する日だけ', () => {
  assert.equal(isValidDate('2026-12-11'), true);
  assert.equal(isValidDate('2026-02-30'), false);
  assert.equal(isValidDate('2026-2-3'), false);
  assert.equal(isValidDate(''), false);
  assert.equal(isValidDate(null), false);
  assert.equal(isValidDate('2028-02-29'), true, 'うるう年');
  assert.equal(isValidDate('2027-02-29'), false);
});

test('1行のチェック: 日付・選手・相手が必須', () => {
  const ok = { played_on: '2026-12-11', player_id: 'u1', opponent: '木村', result: '勝' };
  assert.deepEqual(validateMatchRow(ok), []);
  assert.deepEqual(validateMatchRow({ ...ok, result: '' }), [], '勝敗は、空でもよい');
  assert.deepEqual(validateMatchRow({ ...ok, opponent: '   ' }), ['opponent']);
  assert.deepEqual(validateMatchRow({ ...ok, player_id: '' }), ['player_id']);
  assert.deepEqual(validateMatchRow({ ...ok, played_on: '2026-13-01' }), ['played_on']);
  assert.deepEqual(validateMatchRow({ ...ok, result: '優勝' }), ['result']);
  assert.deepEqual(validateMatchRow({}), ['played_on', 'player_id', 'opponent']);
  assert.deepEqual(validateMatchRow(null), ['played_on', 'player_id', 'opponent']);
});

test('空の行は、直前の日付と大会名を引き継ぐ', () => {
  assert.deepEqual(blankMatchRow('2026-12-11'), { played_on: '2026-12-11', player_id: '', opponent: '', tournament: '', score: '', result: '', memo: '' });
  const r = blankMatchRow('2026-12-11', { played_on: '2026-12-05', tournament: '秋季大会', opponent: '誰か', score: '6-4' });
  assert.equal(r.played_on, '2026-12-05'); assert.equal(r.tournament, '秋季大会');
  assert.equal(r.opponent, '', '相手・スコアは引き継がない'); assert.equal(r.score, '');
});

test('保存用の形: 空白を除き、空の欄は null、スコアは半角', () => {
  const p = toMatchPayload({ played_on: '2026-12-11', player_id: 'u1', opponent: '  木村  ', tournament: ' ', score: '６－４、３－６', result: '', memo: '' });
  assert.deepEqual(p, { played_on: '2026-12-11', player_id: 'u1', opponent: '木村', tournament: null, score: '6-4, 3-6', result: null, memo: null });
});
