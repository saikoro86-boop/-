// コーチが「大会結果を読み込む」ボタンを押したときだけ、GitHub Actions のワークフロー
// (team-assoc-results.yml、奈良県テニス協会の結果PDFを確認する処理)を手動実行する。
// GitHubのトークンはこの関数の秘密(Deno.env)にだけ置き、ブラウザには一切渡さない。
// 呼び出した人がコーチかどうかは、ここで必ず確かめる(画面の制限には頼らない)。
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { cors, json } from '../_shared/common.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const githubToken = Deno.env.get('GITHUB_DISPATCH_TOKEN');
const REPO = 'saikoro86-boop/-';
const WORKFLOW_FILE = 'team-assoc-results.yml';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: auth } = await caller.auth.getUser();
    if (!auth.user) return json({ error: 'unauthorized' }, 401);
    const admin = createClient(url, serviceKey);
    const { data: me } = await admin.from('profiles').select('role, active').eq('id', auth.user.id).single();
    if (me?.role !== 'coach' || !me.active) return json({ error: 'forbidden' }, 403);

    if (!githubToken) return json({ error: 'not_configured' }, 500);

    const ghHeaders = {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'lta-team-app',
    };

    // 既定のブランチ名をその都度確認する(固定の名前で持つと、ブランチ名が変わったときに動かなくなるため)
    const repoRes = await fetch(`https://api.github.com/repos/${REPO}`, { headers: ghHeaders });
    if (!repoRes.ok) return json({ error: 'github_error', detail: await repoRes.text() }, 502);
    const ref = (await repoRes.json()).default_branch;

    const dispatchRes = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
      method: 'POST',
      headers: { ...ghHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref }),
    });
    if (!dispatchRes.ok) return json({ error: 'dispatch_failed', detail: await dispatchRes.text() }, 502);
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: 'server_error' }, 500);
  }
});
