-- LTA チーム管理: データベース(Supabase の SQL Editor に貼って実行する。何度実行してもよい)
-- 権限はすべてここ(行レベル制限 = RLS)で守る。画面の隠しボタンには頼らない。
-- 役割: coach(監督) / recorder(記録係の選手) / player(選手)
-- ログインは「監督が渡す個人コード」。コードの確認はサーバー側の処理(supabase/functions)で行い、ここには鍵の「ハッシュ」だけを置く。

-- ===== チームと選手 =====
create table if not exists teams (
  id bigint generated always as identity primary key,
  name text not null unique
);

create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null default '',
  role text not null default 'player' check (role in ('coach', 'recorder', 'player')),
  team_id bigint references teams on delete set null,
  rank_label text,                       -- 例: S / A / B
  rank_order int,                        -- 小さいほど上位
  bio text,
  avatar_path text,                      -- アイコン写真(本人が選ぶ。Storage の場所)
  active boolean not null default true,  -- 退部したら false(ログイン停止。記録は残る)
  created_at timestamptz not null default now()
);
alter table profiles add column if not exists is_director boolean not null default false; -- 監督(森下)の目印。コーチが複数いても、他のコーチのコードを発行・再発行できるのは本人と監督だけ
-- 協会の結果PDFの名前と正確に照合するための、選手のフルネーム(下の名前つき)。未入力なら、名字だけの緩い照合になる
alter table profiles add column if not exists full_name text;
-- ふりがな。選手をあいうえお順に並べるためだけに使う(漢字のままでは、読みの順に並ばない)
alter table profiles add column if not exists kana text;

-- 個人コードのハッシュ。画面(anon/authenticated)からは一切読めない(方針なし = 拒否)。サーバー側の処理だけが触る。
create table if not exists login_codes (
  code_hash text primary key,
  profile_id uuid not null references profiles on delete cascade,
  revoked boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists login_attempts (   -- コードの総当たりを止めるための記録
  id bigint generated always as identity primary key,
  ip text not null,
  at timestamptz not null default now()
);
create index if not exists login_attempts_ip_at on login_attempts (ip, at);
alter table login_codes enable row level security;
alter table login_attempts enable row level security;

-- ===== 判定用の関数(RLS の中から使うので security definer) =====
create or replace function is_coach() returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'coach' and active);
$$;
create or replace function is_recorder() returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'recorder' and active);
$$;
create or replace function my_team() returns bigint
language sql security definer set search_path = public stable as $$
  select team_id from profiles where id = auth.uid();
$$;

-- サーバー側の処理が選手を作ったとき、プロフィールを自動で作る(役割は必ず player。監督は SQL で手動設定)
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, name, team_id)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'name', ''), 40),
          nullif(new.raw_user_meta_data ->> 'team_id', '')::bigint);
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- 役割・チーム・ランク・退部は監督だけが変えられる(選手が自分を監督にしたり、退部を取り消したりできないように)
create or replace function profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- auth.uid() が空 = サーバー側の処理や SQL Editor からの操作(ログインした人ではない)。そこは通す
  if auth.uid() is not null and not is_coach() and (new.role, new.team_id, new.rank_label, new.rank_order, new.active)
     is distinct from (old.role, old.team_id, old.rank_label, old.rank_order, old.active) then
    raise exception '役割・チーム・ランク・在籍は監督だけが変更できます';
  end if;
  -- 管理者の印は、画面からはだれも変えられない(自分に付けて、管理者になれないように)。変えるのは SQL だけ
  if auth.uid() is not null and new.is_director is distinct from old.is_director then
    raise exception '管理者の印は、画面からは変更できません';
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_trg on profiles;
create trigger profiles_guard_trg before update on profiles for each row execute function profiles_guard();

alter table teams enable row level security;
alter table profiles enable row level security;
drop policy if exists teams_read on teams;
create policy teams_read on teams for select to authenticated using (true);
drop policy if exists teams_write on teams;
create policy teams_write on teams for all to authenticated using (is_coach()) with check (is_coach());
-- 退部した選手の名前は、監督と本人以外には見えない
drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select to authenticated using (active or id = auth.uid() or is_coach());
drop policy if exists profiles_update on profiles;
create policy profiles_update on profiles for update to authenticated
  using (id = auth.uid() or is_coach()) with check (id = auth.uid() or is_coach());

