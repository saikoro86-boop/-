// 試合記録の、画面に触らない処理のテスト。実行: node --test team/tests/logic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { courtSlotsByFacility, courtWeeks, courtUnknown, courtTime, isStaleData, attendanceSummary, monthGrid, shiftMonth, eventsByDate, youtubeId, isTentativeDate, sortByKana, groupByTournament, normalizeScore, guessResult, isValidDate, validateMatchRow, blankMatchRow, toMatchPayload, parseTable, nameKey, matchMember, canonicalScore, parseNotebookTab, addPoint, pointDisplay, currentServer, livePointPatch, closeSetPatch, pointLabel, pointStats, SHOTS, cleanShots, shotChoices, serveStats, attachLive, undoStack, withUndo, needsOpponent, opponentText, HIDDEN_DEFAULT, cleanHidden, isHidden } = createRequire(import.meta.url)('../web/logic.js');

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
  assert.deepEqual(blankMatchRow('2026-12-11'), { played_on: '2026-12-11', match_type: 'シングルス', player_id: '', partner_id: '', opponent: '', opponent_school: '', format: '', slot: '', tournament: '', score: '', result: '', memo: '', practice: false });
  const r = blankMatchRow('2026-12-11', { played_on: '2026-12-05', tournament: '秋季大会', opponent_school: 'A中', format: '団体戦', opponent: '誰か', score: '6-4', match_type: 'ダブルス', partner_id: 'u2', practice: true });
  assert.equal(r.played_on, '2026-12-05'); assert.equal(r.tournament, '秋季大会'); assert.equal(r.opponent_school, 'A中'); assert.equal(r.format, '団体戦'); assert.equal(r.practice, true, '練習試合かどうかは引き継ぐ');
  assert.equal(r.match_type, 'シングルス', '種別とペアは引き継がない'); assert.equal(r.partner_id, '');
  assert.equal(r.opponent, '', '相手・スコアは引き継がない'); assert.equal(r.score, '');
});

test('保存用の形: 空白を除き、空の欄は null、スコアは半角', () => {
  const p = toMatchPayload({ played_on: '2026-12-11', player_id: 'u1', opponent: '  木村  ', tournament: ' ', score: '６－４、３－６', result: '', memo: '' });
  assert.deepEqual(p, { played_on: '2026-12-11', match_type: 'シングルス', player_id: 'u1', partner_id: null, opponent: '木村', opponent_school: null, format: null, slot: null, tournament: null, score: '6-4, 3-6', result: null, memo: null, practice: false });
  assert.equal(toMatchPayload({ played_on: '2026-12-11', player_id: 'u1', opponent: '木村', practice: true }).practice, true, '練習試合のフラグが保存される');
});

test('ダブルス: ペアが必須で、自分自身は不可。シングルスでは、ペアを付けない', () => {
  const d = { played_on: '2026-12-11', player_id: 'u1', opponent: '木村・平田', match_type: 'ダブルス', partner_id: 'u2' };
  assert.deepEqual(validateMatchRow(d), []);
  assert.deepEqual(validateMatchRow({ ...d, partner_id: '' }), ['partner_id']);
  assert.deepEqual(validateMatchRow({ ...d, partner_id: 'u1' }), ['partner_id'], '自分自身は、ペアにできない');
  assert.deepEqual(validateMatchRow({ ...d, match_type: 'シングルス', partner_id: '' }), [], 'シングルスは、ペア不要');
  assert.deepEqual(validateMatchRow({ ...d, match_type: 'トリプルス' }), ['match_type']);
  assert.deepEqual(validateMatchRow({ ...d, format: '親善' }), ['format']);
  assert.deepEqual(validateMatchRow({ ...d, slot: 'S9' }), ['slot']);
  assert.deepEqual(validateMatchRow({ ...d, format: '団体戦', slot: 'D2' }), []);
  const p = toMatchPayload({ ...d, format: '団体戦', slot: 'D2', opponent_school: ' 奈良女子大附属 ' });
  assert.equal(p.partner_id, 'u2'); assert.equal(p.match_type, 'ダブルス'); assert.equal(p.opponent_school, '奈良女子大附属'); assert.equal(p.slot, 'D2');
  assert.equal(toMatchPayload({ ...d, match_type: 'シングルス' }).partner_id, null, 'シングルスに直したら、ペアは外れる');
});

