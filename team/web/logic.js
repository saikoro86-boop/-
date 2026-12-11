// 試合記録の、画面に触らない処理(テストできるように、app.js から分けてある)。
// ブラウザでは window.TeamLogic として、Node のテストでは require で使う。
(function (root) {
  'use strict';

  // スコアの表記をそろえる。全角の数字・ハイフン・長音・読点も、半角にする。
  // 例: '６－４、３ー６  7-5' → '6-4, 3-6 7-5'
  function normalizeScore(s) {
    return String(s ?? '')
      .normalize('NFKC')
      .replace(/[‐‑‒–—―−ー]/g, '-')
      .replace(/[、，]/g, ',')
      .replace(/\s*,\s*/g, ', ') // 区切りは「, 」にそろえる
      .replace(/\s+/g, ' ')
      .trim();
  }

  // スコアから、勝敗を提案する。スコアは「記録した選手の側 - 相手の側」の順で書く前提。
  // セットごとに数えて、取ったセットが多いほうが勝ち。数えられない・同じなら、空(提案しない)。
  // 例: '6-4, 3-6, 7-5' → '勝' / '4-6, 2-6' → '負' / '' → ''
  function guessResult(score) {
    const sets = [...normalizeScore(score).matchAll(/(\d+)\s*-\s*(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    if (!sets.length) return '';
    let mine = 0, theirs = 0;
    for (const [a, b] of sets) { if (a > b) mine++; else if (b > a) theirs++; }
    return mine > theirs ? '勝' : theirs > mine ? '負' : '';
  }

  // 'YYYY-MM-DD' として、実在する日付か(2026-02-30 のような、存在しない日は、不可)
  function isValidDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ''))) return false;
    const d = new Date(s + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }

  const RESULTS = ['勝', '負', '引分'];

  // 1行分のチェック。足りない項目の名前を、配列で返す(空なら、問題なし)。
  // 必須: 日付(実在する日)・選手・相手。勝敗は、空か、勝/負/引分のどれか。
  function validateMatchRow(row) {
    const bad = [];
    if (!isValidDate(row?.played_on)) bad.push('played_on');
    if (!String(row?.player_id ?? '').trim()) bad.push('player_id');
    if (!String(row?.opponent ?? '').trim()) bad.push('opponent');
    if (row?.result && !RESULTS.includes(row.result)) bad.push('result');
    return bad;
  }

  // 空の1行。直前の行があれば、日付と大会名を引き継ぐ(同じ日・同じ大会の試合を続けて入れやすいように)
  function blankMatchRow(today, prev) {
    return { played_on: prev?.played_on || today, player_id: '', opponent: '', tournament: prev?.tournament || '', score: '', result: '', memo: '' };
  }

  // 保存用の形にそろえる(前後の空白を除く・スコアを半角に・空の欄は null)
  function toMatchPayload(row) {
    const clean = (v) => { const t = String(v ?? '').trim(); return t === '' ? null : t; };
    return {
      played_on: row.played_on,
      player_id: row.player_id,
      opponent: String(row.opponent).trim(),
      tournament: clean(row.tournament),
      score: clean(normalizeScore(row.score)),
      result: clean(row.result),
      memo: clean(row.memo),
    };
  }

  const api = { normalizeScore, guessResult, isValidDate, validateMatchRow, blankMatchRow, toMatchPayload, RESULTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TeamLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