-- ===== 試合記録: 監督だけが入力。全員が見られる =====
create table if not exists matches (
  id bigint generated always as identity primary key,
  created_by uuid default auth.uid() references profiles, -- GitHub Actions(service_role)からの自動取り込みは auth.uid() が無いため、null を許す(RLSでは使っていない)
  created_at timestamptz not null default now(),
  player_id uuid references profiles on delete set null,
  played_on date not null,
  tournament text, opponent text, score text,
  result text check (result in ('勝', '負', '引分')),
  memo text,
  file_path text
);
-- シングルス/ダブルス・ペア・対戦校・団体戦/個人戦・何番手 の欄(あとから足した分。何度実行しても、よい)
-- ダブルスは、player_id(記録した選手)と partner_id(ペア)の2人で、1試合として記録する。相手のペアは、opponent に「・」でつなぐ
alter table matches add column if not exists match_type text not null default 'シングルス';
alter table matches add column if not exists partner_id uuid references profiles on delete set null;
alter table matches add column if not exists opponent_school text;
alter table matches add column if not exists format text;
alter table matches add column if not exists slot text;
alter table matches drop constraint if exists matches_match_type_check;
alter table matches add constraint matches_match_type_check check (match_type in ('シングルス', 'ダブルス'));
alter table matches drop constraint if exists matches_format_check;
alter table matches add constraint matches_format_check check (format is null or format in ('団体戦', '個人戦'));
alter table matches drop constraint if exists matches_slot_check;
alter table matches add constraint matches_slot_check check (slot is null or slot in ('S1', 'S2', 'S3', 'D1', 'D2'));
alter table matches drop constraint if exists matches_partner_check;
alter table matches add constraint matches_partner_check check (partner_id is null or (match_type = 'ダブルス' and partner_id is distinct from player_id));
-- 公式戦か練習試合か(既定は公式戦)。一覧では両方合わせて出すが、選手ごとの戦績は分けて見せる
alter table matches add column if not exists practice boolean not null default false;
-- 協会サイトからの自動取り込み(下書き)。コーチが確認して承認するまで、選手には見せない
alter table matches add column if not exists pending boolean not null default false;
alter table matches add column if not exists source text; -- 'assoc' なら自動取り込み。手入力は null
alter table matches add column if not exists source_url text; -- 取り込み元の結果PDFへのリンク(コーチの確認用)
alter table matches enable row level security;
drop policy if exists matches_read on matches;
create policy matches_read on matches for select to authenticated using (not pending or is_coach());
drop policy if exists matches_write on matches;
create policy matches_write on matches for all to authenticated using (is_coach()) with check (is_coach());

-- 協会サイトの自動取り込みが作った「仮の記録」(相手もスコアも結果も空)は、
-- 同じ選手・同じサーキット大会の本物の結果が入ったら、自動で消す(同じ試合が2つ並ばないように)。
-- どの入れ方(1件ずつ・まとめて・シートから)でも効くように、アプリではなくデータベースで行う。
-- 大会は「年齢・年・第何戦」で見分ける。team/scripts/assoc-pdf.mjs の circuitKey と同じ決まり
create or replace function circuit_key(title text) returns text
language sql immutable set search_path = public as $$
  select case when t like '%サーキット%' then
    'U' || substring(t from '[Uu]\s*(\d+)') || '-' || substring(t from '20\d\d') || '-' || substring(t from '第\s*(\d+)\s*戦')::int end
  from (select normalize(title, NFKC) as t) x
$$;
create or replace function clean_assoc_drafts() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.pending or (new.score is null and new.result is null)
    or coalesce(new.opponent, new.opponent_school, '') = '' or new.opponent like '%確認してください%'
    or circuit_key(new.tournament) is null then return null; end if;
  delete from matches d
   where d.id <> new.id and d.source = 'assoc' and d.opponent like '%確認してください%'
     and d.score is null and d.result is null and d.file_path is null
     and d.player_id in (new.player_id, new.partner_id)
     and circuit_key(d.tournament) = circuit_key(new.tournament);
  return null;
end $$;
drop trigger if exists clean_assoc_drafts_trg on matches;
create trigger clean_assoc_drafts_trg after insert or update on matches for each row execute function clean_assoc_drafts();