// ===== シート(NOTEBOOK 形式)の取り込み。名前・学校名は、すべて架空 =====
const members = [
  { id: 'u1', name: '甲野 太郎' }, { id: 'u2', name: '乙川 次郎' }, { id: 'u3', name: '丙山 三郎' }, { id: 'u4', name: '丁田 四郎' }, { id: 'u5', name: '戊原 五郎' },
  { id: 'u6', name: '山﨑 一' }, { id: 'u7', name: '沢田 二' }, { id: 'u8', name: '桜井 三' }, { id: 'u9', name: '木村 大' }, { id: 'u10', name: '木村 小' },
];
const tsv = (rows) => rows.map((r) => (typeof r === 'string' ? r : r.join('\t'))).join('\n'); // 文字列の行は、そのまま(引用符つきの欄を、手で書くため)
const pad = (cells, n = 24) => [...cells, ...Array(Math.max(0, n - cells.length)).fill('')];
// 実物と同じ配置: 左から「団体戦用」「個人戦用(上位)」「個人戦用(下位)」の塊。各塊は 名前/〇×/自分/-/相手/〇×/相手名/メモ
const sample = tsv([
  pad(['', '', 'トータルの戦績']),
  pad(['', '', '甲中', '26', '', '', '9', '', 'テスト中学']),
  pad(['', '', '団体戦用', '', '', '', '', '', '', '', '個人戦用']),
  pad(['', '', '名前（甲中）', '3', '', '', '', '2', '名前（テスト中学）']),
  pad(['', '', '（例）　甲野', '', '6', '-', '3', '', '坂田', '', '（例）　甲野', '', '6', '-', '3', '', '坂田']),
  pad(['', 'D2', '甲野・乙川', '〇', '6', '-', '3', '×', '相手一・相手二', '弱点: バック', '丙山・丁田', '〇', '４', '-', '２', '×', '相手三・相手四', '', '', '', '-']),
  pad(['', 'D1', '丙山', '×', '4', '-', '6', '〇', '相手五', '', '戊原', '×', '6（1）', '-', '7', '〇', '相手六']),
  pad(['', 'S3', '甲野', '〇', '6', '', '1', '×', '相手七']), // 区切りが空で、両側に〇×だけ(実物にある書き方)
  pad(['', 'S2', '乙川', '〇', '6', '-', '1', '〇', '相手八']), // 〇が両方(記入ミス)
  pad(['', 'S1', '', '', '', '-', '', '', '', '', '山﨑', '', '4', '-', '1', '', '相手九']), // 〇×が空
  pad(['', '', '', '', '', '', '', '', '', '', '澤田', '〇', '1', '-', '6', '×', '相手十']), // 〇×とスコアが逆
  pad(['', '', '', '', '', '', '', '', '', '', '桜井', '', '1', '-', '5', '', '相手十一', '途中']),
  pad(['', '', '', '', '', '', '', '', '', '', '見知らぬ', '〇', '4', '-', '0', '×', '相手十二']),
  pad(['', '', '', '', '', '', '', '', '', '', '木村', '〇', '4', '-', '0', '×', '相手十三']),
  '\t\t\t\t\t\t\t\t\t\t戊原\t〇\t4\t-\t2\t×\t相手十四\t"1行目\n2行目"',
  pad(['', '', '', '', '', '-']),
  pad([]),
]);

test('表の読み込み: 引用符の中の改行を、1つの欄として扱う。タブでもカンマでも読める', () => {
  assert.deepEqual(parseTable('a\t"b\nc"\td\ne\tf'), [['a', 'b\nc', 'd'], ['e', 'f']]);
  assert.deepEqual(parseTable('a,b,c\nd,e,f'), [['a', 'b', 'c'], ['d', 'e', 'f']]);
  assert.deepEqual(parseTable('x\t"he said ""hi"""'), [['x', 'he said "hi"']]);
});

test('名前のゆれ: 異体字・全角をそろえて、登録した選手を探す', () => {
  assert.equal(nameKey('山﨑'), nameKey('山崎'));
  assert.equal(nameKey('澤田'), nameKey('沢田'));
  assert.equal(nameKey('櫻井'), nameKey('桜井'));
  assert.equal(matchMember('山崎', members).id, 'u6', '山崎 = 山﨑');
  assert.equal(matchMember('沢田', members).id, 'u7');
  assert.equal(matchMember('甲野', members).id, 'u1');
  assert.deepEqual(matchMember('木村', members), { id: '', reason: 'ambiguous' }, '同じ苗字が2人なら、決めない');
  assert.deepEqual(matchMember('見知らぬ', members), { id: '', reason: 'none' });
  assert.deepEqual(matchMember('', members), { id: '', reason: 'empty' });
  assert.equal(matchMember('甲野', [{ id: 'x', name: '甲野太郎' }]).id, 'x', '名前に空白が無くても、頭が合えば');
});

