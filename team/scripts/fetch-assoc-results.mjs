// 奈良県テニス協会(nara-tennis.com)のジュニア大会結果ページを見に行き、
// 新しく出た「結果」PDFの中にチームの選手の名前があれば、試合記録の下書き(pending)として保存する。
// 相手とスコアまで読めた分は入れておき、読み切れない表は「読めなかった」とPDFへのリンクだけを出す(assoc-plan.mjs)。
// コーチが「試合」ページで確認・承認するまで、選手には見えない(matches_read のRLSで隠れる)。
// コーチがアプリから手動で実行する(GitHub Actions の workflow_dispatch)。サイトへの負荷を抑えるため、PDFの取得は1秒間隔。
import { createClient } from '@supabase/supabase-js';
import { readPdf } from './assoc-pdf.mjs';
import { planDrafts } from './assoc-plan.mjs';

const SUPABASE_URL = 'https://papupnebwllcneknuqdh.supabase.co'; // anon キーと同じく秘密ではない
const SERVICE_KEY = process.env.TEAM_SUPABASE_SERVICE_ROLE_KEY;
const LIST_URL = 'https://nara-tennis.com/tournament_category/junior/';
// HTTPヘッダーは ASCII のみ(日本語を入れると送信時にエラーになる)。偽装はしない。正直に名乗る
const UA = 'LTA-team-bot/1.0 (+https://github.com/saikoro86-boop; tennis club result checker)';

if (!SERVICE_KEY) {
  console.error('環境変数 TEAM_SUPABASE_SERVICE_ROLE_KEY が設定されていません');
  process.exit(1);
}
const sb = createClient(SUPABASE_URL, SERVICE_KEY);

async function fetchOk(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

// 大会一覧ページから「結果」と書かれたPDFへのリンクだけを拾う
function extractResultPdfLinks(html) {
  const out = new Set();
  const re = /<a[^>]+href="([^"]+?\.pdf)"[^>]*>([^<]*)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const [, href, label] = m;
    if (/結果/.test(label) || /結果/.test(href)) out.add(new URL(href, LIST_URL).toString());
  }
  return [...out];
}

async function alreadySeen(urls) {
  const { data, error } = await sb.from('assoc_sources_seen').select('url').in('url', urls);
  if (error) throw error;
  return new Set((data || []).map((r) => r.url));
}

async function main() {
  const html = await (await fetchOk(LIST_URL)).text();
  const links = extractResultPdfLinks(html);
  if (!links.length) { console.log('結果PDFのリンクが見つかりませんでした'); return; }

  const seen = await alreadySeen(links);
  const fresh = links.filter((u) => !seen.has(u));
  if (!fresh.length) { console.log(`結果PDF ${links.length}件、すべて確認ずみ`); return; }

  const { data: players, error: perr } = await sb.from('profiles').select('id, name, full_name').eq('role', 'player').eq('active', true);
  if (perr) throw perr;
  const roster = (players || []).filter((p) => (p.name || '').trim());

  // すでに入っている試合は出さないように、今ある記録と比べる。1000件を超えても抜けないよう、分けて読む
  const existing = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('matches').select('player_id, partner_id, played_on, tournament, opponent, score')
      .or('practice.is.null,practice.eq.false').order('id').range(from, from + 999);
    if (error) throw error;
    existing.push(...data);
    if (data.length < 1000) break;
  }
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

  let drafted = 0;
  for (const url of fresh) {
    try {
      const buf = Buffer.from(await (await fetchOk(url)).arrayBuffer());
      const { items, date } = await readPdf(buf);
      const drafts = planDrafts({ items, roster, existing, url, date: date && date < today ? date : today });
      if (drafts.length) {
        // 途中まで入って残りが抜けないよう、1つのPDFの分はまとめて入れる
        const { error } = await sb.from('matches').insert(drafts.map((d) => ({ partner_id: null, match_type: 'シングルス', opponent_school: null, score: null, result: null, ...d })));
        if (error) throw new Error(`保存できませんでした: ${error.message}`);
        existing.push(...drafts);
        drafted += drafts.length;
      }
      const { error: upErr } = await sb.from('assoc_sources_seen').upsert({ url });
      if (upErr) console.error(`既読の記録に失敗: ${url}: ${upErr.message}`);
    } catch (e) {
      // 既読にはしない(次に実行したとき、もう一度読む)
      console.error(`PDFの読み込みに失敗: ${url}: ${e.message}`);
    }
    await new Promise((r) => setTimeout(r, 1000)); // 先方に負荷をかけない
  }
  console.log(`新しい結果PDF ${fresh.length}件を確認。下書きにした件数: ${drafted}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