-- 協会サイトの結果PDFのうち、すでに確認した分の記録(同じPDFを毎日読み直さないため)。アプリ画面からは使わない
create table if not exists assoc_sources_seen (
  url text primary key,
  checked_at timestamptz not null default now()
);
alter table assoc_sources_seen enable row level security;
-- 画面向けの権限(anon/authenticated)は出さない。GitHub Actions 側(service_role)だけが読み書きする
grant select, insert, update on assoc_sources_seen to service_role;

-- ===== お知らせ(監督 → チーム)。宛先のチームの選手にだけ見える。team_ids が空なら全員 =====
create table if not exists announcements (
  id bigint generated always as identity primary key,
  created_by uuid not null default auth.uid() references profiles,
  created_at timestamptz not null default now(),
  body text not null,
  team_ids bigint[] not null default '{}',
  pinned boolean not null default false
);
alter table announcements enable row level security;
drop policy if exists announcements_read on announcements;
create policy announcements_read on announcements for select to authenticated
  using (is_coach() or cardinality(team_ids) = 0 or my_team() = any (team_ids));
drop policy if exists announcements_write on announcements;
drop policy if exists announcements_insert on announcements;
create policy announcements_insert on announcements for insert to authenticated
  with check (created_by = auth.uid() and (is_coach() or (cardinality(team_ids) = 0 and pinned = false))); -- 選手も書き込める。送り先の絞り込みとピン留めはコーチだけ
drop policy if exists announcements_update on announcements;
create policy announcements_update on announcements for update to authenticated
  using (created_by = auth.uid() or is_coach())
  with check (is_coach() or (created_by = auth.uid() and cardinality(team_ids) = 0 and pinned = false));
drop policy if exists announcements_delete on announcements;
create policy announcements_delete on announcements for delete to authenticated using (created_by = auth.uid() or is_coach());

-- 既読: 画面を開くと自動で付く。本人の分だけ書ける。見られるのは本人と監督だけ
create table if not exists announcement_reads (
  id bigint generated always as identity primary key,
  announcement_id bigint not null references announcements on delete cascade,
  player_id uuid not null default auth.uid() references profiles on delete cascade,
  at timestamptz not null default now(),
  unique (announcement_id, player_id)
);
alter table announcement_reads enable row level security;
drop policy if exists reads_read on announcement_reads;
create policy reads_read on announcement_reads for select to authenticated using (player_id = auth.uid() or is_coach());
drop policy if exists reads_insert on announcement_reads;
create policy reads_insert on announcement_reads for insert to authenticated with check (player_id = auth.uid());

-- ===== 予定と出欠。予定は全員が見られる。team_ids は「出欠の対象」(見える範囲ではない) =====
create table if not exists events (
  id bigint generated always as identity primary key,
  created_by uuid not null default auth.uid() references profiles,
  created_at timestamptz not null default now(),
  kind text check (kind in ('練習', '大会')),
  title text not null, starts_on date,
  team_ids bigint[] not null default '{}',
  place text, url text, memo text
);
alter table events enable row level security;
drop policy if exists events_read on events;
create policy events_read on events for select to authenticated using (true);
drop policy if exists events_write on events;
create policy events_write on events for all to authenticated using (is_coach()) with check (is_coach());

-- 出欠の回答: 同じチームの選手と監督が見られる。書けるのは本人の分だけ
create table if not exists attendance (
  id bigint generated always as identity primary key,
  event_id bigint not null references events on delete cascade,
  player_id uuid not null default auth.uid() references profiles on delete cascade,
  status text not null check (status in ('yes', 'late', 'no')),
  unique (event_id, player_id)
);
alter table attendance enable row level security;
drop policy if exists attendance_read on attendance;
create policy attendance_read on attendance for select to authenticated
  using (player_id = auth.uid() or is_coach() or exists (select 1 from profiles p where p.id = attendance.player_id and p.team_id is not null and p.team_id = my_team()));
drop policy if exists attendance_write on attendance;
create policy attendance_write on attendance for all to authenticated
  using (player_id = auth.uid() or is_coach()) with check (player_id = auth.uid() or is_coach());