test('タイブレークの書き方を、ふつうの形に直す(括弧は、負けた側の点)', () => {
  assert.equal(canonicalScore('6(1)', '7'), '6-7(1)');
  assert.equal(canonicalScore('7', '6(6)'), '7-6(6)');
  assert.equal(canonicalScore('6', '4'), '6-4');
  assert.equal(guessResult('6-7(1)'), '負'); assert.equal(guessResult('7-6(6)'), '勝');
});

test('シートの取り込み: 対戦校を表から読み、例の行・空の行・合計の行は飛ばす', () => {
  const { rows, school } = parseNotebookTab(sample, { members, date: '2026-09-05' });
  assert.equal(school, 'テスト中学');
  assert.ok(!rows.some((r) => r._src.includes('例')), '例の行は入らない');
  assert.equal(rows.length, 12, '団体戦4 + 個人戦8');
  assert.equal(rows.filter((r) => r.format === '団体戦').length, 4);
  assert.ok(rows.every((r) => r.played_on === '2026-09-05' && r.opponent_school === 'テスト中学'));
  assert.equal(parseNotebookTab(sample, { members, date: '2026-09-05', school: '手で入れた学校' }).school, '手で入れた学校', '手で入れた対戦校を優先');
});

test('シートの取り込み: 団体戦は何番手つき、ダブルスはペアつき、個人戦は番手なし', () => {
  const { rows } = parseNotebookTab(sample, { members, date: '2026-09-05' });
  const d2 = rows.find((r) => r.slot === 'D2');
  assert.deepEqual({ t: d2.match_type, p: d2.player_id, q: d2.partner_id, o: d2.opponent, f: d2.format, s: d2.score, r: d2.result, m: d2.memo, w: d2._warn },
    { t: 'ダブルス', p: 'u1', q: 'u2', o: '相手一・相手二', f: '団体戦', s: '6-3', r: '勝', m: '弱点: バック', w: [] });
  const ind = rows.find((r) => r._src === '丙山・丁田');
  assert.deepEqual({ t: ind.match_type, p: ind.player_id, q: ind.partner_id, f: ind.format, slot: ind.slot, s: ind.score, r: ind.result },
    { t: 'ダブルス', p: 'u3', q: 'u4', f: '個人戦', slot: '', s: '4-2', r: '勝' }, '全角の数字も読める');
  const d1 = rows.find((r) => r.slot === 'D1');
  assert.deepEqual({ t: d1.match_type, p: d1.player_id, r: d1.result, s: d1.score }, { t: 'シングルス', p: 'u3', r: '負', s: '4-6' });
  assert.equal(rows.find((r) => r.slot === 'S3').score, '6-1', '区切りが空の行も読める');
});

test('シートの取り込み: 書き方のゆれ・記入ミスは、読んで、確認の印を付ける', () => {
  const { rows } = parseNotebookTab(sample, { members, date: '2026-09-05' });
  const by = (src) => rows.find((r) => r._src === src && !(src === '戊原' && r.score === '4-2'));
  const tb = by('戊原');
  assert.equal(tb.score, '6-7(1)', 'タイブレーク: 6(1)-7 → 6-7(1)'); assert.equal(tb.result, '負');
  const both = rows.find((r) => r.slot === 'S2');
  assert.equal(both.result, '勝'); assert.ok(both._warn.some((w) => w.includes('両方とも同じ')), '〇が両方 → スコアで決めて、確認の印');
  const empty = by('山﨑');
  assert.equal(empty.player_id, 'u6', '山﨑 は 山崎 として見つかる'); assert.equal(empty.result, '勝'); assert.ok(empty._warn.some((w) => w.includes('スコアから提案')));
  const mism = by('澤田');
  assert.equal(mism.player_id, 'u7'); assert.equal(mism.result, '勝', '〇×(人の記入)を優先'); assert.ok(mism._warn.some((w) => w.includes('合っていません')));
  const mid = by('桜井');
  assert.equal(mid.player_id, 'u8'); assert.equal(mid.result, '', '途中の試合は、結果を空に'); assert.ok(mid._warn.some((w) => w.includes('途中')));
  const unknown = by('見知らぬ');
  assert.equal(unknown.player_id, ''); assert.ok(unknown._warn.some((w) => w.includes('見つかりません')));
  const dup = by('木村');
  assert.equal(dup.player_id, ''); assert.ok(dup._warn.some((w) => w.includes('複数')), '同じ苗字が複数: 選んでもらう');
  const memo = rows.find((r) => r.opponent === '相手十四');
  assert.equal(memo.memo, '1行目 2行目', '引用符の中の改行つきメモ(数字で始まっても、メモとして読む。改行は空白に)');
});

