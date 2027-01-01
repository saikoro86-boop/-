// 奈良県テニス協会の結果PDFから、「だれが・だれと・何対何だったか」を読む(通信をしない純粋な部分)。
//
// 読めるのは、形の決まっている2つの表だけ:
//   1. 勝ち上がり表(県ジュニア選手権など。「Round 1 / Round 2 / … / 勝者」の見出しがあるもの)
//   2. サーキット大会の予選リーグ(総当たり表。右端に「勝敗」の見出しがあるもの)
// 間違った相手・スコアを入れるのは、空欄より悪い。つじつまが合わないところは、推測せず「読めない」と返す。

/** @typedef {{ str: string, x: number, y: number, w?: number, page?: number }} PdfItem */
/** @typedef {{ partner: string|null, opponent: string[], school: string|null, score: string, result: '勝'|'負' }} ReadMatch */

// 「6-4」「7-6(1)」(タイブレーク)「1-4 4-1 [10-5]」(最後は10点の決着)
const SCORE = /^\[?\d{1,2}-\d{1,2}\]?(?:\(\d+\))?(?:\s+\[?\d{1,2}-\d{1,2}\]?(?:\(\d+\))?)*$/;
// 棄権・不戦勝
const WALKOVER = /W\.?\s?O|RET|DEF|棄権|不戦/i;

// 同じ字の書き方ちがい(協会の表は 山崎、名簿は 山﨑 など)。比べるときだけそろえる
const VARIANTS = { 﨑: '崎', 髙: '高', 濵: '浜', 濱: '浜', 邊: '辺', 邉: '辺', 澤: '沢', 櫻: '桜', 齋: '斎', 德: '徳', 冨: '富' };
/** 名前を比べるための形にそろえる(空白・シード番号・字の書き方ちがいをなくす) */
export function nameForm(s) {
  return String(s ?? '').normalize('NFKC').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, '').replace(/./gu, (c) => VARIANTS[c] ?? c);
}
const cleanName = (s) => String(s).replace(/\s*\[[^\]]*\]\s*$/, '').trim();
/** 名字だけを取り出す(表の名前は「名字 名前」と空白で区切られている) */
export function surname(s) { return cleanName(s).split(/\s+/)[0]; }

// 「1-4 4-1 [10-5]」を、本人から見た [[1,4],[4,1],[10,5]] にする
function parseSets(str) { return [...str.matchAll(/(\d{1,2})-(\d{1,2})\]?(\(\d+\))?/g)].map((m) => [Number(m[1]), Number(m[2]), m[3] ?? '']); }
function setsWinner(sets) {
  const w = sets.filter(([a, b]) => a > b).length, l = sets.filter(([a, b]) => a < b).length;
  return w > l ? '勝' : w < l ? '負' : null;
}
const scoreText = (sets, flip) => sets.map(([a, b, tb]) => (flip ? `${b}-${a}${tb}` : `${a}-${b}${tb}`)).join(', ');

/**
 * 大会の名前を、アプリの試合記録と同じ書き方にする。
 * key は「同じ大会か」を比べるための鍵(年は含めない。試合の日付の年と合わせて使う)
 */
export function eventName(items) {
  const draw = items.map((i) => i.str.normalize('NFKC').trim()).find((s) => /^[BG][SD]\s*\d+/.test(s));
  const d = draw?.match(/^([BG])([SD])\s*(\d+)/);
  if (!d) return null;
  // ページの右側に見出しが別に出ることはないので、年から始まる大会名を1つ探す
  const head = items.map((i) => i.str.normalize('NFKC').trim()).find((s) => /20\d\d.*(大会|予選|選手権)/.test(s));
  const year = head?.match(/20\d\d/)?.[0] ?? null;
  const base = head
    ? head.replace(/^\[[^\]]*\]\s*/, '').replace(/20\d\d\s*/, '').replace(/選手権(?=.季大会)/, '選手権 ').trim()
    : '奈良県テニス協会の大会';
  return { title: `${base}(${d[3]}歳以下${d[1] === 'B' ? '男子' : '女子'}${d[2]})`, year, doubles: d[2] === 'D' };
}

/** 大会の名前を、書き方のちがいをなくして比べるための鍵にする。サーキットは別に circuitKey を使う */
export function eventKey(title) {
  return nameForm(title).replace(/20\d\d・?/g, '').replace(/U(\d+)/gi, '$1歳以下');
}