-- ===== ニュース・動画: 選手が共有 → 監督が承認してから全員に見える =====
do $$
declare t text;
begin
  foreach t in array array['news', 'videos'] loop
    execute format($f$create table if not exists %I (
      id bigint generated always as identity primary key,
      created_by uuid not null default auth.uid() references profiles,
      created_at timestamptz not null default now(),
      title text not null, url text, memo text,
      %s,
      approved boolean not null default false)$f$, t,
      case when t = 'news' then 'source text' else 'tags text' end);
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_read', t);
    execute format('create policy %I on %I for select to authenticated using (approved or created_by = auth.uid() or is_coach())', t || '_read', t);
    execute format('drop policy if exists %I on %I', t || '_insert', t);
    execute format('create policy %I on %I for insert to authenticated with check (created_by = auth.uid() and (approved = false or is_coach()))', t || '_insert', t);
    -- 本人が直せるのは「承認前」のものだけ。承認(approved を true に)できるのは監督だけ
    execute format('drop policy if exists %I on %I', t || '_update', t);
    execute format('create policy %I on %I for update to authenticated using (is_coach() or (created_by = auth.uid())) with check (is_coach() or (created_by = auth.uid() and approved = false))', t || '_update', t);
    execute format('drop policy if exists %I on %I', t || '_delete', t);
    execute format('create policy %I on %I for delete to authenticated using (created_by = auth.uid() or is_coach())', t || '_delete', t);
  end loop;
end $$;
alter table news add column if not exists image_path text; -- 記事の小さな写真(任意。Storage の場所)

-- ===== テニスノート: 本人と監督だけ =====
create table if not exists notes (
  id bigint generated always as identity primary key,
  created_by uuid not null default auth.uid() references profiles,
  created_at timestamptz not null default now(),
  noted_on date, title text not null, body text
);
alter table notes add column if not exists shared boolean not null default false; -- コーチに「提出」したかどうか。本人は常に自分の記事を読めるが、コーチが読めるのは shared=true の記事だけ(監督も例外なし)
alter table notes enable row level security;
drop policy if exists notes_read on notes;
create policy notes_read on notes for select to authenticated using (created_by = auth.uid() or (is_coach() and shared = true));
drop policy if exists notes_insert on notes;
create policy notes_insert on notes for insert to authenticated with check (created_by = auth.uid());
drop policy if exists notes_update on notes;
create policy notes_update on notes for update to authenticated using (created_by = auth.uid() or is_coach()) with check (created_by = auth.uid() or is_coach());
drop policy if exists notes_delete on notes;
create policy notes_delete on notes for delete to authenticated using (created_by = auth.uid() or is_coach());

-- ===== 月の目標とふりかえり: 本人と監督だけ。コメント欄は監督だけが書ける =====
create table if not exists goals (
  id bigint generated always as identity primary key,
  created_by uuid not null default auth.uid() references profiles,
  created_at timestamptz not null default now(),
  player_id uuid not null references profiles on delete cascade,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  goal text not null, reflection text, coach_comment text,
  unique (player_id, month)
);
alter table goals enable row level security;
drop policy if exists goals_read on goals;
create policy goals_read on goals for select to authenticated using (player_id = auth.uid() or is_coach());
drop policy if exists goals_insert on goals;
create policy goals_insert on goals for insert to authenticated
  with check (created_by = auth.uid() and (player_id = auth.uid() or is_coach()));
drop policy if exists goals_update on goals;
create policy goals_update on goals for update to authenticated using (player_id = auth.uid() or is_coach()) with check (player_id = auth.uid() or is_coach());
drop policy if exists goals_delete on goals;
create policy goals_delete on goals for delete to authenticated using (player_id = auth.uid() or is_coach());
create or replace function goals_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not is_coach() then
    if tg_op = 'INSERT' and new.coach_comment is not null then raise exception '監督コメントは監督だけが書けます'; end if;
    if tg_op = 'UPDATE' and new.coach_comment is distinct from old.coach_comment then raise exception '監督コメントは監督だけが書けます'; end if;
  end if;
  return new;
end $$;
drop trigger if exists goals_guard_trg on goals;
create trigger goals_guard_trg before insert or update on goals for each row execute function goals_guard();

-- ===== ミーティング記録: 監督と記録係が書ける。全員が見られる =====
create table if not exists meetings (
  id bigint generated always as identity primary key,
  created_by uuid not null default auth.uid() references profiles,
  created_at timestamptz not null default now(),
  held_on date not null, title text not null, body text, decisions text
);
alter table meetings enable row level security;
drop policy if exists meetings_read on meetings;
create policy meetings_read on meetings for select to authenticated using (true);
drop policy if exists meetings_insert on meetings;
create policy meetings_insert on meetings for insert to authenticated with check (created_by = auth.uid() and (is_coach() or is_recorder()));
drop policy if exists meetings_update on meetings;
create policy meetings_update on meetings for update to authenticated using (is_coach() or (created_by = auth.uid() and is_recorder())) with check (is_coach() or (created_by = auth.uid() and is_recorder()));
drop policy if exists meetings_delete on meetings;
create policy meetings_delete on meetings for delete to authenticated using (is_coach() or (created_by = auth.uid() and is_recorder()));