test('シートの取り込み: 取り込んだ行は、そのまま、まとめて記録の表に入る形(チェックを通る)', () => {
  const { rows } = parseNotebookTab(sample, { members, date: '2026-09-05' });
  const ok = rows.filter((r) => r._warn.length === 0);
  assert.ok(ok.length >= 5);
  for (const r of ok) assert.deepEqual(validateMatchRow(r), [], r._src);
  const needs = rows.filter((r) => validateMatchRow(r).length);
  assert.ok(needs.every((r) => r._warn.length > 0), '足りない行には、必ず、理由(確認の印)がある');
  assert.equal(toMatchPayload(ok.find((r) => r.match_type === 'ダブルス')).partner_id !== null, true);
  assert.deepEqual(validateMatchRow({ ...rows[0], played_on: '' }), ['played_on'], '日付が無ければ、要確認');
});

test('シートの取り込み: 空の貼り付け・関係のない表では、0件(落ちない)', () => {
  assert.deepEqual(parseNotebookTab('', { members }).rows, []);
  assert.deepEqual(parseNotebookTab(tsv([['日付', '10日', '12日'], ['高木', '○', '×']]), { members }).rows, []);
  assert.deepEqual(parseNotebookTab(null, { members }).rows, []);
});

test('試合を大会ごとにまとめる(新しい大会が上・勝敗を数える・大会名なしは「その他」)', () => {
  const g = groupByTournament([
    { id: 1, tournament: 'A大会', played_on: '2026-01-01', result: '勝' },
    { id: 2, tournament: 'A大会', played_on: '2026-01-01', result: '負' },
    { id: 3, tournament: 'B大会', played_on: '2026-03-01', result: '勝' },
    { id: 4, tournament: '', played_on: '2025-05-01', result: '' },
  ]);
  assert.deepEqual(g.map((x) => x.name), ['B大会', 'A大会', 'その他']);
  assert.deepEqual([g[1].w, g[1].l], [1, 1]);
  assert.deepEqual(g[1].matches.map((m) => m.id), [2, 1]); // 同じ日は id の新しい順
});

test('仮の日付の試合は見分けられる', () => {
  assert.equal(isTentativeDate({ memo: '日付は仮(大会初日)。要確認' }), true);
  assert.equal(isTentativeDate({ memo: '予選リーグ。日付は仮(結果の掲載日)。要確認' }), true);
  assert.equal(isTentativeDate({ memo: '日付は大会要項より。' }), false);
  assert.equal(isTentativeDate({ memo: '' }), false);
  assert.equal(isTentativeDate({}), false);
});

test('YouTube のリンクから動画IDを取り出す(YouTube 以外は null)', () => {
  const id = 'dQw4w9WgXcQ';
  assert.equal(youtubeId('https://www.youtube.com/watch?v=' + id + '&t=30s'), id);
  assert.equal(youtubeId('https://youtu.be/' + id + '?si=abc'), id);
  assert.equal(youtubeId('https://m.youtube.com/shorts/' + id), id);
  assert.equal(youtubeId('https://www.youtube.com/live/' + id), id);
  assert.equal(youtubeId('https://www.youtube.com/embed/' + id), id);
  assert.equal(youtubeId('https://example.com/watch?v=' + id), null);
  assert.equal(youtubeId('https://www.youtube.com/watch?v=short'), null);
  assert.equal(youtubeId('javascript:alert(1)'), null);
  assert.equal(youtubeId(''), null);
});

test('カレンダー: 月の週割り・月の移動・日ごとの予定', () => {
  const w = monthGrid('2026-12'); // 2026-12-01 は火曜
  assert.equal(w.length, 5);
  assert.deepEqual(w[0].slice(0, 3), [null, null, '2026-12-01']);
  assert.equal(w[4][4], '2026-12-31'); // 木曜
  assert.ok(w.every((x) => x.length === 7));
  assert.equal(monthGrid('2026-02').length, 4); // 2026年2月は日曜はじまりの28日
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  const m = eventsByDate([{ id: 2, starts_on: '2026-12-20', kind: '練習' }, { id: 1, starts_on: '2026-12-20', kind: '大会' }, { id: 3, starts_on: null, kind: '練習' }]);
  assert.deepEqual(m.get('2026-12-20').map((e) => e.id), [1, 2]);
  assert.equal(m.size, 1);
});

