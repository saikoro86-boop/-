// 奈良県テニス協会(nara-tennis.com)のジュニア大会結果ページを見に行き、
// 新しく出た「結果」PDFの中にチームの選手の名前があれば、試合記録の下書き(pending)として保存する。
// コーチが「試合」ページで確認・承認するまで、選手には見えない(matches_read のRLSで隠れる)。
// コーチがアプリから手動で実行する(GitHub Actions の workflow_dispatch)。サイトへの負荷を抑えるため、PDFの取得は1秒間隔。
import { createClient } from '@supabase/supabase-js';
import { circuitKey, extractPdfItems, findPlayerMentions, findPlayerMentionsBySurname } from './assoc-pdf.mjs';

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

  // すでに試合記録があるサーキット大会は、下書きを作らない(同じ試合が2つ並ぶため)
  const { data: have, error: herr } = await sb.from('matches').select('player_id, tournament').ilike('tournament', '%サーキット%');
  if (herr) throw herr;
  const recorded = new Set((have || []).map((m) => `${m.player_id}|${circuitKey(m.tournament)}`));

  let drafted = 0;
  for (const url of fresh) {
    try {
      const buf = Buffer.from(await (await fetchOk(url)).arrayBuffer());
      const items = await extractPdfItems(buf);
      for (const p of roster) {
        const full = (p.full_name || '').trim();
        // フルネーム(profiles.full_name)が登録されていれば、それで正確に照合する。
        // 未登録なら名字だけの緩い照合になり、同姓の別人を拾うおそれがあるため、下書きに「候補」と目立つ印を付ける。
        // 対戦相手・スコアは、表の形が大会ごとに違い確実な読み取りができないため、まだ自動では埋めない。
        // どの大会・どのリーグに出ていたかまでは特定できるので、コーチが見に行く場所を絞れるようにする
        const mentions = full ? findPlayerMentions(items, full) : findPlayerMentionsBySurname(items, p.name.trim());
        if (!mentions.length) continue;
        const { title, league } = mentions[0];
        if (circuitKey(title) && recorded.has(`${p.id}|${circuitKey(title)}`)) continue;
        const where = [title, league].filter(Boolean).join(' ') || '元のPDF';
        const confirm = full
          ? `自動取り込み(日付・対戦相手・結果を確認してください): ${where} に名前が出ています`
          : `⚠候補(名字のみでの一致、本人か要確認。profilesにフルネームを登録すると正確になります): ${where} に「${p.name.trim()}」と読める名前が出ています`;
        const { error } = await sb.from('matches').insert({
          player_id: p.id,
          played_on: new Date().toISOString().slice(0, 10), // 大会の正確な日付はPDFから取れていないため、仮の日付。コーチが確認・修正する
          opponent: full ? '(対戦相手を確認してください)' : '(候補: 本人か・対戦相手を確認してください)',
          tournament: title ?? '奈良県テニス協会の結果より',
          format: '個人戦',
          memo: confirm,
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