-- ===== テスト: 問題は監督が作る。結果は全員が見られる =====
create table if not exists quiz_questions (
  id bigint generated always as identity primary key,
  created_by uuid not null default auth.uid() references profiles,
  created_at timestamptz not null default now(),
  level text not null check (level in ('ルール', 'シチュエーション')),
  question text not null,
  choices text not null,                 -- 1行に1つ
  answer int not null check (answer >= 1),
  explanation text
);
alter table quiz_questions enable row level security;
drop policy if exists quiz_read on quiz_questions;
create policy quiz_read on quiz_questions for select to authenticated using (true);
drop policy if exists quiz_write on quiz_questions;
create policy quiz_write on quiz_questions for all to authenticated using (is_coach()) with check (is_coach());

create table if not exists tests (
  id bigint generated always as identity primary key,
  created_by uuid not null default auth.uid() references profiles,
  created_at timestamptz not null default now(),
  taken_on date not null, title text not null,
  kind text check (kind in ('ルール', 'シチュエーション')),
  player_id uuid references profiles on delete set null,
  score numeric check (score between 0 and 100)
);
alter table tests enable row level security;
drop policy if exists tests_read on tests;
create policy tests_read on tests for select to authenticated using (true);
-- 選手は「自分の結果」だけ追加できる(点数は画面で採点。問題は全員が読めるので、ずるは完全には防げない。監督は消せる)
drop policy if exists tests_insert on tests;
create policy tests_insert on tests for insert to authenticated
  with check (created_by = auth.uid() and (is_coach() or player_id = auth.uid()));
drop policy if exists tests_write on tests;
create policy tests_write on tests for update to authenticated using (is_coach()) with check (is_coach());
drop policy if exists tests_delete on tests;
create policy tests_delete on tests for delete to authenticated using (is_coach());

-- イラスト問題(ライン判定など)の絵を、どれにするか。絵そのものはコードに固定(DB には自由な文字を入れさせない)
alter table quiz_questions add column if not exists diagram text;

-- ===== 体力テスト: 50m走・腹筋など。コーチが測って記録する(選手の自己申告ではない) =====
create table if not exists fitness_records (
  id bigint generated always as identity primary key,
  created_by uuid not null default auth.uid() references profiles,
  created_at timestamptz not null default now(),
  taken_on date not null,
  player_id uuid not null references profiles on delete cascade,
  kind text not null,
  value numeric not null,
  unit text,
  memo text
);
alter table fitness_records enable row level security;
drop policy if exists fitness_read on fitness_records;
create policy fitness_read on fitness_records for select to authenticated using (true);
drop policy if exists fitness_write on fitness_records;
create policy fitness_write on fitness_records for all to authenticated using (is_coach()) with check (is_coach());

-- ===== 画像・ファイルの置き場(非公開。ログインした人だけ) =====
insert into storage.buckets (id, name, public) values ('uploads', 'uploads', false) on conflict (id) do nothing;
drop policy if exists uploads_read on storage.objects;
create policy uploads_read on storage.objects for select to authenticated using (bucket_id = 'uploads');
drop policy if exists uploads_insert on storage.objects;
create policy uploads_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists uploads_delete on storage.objects;
create policy uploads_delete on storage.objects for delete to authenticated
  using (bucket_id = 'uploads' and ((storage.foldername(name))[1] = auth.uid()::text or is_coach()));

-- ===== API からの権限(明示する) =====
-- 新しい表に自動で権限を付けない設定でも動くように、必要な権限をここで渡す。
-- 画面(ログインした人 = authenticated)には、表の読み書きだけ。実際に何が見える・書けるかは、上の RLS が決める。
-- ログインしていない人(anon)には、何も渡さない。
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
-- 個人コードとログイン試行は、サーバー側の処理(service_role)だけが触る。画面からは触れない
revoke all on login_codes, login_attempts from authenticated, anon;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- ===== 内部用の関数は、外から呼べないようにする =====
-- Supabase は新しい関数に、ログインしていない人(anon)も含めて実行権限を自動で付ける。
-- 判定用の3つは、権限の判定(RLS)の中で使うので、ログインした人にだけ残す。
-- 役割を守る仕組み(トリガー用)の3つは、トリガーとして動くだけでよいので、誰にも渡さない。
revoke execute on function is_coach(), is_recorder(), my_team(), handle_new_user(), profiles_guard(), goals_guard() from public, anon;
revoke execute on function handle_new_user(), profiles_guard(), goals_guard() from authenticated;
grant execute on function is_coach(), is_recorder(), my_team() to authenticated, service_role;