test('出欠のまとめ: 対象の予定だけを数え、出席率を出す', () => {
  const ev = [
    { id: 1, starts_on: '2026-12-01', team_ids: [] }, { id: 2, starts_on: '2026-12-05', team_ids: [6] }, { id: 3, starts_on: '2026-12-08', team_ids: [7] },
    { id: 4, starts_on: '2026-12-09', coach_only: true }, { id: 5, starts_on: '2027-01-01', team_ids: [] }, { id: 6, starts_on: '2026-11-20', team_ids: [] }];
  const at = [{ event_id: 1, player_id: 'a', status: 'yes' }, { event_id: 2, player_id: 'a', status: 'late' }, { event_id: 1, player_id: 'b', status: 'no' }];
  const r = attendanceSummary(ev, at, [{ id: 'a', name: '高木', team_id: 6 }, { id: 'b', name: '長瀬', team_id: 7 }], '2026-12-10', '2026-12');
  assert.deepEqual([r[0].n, r[0].yes, r[0].late, r[0].none, r[0].rate], [2, 1, 1, 0, 100]); // 予定3(1年のみ)と、コーチだけ・未来・先月は数えない
  assert.deepEqual([r[1].n, r[1].no, r[1].none, r[1].rate], [2, 1, 1, 0]);
  assert.equal(attendanceSummary(ev, at, [{ id: 'a', team_id: 6 }], '2026-12-10', '2026-10')[0].rate, null);
  assert.equal(attendanceSummary(ev, at, [{ id: 'a', team_id: 6 }], '2026-12-10')[0].n, 3); // 月を決めないと、先月ぶんも入る
});

test('コート空き: 施設ごとにまとめ、連続する枠は1つにする', () => {
  const d = { courts: [['奈良市', 'A公園', 'コート1'], ['生駒市', 'B', 'コート2']], byDate: { '2026-12-16': [[0, 9, 10, 0], [0, 10, 11, 0], [0, 13, 14, 1], [1, 9, 10, 0]] } };
  const r = courtSlotsByFacility(d, '2026-12-16', '奈良市');
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].courts[0].spans, [{ start: 9, end: 11, off: false }, { start: 13, end: 14, off: true }]);
  assert.equal(courtSlotsByFacility(d, '2026-12-16', '').length, 2);
  assert.equal(courtSlotsByFacility(d, '2030-01-01', '').length, 0);
  assert.equal(courtTime(9.5), '9:30');
});
test('データが古いか: 12時間以上で true', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  assert.equal(isStaleData('2026-12-15T09:00:00Z', now), false);
  assert.equal(isStaleData('2026-12-14T23:59:00Z', now), true);
  assert.equal(isStaleData('bad', now), true);
});

test('ライブスコア: 通常のポイントの進み方(0→15→30→40→ゲーム)', () => {
  let g = { us: 0, them: 0, tiebreak: false };
  for (const label of ['15', '30', '40']) {
    const r = addPoint(g, 'us', false);
    assert.equal(r.gameWon, null);
    assert.equal(pointDisplay(r.game).us, label);
    g = r.game;
  }
  const win = addPoint(g, 'us', false); // 40-0 から、さらに1点で4-0 = ゲーム
  assert.equal(win.gameWon, 'us');
  assert.deepEqual(win.game, { us: 0, them: 0, tiebreak: false });
});

test('ライブスコア: デュース→アドバンテージ→デュースに戻る→ゲーム', () => {
  let g = { us: 3, them: 3, tiebreak: false }; // 40-40
  assert.deepEqual(pointDisplay(g), { us: '40', them: '40' });
  let r = addPoint(g, 'us', false); // アドバンテージ(自分)
  assert.equal(r.gameWon, null);
  assert.deepEqual(pointDisplay(r.game), { us: 'AD', them: '40' });
  r = addPoint(r.game, 'them', false); // 相手が返して、デュースに戻る
  assert.equal(r.gameWon, null);
  assert.deepEqual(pointDisplay(r.game), { us: '40', them: '40' });
  r = addPoint(r.game, 'them', false); // 相手がアドバンテージ
  assert.deepEqual(pointDisplay(r.game), { us: '40', them: 'AD' });
  r = addPoint(r.game, 'them', false); // 相手がそのままゲームを取る
  assert.equal(r.gameWon, 'them');
});

