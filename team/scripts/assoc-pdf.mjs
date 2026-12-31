// 奈良県テニス協会(nara-tennis.com)の結果PDFを読む、通信をしない純粋な部分。
//
// このPDFは表計算ソフトからの書き出しで、同じ行の文字でも左右バラバラの順で出てくるため、
// ただの文章として読む(pdf-parse の既定の動き)と、対戦相手やスコアを取り違えやすい。
// そこで pdf-parse の pagerender を使い、文字ごとの位置(x, y)を取り出してから読む。
//
// 対戦相手・スコアは、予選リーグ(総当たり表)と本選トーナメント(勝ち上がり表)で表の形が違い、
// しかも総当たり表は見出し行が実際のデータの途中に挟まることがあって、確実な読み取りができない
// (詳しくは、このファイルの調査の記録を参照)。間違った相手・スコアを記録してしまう方が、
// 空欄のままより悪いので、今はまだ自動では埋めない。選手の名前がどの大会・どのリーグに
// 出ているかまでは特定し、コーチが確認しやすいようにする。
import pdfParse from 'pdf-parse';

/** @typedef {{ str: string, x: number, y: number }} PdfItem */

/** PDFから、文字と位置(x, y)の一覧を取り出す */
export async function extractPdfItems(buf) {
  const items = [];
  const pagerender = async (pageData) => {
    const tc = await pageData.getTextContent();
    for (const it of tc.items) items.push({ str: it.str, x: it.transform[4], y: it.transform[5] });
    return '';
  };
  await pdfParse(buf, { pagerender });
  return items;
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
 * 見つからなければ空配列。対戦相手・スコアはここでは返さない(上の説明の通り)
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