-- 大会の結果PDF(公式のURLと、こちらで保存した写し)。写しは非公開のバケット results に置き、コーチだけが開ける
create table if not exists public.result_sources (
  id bigint generated always as identity primary key,
  tournament text not null,
  title text not null,
  url text not null,
  file_path text,
  created_at timestamptz not null default now(),
  unique (tournament, url)
);
alter table public.result_sources enable row level security;
drop policy if exists result_sources_read on public.result_sources;
create policy result_sources_read on public.result_sources for select to authenticated using (true);
drop policy if exists result_sources_write on public.result_sources;
create policy result_sources_write on public.result_sources for all to authenticated using (public.is_coach()) with check (public.is_coach());
grant select on public.result_sources to authenticated;
grant insert, update, delete on public.result_sources to authenticated;
grant all on public.result_sources to service_role;
insert into storage.buckets (id, name, public) values ('results','results',false) on conflict (id) do nothing;
drop policy if exists results_read on storage.objects;
create policy results_read on storage.objects for select to authenticated using (bucket_id = 'results' and public.is_coach());
drop policy if exists results_delete on storage.objects;
create policy results_delete on storage.objects for delete to authenticated using (bucket_id = 'results' and public.is_coach());

-- 動画: 撮影日(練習動画の日付)
alter table videos add column if not exists recorded_on date;

-- 予定: コーチだけに見える予定(打ち合わせなど)。選手には、データベースの側で見えなくする
alter table events add column if not exists coach_only boolean not null default false;
drop policy if exists events_read on events;
create policy events_read on events for select to authenticated using (not coach_only or is_coach());

-- ===== 自主トレ報告: コーチが選択肢を用意し、選手が毎日ボタンで「やった」を記録する。みんなで見えるのは、競争心でチームを活性化させるため(本人の報告だけで、動画などは扱わない) =====
create table if not exists training_options (
  id bigint generated always as identity primary key,
  label text not null,
  created_at timestamptz not null default now()
);
alter table training_options enable row level security;
drop policy if exists training_options_read on training_options;
create policy training_options_read on training_options for select to authenticated using (true);
drop policy if exists training_options_write on training_options;
drop policy if exists training_options_insert on training_options;
create policy training_options_insert on training_options for insert to authenticated with check (true); -- 選手も、自分でやったメニューを追加できる(チーム全員の選択肢に入る)
drop policy if exists training_options_modify on training_options;
create policy training_options_modify on training_options for update to authenticated using (is_coach()) with check (is_coach());
drop policy if exists training_options_delete on training_options;
create policy training_options_delete on training_options for delete to authenticated using (is_coach());

create table if not exists training_logs (
  id bigint generated always as identity primary key,
  player_id uuid not null default auth.uid() references profiles on delete cascade,
  option_id bigint not null references training_options on delete restrict, -- 記録のある選択肢は消せない(過去の記録を壊さないため)
  done_on date not null,
  count integer not null default 0 check (count >= 0), -- その日・その選択肢を何回やったか
  memo text, -- その日・その選択肢だけのひとこと(本人とコーチの振り返りメモとは別)
  created_at timestamptz not null default now(),
  unique (player_id, option_id, done_on)
);
alter table training_logs enable row level security;
drop policy if exists training_logs_read on training_logs;
create policy training_logs_read on training_logs for select to authenticated using (true);
drop policy if exists training_logs_write on training_logs;
create policy training_logs_write on training_logs for all to authenticated using (player_id = auth.uid() or is_coach()) with check (player_id = auth.uid() or is_coach());