test('ライブスコア: ノーアド方式は、デュースから次の1本で決まる', () => {
  const deuce = { us: 3, them: 3, tiebreak: false };
  const r = addPoint(deuce, 'us', true);
  assert.equal(r.gameWon, 'us'); // 通常ルールなら、まだアドバンテージのはず
});

test('ライブスコア: タイブレーク中は、点数をそのまま数字で数え、自動では終わらない', () => {
  const tb = { us: 6, them: 6, tiebreak: true };
  const r = addPoint(tb, 'us', false);
  assert.equal(r.gameWon, null);
  assert.deepEqual(r.game, { us: 7, them: 6, tiebreak: true });
  assert.deepEqual(pointDisplay(r.game), { us: '7', them: '6' });
});

const live = (o = {}) => ({ pts_us: 0, pts_them: 0, cur_us: 0, cur_them: 0, sets: [], points: [], tiebreak: false, no_ad: false, server: 'us', ...o });

test('ライブスコア: サーブは、ゲームが終わるごとに交代する。未定のままなら未定', () => {
  assert.equal(livePointPatch(live(), 'us').server, undefined, 'ゲームの途中では変わらない');
  const p = livePointPatch(live({ pts_us: 3 }), 'us');
  assert.equal(p.server, 'them');
  assert.equal(p.cur_us, 1);
  assert.equal(livePointPatch(live({ pts_us: 3, server: null }), 'us').server, undefined);
});

test('ライブスコア: タイブレークのサーブは、1本目のあと2本ずつで交代する', () => {
  const order = [0, 1, 2, 3, 4, 5, 6].map((n) => currentServer(live({ tiebreak: true, pts_us: n })));
  assert.deepEqual(order, ['us', 'them', 'them', 'us', 'us', 'them', 'them']);
  assert.equal(currentServer(live({ tiebreak: true, server: null })), null);
});

test('ライブスコア: ポイントの決まり方を記録する(選ばなくても点は入る)', () => {
  const p = livePointPatch(live(), 'us', { how: 'error', shot: 'バックボレー' });
  assert.deepEqual(p.points, [{ w: 'us', how: 'error', shot: 'バックボレー', sv: 'us', set: 1, n: 1 }]);
  assert.equal(p.pts_us, 1);
  assert.equal(livePointPatch(live(), 'them').points[0].how, null);
});

test('ライブスコア: 内訳は、ミスをした側に数える', () => {
  const st = pointStats([
    { w: 'us', how: 'winner', shot: 'フォア' }, { w: 'us', how: 'error', shot: 'バックボレー' },
    { w: 'them', how: 'df' }, { w: 'us', how: 'winner', shot: 'フォア' }, { w: 'us', how: null }]);
  assert.deepEqual(st, { us: [['フォアウィナー', 2], ['ダブルフォルト', 1]], them: [['バックボレーミス', 1]] });
  assert.equal(pointLabel({ how: 'ace' }), 'サービスエース');
});

test('ライブスコア: タイブレーク中にセットを終えると、点数の多い側が1ゲームを取り、次のセットのサーブが入れ替わる', () => {
  const p = closeSetPatch(live({ cur_us: 6, cur_them: 6, pts_us: 7, pts_them: 4, tiebreak: true }));
  assert.deepEqual(p.sets, [{ us: 7, them: 6 }]);
  assert.equal(p.server, 'them');
  assert.equal(p.tiebreak, false);
  const n = closeSetPatch(live({ cur_us: 6, cur_them: 4 }));
  assert.deepEqual(n.sets, [{ us: 6, them: 4 }]);
  assert.equal(n.server, undefined, 'ふつうの終わり方では、サーブはゲームの終わりにもう交代している');
  assert.deepEqual(closeSetPatch(live()).sets, [], '0-0 のセットは残さない');
});

test('ライブスコア: 種類の選択肢。リターンは受ける側だけ。コーチの設定があれば、その並びを使う', () => {
  const base = ['フォア', 'バック', 'フォアボレー', 'バックボレー', 'スマッシュ'];
  assert.deepEqual(shotChoices(null, true), base);
  assert.deepEqual(shotChoices(null, false), ['フォアリターン', 'バックリターン', ...base]);
  assert.deepEqual(shotChoices(['ロブ', 'リターン', 'フォア'], false), ['ロブ', 'リターン', 'フォア']);
  assert.deepEqual(shotChoices(['ロブ', 'リターン', 'フォア'], true), ['ロブ', 'フォア']);
  assert.deepEqual(cleanShots([' ロブ ', 'ロブ', '', null]), ['ロブ'], '空白と重複を整える');
  assert.deepEqual(cleanShots([]), SHOTS, '空なら、最初の状態');
  assert.equal(cleanShots(Array.from({ length: 30 }, (_, i) => `s${i}`)).length, 20);
  assert.equal(pointLabel({ how: 'error', shot: 'バックリターン' }), 'バックリターンミス');
  assert.equal(pointLabel({ how: 'winner', shot: 'パッシング' }), 'パッシングウィナー', '外した種類で付けた記録も読める');
});

