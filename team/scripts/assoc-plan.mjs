// 読み取った結果を、試合記録の下書きにする(通信をしない純粋な部分)。
// すでに入っている試合は出さない。読めなかったときは、推測せず「読めなかった」と分かる下書きを1つだけ出す。
import { circuitKey, findPlayerMentions, findPlayerMentionsBySurname, findTitles } from './assoc-pdf.mjs';
import { eventKey, nameForm, readBracket, readLeagues, sameOpponent, surname } from './assoc-read.mjs';

// アプリの needsOpponent() は「確認してください」の言葉で見分けている。変えるときは両方直す
const NO_OPPONENT = '(対戦相手を確認してください)';

// サーキット大会の名前を、アプリの試合記録と同じ書き方にする
function circuitTitle(title) {
  const t = title.normalize('NFKC');
  const [, age, year, no] = circuitKey(title).match(/^U(\d+)-(\d+)-(\d+)$/);
  const grade = t.match(/グレード\s*([A-Z])/i);
  return `U${age}サーキット${year} 第${no}戦${grade ? `(グレード${grade[1].toUpperCase()})` : ''}`;
}
const digits = (s) => String(s ?? '').replace(/\(\d+\)/g, '').replace(/[^\d-]+/g, ' ').trim();

/**
 * 1つのPDFから、追加する下書きの一覧を作る。
 * @param items PDFの文字
 * @param roster 選手 { id, name, full_name }
 * @param existing 試合記録 { player_id, partner_id, played_on, tournament, opponent, score }(練習試合は入れない)
 * @param date 結果表が作られた日(YYYY-MM-DD)。大会の正確な日付はPDFに載っていないので、仮の日付に使う
 */
export function planDrafts({ items, roster, existing, date, url }) {
  if (items.some((i) => /ランキング/.test(i.str))) return []; // 順位の表で、試合の結果ではない
  const bracket = readBracket(items);
  const leagues = bracket ? [] : readLeagues(items);
  const rawTitle = findTitles(items).map((t) => t.str).find((t) => circuitKey(t))
    ?? items.map((i) => i.str).find((t) => circuitKey(t)) ?? null;
  const circuit = circuitKey(rawTitle);
  const year = bracket?.year ?? date.slice(0, 4);
  const title = circuit ? circuitTitle(rawTitle) : bracket?.title ?? null;
  const real = existing.filter((m) => !/確認してください/.test(m.opponent ?? ''));
  const sameYear = real.filter((m) => String(m.played_on).slice(0, 4) === year);
  const inEvent = circuit ? real.filter((m) => circuitKey(m.tournament) === circuit)
    : title ? sameYear.filter((m) => eventKey(m.tournament) === eventKey(title)) : [];
  const base = {
    played_on: inEvent[0]?.played_on ?? date, // 同じ大会の記録があれば、その日付と名前に合わせる
    tournament: inEvent[0]?.tournament ?? title ?? '奈良県テニス協会の結果より',
    format: '個人戦', pending: true, source: 'assoc', source_url: url,
  };
  // 同じ大会の「読めなかった」下書きが、差し替えのPDFが出るたびに増えないようにする
  const noted = (p) => existing.some((m) => m.player_id === p.id && /確認してください/.test(m.opponent ?? '') && m.tournament === base.tournament);
  const drafts = [];
  const pairDone = new Set(); // 2人ともチームの選手のペアは、1つの記録にまとめる
  const byForm = new Map(roster.filter((p) => p.full_name).map((p) => [nameForm(p.full_name), p]));

  for (const p of roster) {
    const full = (p.full_name || '').trim();
    const mine = (list) => list.filter((m) => m.player_id === p.id || m.partner_id === p.id);
    if (!full) {
      // フルネームが未登録なら、同姓の別人かもしれない。結果は入れず「候補」としてだけ出す
      const found = findPlayerMentionsBySurname(items, p.name.trim());
      if (!found.length || mine(inEvent).length || noted(p)) continue;
      drafts.push({ ...base, player_id: p.id, opponent: '(候補: 本人か・対戦相手を確認してください)',
        memo: `⚠候補(名字だけの一致です。本人か確かめてください): 元のPDFに「${p.name.trim()}」と読める名前が出ています。日付は仮` });
      continue;
    }
    const shown = items.filter((i) => nameForm(i.str) === nameForm(full)).length;
    if (!shown && !findPlayerMentions(items, full).length) continue;
    const reads = [bracket, ...leagues].map((t) => t?.forPlayer(full)).filter(Boolean);
    const matches = reads.flatMap((r) => r.matches);
    // 予選リーグの表には、名前が見出しと行の2回出る。それより多ければ、読めない本選の表にも出ている
    const unread = reads.some((r) => r.unread) || (!bracket && shown > reads.length * 2);
    for (const m of matches) {
      const partner = m.partner ? byForm.get(nameForm(m.partner)) ?? null : null;
      const known = mine(inEvent).some((h) => sameOpponent(m.opponent, h.opponent))
        // 大会名の書き方がちがっても、同じ年に同じ相手と同じスコアなら、同じ試合とみなす
        || mine(sameYear).some((h) => sameOpponent(m.opponent, h.opponent) && digits(h.score) === digits(m.score));
      if (known) continue;
      if (partner && pairDone.has(`${partner.id}|${p.id}`)) continue;
      const notes = [m.partner && !partner ? `ペア: ${m.partner}。` : '', '日付は仮(PDFに載っていないため)',
        unread ? '。このほかに、読めなかった試合があります。元のPDFを見てください' : ''];
      drafts.push({ ...base, player_id: p.id, ...(partner ? { partner_id: partner.id } : {}),
        match_type: m.partner ? 'ダブルス' : 'シングルス',
        opponent: m.opponent.map(surname).join('・'), opponent_school: m.school, score: m.score, result: m.result, memo: notes.join('') });
    }
    for (const q of roster) if (q !== p && matches.some((m) => m.partner && nameForm(m.partner) === nameForm(q.full_name))) pairDone.add(`${p.id}|${q.id}`);
    if (!matches.length && unread && !mine(inEvent).length && !noted(p)) {
      drafts.push({ ...base, player_id: p.id, opponent: NO_OPPONENT,
        memo: '表に名前はありますが、相手とスコアは自動で読めませんでした。元のPDFを見て入れてください。日付は仮' });
    }
  }
  return drafts;
}