-- ===== 大会会場での、その場のライブスコア =====
-- 書けるのはコーチ・記録係だけ(会場で保護者がスコアを付けるときは、記録係のコードを使う)。見るのは全員
-- セット・試合の終わりは自動判定しない(大会ごとにルールが違うため)。スコアラーが自分の判断で押す
create table if not exists live_matches (
  id bigint generated always as identity primary key,
  created_by uuid not null default auth.uid() references profiles,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  player_id uuid references profiles on delete set null,
  partner_id uuid references profiles on delete set null, -- ダブルスのペア
  match_type text not null default 'シングルス' check (match_type in ('シングルス', 'ダブルス')),
  opponent text, opponent_school text,
  slot text check (slot is null or slot in ('S1', 'S2', 'S3', 'D1', 'D2')),
  tournament text,
  no_ad boolean not null default false, -- ノーアド方式(デュースから次の1本で決着)かどうか。大会ごとに違うので、試合ごとに選ぶ
  sets jsonb not null default '[]',      -- 終わったセットのゲーム数。例: [{"us":6,"them":4}]
  cur_us smallint not null default 0, cur_them smallint not null default 0, -- 今のセットのゲーム数
  pts_us smallint not null default 0, pts_them smallint not null default 0, -- 今のゲームの得点(内部カウント。画面には0/15/30/40で出す)
  tiebreak boolean not null default false, -- 今のゲームがタイブレークかどうか(スコアラーが切り替える)
  status text not null default 'in_progress' check (status in ('in_progress', 'finished')),
  winner text check (winner is null or winner in ('us', 'them'))
);
-- サーブと、ポイントの決まり方(あとから足した列)
alter table live_matches add column if not exists server text check (server in ('us', 'them')); -- 今のゲームを最初にサーブした側。未定は null
alter table live_matches add column if not exists points jsonb not null default '[]'; -- 1ポイントごとの記録。例: [{"w":"us","how":"winner","shot":"フォア","sv":"us","set":1}]
-- だれが記録しているか。recorder は画面に出す名前(自由に書ける。アカウントのない人が手伝うこともあるため)、
-- recorder_id は点を入れるボタンを大きく出す人。交代すると両方変わる。空なら、始めた人(created_by)とみなす
alter table live_matches add column if not exists recorder text;
alter table live_matches add column if not exists recorder_id uuid default auth.uid() references profiles on delete set null;
alter table live_matches enable row level security;
drop policy if exists live_matches_read on live_matches;
create policy live_matches_read on live_matches for select to authenticated using (true);
drop policy if exists live_matches_write on live_matches;
create policy live_matches_write on live_matches for all to authenticated using (is_coach() or is_recorder()) with check (is_coach() or is_recorder());
-- このテーブルは、schema.sql を最初から流す前提の下の一括 grant より後に作ったので、ここでも明示しておく(無くても動くが、保険)
grant select, insert, update, delete on public.live_matches to authenticated;

-- ライブスコアの設定。いつも1行だけ(id = 1)。行がなければ、画面は最初の状態(logic.js の SHOTS)を使う
create table if not exists live_settings (
  id smallint primary key default 1 check (id = 1),
  shots text[] not null check (cardinality(shots) between 1 and 20) -- 選べるショットの種類。並びも、この順
);
alter table live_settings enable row level security;
drop policy if exists live_settings_read on live_settings;
create policy live_settings_read on live_settings for select to authenticated using (true);
drop policy if exists live_settings_insert on live_settings;
create policy live_settings_insert on live_settings for insert to authenticated with check (is_coach());
drop policy if exists live_settings_update on live_settings;
create policy live_settings_update on live_settings for update to authenticated using (is_coach()) with check (is_coach());
grant select, insert, update on public.live_settings to authenticated;

-- ===== メニューの表示・非表示: 変えられるのは管理者(is_director。森下)だけ。読むのは全員 =====
-- いつも1行だけ(id = 1)。行がなければ、画面は最初の状態(logic.js の HIDDEN_DEFAULT)を使う。隠すだけで、記録は消さない
create or replace function is_director() returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'coach' and is_director and active);
$$;
create table if not exists app_settings (
  id smallint primary key default 1 check (id = 1),
  hidden text[] not null check (cardinality(hidden) <= 20) -- 隠す画面の名前(app.js の SECTIONS の鍵)
);
alter table app_settings enable row level security;
drop policy if exists app_settings_read on app_settings;
create policy app_settings_read on app_settings for select to authenticated using (true);
drop policy if exists app_settings_insert on app_settings;
create policy app_settings_insert on app_settings for insert to authenticated with check (is_director());
drop policy if exists app_settings_update on app_settings;
create policy app_settings_update on app_settings for update to authenticated using (is_director()) with check (is_director());
grant select, insert, update on public.app_settings to authenticated;