test('ライブスコア: 1st・2ndのサーブを記録して、サーブした側ごとに確率を出す', () => {
  const n = (...a) => livePointPatch(...a).points[0].n;
  assert.equal(n(live(), 'us', null), 1);
  assert.equal(n(live(), 'us', null, true), 2);
  assert.equal(n(live(), 'them', { how: 'df' }), 2, 'ダブルフォルトは、押し忘れても2nd');
  assert.equal(n(live({ server: null }), 'us', null), undefined, 'サーブ側が未定なら数えない');
  const st = serveStats([{ sv: 'us', w: 'us', n: 1 }, { sv: 'us', w: 'them', n: 1 }, { sv: 'us', w: 'us', n: 2 }, { sv: 'us', w: 'us' }, { sv: 'them', w: 'us', n: 2 }]);
  assert.deepEqual(st.us, { total: 3, first: 2, won1: 1, second: 1, won2: 1 });
  assert.deepEqual(st.them, { total: 1, first: 0, won1: 0, second: 1, won2: 0 });
});

test('ライブスコア: 元に戻す控えは、ほかの人が進めたら使わず、数を増やしすぎない', () => {
  const step = (i) => ({ prev: { pts_us: i }, second: false });
  let all = withUndo({}, 'a', 't1', [step(0), step(1)]);
  assert.equal(undoStack(all, { id: 'a', updated_at: 't1' }).length, 2);
  assert.deepEqual(undoStack(all, { id: 'a', updated_at: 't2' }), [], 'ほかの人が進めた');
  assert.deepEqual(undoStack(null, { id: 'a', updated_at: 't1' }), []);
  all = withUndo(all, 'a', 't3', Array.from({ length: 30 }, (_, i) => step(i)));
  assert.equal(all.a.stack.length, 20);
  assert.equal(all.a.stack.at(-1).prev.pts_us, 29, '新しいほうを残す');
  for (const id of ['b', 'c', 'd', 'e']) all = withUndo(all, id, 't', [step(0)]);
  assert.deepEqual(Object.keys(all), ['b', 'c', 'd', 'e']);
  assert.equal(withUndo(all, 'e', 't', []).e, undefined, '全部戻したら消す');
});

test('試合記録に、同じ試合のライブスコアを結び付ける。決められないときは結び付けない', () => {
  const l = (o = {}) => ({ id: 9, status: 'finished', created_at: '2026-12-12T20:00:00Z', player_id: 'a', partner_id: null, match_type: 'シングルス', opponent: '山田太郎', sets: [{ us: 6, them: 4 }], ...o }); // 日本時間では 12/13
  const m = (o = {}) => ({ id: 1, played_on: '2026-12-13', player_id: 'a', partner_id: null, match_type: 'シングルス', opponent: '山田 太郎', score: '6-4', pending: false, ...o });
  const ids = (ms, ls) => Object.fromEntries(Object.entries(attachLive(ms, ls)).map(([k, v]) => [k, v.id]));
  assert.deepEqual(ids([m()], [l()]), { 1: 9 });
  assert.deepEqual(ids([m({ played_on: '2026-12-10', opponent: '山田', score: null })], [l()]), { 1: 9 }, '大会の1日目の日付・苗字だけ・スコアなしでも');
  assert.deepEqual(ids([m({ played_on: '2026-12-01' })], [l()]), {}, '離れた日');
  assert.deepEqual(ids([m({ opponent: '高田' })], [l()]), {}, '相手が違う');
  assert.deepEqual(ids([m({ player_id: 'b' })], [l()]), {}, '選手が違う');
  assert.deepEqual(ids([m({ pending: true })], [l()]), {}, '確認待ち');
  assert.deepEqual(ids([m()], [l({ status: 'in_progress' })]), {}, '試合中');
  assert.deepEqual(ids([m()], [l({ opponent: null })]), { 1: 9 }, '相手が空欄でも、同じ日に1試合だけなら');
  assert.deepEqual(ids([m(), m({ id: 2, opponent: '高田', score: '2-6' })], [l({ opponent: null })]), { 1: 9 }, '空欄で2試合なら、スコアで決める');
  assert.deepEqual(ids([m(), m({ id: 2, opponent: '高田' })], [l({ opponent: null })]), {}, 'スコアも同じなら、決めない');
  assert.deepEqual(ids([m({ player_id: 'b', partner_id: 'a', match_type: 'ダブルス', opponent: '高田・山田' })], [l({ partner_id: 'b', match_type: 'ダブルス', opponent: '山田・高田' })]), { 1: 9 }, 'ペアは、順番が違ってもよい');
  assert.deepEqual(attachLive([], undefined), {});
});

