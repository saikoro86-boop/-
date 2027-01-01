// 奈良県テニス協会(nara-tennis.com)の結果PDFを読む、通信をしない純粋な部分。
//
// このPDFは表計算ソフトからの書き出しで、同じ行の文字でも左右バラバラの順で出てくるため、
// ただの文章として読む(pdf-parse の既定の動き)と、対戦相手やスコアを取り違えやすい。
// そこで pdf-parse の pagerender を使い、文字ごとの位置(x, y)を取り出してから読む。
//
// ここでは文字の取り出しと、名前・大会名を探すところまで。対戦相手とスコアを読むのは assoc-read.mjs。
import pdfParse from 'pdf-parse';

/** @typedef {{ str: string, x: number, y: number, w?: number, page?: number }} PdfItem */

/** PDFから、文字と位置(x, y)の一覧を取り出す */
export async function extractPdfItems(buf) { return (await readPdf(buf)).items; }

// PDFの「D:20261221164507+09'00'」を、日本時間の日付(YYYY-MM-DD)にする。読めなければ null
export function pdfDate(s) {
  const m = String(s ?? '').match(/^D:(\d{4})(\d\d)(\d\d)(\d\d)?(\d\d)?(\d\d)?(?:([+-])(\d\d)|Z)?/);
  if (!m) return null;
  const offset = m[7] ? Number(`${m[7]}${m[8]}`) : 0;
  const t = Date.UTC(m[1], m[2] - 1, m[3], (m[4] ?? 0) - offset + 9, m[5] ?? 0);
  return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
}

/** PDFから、文字の一覧と、作られた日(日本時間。分からなければ null)を取り出す */
export async function readPdf(buf) {
  const items = [];
  let page = 0;
  const pagerender = async (pageData) => {
    const no = page++;
    const tc = await pageData.getTextContent();
    for (const it of tc.items) items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, page: no });
    return '';
  };
  const { info } = await pdfParse(buf, { pagerender });
  return { items, date: pdfDate(info?.CreationDate) ?? pdfDate(info?.ModDate) };
}

/** 大会名の見出し(「○○大会2026 第○戦【グレード○】予選リーグ」のような文字)を探す */
export function findTitles(items) {
  return items.filter((it) => /大会.*(予選リーグ|本選トーナメント)/.test(it.str));
}

/** リーグ名の見出し(「Ａリーグ」など)を探す */
export function findLeagueLabels(items) {
  return items.filter((it) => /^[A-ZＡ-Ｚa-zａ-ｚ]リーグ$/.test(it.str));
}

// 同じ側(左の予選リーグ/右の本選トーナメント)で、縦の位置が一番近い見出しを選ぶ。
// 表の見出し行が、リーグ名のすぐ近く(数ポイントの差)に来ることがあるため、「上にあるもの」ではなく「近いもの」で選ぶ
function nearestOf(list, x, y) {
  const side = list.filter((t) => (t.x < 450) === (x < 450));
  return side.sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0] ?? null;
}

function mentionsOf(items, matches) {
  const titles = findTitles(items);
  const leagues = findLeagueLabels(items);
  const seen = new Set();
  const out = [];
  for (const it of items) {
    if (!matches(it.str)) continue;
    const title = nearestOf(titles, it.x, it.y);
    const league = nearestOf(leagues, it.x, it.y);
    const key = `${title?.str ?? ''}|${league?.str ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title: title?.str ?? null, league: league?.str ?? null });
  }
  return out;
}

/**
 * 選手のフルネームが出てくる場所を探し、近くの大会名・リーグ名を添えて返す(重複は除く)。
 * 見つからなければ空配列
 */
export function findPlayerMentions(items, fullName) {
  return mentionsOf(items, (str) => str === fullName);
}

/**
 * 名字だけで出てくる場所を探す(下の名前が分からないときの、緩い照合)。
 * 同姓の別人を拾う可能性があるため、呼び出し側で「候補」として目立たせること
 */
export function findPlayerMentionsBySurname(items, surname) {
  return mentionsOf(items, (str) => str.includes(surname));
}

// サーキット大会の「年齢・年・第何戦」をそろえた鍵(書き方が違っても、同じ大会だと分かるように)。3つそろわなければ null
export function circuitKey(title) {
  const t = String(title ?? '').normalize('NFKC');
  if (!t.includes('サーキット')) return null;
  const age = t.match(/U\s*(\d+)/i), year = t.match(/20\d\d/), no = t.match(/第\s*(\d+)\s*戦/);
  return age && year && no ? `U${age[1]}-${year[0]}-${Number(no[1])}` : null;
}