// ページごとに、列の見出し(Round 1 …)の位置を返す。見出しのないページは、前のページの並びを使う
function roundColumns(items) {
  const heads = items.filter((i) => /^(Round \d+|Quarterfinals|Semifinals|Final|勝者)$/.test(i.str.trim()));
  const byY = new Map();
  for (const h of heads) { const k = Math.round(h.y); byY.set(k, [...(byY.get(k) ?? []), h]); }
  const row = [...byY.values()].sort((a, b) => b.length - a.length)[0];
  if (!row || row.length < 2) return null;
  const xs = row.sort((a, b) => a.x - b.x);
  return xs.at(-1).str.trim() === '勝者' && xs[0].str.trim() === 'Round 1' ? { xs: xs.map((h) => h.x), y: xs[0].y } : null;
}

/**
 * 勝ち上がり表を読む。表でなければ null。
 * 1ページに2列で刷られた表(65番以降が上に重なる)もあるので、文字の順ではなく、
 * 「何番の枠か」と「勝者の名前がどの枠の人か」から対戦を組み立てる。
 */
export function readBracket(items) {
  const event = eventName(items);
  const pages = [...new Set(items.map((i) => i.page ?? 0))].sort((a, b) => a - b);
  let cols = null;
  const slots = new Map(); // 枠の番号 → { names, schools }
  const winners = []; // { col, names:[..], score }
  const size = event?.doubles ? 2 : 1;
  for (const p of pages) {
    const on = items.filter((i) => (i.page ?? 0) === p && i.str.trim());
    const c = roundColumns(on);
    if (c) cols = c.xs;
    if (!cols) continue;
    const gap = Math.min(...cols.slice(1).map((x, i) => x - cols[i]));
    const colOf = (i) => cols.findIndex((x) => Math.abs(i.x - x) < gap * 0.15);
    const body = on.filter((i) => !/^(Round \d+|Quarterfinals|Semifinals|Final|勝者|所属団体|選手登録番号)$/.test(i.str.trim()));
    const lines = (k) => body.filter((i) => colOf(i) === k).sort((a, b) => b.y - a.y);
    const nums = body.filter((i) => /^\d{1,3}$/.test(i.str.trim()) && i.x < cols[0] - 20);
    const leftX = Math.min(...nums.map((n) => n.x));
    const numbered = nums.filter((n) => n.x < leftX + 12);
    const first = lines(0);
    // 1行の高さ(ダブルスは2行で1枠)
    const ys = [...new Set(body.map((i) => Math.round(i.y * 10) / 10))].sort((a, b) => b - a);
    const steps = ys.slice(1).map((y, i) => ys[i] - y).filter((d) => d > 3).sort((a, b) => a - b);
    const line = steps[Math.floor(steps.length / 2)];
    for (const n of numbered) {
      const at = (y) => first.filter((i) => Math.abs(i.y - y) < 1.2);
      const names = (size === 2 ? [...at(n.y + line), ...at(n.y)] : at(n.y));
      const clubs = body.filter((i) => i.x > leftX + 12 && i.x < cols[0] - 5 && !/^[MF]?\d{5,}$/.test(i.str.trim())
        && i.y > n.y - 1.2 && i.y < n.y + (size === 2 ? line : 0) + 1.2).sort((a, b) => b.y - a.y);
      const no = Number(n.str);
      slots.set(no, slots.has(no) ? null : { names: names.map((i) => i.str.trim()), clubs: [...new Set(clubs.map((i) => i.str.trim()))] });
    }
    for (let k = 1; k < cols.length; k++) {
      const col = lines(k);
      for (let i = 0; i < col.length; i++) {
        const s = col[i];
        const text = s.str.trim().normalize('NFKC');
        const isScore = SCORE.test(text), isWo = WALKOVER.test(text);
        if (isScore || isWo) continue;
        if (size === 2) {
          const b = col[i + 1];
          if (!b || Math.abs(s.y - b.y - line) > 1.5) continue;
        }
        const last = size === 2 ? col[i + 1] : s;
        const below = col.find((o) => o.y < last.y && last.y - o.y < line * 1.4 && (SCORE.test(o.str.trim().normalize('NFKC')) || WALKOVER.test(o.str)));
        winners.push({ col: k, names: size === 2 ? [s.str, last.str] : [s.str], score: below?.str.trim().normalize('NFKC') ?? null });
        if (size === 2) i++;
      }
    }
  }
  if (!cols || !event || !slots.size) return null;
  const total = slots.size;
  // 枠の番号が 1 から抜けなく並び、数が2の累乗のときだけ信用する
  if (!Number.isInteger(Math.log2(total)) || 2 ** (cols.length - 1) !== total) return null;
  for (let n = 1; n <= total; n++) if (!slots.get(n)) return null;

  const isBye = (s) => s.names.some((n) => /^bye/i.test(n));
  const teamKey = (names) => names.map(nameForm).join('|');
  const where = new Map();
  for (const [n, s] of slots) {
    if (isBye(s)) continue;
    if (s.names.length !== size) { s.bad = true; continue; }
    const k = teamKey(s.names);
    where.set(k, where.has(k) ? null : n); // 同じ名前が2つあれば、どちらか決められない
  }
  // 勝者の表: 「何回戦の、何番目の山」→ 勝者の枠とスコア
  const won = new Map();
  for (const w of winners) {
    const n = where.get(teamKey(w.names));
    if (!n) continue;
    const k = `${w.col}|${Math.floor((n - 1) / 2 ** w.col)}`;
    won.set(k, won.has(k) ? null : { n, score: w.score });
  }
  const occupant = (col, idx) => (col === 0 ? (isBye(slots.get(idx + 1)) || slots.get(idx + 1).bad ? null : idx + 1) : won.get(`${col}|${idx}`)?.n ?? null);
  const teams = [...slots.values()].filter((s) => !isBye(s) && !s.bad);

  /** その選手の試合を、1回戦から順に返す。unread は、読めなかった試合があるか */
  function forPlayer(fullName) {
    const f = nameForm(fullName);
    const mine = [...slots].filter(([, s]) => !isBye(s) && s.names.some((n) => nameForm(n) === f));
    if (!mine.length) return null;
    if (mine.length > 1 || mine[0][1].bad) return { matches: [], unread: true };
    const [no, me] = mine[0];
    const partner = me.names.find((n) => nameForm(n) !== f);
    const matches = [];
    let unread = false;
    for (let col = 1; col < cols.length; col++) {
      const idx = Math.floor((no - 1) / 2 ** col);
      const oppIdx = Math.floor((no - 1) / 2 ** (col - 1)) ^ 1;
      const w = won.get(`${col}|${idx}`);
      // 1回戦の相手が Bye なら、試合はない
      if (col === 1 && isBye(slots.get(oppIdx + 1))) { if (w?.n !== no) { unread = true; break; } continue; }
      if (!w) { unread = true; break; } // まだ行われていないか、読めない
      const iWon = w.n === no;
      const opp = iWon ? occupant(col - 1, oppIdx) : w.n;
      // 棄権・不戦勝はスコアがないので、試合としては入れない(読めなかったのとは別)
      if (w.score && WALKOVER.test(w.score)) { if (!iWon) break; continue; }
      const sets = w.score && SCORE.test(w.score) ? parseSets(w.score) : null;
      // スコアは勝者から見た数字。勝者が負けている数字なら、読み違いとして入れない
      if (!opp || !sets || setsWinner(sets) !== '勝' || (!iWon && occupant(col - 1, oppIdx) !== opp)) unread = true;
      else matches.push({
        partner: partner ? cleanName(partner) : null,
        opponent: slots.get(opp).names.map(cleanName),
        school: slots.get(opp).clubs.join('/') || null,
        score: scoreText(sets, !iWon), result: iWon ? '勝' : '負',
      });
      if (!iWon) break;
    }
    return { matches, unread };
  }
  return { title: event.title, year: event.year, doubles: event.doubles, teams: teams.length, forPlayer };
}