test('相手の名前がない試合は、学校だけを出す(「null」と出さない)', () => {
  assert.equal(opponentText({ opponent: '有岡', opponent_school: 'まほろば' }), 'vs 有岡(まほろば)');
  assert.equal(opponentText({ opponent: null, opponent_school: '高石中' }), 'vs 高石中');
  assert.equal(opponentText({ opponent: '有岡', opponent_school: null }), 'vs 有岡');
  assert.equal(opponentText({ opponent: ' ', opponent_school: null }), 'vs 相手の記録なし');
});

test('自動取り込みで、相手がまだ入っていない試合だけを見分ける', () => {
  assert.equal(needsOpponent({ source: 'assoc', opponent: '(対戦相手を確認してください)' }), true);
  assert.equal(needsOpponent({ source: 'assoc', opponent: '有岡' }), false);
  assert.equal(needsOpponent({ source: null, opponent: null }), false);
});

test('隠す画面: 設定がないときは最初の状態。知らない名前は捨てる', () => {
  assert.deepEqual(cleanHidden(null), HIDDEN_DEFAULT);
  assert.deepEqual(cleanHidden(undefined), HIDDEN_DEFAULT);
  assert.deepEqual(cleanHidden([]), []); // 全部出す
  assert.deepEqual(cleanHidden(['tests', 'home', 'account', 'x']), ['tests']); // ホームやアカウントは隠せない
});

test('隠す画面: まとめた画面は、一緒に隠れる', () => {
  assert.equal(isHidden(['events'], 'announcements'), true);
  assert.equal(isHidden(['notes'], 'goals'), true);
  assert.equal(isHidden(['tests'], 'quiz'), true);
  assert.equal(isHidden(['training'], 'fitness'), true);
  assert.equal(isHidden(['fitness'], 'training'), false);
  assert.equal(isHidden(['videos'], 'home'), false);
});

test('選手は、ふりがなのあいうえお順。カタカナも同じに扱い、ふりがながない人は後ろ', () => {
  const list = [{ name: '山﨑' , kana: 'やまさき' }, { name: '新人' }, { name: '沢井', kana: 'さわい' }, { name: '八神', kana: 'ヤガミ' }, { name: '佐和', kana: 'さわ' }, { name: '岸田', kana: ' きしだ' }];
  assert.deepEqual(sortByKana(list).map((p) => p.name), ['岸田', '佐和', '沢井', '八神', '山﨑', '新人']);
  assert.deepEqual(sortByKana(null), []);
});

test('コート空き: 月曜はじまりの週にまとめ、過ぎた日は出さない(年をまたいでも)', () => {
  const w = courtWeeks(['2027-01-04', '2026-12-31', '2027-01-03', '2027-01-10', '2026-12-29', '2027-01-11'], '2026-12-31');
  assert.deepEqual(w, [
    { start: '2026-12-28', end: '2027-01-03', days: ['2026-12-31', '2027-01-03'] },
    { start: '2027-01-04', end: '2027-01-10', days: ['2027-01-04', '2027-01-10'] },
    { start: '2027-01-11', end: '2027-01-17', days: ['2027-01-11'] }]);
  assert.deepEqual(courtWeeks([], '2026-12-31'), []);
});

test('コート空き: 取得できなかった日と、自動で取っていないエリアは「空きなし」にしない', () => {
  const d = { courts: [['奈良市', 'A', '1'], ['生駒市', 'B', '1']], failures: [{ s: '奈良市', d: '2027-01-04' }] };
  assert.equal(courtUnknown(d, '2027-01-04', '奈良市'), true);
  assert.equal(courtUnknown(d, '2027-01-04', ''), true);
  assert.equal(courtUnknown(d, '2027-01-05', '奈良市'), false);
  assert.equal(courtUnknown(d, '2027-01-04', '生駒市'), false);
  assert.equal(courtUnknown(d, '2027-01-04', '木津川市'), true);
});
