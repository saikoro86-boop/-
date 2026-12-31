// 監督だけが使える選手・監督の管理。選手は「個人コード」、監督は「メールアドレス+パスワード」(メールなしの監督は、選手と同じ個人コード)で入る。
// 追加(選手: コード発行 / 監督: 仮のパスワード発行)・再発行(コード / パスワード)・退部。
// 呼び出した人が監督かどうかは、ここで必ず確かめる(画面の制限には頼らない)。
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { cors, hashCode, json, newCode, newPassword } from '../_shared/common.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    // 1) 呼び出した人を確かめる
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: auth } = await caller.auth.getUser();
    if (!auth.user) return json({ error: 'unauthorized' }, 401);
    const admin = createClient(url, serviceKey);
    const { data: me } = await admin.from('profiles').select('role, active').eq('id', auth.user.id).single();
    if (me?.role !== 'coach' || !me.active) return json({ error: 'forbidden' }, 403);

    const body = await req.json();
    const action = body.action ?? 'create';

    // 新しいコードを作って、ハッシュだけ保存する。保存できてから、それまでのコードを無効にする。
    // 先に無効にすると、保存に失敗したとき選手がどのコードでも入れなくなる。無効化の失敗も、握りつぶさず知らせる
    const issue = async (profileId: string) => {
      const code = newCode();
      const hash = await hashCode(code);
      const { error } = await admin.from('login_codes').insert({ code_hash: hash, profile_id: profileId });
      if (error) throw error;
      const { error: revokeError } = await admin.from('login_codes').update({ revoked: true }).eq('profile_id', profileId).neq('code_hash', hash);
      if (revokeError) throw revokeError;
      return code;
    };

    if (action === 'create') {
      const name = String(body.name ?? '').trim().slice(0, 40);
      if (!name) return json({ error: 'name_required' }, 400);
      const teamId = body.team_id == null ? null : Number(body.team_id);
      // 監督を増やすときは role に 'coach' を渡す(監督だけがこの処理を呼べる)。それ以外は、必ず選手
      const role = body.role === 'coach' ? 'coach' : 'player';
      if (role === 'coach') {
        // 監督: メールアドレスがあれば「メールアドレス+仮のパスワード」。メールは送らない(email_confirm: true)。本人が、入ったあとに自分のパスワードへ変える
        // メールアドレスが空なら、選手と同じ「個人コード」で入る監督にする(LINE などでコードだけ渡せる)
        const email = String(body.email ?? '').trim().toLowerCase();
        if (!email) {
          const { data: made, error: madeError } = await admin.auth.admin.createUser({ email: `${crypto.randomUUID()}@lta.invalid`, email_confirm: true, user_metadata: { name } });
          if (madeError || !made.user) throw madeError ?? new Error('createUser failed');
          const { error: roleError } = await admin.from('profiles').update({ role: 'coach' }).eq('id', made.user.id);
          if (roleError) throw roleError;
          return json({ id: made.user.id, code: await issue(made.user.id) });
        }
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'email_required' }, 400);
        const password = newPassword();
        const { data: made, error: madeError } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
        if (madeError || !made.user) return json({ error: /already|exists|registered/i.test(madeError?.message ?? '') ? 'email_exists' : 'create_failed' }, 400);
        const { error: roleError } = await admin.from('profiles').update({ role: 'coach' }).eq('id', made.user.id);
        if (roleError) throw roleError;
        return json({ id: made.user.id, email, password });
      }
      // ログインはコードで行うので、メールアドレスは使わない見せかけのもの(届かない・推測されない)
      const { data: created, error } = await admin.auth.admin.createUser({
        email: `${crypto.randomUUID()}@lta.invalid`,
        email_confirm: true,
        user_metadata: { name, team_id: teamId },
      });
      if (error || !created.user) throw error ?? new Error('createUser failed');
      // プロフィールは、自動で選手として作られる(監督にできるのは、上の、監督を作る処理だけ)
      return json({ id: created.user.id, code: await issue(created.user.id) });
    }

    // 自分、または他のコーチに、個人コードを出す(メール+パスワード/メールのリンクで入る方法は、そのまま残る)。コーチだけ。選手は reissue を使う
    if (action === 'issue_code') {
      const id = String(body.player_id ?? '');
      const { data: t } = await admin.from('profiles').select('id, role, active').eq('id', id).single();
      if (!t || t.role !== 'coach' || !t.active) return json({ error: 'invalid_target' }, 400);
      return json({ code: await issue(id) });
    }

    // 以降は対象の人が必要。自分自身は対象にできない(うっかり自分を退部にして、全員が締め出されるのを防ぐ)。他の監督は対象にできる
    const playerId = String(body.player_id ?? '');
    const { data: target } = await admin.from('profiles').select('id, role').eq('id', playerId).single();
    if (!target || target.id === auth.user.id) return json({ error: 'invalid_target' }, 400);

    if (action === 'reissue') {
      // 監督: 新しい仮のパスワードに変える(忘れたとき用)。選手: 新しいコード
      if (target.role === 'coach') {
        // メールアドレスなし(見せかけのアドレス)の監督は、コードで入るので、新しいコードを出す
        const { data: u } = await admin.auth.admin.getUserById(playerId);
        if (u.user?.email?.endsWith('@lta.invalid')) return json({ code: await issue(playerId) });
        const password = newPassword();
        const { error: pwError } = await admin.auth.admin.updateUserById(playerId, { password });
        if (pwError) throw pwError;
        return json({ password });
      }
      return json({ code: await issue(playerId) });
    }

    if (action === 'retire') {
      // 途中で失敗したら、「退部にした」と返さない(画面は失敗を知らせ、もう一度押せる)。順番は、止める効きが強い「退部」から
      const { error: deactivateError } = await admin.from('profiles').update({ active: false }).eq('id', playerId);
      if (deactivateError) throw deactivateError;
      const { error: revokeError } = await admin.from('login_codes').update({ revoked: true }).eq('profile_id', playerId);
      if (revokeError) throw revokeError;
      // すでにログイン済みのスマホも、数時間以内に入れなくなる(約10年の利用停止)
      const { error: banError } = await admin.auth.admin.updateUserById(playerId, { ban_duration: '87600h' });
      if (banError) throw banError;
      return json({ ok: true });
    }
    return json({ error: 'unknown_action' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'server_error' }, 500);
  }
});