/**
 * サーキット大会の予選リーグ(総当たり表)を読む。表がなければ空の一覧。
 * 「Aから見た A対B」と「Bから見た B対A」が逆さの数字になっているか、
 * 勝ち負けの数が「勝敗」の欄と合うかを確かめ、合わないものは読まない。
 */
export function readLeagues(items) {
  const cx = (i) => i.x + (i.w ?? 0) / 2;
  const all = items.filter((i) => i.str.trim());
  const anchors = all.filter((i) => i.str.trim() === '勝敗');
  const out = [];
  for (const a of anchors) {
    const page = all.filter((i) => (i.page ?? 0) === (a.page ?? 0));
    // 同じ行で、この「勝敗」より左にあり、別の表の「順位」より右にあるもの
    const leftEdge = Math.max(-1, ...page.filter((i) => i.str.trim() === '順位' && Math.abs(i.y - a.y) < 2 && i.x < a.x).map((i) => i.x + 15));
    const heads = page.filter((i) => Math.abs(i.y - a.y) < 2 && i.x < a.x && i.x > leftEdge && /\s/.test(i.str.trim())).sort((p, q) => p.x - q.x);
    if (heads.length < 2) continue;
    const nextY = Math.max(-1, ...anchors.filter((b) => b !== a && (b.page ?? 0) === (a.page ?? 0) && b.y < a.y - 2 && Math.abs(b.x - a.x) < 60).map((b) => b.y));
    const area = page.filter((i) => i.y < a.y - 2 && i.y > nextY + 2 && i.x > leftEdge && i.x < a.x + 25);
    // 行の名前は、見出しと同じ並び
    const rows = heads.map((h) => area.filter((i) => i.str.trim() === h.str.trim() && cx(i) < cx(heads[0]) - 10));
    if (rows.some((r) => r.length !== 1)) continue;
    const ys = rows.map((r) => r[0].y);
    if (ys.some((y, i) => i && y >= ys[i - 1])) continue;
    const half = (cx(heads[1]) - cx(heads[0])) / 2;
    const rowGap = Math.min(...ys.slice(1).map((y, i) => ys[i] - y));
    // 名前の行の少し上から、次の名前の少し上まで
    const inRow = (i, r) => i.y <= ys[r] + 3 && i.y > ys[r] - rowGap + 3;
    const cell = (r, c) => {
      const t = area.filter((i) => inRow(i, r) && Math.abs(cx(i) - cx(heads[c])) < half * 0.8 && /^\d{1,2}-\d{1,2}$/.test(i.str.trim().normalize('NFKC')));
      return t.length === 1 ? parseSets(t[0].str.normalize('NFKC'))[0] : null;
    };
    const clubX = cx(heads[0]) - half;
    out.push({
      names: heads.map((h) => h.str.trim()),
      forPlayer(fullName) {
        const me = heads.findIndex((h) => nameForm(h.str) === nameForm(fullName));
        if (me < 0) return null;
        const matches = [];
        let unread = false;
        heads.forEach((h, c) => {
          if (c === me) return;
          const s = cell(me, c), t = cell(c, me);
          if (!s || !t || s[0] !== t[1] || s[1] !== t[0] || s[0] === s[1]) { unread = true; return; }
          const club = area.filter((i) => inRow(i, c) && i.y < ys[c] - 2 && cx(i) < clubX && !/リーグ$|^予選$/.test(i.str)).sort((p, q) => q.y - p.y).map((i) => i.str.trim()).join('');
          matches.push({ partner: null, opponent: [h.str.trim()], school: club || null, score: `${s[0]}-${s[1]}`, result: s[0] > s[1] ? '勝' : '負' });
        });
        const wl = area.filter((i) => inRow(i, me) && Math.abs(cx(i) - cx(a)) < 15).map((i) => i.str.normalize('NFKC').match(/^(\d+)[・･](\d+)$/)).find(Boolean);
        const w = matches.filter((m) => m.result === '勝').length;
        if (!unread && wl && (Number(wl[1]) !== w || Number(wl[2]) !== matches.length - w)) return { matches: [], unread: true };
        return { matches, unread };
      },
    });
  }
  return out;
}

/** 名字の一覧(相手がペアなら2人)が、記録ずみの相手の書き方(「伊藤・浅川」「山下(碧)」など)と同じ人たちか */
export function sameOpponent(names, recorded) {
  const parts = nameForm(recorded).replace(/\([^)]*\)/g, '').split(/[・/、,]/).filter(Boolean);
  const mine = names.map((n) => nameForm(surname(n)));
  const full = names.map(nameForm);
  return parts.length === mine.length && mine.every((n, i) => parts.some((p) => p === n || p === full[i]));
}
