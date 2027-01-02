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
    const sets = [...normalizeScore(score).replace(/\(\d+\)/g, '').matchAll(/(\d+)\s*-\s*(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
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
  const MATCH_TYPES = ['シングルス', 'ダブルス'];
  const FORMATS = ['団体戦', '個人戦'];
  const SLOTS = ['S1', 'S2', 'S3', 'D1', 'D2']; // 団体戦の、何番手か

  // 1行分のチェック。足りない項目の名前を、配列で返す(空なら、問題なし)。
  // 必須: 日付(実在する日)・選手・相手。ダブルスのときは、ペア(選手と別の人)も必須。
  // 勝敗は、空か、勝/負/引分のどれか。区分・何番手も、空か、決まった値のどれか。
  function validateMatchRow(row) {
    const bad = [];
    if (!isValidDate(row?.played_on)) bad.push('played_on');
    if (!String(row?.player_id ?? '').trim()) bad.push('player_id');
    if (!String(row?.opponent ?? '').trim()) bad.push('opponent');
    if (row?.match_type === 'ダブルス') {
      const partner = String(row?.partner_id ?? '').trim();
      if (!partner || partner === String(row?.player_id ?? '').trim()) bad.push('partner_id');
    }
    if (row?.match_type && !MATCH_TYPES.includes(row.match_type)) bad.push('match_type');
    if (row?.result && !RESULTS.includes(row.result)) bad.push('result');
    if (row?.format && !FORMATS.includes(row.format)) bad.push('format');
    if (row?.slot && !SLOTS.includes(row.slot)) bad.push('slot');
    return bad;
  }

  // 空の1行。直前の行があれば、日付・大会名・対戦校・区分を引き継ぐ(同じ日・同じ相手の試合を続けて入れやすいように)
  function blankMatchRow(today, prev) {
    return {
      played_on: prev?.played_on || today, match_type: 'シングルス', player_id: '', partner_id: '', opponent: '', opponent_school: prev?.opponent_school || '',
      format: prev?.format || '', slot: '', tournament: prev?.tournament || '', score: '', result: '', memo: '', practice: prev?.practice || false,
    };
  }

  // 保存用の形にそろえる(前後の空白を除く・スコアを半角に・空の欄は null)
  function toMatchPayload(row) {
    const clean = (v) => { const t = String(v ?? '').trim(); return t === '' ? null : t; };
    const doubles = row.match_type === 'ダブルス';
    return {
      played_on: row.played_on,
      match_type: doubles ? 'ダブルス' : 'シングルス',
      player_id: row.player_id,
      partner_id: doubles ? row.partner_id : null, // シングルスに、ペアは付けない(データベースも、断る)
      opponent: String(row.opponent).trim(),
      opponent_school: clean(row.opponent_school),
      format: clean(row.format),
      slot: clean(row.slot),
      tournament: clean(row.tournament),
      score: clean(normalizeScore(row.score)),
      result: clean(row.result),
      memo: clean(row.memo),
      practice: !!row.practice,
    };
  }

  // ===== 試合のシート(富中テニス部 NOTEBOOK 形式)の取り込み =====
  // 貼り付けた表(タブ区切り。CSV も可)を読んで、「下書きの行」にする。画面には触らない。

  // 表を、行と欄に分ける。引用符で囲まれた欄の中の、改行・タブ・カンマも、扱える
  function parseTable(text) {
    const src = String(text ?? '').replace(/\r\n?/g, '\n');
    const delim = src.includes('\t') ? '\t' : ',';
    const rows = []; let row = [], cell = '', quoted = false;
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (quoted) { if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
      else if (c === '"' && cell === '') quoted = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    row.push(cell); rows.push(row);
    return rows;
  }

  // 名前のゆれ(異体字・全角・空白)をそろえる。山﨑=山崎、澤井=沢井、櫻井=桜井 など
  const VARIANTS = { '﨑': '崎', '髙': '高', '澤': '沢', '櫻': '桜', '邊': '辺', '邉': '辺', '齋': '斉', '齊': '斉', '廣': '広', '國': '国', '嶋': '島', '嶌': '島', '德': '徳', '實': '実', '龍': '竜', '瀧': '滝', '濱': '浜', '濵': '浜', '舘': '館', '眞': '真', '渕': '淵' };
  function nameKey(s) {
    return String(s ?? '').normalize('NFKC').replace(/\s+/g, '').replace(/[﨑髙澤櫻邊邉齋齊廣國嶋嶌德實龍瀧濱濵舘眞渕]/g, (c) => VARIANTS[c] || c);
  }

  // シートの名前(苗字)から、登録した選手を探す。苗字が同じ人が2人いたら、決めない(ambiguous)
  function matchMember(name, members) {
    const key = nameKey(name);
    if (!key) return { id: '', reason: 'empty' };
    const hits = (members || []).filter((m) => {
      const parts = String(m.name ?? '').normalize('NFKC').trim().split(/\s+/);
      const surname = nameKey(parts[0]);
      return surname === key || (parts.length === 1 && nameKey(m.name).startsWith(key));
    });
    if (hits.length === 1) return { id: hits[0].id, reason: '' };
    return { id: '', reason: hits.length ? 'ambiguous' : 'none' };
  }

  // タイブレークの書き方を、ふつうの形に直す。シート: '6(1)-7' → 6-7(1)(括弧は、負けた側の点)
  function canonicalScore(a, b) {
    const pa = /^(\d+)\((\d+)\)$/.exec(a), pb = /^(\d+)\((\d+)\)$/.exec(b);
    if (pa && !pb) return `${pa[1]}-${b}(${pa[2]})`;
    if (pb && !pa) return `${a}-${pb[1]}(${pb[2]})`;
    return `${a}-${b}`;
  }

  const WIN_MARK = /^[〇○◯oO]$/, LOSS_MARK = /^[×✕✗xX]$/, DRAW_MARK = /^[△]$/;
  const isMark = (c) => WIN_MARK.test(c) || LOSS_MARK.test(c) || DRAW_MARK.test(c);
  // 数字の欄は「数字だけ(タイブレークの括弧つきも可)」。「1年生で…」のような、数字で始まるメモを、数字と取り違えない
  const isNum = (c) => /^\d+(\(\d+\))?$/.test(c || '');
  const isDash = (c) => /^[-‐‑–—−ー]$/.test(c || '');

  // 1つのタブを読む。opts: { members: [{id, name}], date: 'YYYY-MM-DD', school: '対戦校(空なら表から読む)' }
  // 返す: { rows, school, skipped }。rows は、画面の「下書きの行」の形(_warn に、確認してほしい点)。opts.practice が true なら、取り込んだ行をすべて「練習試合」にする
  function parseNotebookTab(text, opts = {}) {
    const grid = parseTable(text).map((r) => r.map((c) => String(c ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim()));
    // 対戦校: 「トータルの戦績」の次の行の、自校名の6つ右
    let school = String(opts.school || '').trim();
    const th = grid.findIndex((r) => r.includes('トータルの戦績'));
    if (!school && th >= 0 && grid[th + 1]) {
      const r = grid[th + 1], i0 = r.findIndex((c) => c && !isNum(c)), v = i0 >= 0 ? r[i0 + 6] : '';
      if (v && !isNum(v)) school = v;
    }
    const rows = []; let skipped = 0;
    for (const cells of grid) {
      // スコアの中心を探す: 「数字 - 数字」(区切りが空でも、両側に○×があればよい)
      const cores = [];
      for (let k = 3; k < cells.length - 3; k++) {
        const dash = isDash(cells[k]) && isNum(cells[k - 1]) && isNum(cells[k + 1]);
        const bare = cells[k] === '' && isMark(cells[k - 2]) && isNum(cells[k - 1]) && isNum(cells[k + 1]) && isMark(cells[k + 2]);
        if (dash || bare) cores.push(k);
      }
      cores.forEach((k, bi) => {
        const name = cells[k - 3];
        if (!name || isMark(name) || isNum(name) || /例|名前|トータル/.test(name)) { if (name && /例/.test(name)) return; if (name) skipped++; return; }
        const next = cores[bi + 1], memoAt = k + 4;
        const memo = cells[memoAt] && !isNum(cells[memoAt]) && !isDash(cells[memoAt]) && (next == null || memoAt < next - 3) ? cells[memoAt] : '';
        const m1 = cells[k - 2], m2 = cells[k + 2], warn = [];
        const score = normalizeScore(canonicalScore(cells[k - 1], cells[k + 1]));
        const guess = guessResult(score);
        let result = '';
        const mark = (m) => (WIN_MARK.test(m) ? '勝' : LOSS_MARK.test(m) ? '負' : DRAW_MARK.test(m) ? '引分' : '');
        const r1 = mark(m1), r2 = mark(m2), inv = { 勝: '負', 負: '勝', 引分: '引分' };
        if (r1 && r2 && r1 === r2 && r1 !== '引分') { result = guess; warn.push('〇×が両方とも同じです。スコアから決めました'); }
        else if (r1) result = r1;
        else if (r2) result = inv[r2];
        else if (guess) { result = guess; warn.push('〇×が空です。スコアから提案しました'); }
        if (/途中/.test(memo)) { result = ''; warn.push('途中の試合です。結果は、空にしました'); }
        else if (result && guess && result !== guess && !(r1 && r2 && r1 === r2)) warn.push('〇×とスコアが、合っていません');
        const isTeam = k <= 6, slot = isTeam && SLOTS.includes(cells[1]) ? cells[1] : '';
        const sides = name.split(/[・･/／]/).map((x) => x.trim()).filter(Boolean);
        const doubles = sides.length >= 2;
        const a = matchMember(sides[0], opts.members), b = doubles ? matchMember(sides[1], opts.members) : { id: '' };
        const label = (who, m) => (m.reason === 'ambiguous' ? `「${who}」は、同じ苗字の人が複数います。選んでください` : `「${who}」が、登録された選手に見つかりません。選んでください`);
        if (!a.id) warn.push(label(sides[0], a));
        if (doubles && !b.id) warn.push(label(sides[1], b));
        rows.push({
          played_on: opts.date || '', match_type: doubles ? 'ダブルス' : 'シングルス', player_id: a.id, partner_id: doubles ? b.id : '',
          opponent: cells[k + 3] || '', opponent_school: school, format: isTeam ? '団体戦' : '個人戦', slot, tournament: '', score, result, memo, practice: !!opts.practice,
          _src: name, _warn: warn,
        });
      });
    }
    return { rows, school, skipped };
  }

  // 試合を大会ごとにまとめる(新しい大会が上)。大会名が空のものは「その他」。勝ち・負けも数える。
  // 日付が仮でも並ぶように、大会内の並びは、日付の新しい順(同じ日は id の新しい順)
  function groupByTournament(matches) {
    const map = new Map();
    for (const m of matches || []) {
      const name = String(m.tournament || '').trim() || 'その他';
      if (!map.has(name)) map.set(name, { name, matches: [], w: 0, l: 0, latest: '' });
      const g = map.get(name);
      g.matches.push(m);
      if (m.result === '勝') g.w++; else if (m.result === '負') g.l++;
      if (String(m.played_on) > g.latest) g.latest = String(m.played_on);
    }
    const out = [...map.values()];
    for (const g of out) g.matches.sort((a, b) => (a.played_on === b.played_on ? Number(b.id) - Number(a.id) : a.played_on < b.played_on ? 1 : -1));
    return out.sort((a, b) => (a.latest === b.latest ? a.name.localeCompare(b.name, 'ja') : a.latest < b.latest ? 1 : -1));
  }

  // あいうえお順に並べる。ふりがながない人は、名前の字のまま後ろに置く(漢字の順は読みの順と合わないため)
  function sortByKana(people) {
    const key = (p) => String(p.kana || '').normalize('NFKC').trim().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
    return (people || []).slice().sort((a, b) => {
      const x = key(a), y = key(b);
      return !x !== !y ? (x ? -1 : 1) : (x || String(a.name)).localeCompare(y || String(b.name), 'ja');
    });
  }
  // 日付が仮(メモに「日付は仮」とある)の試合か。仮の日付は画面に出さない
  function isTentativeDate(m) { return /日付は仮/.test((m && m.memo) || ''); }
  // 管理者が表示・非表示を選べる画面。まとめた画面(予定・お知らせ/ノート・目標/テスト・問題づくり)は、片方の鍵だけで切り替える
  const HIDEABLE = ['live', 'training', 'fitness', 'events', 'news', 'videos', 'notes', 'meetings', 'tests', 'checks']; // checks = ホームの「コーチのチェック」
  const HIDDEN_DEFAULT = ['fitness', 'videos', 'meetings', 'tests', 'checks']; // 設定がまだないとき
  const SAME_SCREEN = { announcements: 'events', goals: 'notes', quiz: 'tests' };
  function cleanHidden(list) { return Array.isArray(list) ? HIDEABLE.filter((k) => list.includes(k)) : [...HIDDEN_DEFAULT]; }
  function isHidden(hidden, key) { return hidden.includes(SAME_SCREEN[key] || key) || (key === 'fitness' && hidden.includes('training')); }
  // 協会サイトの自動取り込みで、相手の名前がまだ入っていない試合か(仮の言葉が入っている)
  function needsOpponent(m) { return !!m && m.source === 'assoc' && (!m.opponent || /確認してください/.test(m.opponent)); }
  // 「vs 相手(学校)」の文。名前がないときは学校だけを出す(学校もなければ「相手の記録なし」)
  function opponentText(m) {
    const name = String(m.opponent ?? '').trim(), school = String(m.opponent_school ?? '').trim();
    return 'vs ' + (name ? name + (school ? `(${school})` : '') : school || '相手の記録なし');
  }
  // YouTube のリンクから動画IDを取り出す(watch / youtu.be / shorts / embed / live)。YouTube 以外は null
  function youtubeId(url) {
    let u; try { u = new URL(String(url || '').trim()); } catch (e) { return null; }
    if (!/^https?:$/.test(u.protocol)) return null;
    const h = u.hostname.replace(/^(www\.|m\.)/, ''), ok = (x) => (/^[A-Za-z0-9_-]{11}$/.test(x || '') ? x : null);
    if (h === 'youtu.be') return ok(u.pathname.slice(1).split('/')[0]);
    if (h !== 'youtube.com' && h !== 'youtube-nocookie.com') return null;
    if (u.pathname === '/watch') return ok(u.searchParams.get('v'));
    const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?]+)/);
    return m ? ok(m[1]) : null;
  }
  // カレンダー用: 'YYYY-MM' の月を、日曜はじまりの週ごとの配列にする(月の外の日は null)
  function monthGrid(ym) {
    const [y, m] = ym.split('-').map(Number), first = new Date(Date.UTC(y, m - 1, 1)), days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells = Array(first.getUTCDay()).fill(null);
    for (let d = 1; d <= days; d++) cells.push(`${ym}-${String(d).padStart(2, '0')}`);
    while (cells.length % 7) cells.push(null);
    const weeks = []; for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return weeks;
  }
  // 月を前後にずらす('2026-12', 1 → '2027-01')
  function shiftMonth(ym, delta) {
    const [y, m] = ym.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + delta, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  // 予定を日付ごとにまとめる(日付なしは除く。同じ日は、大会が先)
  function eventsByDate(events) {
    const map = new Map();
    for (const e of events || []) { if (!e.starts_on) continue; if (!map.has(e.starts_on)) map.set(e.starts_on, []); map.get(e.starts_on).push(e); }
    for (const list of map.values()) list.sort((a, b) => (b.kind === '大会') - (a.kind === '大会') || a.id - b.id);
    return map;
  }
  // 出欠のまとめ: 選手ごとに、対象の予定(今日まで・コーチだけの予定は除く・ym があればその月)のうち、行く/遅れる/行けない/未回答を数える。
  // 出席率 = (行く + 遅れる) / 対象の予定の数。回答ベースで、実際に来たかの記録ではない。対象が0なら rate は null
  function attendanceSummary(events, attendance, players, today, ym) {
    const evs = (events || []).filter((e) => e.starts_on && e.starts_on <= today && !e.coach_only && (!ym || e.starts_on.startsWith(ym)));
    return (players || []).map((p) => {
      const mine = evs.filter((e) => !(e.team_ids && e.team_ids.length) || e.team_ids.includes(p.team_id));
      const c = { yes: 0, late: 0, no: 0, none: 0 };
      for (const e of mine) { const a = (attendance || []).find((x) => x.event_id === e.id && x.player_id === p.id); c[a && c[a.status] !== undefined ? a.status : 'none']++; }
      return { id: p.id, name: p.name, team_id: p.team_id, n: mine.length, ...c, rate: mine.length ? Math.round(((c.yes + c.late) / mine.length) * 100) : null };
    });
  }
  // コート空き(空き状況アプリの data2.json): 指定の日・エリアの空き枠を、施設 → コートごとにまとめる。連続する枠(9-10, 10-11)は1つにする
  // 時刻は「時」の小数(9.5 = 9:30)。off は受付外(電話)の枠
  function courtSlotsByFacility(d, date, site) {
    const fac = new Map();
    for (const [ci, start, end, off] of (d && d.byDate && d.byDate[date]) || []) {
      const c = d.courts[ci];
      if (!c || (site && c[0] !== site)) continue;
      if (!fac.has(c[1])) fac.set(c[1], new Map());
      const cm = fac.get(c[1]);
      if (!cm.has(c[2])) cm.set(c[2], []);
      cm.get(c[2]).push({ start, end, off: !!off });
    }
    return [...fac].map(([facility, cm]) => ({
      facility,
      courts: [...cm].map(([court, list]) => {
        const spans = [];
        for (const s of list.sort((a, b) => a.start - b.start)) {
          const last = spans.filter((m) => m.off === s.off).pop();
          if (last && s.start <= last.end) last.end = Math.max(last.end, s.end); else spans.push({ ...s });
        }
        return { court, spans: spans.sort((a, b) => a.start - b.start) };
      }),
    }));
  }
  // 空きがないのではなく、データが取れていないだけか(取得の失敗、または自動で取っていないエリア)
  function courtUnknown(d, date, site) {
    if ((d.failures || []).some((f) => (!site || f.s === site) && (!f.d || f.d === date))) return true;
    return !!site && !d.courts.some((c) => c[0] === site);
  }
  // 日付を、月曜はじまりの週ごとにまとめる(土日が並ぶように)。今日より前の日は出さない。[{ start, end, days }]
  function courtWeeks(dates, today) {
    const weeks = new Map(), iso = (t) => new Date(t).toISOString().slice(0, 10);
    for (const d of (dates || []).filter((x) => x >= today).sort()) {
      const t = Date.parse(d + 'T00:00:00Z'), mon = t - ((new Date(t).getUTCDay() + 6) % 7) * 864e5, start = iso(mon);
      if (!weeks.has(start)) weeks.set(start, { start, end: iso(mon + 6 * 864e5), days: [] });
      weeks.get(start).days.push(d);
    }
    return [...weeks.values()];
  }
  // 「9:30」のような表示(9 → 9:00)
  function courtTime(h) { const m = Math.round((h % 1) * 60); return Math.floor(h) + ':' + String(m).padStart(2, '0'); }
  // データが古いか: 更新時刻から hours 時間(既定12)以上たっていれば true。読めない時刻も古い扱い
  function isStaleData(updatedAt, nowMs, hours = 12) {
    const t = Date.parse(updatedAt);
    return !(t > 0) || nowMs - t >= hours * 3600 * 1000;
  }

  // ===== ライブスコア(会場で、その場で付けるスコア)の、点数の進め方だけを扱う純粋関数 =====
  // ゲーム(1ゲーム)の中の得点だけを見る。セットの終わり・試合の終わりは、スコアラーが自分で判断して押す(大会ごとにルールが違うため)
  // game: { us, them, tiebreak }。タイブレーク中は、得点をそのまま数字で数え、終わりはスコアラーが判断する(得点の目標が大会によって違うため)
  function addPoint(game, side, noAd) {
    const g = { us: game.us, them: game.them, tiebreak: !!game.tiebreak };
    g[side] += 1;
    if (g.tiebreak) return { game: g, gameWon: null };
    const lead = g.us - g.them, min = Math.min(g.us, g.them), max = Math.max(g.us, g.them);
    // 通常: 4点以上・2点差で決着。ノーアド方式は、デュース(3-3)から次の1点で決着
    const decided = (max >= 4 && Math.abs(lead) >= 2) || (noAd && min >= 3 && Math.abs(lead) === 1);
    if (decided) return { game: { us: 0, them: 0, tiebreak: false }, gameWon: lead > 0 ? 'us' : 'them' };
    return { game: g, gameWon: null };
  }
  // 今のゲームの点数を、画面に出す形にする(0/15/30/40・デュース・アドバンテージ)
  function pointDisplay(game) {
    if (game.tiebreak) return { us: String(game.us), them: String(game.them) };
    const lead = game.us - game.them, min = Math.min(game.us, game.them);
    if (min >= 3 && Math.abs(lead) === 1) return lead > 0 ? { us: 'AD', them: '40' } : { us: '40', them: 'AD' };
    const label = (n) => ['0', '15', '30', '40'][Math.min(n, 3)];
    return { us: label(game.us), them: label(game.them) };
  }

  // 今サーブを打つ側。server は「今のゲームを最初にサーブした側」(us / them / 未定は null)。タイブレーク中は、1本目のあと2本ずつで交代する
  function currentServer(m) {
    if (!m.server || !m.tiebreak) return m.server || null;
    return Math.floor((m.pts_us + m.pts_them + 1) / 2) % 2 ? otherSide(m.server) : m.server;
  }
  const otherSide = (side) => (side === 'us' ? 'them' : 'us');
  // 1ポイント進めたあとに保存する中身。kind は決まり方({ how, shot })で、選ばなければ null
  // how: winner(決めた) / ace / error(取られた側のミス) / df(ダブルフォルト)
  // second: 1stサーブがフォルトだったか。n(1 / 2)は、何本目のサーブからのポイントか。サーブ側が未定のときは記録しない
  function livePointPatch(m, side, kind, second) {
    const r = addPoint({ us: m.pts_us, them: m.pts_them, tiebreak: m.tiebreak }, side, m.no_ad);
    const point = { w: side, how: kind?.how || null, shot: kind?.shot || null, sv: currentServer(m), set: (m.sets || []).length + 1 };
    if (point.sv) point.n = second || point.how === 'df' ? 2 : 1;
    const patch = { pts_us: r.game.us, pts_them: r.game.them, tiebreak: r.game.tiebreak, points: [...(m.points || []), point] };
    if (r.gameWon) {
      const cur = r.gameWon === 'us' ? 'cur_us' : 'cur_them';
      patch[cur] = m[cur] + 1;
      if (m.server) patch.server = otherSide(m.server); // ゲームごとに、サーブを交代する
    }
    return patch;
  }
  // 今のセットを閉じるときに保存する中身。タイブレークの途中なら、点数の多い側に1ゲームを足す(6-6 のままにしない)
  function closeSetPatch(m) {
    const done = { us: m.cur_us, them: m.cur_them }, tb = m.tiebreak && m.pts_us !== m.pts_them;
    if (tb) done[m.pts_us > m.pts_them ? 'us' : 'them'] += 1;
    const patch = { sets: done.us || done.them ? [...(m.sets || []), done] : (m.sets || []), cur_us: 0, cur_them: 0, pts_us: 0, pts_them: 0, tiebreak: false };
    if (tb && m.server) patch.server = otherSide(m.server); // タイブレークを先にサーブした側は、次のセットではレシーブから
    return patch;
  }
  // 「元に戻す」のための控え。all = { 試合のid: { at, stack: [{ prev, second }] } }。
  // at が試合の更新時刻と違えば、ほかの人が先に進めているので、控えは使わない(その人の点を消さないため)
  const UNDO_STEPS = 20, UNDO_MATCHES = 4; // 端末に残すので、増えすぎないようにする
  function undoStack(all, m) {
    const u = all?.[m.id];
    return u && u.at === m.updated_at && Array.isArray(u.stack) ? u.stack : [];
  }
  function withUndo(all, id, at, stack) {
    const rest = Object.entries(all || {}).filter(([k]) => k !== id).slice(-(UNDO_MATCHES - 1));
    return Object.fromEntries(stack.length ? [...rest, [id, { at, stack: stack.slice(-UNDO_STEPS) }]] : rest);
  }
  // ショットの種類の、最初の状態(打つ順)。コーチが「設定」で変えると、保存した並びを使う
  const SHOTS = ['フォアリターン', 'バックリターン', 'フォア', 'バック', 'フォアボレー', 'バックボレー', 'スマッシュ'];
  const SHOTS_MAX = 20, SHOT_LEN = 10; // 画面に収まる数と長さ(schema.sql の live_settings と同じ)
  // 空白・重複・長すぎる名前を整える。1つも残らなければ、最初の状態に戻す
  function cleanShots(list) {
    const names = (Array.isArray(list) ? list : []).map((s) => String(s ?? '').normalize('NFKC').trim().slice(0, SHOT_LEN)).filter(Boolean);
    const uniq = [...new Set(names)].slice(0, SHOTS_MAX);
    return uniq.length ? uniq : [...SHOTS];
  }
  // 選べる種類。名前に「リターン」とつくものは、サーブを受ける側にだけ出す
  const shotChoices = (list, serving) => cleanShots(list).filter((s) => !serving || !s.includes('リターン'));
  // ポイントの決まり方を、短い言葉にする(選んでいなければ空)
  function pointLabel(p) {
    if (p.how === 'ace') return 'サービスエース';
    if (p.how === 'df') return 'ダブルフォルト';
    return p.how ? `${p.shot || ''}${p.how === 'winner' ? 'ウィナー' : 'ミス'}` : '';
  }
  // どちらが、何を何本したか。ミスとダブルフォルトは、点を取った側ではなく、ミスをした側に数える。多い順
  function pointStats(points) {
    const count = { us: {}, them: {} };
    for (const p of points || []) {
      const label = pointLabel(p); if (!label) continue;
      const who = p.how === 'error' || p.how === 'df' ? otherSide(p.w) : p.w;
      count[who][label] = (count[who][label] || 0) + 1;
    }
    const list = (c) => Object.entries(c).sort((a, b) => b[1] - a[1]);
    return { us: list(count.us), them: list(count.them) };
  }

  // サーブの成績(サーブした側ごと)。first=1stが入った数 / total=サーブした数 / won1・won2=1st・2ndからの得点。何本目か記録のない点は数えない
  function serveStats(points) {
    const out = {};
    for (const side of ['us', 'them']) {
      const own = (points || []).filter((p) => p.sv === side && p.n), n1 = own.filter((p) => p.n === 1), n2 = own.filter((p) => p.n === 2);
      const won = (list) => list.filter((p) => p.w === side).length;
      out[side] = { total: own.length, first: n1.length, won1: won(n1), second: n2.length, won2: won(n2) };
    }
    return out;
  }

  // 試合記録に、同じ試合のライブスコアを結び付ける({ 記録のid: ライブスコア })。公式の結果は後日入るので、表示するときに探す。
  // 相手の名前が両方にあれば、名前が合う7日以内のもの(公式の日付は、1日目にそろうことがある)。ライブ側の名前が空なら、同じ日だけ。
  // 1つに決められないときは、結び付けない(別の試合の内訳を出さないため)
  function attachLive(matches, lives) {
    const day = (s) => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / 864e5;
    const liveDay = (l) => day(new Date(Date.parse(l.created_at) + 9 * 3600e3).toISOString());
    const people = (s) => String(s ?? '').split(/[・/／、,]/).map(nameKey).filter((x) => x.length >= 2);
    const sameName = (a, b) => people(a).some((x) => people(b).some((y) => x.startsWith(y) || y.startsWith(x)));
    const plain = (s) => normalizeScore(s).replace(/\(\d+\)/g, '');
    const sameScore = (m, l) => !!m.score && plain(m.score) === (l.sets || []).map((s) => `${s.us}-${s.them}`).join(', ');
    const found = new Map();
    for (const l of lives || []) {
      if (l.status !== 'finished' || !l.player_id) continue;
      const ours = [l.player_id, l.partner_id].filter(Boolean), named = people(l.opponent).length > 0;
      let hits = (matches || []).filter((m) => !m.pending && m.match_type === l.match_type && ours.includes(m.player_id) && (!m.partner_id || ours.includes(m.partner_id)))
        .map((m) => ({ m, gap: Math.abs(day(m.played_on) - liveDay(l)) }))
        .filter(({ m, gap }) => (named ? gap <= 7 && sameName(m.opponent, l.opponent) : gap === 0));
      const near = Math.min(...hits.map((h) => h.gap));
      hits = hits.filter((h) => h.gap === near);
      if (hits.length > 1) hits = hits.filter((h) => sameScore(h.m, l));
      if (hits.length !== 1) continue;
      const { m, gap } = hits[0], rank = [gap, sameScore(m, l) ? 0 : 1], old = found.get(m.id);
      if (!old || rank[0] < old.rank[0] || (rank[0] === old.rank[0] && rank[1] < old.rank[1])) found.set(m.id, { l, rank });
    }
    return Object.fromEntries([...found].map(([id, x]) => [id, x.l]));
  }

  const api = { courtSlotsByFacility, courtWeeks, courtUnknown, courtTime, isStaleData, attendanceSummary, monthGrid, shiftMonth, eventsByDate, youtubeId, isTentativeDate, sortByKana, needsOpponent, opponentText, HIDEABLE, HIDDEN_DEFAULT, cleanHidden, isHidden, groupByTournament, normalizeScore, guessResult, isValidDate, validateMatchRow, blankMatchRow, toMatchPayload, RESULTS, MATCH_TYPES, FORMATS, SLOTS, parseTable, nameKey, matchMember, canonicalScore, parseNotebookTab, addPoint, pointDisplay, currentServer, livePointPatch, closeSetPatch, undoStack, withUndo, SHOTS, SHOTS_MAX, SHOT_LEN, cleanShots, shotChoices, pointLabel, pointStats, serveStats, attachLive };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TeamLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
