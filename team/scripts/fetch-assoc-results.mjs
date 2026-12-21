// 奈良県テニス協会(nara-tennis.com)のジュニア大会結果ページを見に行き、
// 新しく出た「結果」PDFの中にチームの選手の名前があれば、試合記録の下書き(pending)として保存する。
// コーチが「試合」ページで確認・承認するまで、選手には見えない(matches_read のRLSで隠れる)。
// コーチがアプリから手動で実行する(GitHub Actions の workflow_dispatch)。サイトへの負荷を抑えるため、PDFの取得は1秒間隔。
import { createClient } from '@supabase/supabase-js';
import pdfParse from 'pdf-parse';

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

  const { data: players, error: perr } = await sb.from('profiles').select('id, name').eq('role', 'player').eq('active', true);
  if (perr) throw perr;
  const roster = (players || []).filter((p) => (p.name || '').trim());

  let drafted = 0;
  for (const url of fresh) {
    try {
      const buf = Buffer.from(await (await fetchOk(url)).arrayBuffer());
      const { text } = await pdfParse(buf);
      const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
      for (const p of roster) {
        const full = p.name.trim();
        const surname = full.split(/[\s　]+/)[0];
        const idx = lines.findIndex((l) => l.includes(full) || (surname.length >= 2 && l.includes(surname)));
        if (idx === -1) continue;
        const snippet = lines.slice(Math.max(0, idx - 1), idx + 2).join(' / ').slice(0, 400);
        const { error } = await sb.from('matches').insert({
          player_id: p.id,
          played_on: new Date().toISOString().slice(0, 10), // 大会の正確な日付はPDFから取れていないため、仮の日付。コーチが確認・修正する
          opponent: '(対戦相手を確認してください)',
          tournament: '奈良県テニス協会の結果より',
          format: '個人戦',
          memo: `自動取り込み(日付・対戦相手・結果を確認してください): ${snippet}`,
          pending: true,
          source: 'assoc',
          source_url: url,
        });
        if (error) console.error(`保存できませんでした(${p.name}): ${error.message}`);
        else drafted++;
      }
    } catch (e) {
      console.error(`PDFの読み込みに失敗: ${url}: ${e.message}`);
    }
    const { error: upErr } = await sb.from('assoc_sources_seen').upsert({ url });
    if (upErr) console.error(`既読の記録に失敗: ${url}: ${upErr.message}`);
    await new Promise((r) => setTimeout(r, 1000)); // 先方に負荷をかけない
  }
  console.log(`新しい結果PDF ${fresh.length}件を確認。下書きにした件数: ${drafted}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
