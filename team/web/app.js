// テニスチーム管理: 画面の組み立て。
// 追加・編集フォームは SECTIONS の設定から作る(新しい項目は設定を足すだけ)。
// 外から来た文字列は必ず textContent で入れる(innerHTML は使わない)。
// 権限: coach(コーチ) / recorder(記録係の選手) / player(選手)。本当の制限はデータベース側(RLS)が行い、
// ここの絞り込みは「見せない・出さない」ための画面側の補助。
'use strict';

// ログイン情報は、この端末(ブラウザ)に保存して、期限が来たら自動で更新する = 一度入ったら、端末が覚えている
const sb = window.supabase.createClient(window.TEAM_CONFIG.SUPABASE_URL, window.TEAM_CONFIG.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
const $ = (id) => document.getElementById(id);
// 立ち上げ画面: 一瞬で消えると素っ気ないので、最低でも少し(0.5秒)は見せてから消す
const splashStart = Date.now();
function hideSplash() { setTimeout(() => $('splash')?.classList.add('hide'), Math.max(0, 500 - (Date.now() - splashStart))); }

// field.type: text / textarea / date / month / number / url / select(options) / player / team / teams(複数) / bool / file
// add: 追加できる役割(省略 = 全員)。private: 本人とコーチだけが見られる。
const RANK_ENABLED = false; // 「ランク」の仕組みを使うかどうか、まだ決まっていないので、いったん非表示(true に戻せば、入力欄・バッジ・ランク画面が戻る)
const SECTIONS = {
  players: { label: '選手', table: 'profiles', title: 'name', order: ['rank_order', true], noAdd: true, noDelete: true, fields: [
    { key: 'name', label: '名前', type: 'text', required: true },
    { key: 'kana', label: 'ふりがな(あいうえお順に並べるため)', type: 'text', coachOnly: true },
    { key: 'full_name', label: 'フルネーム(大会結果の自動取り込みで、PDFの名前と正確に照合するために使う。未入力でもよい)', type: 'text', coachOnly: true },
    { key: 'bio', label: '自己紹介・プレースタイル', type: 'textarea' },
    { key: 'avatar_path', label: 'アイコン写真(好きな写真でOK)', type: 'file', accept: 'image/*' },
    ...(RANK_ENABLED ? [
      { key: 'rank_label', label: 'ランク(例: S, A, B)', type: 'text', coachOnly: true },
      { key: 'rank_order', label: 'ランク順(小さいほど上位)', type: 'number', coachOnly: true }] : []),
    { key: 'team_id', label: 'チーム', type: 'team', coachOnly: true },
    { key: 'role', label: '役割(記録係にするとライブスコアを付けられる)', type: 'select', options: ['player', 'recorder'], names: ['選手', '記録係'], coachOnly: true, noBlank: true }] },
  matches: { label: '試合記録', table: 'matches', title: 'opponent', order: ['played_on', false], add: ['coach'], fab: '＋ 試合を記録', fields: [
    { key: 'played_on', label: '日付', type: 'date', required: true },
    { key: 'match_type', label: '種別', type: 'select', options: ['シングルス', 'ダブルス'], noBlank: true },
    { key: 'player_id', label: '選手1', type: 'player' },
    { key: 'partner_id', label: '選手2(ダブルスのとき)', type: 'player' },
    { key: 'opponent', label: '対戦相手(ペアは「・」でつなぐ)', type: 'text', required: true },
    { key: 'opponent_school', label: '対戦校', type: 'text' },
    { key: 'format', label: '区分', type: 'select', options: ['団体戦', '個人戦'] },
    { key: 'slot', label: '何番手(団体戦のとき)', type: 'select', options: ['S1', 'S2', 'S3', 'D1', 'D2'] },
    { key: 'tournament', label: '大会・試合名', type: 'text' },
    { key: 'score', label: 'スコア(例: 6-4, 3-6, 7-5)', type: 'text' },
    { key: 'result', label: '結果', type: 'select', options: ['勝', '負', '引分'] },
    { key: 'practice', label: '練習試合(チェックなしは公式戦)', type: 'bool' },
    { key: 'memo', label: '反省・メモ', type: 'textarea' },
    { key: 'file_path', label: '画像・ファイル(スコア表の写真など)', type: 'file' }] },
  announcements: { label: 'お知らせ', table: 'announcements', title: 'body', order: ['created_at', false], icon: '📣', hint: 'みんなで書き込める掲示板', fab: '＋ 書き込む', fields: [
    { key: 'body', label: '内容(URLも貼れます)', type: 'textarea', required: true },
    { key: 'team_ids', label: '送り先(選ばないと全員)', type: 'teams', coachOnly: true },
    { key: 'pinned', label: 'ホームの一番上に固定する', type: 'bool', coachOnly: true }] },
  events: { label: '予定', menu: '予定・お知らせ', menuHint: '練習と大会・出欠・掲示板', table: 'events', title: 'title', order: ['starts_on', true], add: ['coach'], icon: '📅', hint: '練習と大会・出欠', fab: '＋ 予定を追加', fields: [
    { key: 'title', label: '予定の名前', type: 'text', required: true },
    { key: 'kind', label: '種類', type: 'select', options: ['練習', '大会'] },
    { key: 'starts_on', label: '日付', type: 'date' },
    { key: 'coach_only', label: 'コーチだけに見せる(打ち合わせなど。選手には見えません)', type: 'bool' },
    { key: 'team_ids', label: '出欠の対象チーム(選ばないと全員。コーチだけの予定でなければ、予定は全員に見えます)', type: 'teams' },
    { key: 'place', label: '場所', type: 'text' },
    { key: 'url', label: 'URL', type: 'url' },
    { key: 'memo', label: 'メモ', type: 'textarea' }] },
  news: { label: 'ニュース', table: 'news', title: 'title', order: ['created_at', false], approval: true, icon: '📰', hint: 'テニスの話題', fab: '＋ ニュースを追加', fields: [
    { key: 'title', label: 'タイトル', type: 'text', required: true },
    { key: 'url', label: 'URL', type: 'url' },
    { key: 'source', label: '出どころ', type: 'text' },
    { key: 'image_path', label: '写真(小さく出ます。任意)', type: 'file', accept: 'image/*' },
    { key: 'memo', label: 'ひとこと', type: 'textarea' }] },
  videos: { label: '動画', table: 'videos', title: 'title', order: ['created_at', false], approval: true, icon: '🎬', hint: '練習動画・参考動画', fab: '＋ 動画を追加', fields: [
    { key: 'title', label: 'タイトル', type: 'text', required: true },
    { key: 'url', label: 'YouTube のリンク(「限定公開」で上げたもの)', type: 'url' },
    { key: 'recorded_on', label: '撮影日', type: 'date' },
    { key: 'tags', label: 'タグ(例: サーブ, 長瀬, 試合)', type: 'text' },
    { key: 'memo', label: 'ポイント', type: 'textarea' }] },
  notes: { label: 'テニスノート', table: 'notes', title: 'title', order: ['noted_on', false], private: true, icon: '📝', hint: 'ノートと月の目標(自分とコーチだけ)', fab: '＋ ノートを書く', fields: [
    { key: 'noted_on', label: '日付', type: 'date' },
    { key: 'title', label: 'タイトル', type: 'text', required: true },
    { key: 'body', label: '内容', type: 'textarea' },
    { key: 'shared', label: 'コーチに見せる(提出する)', type: 'bool' }] },
  goals: { label: '目標', table: 'goals', title: 'month', order: ['month', false], private: true, selfField: 'player_id', icon: '🎯', hint: '月の目標とふりかえり', fab: '＋ 今月の目標', fields: [
    { key: 'month', label: '月', type: 'month', required: true },
    { key: 'player_id', label: '選手', type: 'player', coachOnly: true },
    { key: 'goal', label: '今月の目標(1つだけ)', type: 'textarea', required: true },
    { key: 'reflection', label: '月末のふりかえり', type: 'textarea' },
    { key: 'coach_comment', label: 'コーチからのコメント', type: 'textarea', coachOnly: true }] },
  meetings: { label: 'ミーティング', table: 'meetings', title: 'title', order: ['held_on', false], add: ['coach', 'recorder'], icon: '💬', hint: '話し合いの記録', fab: '＋ 記録を追加', fields: [
    { key: 'held_on', label: '日付', type: 'date', required: true },
    { key: 'title', label: 'テーマ', type: 'text', required: true },
    { key: 'body', label: '内容', type: 'textarea' },
    { key: 'decisions', label: '決まったこと', type: 'textarea' }] },
  tests: { label: 'テニステスト', table: 'tests', title: 'title', order: ['taken_on', false], noAdd: true, icon: '✅', hint: 'ルールと判断力・問題づくり', fields: [
    { key: 'taken_on', label: '実施日', type: 'date', required: true },
    { key: 'title', label: 'テスト名', type: 'text', required: true },
    { key: 'kind', label: '種類', type: 'select', options: ['ルール', 'シチュエーション'] },
    { key: 'player_id', label: '選手', type: 'player' },
    { key: 'score', label: '点数', type: 'number' }] },
  fitness: { label: '体力テスト', table: 'fitness_records', title: 'kind', order: ['taken_on', false], add: ['coach'], icon: '💪', hint: '50m走・腹筋など', fab: '＋ 記録を追加', fields: [
    { key: 'taken_on', label: '実施日', type: 'date', required: true },
    { key: 'player_id', label: '選手', type: 'player', required: true },
    { key: 'kind', label: '種目(例: 50m走、腹筋、反復横跳び)', type: 'text', required: true },
    { key: 'value', label: '記録(数値)', type: 'number', required: true },
    { key: 'unit', label: '単位(秒、回、cmなど)', type: 'text' },
    { key: 'memo', label: 'メモ', type: 'textarea' }] },
  live: { label: 'ライブスコア', custom: true, table: 'live_matches', title: 'opponent', add: ['coach', 'recorder'], icon: '🔴', hint: '大会会場で、その場のスコア', fab: '＋ 試合を始める', fields: [
    { key: 'recorder', label: '記録者', type: 'text', defaultMe: true },
    { key: 'match_type', label: '種別', type: 'select', options: ['シングルス', 'ダブルス'], noBlank: true },
    { key: 'player_id', label: '選手1', type: 'player', required: true },
    { key: 'partner_id', label: '選手2(ダブルスのとき)', type: 'player' },
    { key: 'opponent', label: '対戦相手(分からなければ空欄。あとで入れられます)', type: 'text' },
    { key: 'opponent_school', label: '対戦校', type: 'text' },
    { key: 'slot', label: '何番手(団体戦のとき)', type: 'select', options: ['S1', 'S2', 'S3', 'D1', 'D2'] },
    { key: 'tournament', label: '大会・試合名', type: 'text' },
    { key: 'no_ad', label: 'ノーアド方式(デュースから次の1本で決着)', type: 'bool' }] },
  account: { label: 'アカウント', custom: true, noAdd: true, coachOnly: true, icon: '🔑', hint: 'パスワードの設定' },
  training: { label: 'トレーニング', custom: true, noAdd: true, icon: '🏋️', hint: '自主トレの記録' },
  training_options: { label: '自主トレのメニュー', table: 'training_options', title: 'label', order: ['id', true], noDelete: false, fields: [
    { key: 'label', label: '内容(例: 腹筋50回、ランニング20分)', type: 'text', required: true }] },
  quiz: { label: '問題づくり', table: 'quiz_questions', title: 'question', order: ['created_at', false], add: ['coach'], icon: '🧠', hint: 'テストの問題', coachOnly: true, fab: '＋ 問題を追加', fields: [
    { key: 'level', label: '種類', type: 'select', options: ['ルール', 'シチュエーション'], noBlank: true },
    { key: 'question', label: '問題文(シチュエーション問題は状況も書く)', type: 'textarea', required: true },
    { key: 'choices', label: '選択肢(1行に1つ)', type: 'textarea', required: true },
    { key: 'answer', label: '正解の番号(1つ目なら 1)', type: 'number', required: true },
    { key: 'diagram', label: 'イラスト(ライン判定の問題のとき)', type: 'select', noBlank: true, options: ['', 'in_line', 'in_edge', 'out_edge', 'out_gap'], names: ['なし', 'ライン上(真ん中)', 'ラインぎわ(かかっている)', 'ラインの少し外', 'ラインから離れている'] },
    { key: 'explanation', label: '解説', type: 'textarea' }] },
};
// どの画面を隠すかは、管理者がメニューの「⚙ メニューの表示」で選ぶ(app_settings。記録は消えない)
const hidden = (key) => window.TeamLogic.isHidden(state.hidden, key);
const IN_MENU = ['announcements', 'goals']; // メニューには出さず、「予定・お知らせ」「テニスノート」の中で切り替える画面
const MENU = ['live', 'training', 'events', 'news', 'videos', 'notes', 'meetings', 'tests', 'account'];
const TABS = [
  ['home', 'ホーム', 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10'],
  ['matches', '試合', 'M12 3a9 9 0 100 18 9 9 0 000-18zM4 8c4 1 6 4 6 8M20 16c-4-1-6-4-6-8'],
  ['players', '選手', 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6'],
  ...(RANK_ENABLED ? [['ranking', 'ランク', 'M5 21V11h4v10M10 21V4h4v17M15 21v-7h4v7']] : []),
  ['menu', 'メニュー', 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'],
];

// ライブスコアの「元に戻す」の控え。アプリを開き直しても戻れるように、この端末に残す(読めない・書けないときは、開いている間だけ)
function loadLiveUndo() { try { return JSON.parse(localStorage.getItem('liveUndo')) || {}; } catch { return {}; } }
const state = { me: null, players: [], teams: [], filter: 'all', token: 0, quiz: null, shown: null, flash: null, importNote: null, liveUndo: loadLiveUndo(), liveFault: null, liveShots: null, hidden: window.TeamLogic.cleanHidden(null) };
const role = () => state.me?.role;
const isCoach = () => role() === 'coach';
const canAdd = (sec) => !!sec && !sec.noAdd && (!sec.add || sec.add.includes(role()));
const NS = 'http://www.w3.org/2000/svg';

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n[k] = v;
  }
  for (const c of kids.flat()) if (c != null) n.append(c);
  return n;
}
const txt = (t) => document.createTextNode(String(t));
const safeUrl = (u) => /^https?:\/\//i.test(u || '') ? u : null;
const playerOf = (id) => state.players.find((p) => p.id === id);
const involves = (m, id) => m.player_id === id || m.partner_id === id; // その人の試合(ダブルスは、ペアの人も)
const members = () => state.players.filter((p) => p.role !== 'coach' && p.active !== false); // 在籍中の選手(コーチ・退部者は除く)
const teamName = (id) => state.teams.find((t) => t.id === id)?.name || '';
const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const todayJst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const dayNum = (s) => Date.parse(s.slice(0, 10) + 'T00:00:00Z') / 864e5;
function fmtDate(s) { if (!s) return ''; const d = new Date(s.slice(0, 10) + 'T00:00:00Z'); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${'日月火水木金土'[d.getUTCDay()]})`; }
const chip = (t, cls) => el('span', { class: 'chip ' + (cls || ''), textContent: t });
const linkText = (text) => { // 本文中の http(s) のURLだけをリンクにする(それ以外は文字のまま)
  const f = document.createDocumentFragment();
  for (const part of String(text).split(/(https?:\/\/[^\s]+)/g)) f.append(/^https?:\/\//.test(part) ? el('a', { href: part, target: '_blank', rel: 'noopener', textContent: part }) : txt(part));
  return f;
};
const roleName = { coach: 'コーチ', recorder: '記録係', player: '選手' };
function avatar(p, size) {
  const n = (p?.name || '?').trim(), cls = 'avatar c' + (hash(p?.id || n) % 6) + (size ? ' ' + size : '');
  const a = el('span', { class: cls, textContent: [...n][0] || '?' });
  if (p?.avatar_path) sb.storage.from('uploads').createSignedUrl(p.avatar_path, 3600).then(({ data }) => {
    if (data?.signedUrl) { a.textContent = ''; a.append(el('img', { src: data.signedUrl, alt: '', loading: 'lazy' })); }
  });
  return a;
}
function link(url, label) { return safeUrl(url) ? el('a', { href: url, target: '_blank', rel: 'noopener', textContent: label || url }) : null; }

// 試合の集計: 勝ち・負け・勝率・直近5試合
// 新しい順。同じ日の試合は、あとに記録したもの(勝ち進んだ先の試合)を上にする
const newestFirst = (ms) => ms.slice().sort((a, b) => (a.played_on === b.played_on ? b.id - a.id : a.played_on < b.played_on ? 1 : -1));
function stats(ms) {
  const done = newestFirst(ms.filter((m) => m.result));
  const w = done.filter((m) => m.result === '勝').length, l = done.filter((m) => m.result === '負').length;
  return { w, l, n: done.length, rate: done.length ? Math.round((w / done.length) * 100) : null, form: done.slice(0, 5).map((m) => m.result) };
}
function dots(form) {
  return el('div', { class: 'dots' }, form.map((r) => el('span', { class: 'dot ' + (r === '勝' ? 'w' : r === '負' ? 'l' : 'd'), textContent: r === '引分' ? '△' : r })));
}
function ring(pct, size = 88) {
  const r = 34, c = 2 * Math.PI * r, s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 80 80'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('class', 'ring');
  const mk = (tag, attrs) => { const x = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) x.setAttribute(k, v); return x; };
  s.append(mk('circle', { cx: 40, cy: 40, r, class: 'ring-bg' }),
    mk('circle', { cx: 40, cy: 40, r, class: 'ring-fg', 'stroke-dasharray': `${(c * (pct || 0)) / 100} ${c}`, transform: 'rotate(-90 40 40)' }));
  const t = mk('text', { x: 40, y: 47, 'text-anchor': 'middle', class: 'ring-t' }); t.textContent = pct == null ? '–' : pct + '%'; s.append(t);
  return s;
}
const empty = (icon, msg) => el('div', { class: 'empty' }, el('b', { textContent: icon }), msg);
const q = (table, col, asc) => sb.from(table).select('*').order(col, { ascending: asc, nullsFirst: false });
// 本人とコーチだけが見られるもの(ノート・目標)を、画面側でも絞る
const visibleRows = (sec, rows) => {
  if (sec.private && !isCoach()) return rows.filter((r) => r.created_by === state.me.id || r.player_id === state.me.id);
  // 選手が共有したものは、コーチが承認するまで本人とコーチだけが見られる
  if (sec.approval && !isCoach()) return rows.filter((r) => r.approved || r.created_by === state.me.id);
  return rows;
};

// パスワード欄: ふだんは隠す。目のアイコンを押すと見える、もう一度押すと隠れる
function passwordField(id, autocomplete, placeholder) {
  const input = el('input', { type: 'password', id, autocomplete, placeholder: placeholder || '', autocapitalize: 'none', spellcheck: false });
  input.setAttribute('autocorrect', 'off');
  const eye = '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>';
  const icon = (shown) => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = eye + (shown ? '<path d="M3 3l18 18"/>' : ''); return s; }; // 固定の図形だけ
  const btn = el('button', { class: 'pwbtn', type: 'button', title: 'パスワードを表示する' });
  const set = (shown) => {
    input.type = shown ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(shown));
    btn.setAttribute('aria-label', shown ? 'パスワードを隠す' : 'パスワードを表示する');
    btn.title = shown ? 'パスワードを隠す' : 'パスワードを表示する';
    btn.replaceChildren(icon(shown));
  };
  btn.addEventListener('click', () => set(input.type === 'password'));
  set(false);
  return { wrap: el('div', { class: 'pwwrap' }, input, btn), input };
}

// ---------- ログイン(コーチが渡した個人コード) ----------
function showLogin(message) {
  state.shown = null;
  $('nav').hidden = true; $('logout').hidden = true; $('fab').hidden = true; $('title').textContent = '';
  const code = el('input', { type: 'text', id: 'code', placeholder: 'コーチからもらったコード', autocomplete: 'off', autocapitalize: 'characters', maxLength: 24, spellcheck: false, lang: 'en', inputMode: 'text' });
  const msg = el('p', { class: 'msg', textContent: message || '' });
  const btn = el('button', { class: 'btn ball', textContent: '入る', onclick: async () => {
    msg.textContent = '確認中…';
    // コード → サーバー側の処理(Edge Function)が本人を確かめて、ログイン用の情報を返す
    const { data, error } = await sb.functions.invoke('code-login', { body: { code: code.value.normalize('NFKC').trim().toUpperCase() } });
    if (error || !data?.access_token) { msg.textContent = 'コードが違うか、使えなくなっています。コーチに聞いてください。'; return; }
    await sb.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
    start();
  } });
  $('main').replaceChildren(el('div', { class: 'login' }, el('img', { class: 'login-logo', src: 'logo.jpg', alt: 'LTA' }), el('h2', { textContent: 'LTA に入る' }), el('p', { class: 'login-name', textContent: 'レゼルテニスアカデミー' }),
    el('p', { class: 'muted', textContent: 'メンバー専用です。選手は、コーチからLINEで届いたコードを入れてください。1回入れると、このスマホが覚えてくれます。' }),
    code, el('div', { class: 'actions' }, btn), msg, el('button', { class: 'ghost', type: 'button', textContent: 'コーチはこちら(メールとパスワード)', onclick: () => showCoachLogin() })));
}
// コーチ: メールアドレスとパスワードで入る。1回入れば、この端末が覚える(メールを見に行かなくてよい)
function showCoachLogin(message) {
  const email = el('input', { type: 'email', id: 'email', placeholder: 'メールアドレス', autocomplete: 'username', autocapitalize: 'none' });
  const pf = passwordField('password', 'current-password', 'パスワード'), pw = pf.input;
  const msg = el('p', { class: 'msg', textContent: message || '' });
  const login = async (e) => {
    e?.preventDefault(); msg.textContent = '確認中…';
    const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
    if (error) { msg.textContent = 'メールアドレスかパスワードが違います。'; return; }
    start();
  };
  const form = el('form', { onsubmit: login }, email, pf.wrap, el('div', { class: 'actions' }, el('button', { class: 'btn ball', type: 'submit', textContent: 'ログイン' })), msg);
  $('main').replaceChildren(el('div', { class: 'login' }, el('h2', { textContent: 'コーチログイン' }),
    el('p', { class: 'muted', textContent: '1回入れば、この端末が覚えてくれます。' }), form,
    el('button', { class: 'ghost', type: 'button', textContent: 'パスワードを忘れた・はじめて入る(メールのリンクで入る)', onclick: () => showMagicLink() }),
    el('button', { class: 'ghost', type: 'button', textContent: '← コードで入る(選手)', onclick: () => showLogin() })));
}
// 予備: メールのリンクで入る(パスワードを忘れたとき・最初の1回)。shouldCreateUser:false … 登録済みのアドレス以外は入れない
function showMagicLink() {
  const email = el('input', { type: 'email', id: 'email', placeholder: 'メールアドレス', autocomplete: 'email' }), msg = el('p', { class: 'msg' });
  const btn = el('button', { class: 'btn ball', textContent: 'ログイン用リンクを送る', onclick: async () => {
    msg.textContent = '送信中…';
    const { error } = await sb.auth.signInWithOtp({ email: email.value.trim(), options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname } });
    msg.textContent = error ? '送れませんでした。登録されたメールアドレスか確認してください。' : 'メールを送りました。届いたリンクを開いてください。入ったら「メニュー → アカウント」で、パスワードを決められます。';
  } });
  $('main').replaceChildren(el('div', { class: 'login' }, el('h2', { textContent: 'メールのリンクで入る' }), email, el('div', { class: 'actions' }, btn), msg,
    el('button', { class: 'ghost', type: 'button', textContent: '← パスワードで入る', onclick: () => showCoachLogin() })));
}

// ---------- 追加・編集(下から出る画面) ----------
function closeSheet() { $('sheet').hidden = true; $('sheet').replaceChildren(); }
function showSheet(title, ...kids) {
  $('sheet').replaceChildren(el('div', { class: 'sheet-body' }, el('div', { class: 'sheet-head' }, el('h2', { textContent: title }), el('button', { class: 'ghost', textContent: '閉じる', onclick: closeSheet })), ...kids));
  $('sheet').hidden = false;
}
function openSheet(sec, row, presets) {
  const form = el('form'), inputs = {}, getters = {};
  for (const f of sec.fields) {
    if (f.coachOnly && !isCoach()) continue;
    if ((f.key === 'role' || f.key === 'rank_label' || f.key === 'rank_order') && row?.role === 'coach') continue; // コーチには、役割もランクもない
    const opts = (list, val, name, blank) => [blank === false ? null : el('option', { value: '', textContent: '—' }), list.map((x, i) => el('option', { value: val(x, i), textContent: name(x, i) }))];
    let input;
    if (f.type === 'textarea') input = el('textarea');
    else if (f.type === 'select') input = el('select', {}, ...opts(f.options, (x) => x, (x, i) => f.names?.[i] || x, f.noBlank ? false : true));
    else if (f.type === 'player') input = el('select', {}, ...opts(state.players, (p) => p.id, (p) => p.name));
    else if (f.type === 'team') input = el('select', {}, ...opts(state.teams, (t) => t.id, (t) => t.name));
    else if (f.type === 'file') input = el('input', { type: 'file', accept: f.accept || 'image/*,.pdf,.csv,.xlsx,.docx' });
    else if (f.type === 'teams') {
      const boxes = state.teams.map((t) => el('input', { type: 'checkbox', value: t.id, checked: !!row?.team_ids?.includes(t.id) }));
      getters[f.key] = () => boxes.filter((b) => b.checked).map((b) => Number(b.value));
      form.append(el('label', { textContent: f.label }), el('div', { class: 'checks' }, state.teams.map((t, i) => el('label', { class: 'check' }, boxes[i], txt(t.name)))));
      continue;
    } else if (f.type === 'bool') {
      const cb = el('input', { type: 'checkbox', checked: !!row?.[f.key] }); getters[f.key] = () => cb.checked;
      form.append(el('label', { class: 'check' }, cb, txt(f.label))); continue;
    } else input = el('input', { type: { url: 'url', number: 'number', date: 'date', month: 'month' }[f.type] || 'text', step: f.type === 'number' ? 'any' : undefined });
    if (f.type !== 'file' && row && row[f.key] != null) input.value = row[f.key];
    else if (!row && presets && presets[f.key] != null) input.value = presets[f.key]; // 選手のページから開いたときなど、あらかじめ選手を決めておく
    else if (!row && f.type === 'player' && f.key !== 'partner_id' && state.me && !isCoach()) input.value = state.me.id; // コーチは、自分では出ないので、空から選ぶ
    else if (!row && f.defaultMe) input.value = state.me?.name || '';
    else if (!row && f.type === 'date') input.value = todayJst();
    else if (!row && f.type === 'month') input.value = todayJst().slice(0, 7);
    input.required = !!f.required; input.id = 'f-' + f.key; inputs[f.key] = input;
    form.append(el('label', { htmlFor: input.id, textContent: f.label }), input);
  }
  const msg = el('p', { class: 'msg' });
  const actions = el('div', { class: 'actions' }, el('button', { class: 'btn ball', type: 'submit', textContent: row ? '更新する' : sec.table === 'announcements' ? '送る' : '追加する' }));
  if (row && !sec.noDelete) actions.append(el('button', { class: 'btn danger', type: 'button', textContent: '削除', onclick: async () => {
    if (!confirm('削除しますか?')) return;
    const { error } = await sb.from(sec.table).delete().eq('id', row.id);
    if (error) msg.textContent = '削除できませんでした'; else { closeSheet(); render(); }
  } }));
  if (row && sec.table === 'profiles' && isCoach() && row.id === state.me.id) // 監督本人に、個人コードを出す(メールで入る方法も残る)。ほかのコーチは、コードだけで入る
    actions.append(el('button', { class: 'btn', type: 'button', textContent: '個人コードを発行', onclick: () => adminPlayer('issue_code', row, msg) }));
  if (row && sec.table === 'profiles' && isCoach() && row.id !== state.me.id) {
    // ほかのコーチのコードを発行・再発行できるのは、本人と監督だけ(選手のコードは、どのコーチでも出せる)
    if (row.role !== 'coach' || state.me.is_director)
      actions.append(el('button', { class: 'btn', type: 'button', textContent: 'コードを再発行', onclick: () => adminPlayer('reissue', row, msg) }));
    if (row.active !== false) actions.append(el('button', { class: 'btn danger', type: 'button', textContent: '退部にする', onclick: () => confirmRetire(sec, row) }));
  }
  form.append(msg, actions);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); msg.textContent = '保存中…';
    const payload = {};
    for (const f of sec.fields) {
      if (getters[f.key]) { payload[f.key] = getters[f.key](); continue; }
      const inp = inputs[f.key]; if (!inp) continue;
      if (f.type === 'file') {
        const file = inp.files[0]; if (!file) continue;
        if (file.size > 20 * 1024 * 1024) { msg.textContent = 'ファイルは20MBまでです'; return; }
        const path = `${state.me.id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
        const up = await sb.storage.from('uploads').upload(path, file);
        if (up.error) { msg.textContent = 'アップロードできませんでした'; return; }
        payload[f.key] = path;
      } else {
        payload[f.key] = inp.value === '' ? null : (f.type === 'number' || f.type === 'team') ? Number(inp.value) : inp.value;
        if (f.noBlank && payload[f.key] == null) delete payload[f.key];
      }
    }
    if (sec.table === 'matches') {
      if (payload.score) payload.score = window.TeamLogic.normalizeScore(payload.score); // 全角のスコアも、半角にそろえる
      if (!payload.player_id) { msg.textContent = '選手を選んでください'; return; }
      if (payload.match_type === 'ダブルス') {
        if (!payload.partner_id || payload.partner_id === payload.player_id) { msg.textContent = 'ダブルスは、選手2に、選手1とは別の人を選んでください'; return; }
      } else payload.partner_id = null; // シングルスに、ペアは付けない
    }
    if (sec.table === 'live_matches') { // 選手2は会場では空でもよい(試合記録にするときに入れる)が、同じ人とシングルスの選手2は止める
      if (payload.match_type !== 'ダブルス') payload.partner_id = null;
      else if (payload.partner_id === payload.player_id) { msg.textContent = '選手2に、選手1とは別の人を選んでください'; return; }
    }
    if (sec.selfField && !payload[sec.selfField]) payload[sec.selfField] = state.me.id; // 本人の分として保存する
    if (sec.approval) { if (!row) payload.approved = isCoach(); else if (!isCoach()) payload.approved = false; } // 選手の追加・編集は、コーチの承認待ちにする
    if (sec.table === 'quiz_questions') {
      const n = (payload.choices || '').split('\n').filter((x) => x.trim()).length;
      if (!(payload.answer >= 1 && payload.answer <= n)) { msg.textContent = `正解の番号は 1〜${n} にしてください`; return; }
    }
    const { error } = await (row ? sb.from(sec.table).update(payload).eq('id', row.id) : sb.from(sec.table).insert(payload));
    if (error) { msg.textContent = '保存できませんでした: ' + error.message; return; }
    closeSheet(); await loadRefs(); render();
  });
  showSheet((row ? '編集: ' : '追加: ') + sec.label, form);
}
// 発行したコードを1回だけ表示する(保存されるのはハッシュだけなので、あとからは見られない)
function showCode(name, code) {
  const copy = el('button', { class: 'btn', type: 'button', textContent: 'コピー', onclick: async () => {
    try { await navigator.clipboard.writeText(code); copy.textContent = 'コピーしました'; } catch (_) { copy.textContent = '長押しでコピーしてください'; }
  } });
  showSheet('コードができました', el('p', { class: 'muted', textContent: `${name} さんのコードです。この画面を閉じると二度と表示されません。LINEで本人だけに渡してください。` }),
    el('div', { class: 'code', textContent: code }), el('div', { class: 'actions' }, copy, el('button', { class: 'btn ball', type: 'button', textContent: '閉じる', onclick: () => { closeSheet(); render(); } })));
}
// コーチの仮のパスワードを1回だけ表示する(本人が、入ったあとに、自分のパスワードへ変える)
function showCredentials(name, email, password) {
  const text = (email ? `メールアドレス: ${email}\n` : '') + `仮のパスワード: ${password}`;
  const copy = el('button', { class: 'btn', type: 'button', textContent: 'コピー', onclick: async () => {
    try { await navigator.clipboard.writeText(text); copy.textContent = 'コピーしました'; } catch (_) { copy.textContent = '長押しでコピーしてください'; }
  } });
  showSheet('仮のパスワードができました', el('p', { class: 'muted', textContent: `${name} さんの分です。この画面を閉じると二度と表示されません。LINEで本人だけに渡してください。入ったら「メニュー → アカウント」で、自分のパスワードに変えてもらいます。` }),
    email ? el('p', { class: 'pre', style: 'font-weight:700', textContent: email }) : null,
    el('div', { class: 'code', style: 'font-size:22px;letter-spacing:.06em', textContent: password }),
    el('div', { class: 'actions' }, copy, el('button', { class: 'btn ball', type: 'button', textContent: '閉じる', onclick: () => { closeSheet(); render(); } })));
}
// コードの再発行・退部(コーチだけ。サーバー側の処理でもコーチかどうかを確かめる)
// 退部は取り消しにくい操作なので、ボタン→確認画面→実行、の2段階にする(押し間違い防止)
function confirmRetire(sec, row) {
  const confirmMsg = el('p', { class: 'msg' });
  showSheet('本当に退部にしますか?',
    el('p', {}, el('b', { textContent: row.name }), txt('さんを退部にします。')),
    el('p', { class: 'muted' }, txt('ログインできなくなります(今の端末も、最大1時間ほどで止まります)。試合などの記録は残り、コーチは見られます。')),
    confirmMsg,
    el('div', { class: 'actions' },
      el('button', { class: 'btn danger', type: 'button', textContent: 'はい、退部にする', onclick: () => adminPlayer('retire', row, confirmMsg) }),
      el('button', { class: 'ghost', type: 'button', textContent: 'キャンセル', onclick: () => openSheet(sec, row) })));
}
async function adminPlayer(action, p, msg) {
  msg.textContent = '処理中…';
  const { data, error } = await sb.functions.invoke('player-admin', { body: { action, player_id: p.id } });
  if (error) { msg.textContent = '実行できませんでした'; return; }
  await loadRefs();
  if ((action === 'reissue' || action === 'issue_code') && data?.code) showCode(p.name, data.code);
  else if (action === 'reissue' && data?.password) showCredentials(p.name, null, data.password); // コーチは、新しい仮のパスワード
  else { closeSheet(); render(); }
}
// ---------- 試合のまとめて記録(下書きの表) ----------
// 1行 = 1試合。保存を押すまでは、何も記録されない。途中で閉じても、下書きはこの端末に残る。
// ホワイトボードの写真・スプレッドシート・公式のPDFからの取り込みも、この表に「下書き」として入れる形にする(その前の土台)。
const DRAFT_KEY = 'ltaMatchDraft';
const loadDraft = () => { try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); return Array.isArray(d) && d.length ? d : null; } catch (_) { return null; } };
const saveDraft = (rows) => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(rows)); } catch (_) { /* 保存できなくても、入力は続けられる */ } };
const clearDraft = () => { try { localStorage.removeItem(DRAFT_KEY); } catch (_) { /* 何もしない */ } };

function openBatchMatches() {
  const L = window.TeamLogic, ps = members();
  const rows = loadDraft() || [L.blankMatchRow(todayJst())];
  const list = el('div'), msg = el('p', { class: 'msg' }), saveBtn = el('button', { class: 'btn ball', type: 'button' });
  const touch = () => { saveDraft(rows); saveBtn.textContent = `保存(${rows.length}件)`; };
  const field = (label, input, cls) => el('div', { class: cls || '' }, el('label', { textContent: label }), input);
  const draw = () => {
    list.replaceChildren(...rows.map((r, i) => {
      const bad = r._bad || [], card = el('div', { class: 'batch-row' + (bad.length ? ' bad' : '') });
      const mk = (key, type, extra = {}) => { const inp = el('input', { type, value: r[key] ?? '', ...extra }); inp.addEventListener('input', () => { r[key] = inp.value; touch(); }); return inp; };
      const pick = (key, list, blankLabel, extra = {}) => { // 選ぶ欄(list は [値, 表示] の配列)
        const sel = el('select', {}, el('option', { value: '', textContent: blankLabel }), list.map(([v, n]) => el('option', { value: v, textContent: n })));
        sel.value = r[key] || ''; sel.addEventListener('change', () => { r[key] = sel.value; touch(); }); return sel;
      };
      const people = ps.map((p) => [p.id, p.name]);
      const player = pick('player_id', people, '選手1を選ぶ');
      const partner = pick('partner_id', people, '選手2を選ぶ');
      const NAME_WARN = /登録された選手に見つかりません|同じ苗字/;
      const clearNameWarn = () => { // 選手(ダブルスはペアも)を選んだら、「見つかりません」のメモを、画面からも消す
        if (!(r.player_id && (r.match_type !== 'ダブルス' || r.partner_id) && r._warn)) return;
        r._warn = r._warn.filter((w) => !NAME_WARN.test(w)); touch();
        card.querySelectorAll('.warn').forEach((n) => { if (NAME_WARN.test(n.textContent)) n.remove(); });
      };
      player.addEventListener('change', clearNameWarn); partner.addEventListener('change', clearNameWarn);
      const syncPartner = () => { const dbl = r.match_type === 'ダブルス'; partner.disabled = !dbl; if (!dbl) { r.partner_id = ''; partner.value = ''; } };
      const type = el('select', {}, L.MATCH_TYPES.map((x) => el('option', { value: x, textContent: x }))); // 種別は、空にしない(シングルス / ダブルス)
      type.value = r.match_type || 'シングルス';
      type.addEventListener('change', () => { r.match_type = type.value || 'シングルス'; syncPartner(); touch(); });
      syncPartner();
      const result = pick('result', L.RESULTS.map((x) => [x, x]), '—');
      const score = mk('score', 'text', { placeholder: '6-4, 3-6, 7-5', inputMode: 'text', autocomplete: 'off' });
      // スコアを入れて、勝敗がまだ空なら、勝敗を提案する(直せる)
      score.addEventListener('change', () => { r.score = L.normalizeScore(score.value); score.value = r.score; const g = L.guessResult(r.score); if (!r.result && g) { r.result = g; result.value = g; } touch(); });
      const miss = (k, extra = '') => (bad.includes(k) ? 'miss ' : '') + extra;
      const practice = el('input', { type: 'checkbox', checked: !!r.practice });
      practice.addEventListener('change', () => { r.practice = practice.checked; touch(); });
      card.append(
        field('日付', mk('played_on', 'date'), miss('played_on')), field('対戦校', mk('opponent_school', 'text', { autocomplete: 'off' })),
        field('種別', type, miss('match_type')), field('区分', pick('format', L.FORMATS.map((x) => [x, x]), '—'), miss('format')),
        field('選手1', player, miss('player_id')), field('選手2(ダブルス)', partner, miss('partner_id')),
        field('相手(ペアは「・」でつなぐ)', mk('opponent', 'text', { placeholder: '相手の名前', autocomplete: 'off' }), miss('opponent', 'full')),
        field('スコア(自分 - 相手)', score), field('結果', result),
        field('何番手(団体戦)', pick('slot', L.SLOTS.map((x) => [x, x]), '—'), miss('slot')), field('大会・試合名', mk('tournament', 'text', { autocomplete: 'off' })),
        el('label', { class: 'check' }, practice, txt('練習試合')),
        field('メモ', mk('memo', 'text', { autocomplete: 'off' }), 'full'),
        (r._warn && r._warn.length) || r._src ? el('div', { class: 'import-note full' }, r._src ? el('div', { class: 'muted', textContent: 'シートの名前: ' + r._src }) : null, ...(r._warn || []).map((w) => el('div', { class: 'warn', textContent: '⚠ ' + w }))) : null,
        el('div', { class: 'batch-actions full' },
          bad.length ? chip('要確認: 赤い欄を入れてください', 'new') : null,
          el('button', { class: 'ghost', type: 'button', textContent: 'この行をコピー', onclick: () => { rows.splice(i + 1, 0, { ...L.blankMatchRow(todayJst(), r), player_id: r.player_id }); touch(); draw(); } }),
          el('button', { class: 'ghost', type: 'button', textContent: '削除', onclick: () => { rows.splice(i, 1); if (!rows.length) rows.push(L.blankMatchRow(todayJst())); touch(); draw(); } })));
      return card;
    }));
  };
  saveBtn.addEventListener('click', async () => {
    rows.forEach((r) => { r._bad = L.validateMatchRow(r); });
    const badCount = rows.filter((r) => r._bad.length).length;
    if (badCount) { draw(); msg.textContent = `${badCount}件に、入っていない欄があります(赤い行)。1件も保存していません。`; list.querySelector('.batch-row.bad')?.scrollIntoView({ block: 'center' }); return; }
    // 同じ日・同じ選手・同じ相手の記録が、すでにあれば、二重に入れないよう、確かめる(シートを2回取り込んだときなど)
    const dates = [...new Set(rows.map((r) => r.played_on))];
    const { data: have } = await sb.from('matches').select('played_on, player_id, opponent').in('played_on', dates);
    const keyOf = (m) => `${m.played_on}|${m.player_id}|${String(m.opponent).trim()}`, exists = new Set((have || []).map(keyOf));
    const dup = rows.filter((r) => exists.has(keyOf(r))).length;
    if (dup && !confirm(`同じ日・同じ選手・同じ相手の記録が、すでに ${dup}件あります。それでも、保存しますか?`)) { msg.textContent = '保存をやめました(下書きは、残っています)'; return; }
    msg.textContent = '保存中…'; saveBtn.disabled = true;
    const { error } = await sb.from('matches').insert(rows.map(L.toMatchPayload));
    saveBtn.disabled = false;
    if (error) { msg.textContent = '保存できませんでした(1件も保存していません): ' + error.message; return; }
    clearDraft(); state.flash = `${rows.length}件の試合を記録しました`; closeSheet(); render();
  });
  const addRow = el('button', { class: 'btn', type: 'button', textContent: '＋ 行を足す', onclick: () => { rows.push(L.blankMatchRow(todayJst(), rows[rows.length - 1])); touch(); draw(); list.lastChild?.scrollIntoView({ block: 'center' }); } });
  const discard = el('button', { class: 'ghost', type: 'button', textContent: '捨てる', title: '下書きを捨てる', onclick: () => { if (confirm('入力した内容を、すべて消しますか?')) { clearDraft(); closeSheet(); } } });
  touch(); draw();
  const note = state.importNote; state.importNote = null; // 取り込んだ直後の、一度だけの説明
  showSheet('試合をまとめて記録', el('p', { class: 'muted', textContent: '1行が1試合です。保存を押すまで、記録されません。途中で閉じても、この端末に下書きが残ります。' + (ps.length ? '' : '(先に、選手を追加してください)') }),
    note ? el('p', { class: 'import-summary', textContent: note }) : null, list, msg, el('div', { class: 'batch-foot' }, addRow, saveBtn, discard));
}

// ---------- シートからの取り込み ----------
// 試合の日のタブをコピーして貼ると、「下書きの表」の行になる。保存は、表で確認してから。
function openImportMatches() {
  const L = window.TeamLogic, ps = members();
  const date = el('input', { type: 'date', id: 'imp-date', value: todayJst() });
  const school = el('input', { type: 'text', id: 'imp-school', placeholder: '貼ると、自動で入ります(直せます)', autocomplete: 'off' });
  const paste = el('textarea', { id: 'imp-text', placeholder: 'ここに貼り付け', style: 'min-height:160px;font-size:13px' });
  const practice = el('input', { type: 'checkbox', id: 'imp-practice' });
  const msg = el('p', { class: 'msg' });
  paste.addEventListener('input', () => { if (!school.value.trim()) { const { school: s } = L.parseNotebookTab(paste.value, { members: [], date: date.value }); if (s) school.value = s; } });
  const go = el('button', { class: 'btn ball', type: 'button', textContent: '下書きにする', onclick: () => {
    if (!paste.value.trim()) { msg.textContent = 'シートの表を、貼り付けてください'; return; }
    const out = L.parseNotebookTab(paste.value, { members: ps, date: date.value, school: school.value, practice: practice.checked });
    if (!out.rows.length) { msg.textContent = '試合が見つかりませんでした。試合の日のタブを、全部選んでコピーして、貼り付けてください'; return; }
    const add = out.rows.filter((r) => r._warn.length || L.validateMatchRow(r).length).length;
    saveDraft([...(loadDraft() || []), ...out.rows]); // いまの下書きの後ろに足す
    state.importNote = `${out.rows.length}件を読み取りました(${out.school || '対戦校なし'})。確認してほしい行が ${add}件あります(⚠ のメモと、赤い欄)。直してから、保存してください。保存を押すまで、記録されません。`;
    closeSheet(); openBatchMatches();
  } });
  showSheet('シートから取り込み',
    el('p', { class: 'muted', textContent: ps.length ? '1. スプレッドシートで、試合の日のタブを開く。 2. 全部を選んでコピーする(Ctrl+A → Ctrl+C)。 3. 下に貼り付ける。' : '先に、選手を追加してください。取り込んだ名前を、登録した選手と結びつけるために、必要です。' }),
    el('label', { htmlFor: 'imp-date', textContent: '試合の日' }), date, el('label', { htmlFor: 'imp-school', textContent: '対戦校' }), school,
    el('label', { class: 'check' }, practice, txt('練習試合として取り込む(チェックなしは公式戦)')),
    el('label', { htmlFor: 'imp-text', textContent: '貼り付け' }), paste, msg, el('div', { class: 'actions' }, go));
}

// 選手の追加: 名前を入れるとコードが1回だけ表示される(サーバー側の処理で作る)
function openAddPlayer(role = 'player') {
  const who = role === 'coach' ? 'コーチ' : '選手';
  const name = el('input', { type: 'text', id: 'np-name', required: true });
  const team = el('select', { id: 'np-team' }, el('option', { value: '', textContent: '—' }), state.teams.map((t) => el('option', { value: t.id, textContent: t.name })));
  const msg = el('p', { class: 'msg' }), form = el('form');
  form.append(el('label', { htmlFor: 'np-name', textContent: '名前' }), name,
    ...(role === 'coach' ? [el('p', { class: 'muted', textContent: 'コーチは、選手と同じ個人コード(8文字)で入ります。登録すると、コードが1回だけ出ます。' })] : [el('label', { htmlFor: 'np-team', textContent: 'チーム' }), team]),
    msg, el('div', { class: 'actions' }, el('button', { class: 'btn ball', type: 'submit', textContent: role === 'coach' ? '登録する' : 'コードを発行する' })));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); msg.textContent = '作成中…';
    const { data, error } = await sb.functions.invoke('player-admin', { body: { action: 'create', role, name: name.value.trim(), team_id: role === 'coach' ? null : team.value ? Number(team.value) : null } });
    if (role === 'coach' && data?.code) { await loadRefs(); showCode(name.value.trim(), data.code); return; } // メールなし: 個人コード
    if (role === 'coach') {
      if (!data?.password) { const why = await error?.context?.json?.().catch(() => null); msg.textContent = why?.error === 'email_exists' ? 'そのメールアドレスは、すでに使われています' : 'メールアドレスの形を確認してください'; return; }
      await loadRefs(); showCredentials(name.value.trim(), data.email, data.password); return;
    }
    if (error || !data?.code) { msg.textContent = '作れませんでした'; return; }
    await loadRefs();
    showCode(name.value.trim(), data.code);
  });
  showSheet(who + 'を追加', form);
}
const canEdit = (sec, row) => (sec.table === 'profiles' ? row.id === state.me.id : row.created_by === state.me.id) || isCoach();
const editBtn = (sec, row) => sec && canEdit(sec, row) ? el('button', { class: 'edit', textContent: '編集', onclick: () => openSheet(sec, row) }) : null;

// ---------- 各カード ----------
function fileBox(path) {
  const box = el('div');
  sb.storage.from('uploads').createSignedUrl(path, 3600).then(({ data }) => {
    if (!data?.signedUrl) return;
    if (/\.(png|jpe?g|gif|webp|heic)$/i.test(path)) box.append(el('img', { class: 'thumb', src: data.signedUrl, alt: '添付画像', loading: 'lazy' }));
    else box.append(el('a', { href: data.signedUrl, target: '_blank', rel: 'noopener', textContent: '📎 添付ファイルを開く' }));
  });
  return box;
}
function matchCard(m, sec, inTournament, live) {
  const p = playerOf(m.player_id), partner = playerOf(m.partner_id), cls = m.result === '勝' ? 'w' : m.result === '負' ? 'l' : '';
  const when = window.TeamLogic.isTentativeDate(m) ? null : fmtDate(m.played_on); // 仮の日付は出さない
  const where = [when, inTournament ? null : m.tournament].filter(Boolean).join(' ・ '); // 大会ごとの見出しの下では、大会名を繰り返さない
  const liveScore = !m.score && live?.sets?.length ? liveScoreLine(live) : ''; // 公式の結果に、スコアがまだないとき
  const tags = [m.practice ? '練習試合' : null, m.match_type === 'ダブルス' ? 'ダブルス' : null, m.format, m.slot, liveScore ? 'スコアはライブ記録' : null].filter(Boolean);
  // 協会サイトからの自動取り込みで、まだコーチが確認していない分。コーチにだけ見え、承認すると全員に見える
  const pendingBox = m.pending ? el('div', { class: 'pending-box' }, chip('確認待ち(自動取り込み)', 'new'),
    m.source_url ? el('a', { href: safeUrl(m.source_url) || '#', target: '_blank', rel: 'noopener', textContent: '元のPDFを見る' }) : null,
    el('div', { class: 'actions' },
      // 相手がまだ入っていないものは、そのまま承認できないようにする(仮の記録が、試合として全員に見えてしまうため)
      window.TeamLogic.needsOpponent(m) ? el('button', { class: 'btn ball', type: 'button', textContent: '相手と結果を入れる', onclick: () => openSheet(SECTIONS.matches, m) })
        : el('button', { class: 'btn ball', type: 'button', textContent: '✓ 承認(全員に表示)', onclick: async () => { await sb.from('matches').update({ pending: false }).eq('id', m.id); render(); } }),
      el('button', { class: 'btn danger', type: 'button', textContent: '違う(削除)', onclick: async () => {
        if (!confirm('削除しますか?')) return;
        await sb.from('matches').delete().eq('id', m.id); render();
      } }))) : null;
  return el('div', { class: 'card match ' + cls }, el('span', { class: 'stripe' }),
    el('span', { class: 'badge', textContent: m.result === '引分' ? '△' : m.result || '–' }),
    el('div', { class: 'match-body' },
      where ? el('div', { class: 'muted', textContent: where }) : null,
      el('h3', { textContent: [p && (partner ? `${p.name}・${partner.name}` : p.name), window.TeamLogic.opponentText(m)].filter(Boolean).join(' ') }), // 自分たちの選手を vs の左に
      m.score || liveScore ? el('div', { class: 'score', textContent: m.score || liveScore }) : null,
      tags.length ? el('div', {}, tags.map((t) => chip(t))) : null,
      m.memo ? el('p', { class: 'pre muted', textContent: m.memo }) : null,
      live ? liveStats(live) : null,
      m.file_path ? fileBox(m.file_path) : null,
      pendingBox),
    editBtn(sec, m));
}
function playerCard(p, ms, sec, fit) {
  const mine = ms.filter((m) => involves(m, p.id));
  const myFit = (fit || []).filter((f) => f.player_id === p.id);
  return el('div', { class: 'card' }, editBtn(sec, p), avatar(p, 'lg'), el('h3', { textContent: p.name }),
    RANK_ENABLED && p.rank_label && p.role !== 'coach' ? el('span', { class: 'rank', textContent: p.rank_label }) : null,
    p.role === 'recorder' ? chip('記録係', 'ball') : null,
    p.team_id ? el('div', { class: 'muted', textContent: teamName(p.team_id) }) : null,
    mine.length ? el('button', { class: 'rec-link', type: 'button', onclick: () => showPlayerStats(p, mine), textContent: '戦績を見る ›' }) : el('div', { class: 'muted', textContent: '試合の記録なし' }),
    !hidden('fitness') && p.role !== 'coach' ? el('button', { class: 'rec-link small', type: 'button', onclick: () => showPlayerFitness(p, myFit) },
      txt('体力テスト' + (myFit.length ? ` ${myFit.length}件` : '') + ' ›')) : null,
    p.bio ? el('div', { class: 'clamp', textContent: p.bio }) : null);
}
// 選手の戦績を、公式戦・練習試合に分けて見せる(一覧では両方合わせて出すので、ここで初めて分かれる)。押すと、その試合が全部出る
function showPlayerStats(p, mine) {
  // 「○勝○敗(○%)」は、頼まれて出していない。最近5試合の勝ち負けの印だけを出す
  const sum = (list) => el('div', { class: 'rec', style: 'margin-top:4px' }, dots(stats(list).form));
  // 年のタブと、大会のプルダウンで絞り込める。選べるものが1つしかないときは出さない
  const open = (label, list) => {
    let year = '', tour = '';
    const yearOf = (m) => String(m.played_on).slice(0, 4), tourOf = (m) => String(m.tournament || '').trim() || 'その他';
    const years = [...new Set(list.map(yearOf))].sort().reverse();
    const tabs = el('div', { class: 'chips', role: 'group', 'aria-label': '年で絞り込む', hidden: years.length < 2 }), body = el('div');
    const pick = el('select', { class: 'pick wide', 'aria-label': '大会で絞り込む', onchange: () => { tour = pick.value; draw(); } });
    const draw = () => {
      const inYear = list.filter((m) => !year || yearOf(m) === year), tours = window.TeamLogic.groupByTournament(inYear).map((g) => g.name);
      if (!tours.includes(tour)) tour = ''; // 選んだ年にない大会なら、すべてに戻す
      tabs.replaceChildren(...['', ...years].map((y) => el('button', { class: 'pill' + (y === year ? ' on' : ''), type: 'button', ariaPressed: String(y === year), textContent: y ? y + '年' : 'すべて', onclick: () => { year = y; draw(); } })));
      pick.replaceChildren(el('option', { value: '', textContent: 'すべての大会' }), ...tours.map((t) => el('option', { value: t, textContent: t })));
      pick.value = tour; pick.hidden = tours.length < 2;
      const shown = newestFirst(inYear.filter((m) => !tour || tourOf(m) === tour));
      body.replaceChildren(...[stats(shown).n ? sum(shown) : null, el('p', { class: 'muted', textContent: `${shown.length}試合(新しい順)` }), ...shown.map((m) => matchCard(m))].filter(Boolean));
    };
    draw();
    showSheet(`${p.name}さんの${label}`, el('button', { class: 'ghost', type: 'button', textContent: '‹ 戻る', onclick: () => showPlayerStats(p, mine) }), tabs, pick, body);
    $('sheet').scrollTop = 0;
  };
  const row = (label, list) => (list.length
    ? el('button', { class: 'card stat-row', type: 'button', onclick: () => open(label, list) }, el('b', { textContent: label }), stats(list).n ? sum(list) : null, el('span', { class: 'muted', textContent: `${list.length}試合を見る ›` }))
    : el('div', { class: 'card' }, el('b', { textContent: label }), el('div', { class: 'muted', textContent: '記録なし' })));
  showSheet(p.name + 'さんの戦績', row('公式戦', mine.filter((m) => !m.practice)), row('練習試合', mine.filter((m) => m.practice)),
    el('div', { class: 'actions' }, el('button', { class: 'btn ball', type: 'button', textContent: 'すべての試合を見る', onclick: () => { state.filter = p.id; closeSheet(); location.hash = '#matches'; } })));
}
// 選手1人分の体力テストを、選手のページから見る・記録する(コーチは、ここから直接、この選手の記録を追加・編集できる)
function showPlayerFitness(p, records) {
  const rows = records.slice().sort((a, b) => (b.taken_on || '').localeCompare(a.taken_on || ''));
  const list = rows.length ? rows.map((r) => el('button', { class: 'fit-row', type: 'button', onclick: isCoach() ? () => { closeSheet(); openSheet(SECTIONS.fitness, r); } : null },
    el('span', {}, el('div', { textContent: r.kind }), el('div', { class: 'muted', textContent: fmtDate(r.taken_on) })), el('span', { class: 'score', textContent: `${r.value}${r.unit || ''}` })))
    : [el('div', { class: 'muted', textContent: 'まだ記録がありません' })];
  const actions = isCoach() ? [el('div', { class: 'actions' }, el('button', { class: 'btn ball', type: 'button', textContent: '＋ 記録を追加', onclick: () => { closeSheet(); openSheet(SECTIONS.fitness, null, { player_id: p.id }); } }))] : [];
  showSheet(p.name + 'さんの体力テスト', ...list, ...actions);
}
// 動画: 最初はサムネイルだけ(通信を減らす)。押すとその場で再生する
function videoBox(id, title) {
  const box = el('div', { class: 'vid' });
  const btn = el('button', { class: 'vid-play', type: 'button', ariaLabel: title + ' を再生' },
    el('img', { src: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, alt: '', loading: 'lazy' }), el('span', { class: 'vid-icon', textContent: '▶' }));
  btn.onclick = () => {
    const f = el('iframe', { src: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`, title, allow: 'autoplay; fullscreen; picture-in-picture', allowFullscreen: true });
    box.replaceChildren(f);
  };
  box.append(btn); return box;
}
// ニュースの小さな写真(任意)。大きくしすぎない
function newsThumb(path) {
  const box = el('div', { class: 'news-thumb-box' });
  sb.storage.from('uploads').createSignedUrl(path, 3600).then(({ data }) => {
    if (data?.signedUrl) box.append(el('img', { class: 'news-thumb', src: data.signedUrl, alt: '', loading: 'lazy' }));
  });
  return box;
}
function genericCard(key, row, sec) {
  const c = el('div', { class: 'card' }, editBtn(sec, row));
  const t = String(row[SECTIONS[key]?.title] ?? row.title ?? '');
  if (key === 'events') {
    const d = row.starts_on ? new Date(row.starts_on + 'T00:00:00Z') : null;
    c.classList.add('flex');
    c.append(el('div', { class: 'date' }, el('b', { textContent: d ? d.getUTCDate() : '–' }), el('span', { textContent: d ? `${d.getUTCMonth() + 1}月` : '未定' })),
      el('div', { class: 'cards-pad' }, row.coach_only ? chip('🔒 コーチだけ', 'new') : null, row.kind ? chip(row.kind, row.kind === '大会' ? 'ball' : '') : null, row.coach_only ? null : chip('対象: ' + (row.team_ids?.length ? row.team_ids.map(teamName).join('・') : '全員')), el('h3', { textContent: t }), row.place ? el('div', { class: 'muted', textContent: '📍 ' + row.place }) : null,
        row.memo ? el('p', { class: 'pre muted', textContent: row.memo }) : null, link(row.url, '詳しいページを開く')));
    return c;
  }
  if (key === 'quiz') {
    const ch = (row.choices || '').split('\n').filter((x) => x.trim());
    c.append(el('div', { class: 'cards-pad' }, chip(row.level, row.level === 'ルール' ? '' : 'ball'), el('h3', { class: 'pre', textContent: t }),
      el('ol', { class: 'choices-list' }, ch.map((x, i) => el('li', { class: i + 1 === row.answer ? 'ok' : '', textContent: x }))),
      row.explanation ? el('p', { class: 'pre muted', textContent: '解説: ' + row.explanation }) : null));
    return c;
  }
  const vid = key === 'videos' ? window.TeamLogic.youtubeId(row.url) : null; // YouTube なら、この画面の中で再生する
  const lead = key === 'news' || (key === 'videos' && !vid) ? link(row.url, t) : null;
  const when = row.recorded_on || row.noted_on || row.held_on || (row.created_at || '').slice(0, 10);
  // コーチには、誰の分かを出す(目標は player_id、ノートは書いた人)
  const owner = !isCoach() ? null : key === 'goals' ? playerOf(row.player_id) : key === 'notes' ? playerOf(row.created_by) : null;
  const wrap = el('div', { class: 'cards-pad' }, when ? el('div', { class: 'muted', textContent: fmtDate(when) }) : null,
    lead ? el('h3', {}, lead) : el('h3', { textContent: key === 'goals' ? `${(row.month || '').replace('-', '年')}月の目標` : t }));
  if (owner) wrap.append(el('div', { class: 'pl' }, avatar(owner, 'sm'), txt(owner.name)));
  if (key === 'notes' && !row.shared) wrap.prepend(chip('コーチにはまだ見えません', 'new'));
  if (vid) wrap.append(videoBox(vid, t), link(row.url, 'YouTube で開く'));
  if (sec?.approval && !row.approved) {
    wrap.prepend(chip(isCoach() ? '承認待ち' : '承認待ち(コーチが確認中)', 'new'));
    if (isCoach()) wrap.append(el('div', { class: 'actions' },
      el('button', { class: 'btn ball', type: 'button', textContent: '承認して公開', onclick: async () => { await sb.from(sec.table).update({ approved: true }).eq('id', row.id); render(); } }),
      el('button', { class: 'btn danger', type: 'button', textContent: '却下', onclick: async () => { await sb.from(sec.table).delete().eq('id', row.id); render(); } })));
  }
  if (row.source) wrap.append(chip(row.source));
  for (const tag of (row.tags || '').split(/[,、]/).map((x) => x.trim()).filter(Boolean)) wrap.append(chip('#' + tag, 'ball'));
  for (const k of ['memo', 'body', 'goal']) if (row[k]) wrap.append(el('p', { class: 'pre ' + (k === 'memo' ? 'muted' : ''), textContent: row[k] }));
  if (row.reflection) wrap.append(el('div', { class: 'decide' }, el('b', { textContent: 'ふりかえり' }), txt(row.reflection)));
  if (row.coach_comment) wrap.append(el('div', { class: 'decide coach' }, el('b', { textContent: 'コーチより' }), txt(row.coach_comment)));
  if (row.decisions) wrap.append(el('div', { class: 'decide' }, el('b', { textContent: '決まったこと' }), txt(row.decisions)));
  if (key === 'news' && row.image_path) { c.classList.add('flex'); c.append(newsThumb(row.image_path), wrap); } else c.append(wrap);
  return c;
}
function testGroups(rows, sec) {
  const groups = new Map();
  for (const r of rows) { const k = `${r.taken_on}|${r.title}`; (groups.get(k) || groups.set(k, []).get(k)).push(r); }
  return [...groups.values()].map((g) => {
    const max = Math.max(100, ...g.map((r) => r.score || 0));
    const c = el('div', { class: 'card' }, el('div', { class: 'muted', textContent: fmtDate(g[0].taken_on) }), el('h3', { textContent: g[0].title }), g[0].kind ? chip(g[0].kind) : null);
    for (const r of g.sort((a, b) => (b.score || 0) - (a.score || 0))) {
      c.append(el('button', { class: 'bar', type: 'button', onclick: canEdit(sec, r) ? () => openSheet(sec, r) : null },
        el('span', { class: 'nm', textContent: playerOf(r.player_id)?.name || '—' }),
        el('span', { class: 'track' }, el('span', { class: 'fill', style: `display:block;width:${Math.round(((r.score || 0) / max) * 100)}%` })),
        el('span', { class: 'v', textContent: r.score ?? '–' })));
    }
    return c;
  });
}

// 体力テスト: 種目ごとに、各選手の最新の記録でランキングする(秒・分の種目は小さいほど上位、それ以外は大きいほど上位)
function fitnessGroups(rows, sec) {
  const byKind = new Map();
  for (const r of rows) { (byKind.get(r.kind) || byKind.set(r.kind, []).get(r.kind)).push(r); }
  return [...byKind.entries()].map(([kind, list]) => {
    const latest = new Map();
    for (const r of list.slice().sort((a, b) => (a.taken_on || '').localeCompare(b.taken_on || ''))) if (r.player_id) latest.set(r.player_id, r); // 日付の古い順に上書きして、各選手の最新だけ残す
    const asc = /秒|分/.test(list.find((r) => r.unit)?.unit || '');
    const entries = [...latest.values()].sort((a, b) => asc ? a.value - b.value : b.value - a.value);
    const best = entries[0]?.value ?? 0, worst = entries[entries.length - 1]?.value ?? 0, span = Math.max(1, Math.abs(best - worst));
    const c = el('div', { class: 'card' }, el('h3', { textContent: kind }));
    entries.forEach((r, i) => {
      const p = playerOf(r.player_id), pct = span ? Math.abs(r.value - worst) / span * 100 : 100;
      c.append(el('button', { class: 'bar', type: 'button', onclick: canEdit(sec, r) ? () => openSheet(sec, r) : null },
        el('span', { class: 'rk', textContent: i + 1 + '位' }),
        el('span', { class: 'nm', textContent: p?.name || '(退部した選手)' }),
        el('span', { class: 'track' }, el('span', { class: 'fill', style: `display:block;width:${Math.max(4, Math.round(pct))}%` })),
        el('span', { class: 'v', textContent: `${r.value}${r.unit || ''}` })));
    });
    return c;
  });
}
async function viewFitness(main, sec) {
  const { data } = await q('fitness_records', 'taken_on', false), rows = data || [];
  if (!rows.length) { main.append(empty(sec.icon || '💪', canAdd(sec) ? 'まだありません。右下のボタンから追加できます。' : 'まだありません。')); return; }
  main.append(el('p', { class: 'muted', textContent: '各選手の最新の記録で、ランキングしています。選手のページからも、記録を見たり追加したりできます。' }), ...fitnessGroups(rows, sec));
}

// ---------- 自主トレ報告(選手が毎日メニューごとに回数とメモを記録。回数はみんなで見える) ----------
function trainingDetail(p, rows, options) {
  const mine = rows.filter((r) => r.player_id === p.id), byOpt = new Map();
  for (const r of mine) byOpt.set(r.option_id, (byOpt.get(r.option_id) || 0) + (r.count || 0));
  const list = options.filter((o) => byOpt.get(o.id)).map((o) => el('div', { class: 'row' }, el('span', { class: 'grow', textContent: o.label }), el('b', { textContent: byOpt.get(o.id) + '回' })));
  showSheet(p.name + 'さんの記録', ...(list.length ? list : [el('div', { class: 'muted', textContent: 'まだ記録がありません' })]));
}
function trainingRanking(rows, options) {
  const period = state.trainPeriod || (state.trainPeriod = 'month'), ym = todayJst().slice(0, 7);
  const filtered = period === 'month' ? rows.filter((r) => (r.done_on || '').startsWith(ym)) : rows;
  const counts = new Map();
  for (const r of filtered) counts.set(r.player_id, (counts.get(r.player_id) || 0) + (r.count || 0));
  const entries = members().map((p) => ({ p, n: counts.get(p.id) || 0 })).sort((a, b) => b.n - a.n);
  const top = entries[0]?.n || 0;
  const card = el('div', { class: 'card' }, el('h3', { textContent: 'みんなの記録' }),
    el('div', { class: 'chips' },
      el('button', { class: 'pill' + (period === 'month' ? ' on' : ''), type: 'button', textContent: '今月', onclick: () => { state.trainPeriod = 'month'; render(); } }),
      el('button', { class: 'pill' + (period === 'all' ? ' on' : ''), type: 'button', textContent: '全期間', onclick: () => { state.trainPeriod = 'all'; render(); } })));
  entries.forEach(({ p, n }, i) => {
    const pct = top ? n / top * 100 : 0;
    card.append(el('button', { class: 'bar', type: 'button', onclick: () => trainingDetail(p, filtered, options) },
      el('span', { class: 'rk', textContent: i + 1 + '位' }),
      el('span', { class: 'nm', textContent: p.name }),
      el('span', { class: 'track' }, el('span', { class: 'fill', style: `display:block;width:${Math.max(n ? 4 : 0, Math.round(pct))}%` })),
      el('span', { class: 'v', textContent: n + '回' })));
  });
  return card;
}
// メニュー1つぶんの、回数(増減ボタン)とメモの入力欄。変えるたびに自動で保存する
function trainingRow(o, cur, today) {
  let val = cur?.count || 0;
  const nSpan = el('span', { class: 'step-n', textContent: val });
  const memo = el('input', { type: 'text', placeholder: 'メモ(任意)', value: cur?.memo || '' });
  const save = () => sb.from('training_logs').upsert({ option_id: o.id, done_on: today, count: val, memo: memo.value || null }, { onConflict: 'player_id,option_id,done_on' });
  const step = (d) => () => { val = Math.max(0, val + d); nSpan.textContent = val; save(); };
  memo.addEventListener('change', save);
  return el('div', { class: 'card train-card' },
    el('div', { class: 'train-row' }, el('span', { class: 'train-label', textContent: o.label }),
      el('div', { class: 'stepper' },
        el('button', { class: 'step-btn', type: 'button', 'aria-label': '減らす', textContent: '−', onclick: step(-1) }),
        nSpan,
        el('button', { class: 'step-btn', type: 'button', 'aria-label': '増やす', textContent: '＋', onclick: step(1) }))),
    memo);
}
// 新しいメニューをその場で追加する小さな入力欄(選手もコーチも使える。チーム全員の選択肢に入る)
function trainingAddBox() {
  const input = el('input', { type: 'text', placeholder: '新しいメニュー(例: 縄跳び10分)' });
  const msg = el('p', { class: 'msg' });
  const add = async () => {
    const label = input.value.trim(); if (!label) return;
    const { error } = await sb.from('training_options').insert({ label });
    if (error) { msg.textContent = '追加できませんでした'; return; }
    input.value = ''; render();
  };
  return el('div', { class: 'card train-add' }, el('div', { class: 'train-add-row' }, input, el('button', { class: 'btn ball', type: 'button', textContent: '＋ 追加', onclick: add })), msg);
}
// ---------- ライブスコア(大会会場で、その場で付けるスコア) ----------
// セット・試合の終わりは自動判定しない(大会ごとにルールが違うため)。コーチ・記録係が自分の判断で押す
let liveTimer = null;
function scheduleLiveRefresh() { // 開いている間だけ、10秒ごとに読み直す(他の人がつけた分も見えるように)
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => { if (location.hash.slice(1) === 'live') render(); }, 10000);
}
const liveScoreLine = (m) => [...(m.sets || []).map((s) => `${s.us}-${s.them}`), ...(m.status === 'in_progress' ? [`${m.cur_us}-${m.cur_them}`] : [])].join(', ') || '0-0';
// ライブスコアの保存は、必ずここを通す。画面を出したあとに、ほかの人が先に進めていたら、上書きせずに読み直す
let liveBusy = false;
// undo に控え({ prev, second })を渡すと、その前の状態に戻す
async function saveLive(m, patch, undo = null) {
  if (liveBusy) return; // 続けて2回押したとき、二重に数えない
  liveBusy = true;
  const at = new Date().toISOString();
  try {
    const { data, error } = await sb.from('live_matches').update({ ...patch, updated_at: at }).eq('id', m.id).eq('updated_at', m.updated_at).select('updated_at');
    if (error) state.flash = '保存できませんでした。電波を確かめて、もう一度押してください';
    else if (!data?.length) state.flash = 'ほかの人が先に進めていたので、読み直しました。スコアを確かめてください';
    else {
      const L = window.TeamLogic, now = data[0].updated_at, stack = L.undoStack(state.liveUndo, m);
      const next = undo ? stack.slice(0, -1) : [...stack, { prev: Object.fromEntries(Object.keys(patch).map((k) => [k, m[k]])), second: isSecond(m) }];
      state.liveUndo = L.withUndo(state.liveUndo, m.id, now, next);
      try { localStorage.setItem('liveUndo', JSON.stringify(state.liveUndo)); } catch { /* 残せなくても、開いている間は戻せる */ }
      if (undo) state.liveFault = undo.second ? { id: m.id, at: now } : null; // 2ndサーブの点を戻したら、2ndから
    }
  } finally { liveBusy = false; }
  closeSheet(); await render();
}
// 1stサーブがフォルトだったか。この端末だけで覚え、点が入る(= 更新時刻が変わる)と、自動で1stに戻る
const isSecond = (m) => state.liveFault?.id === m.id && state.liveFault.at === m.updated_at;
// 点を取った側を押すと、決まり方を選ぶ画面を出す。急ぐときは、選ばずに点だけ入れられる
function chooseLivePoint(m, side) {
  const L = window.TeamLogic, other = side === 'us' ? 'them' : 'us', sv = L.currentServer(m);
  const save = (kind) => () => saveLive(m, L.livePointPatch(m, side, kind, isSecond(m)));
  const btn = (kind) => el('button', { class: 'btn', type: 'button', textContent: kind.shot || L.pointLabel(kind), onclick: save(kind) });
  const group = (title, ...btns) => [el('h3', { class: 'shot-h', textContent: title }), el('div', { class: 'shots' }, ...btns)];
  showSheet(`${liveName(m, side)}のポイント`,
    el('button', { class: 'btn ball shot-skip', type: 'button', textContent: '選ばずに点だけ入れる', onclick: save(null) }),
    ...group(`${liveName(m, side)}のウィナー`, sv !== other ? btn({ how: 'ace' }) : null, ...L.shotChoices(state.liveShots, sv === side).map((shot) => btn({ how: 'winner', shot }))),
    ...group(`${liveName(m, other)}のミス`, sv !== side ? btn({ how: 'df' }) : null, ...L.shotChoices(state.liveShots, sv === other).map((shot) => btn({ how: 'error', shot }))));
}
function finishLiveMatch(m) {
  // 「このセットを終える」を押さずに試合を終えたときは、今のセットのゲーム数も、最後のセットとして記録に残す
  const finish = (winner) => () => saveLive(m, { ...window.TeamLogic.closeSetPatch(m), status: 'finished', winner });
  showSheet('試合を終える', el('p', { class: 'muted', textContent: 'どちらが勝ちましたか?' }),
    el('div', { class: 'actions' },
      el('button', { class: 'btn ball', type: 'button', textContent: 'こちらの勝ち', onclick: finish('us') }),
      el('button', { class: 'btn', type: 'button', textContent: '相手の勝ち', onclick: finish('them') })));
}
// 終わったライブスコアを、そのまま「試合記録」の下書きに渡す(score・勝敗を埋めておく。メモなどは、そのあと手で足す)
function saveLiveAsMatch(m) {
  const score = window.TeamLogic.normalizeScore((m.sets || []).map((s) => `${s.us}-${s.them}`).join(', '));
  openSheet(SECTIONS.matches, null, {
    match_type: m.match_type, player_id: m.player_id, partner_id: m.partner_id, opponent: m.opponent, opponent_school: m.opponent_school,
    slot: m.slot, format: m.slot ? '団体戦' : null, tournament: m.tournament, score,
    result: m.winner === 'us' ? '勝' : m.winner === 'them' ? '負' : (window.TeamLogic.guessResult(score) || ''),
  });
}
function liveName(m, side) {
  if (side === 'them') return m.opponent || '相手';
  return [m.player_id, m.partner_id].map((id) => playerOf(id)?.name).filter(Boolean).join('・') || 'こちら';
}
// ポイントの内訳。10秒ごとの読み直しで閉じないように、開いているかどうかを覚えておく
const liveOpen = new Set();
function liveStats(m) {
  const st = window.TeamLogic.pointStats(m.points);
  const sv = window.TeamLogic.serveStats(m.points);
  if (!st.us.length && !st.them.length && !sv.us.total && !sv.them.total) return null;
  const rate = (label, n, total) => (total ? el('div', { textContent: `${label} ${Math.round((n / total) * 100)}%(${n}/${total})` }) : null);
  const serve = (x) => [rate('1stの確率', x.first, x.total), rate('1stで得点', x.won1, x.first), rate('2ndで得点', x.won2, x.second)];
  const col = (side) => el('div', {}, el('b', { textContent: liveName(m, side) }), ...serve(sv[side]), ...st[side].map(([k, n]) => el('div', { textContent: `${k} ${n}` })));
  const d = el('details', { class: 'live-stats', open: liveOpen.has(m.id) }, el('summary', { textContent: 'ポイントの内訳' }), el('div', { class: 'live-cols' }, col('us'), col('them')));
  d.addEventListener('toggle', () => (d.open ? liveOpen.add(m.id) : liveOpen.delete(m.id)));
  return d;
}
// 押すたびに、1つずつ前に戻る。点のほか、サーブ・セット・試合の終わりも戻せる(名前は、次に戻るものに合わせる)。戻れるものがないときは出さない
function undoBtn(m) {
  const last = window.TeamLogic.undoStack(state.liveUndo, m).at(-1);
  return last ? el('button', { class: 'ghost', type: 'button', textContent: last.prev.points ? '1ポイント前に戻る' : '1つ前に戻る', onclick: () => saveLive(m, last.prev, last) }) : null;
}
// 名前・大会などを、あとから直す。点数には触らず、更新時刻も変えないので、付けている途中でも「前に戻る」はそのまま使える
const editLiveBtn = (m) => el('button', { class: 'ghost', type: 'button', textContent: m.opponent ? '名前などを直す' : '相手の名前を入れる', onclick: () => openSheet(SECTIONS.live, m) });
// 自分が記録している試合か。何人かで別々の試合をつけるとき、ほかの人の試合を押し間違えないように、点を入れるボタンは自分の試合にだけ出す
const isMyLive = (m) => (m.recorder_id || m.created_by) === state.me.id;
const recorderName = (m) => m.recorder || playerOf(m.recorder_id || m.created_by)?.name || '';
// 記録を引き継ぐ(点数と更新時刻には触らない)
async function takeLive(m) {
  const now = recorderName(m);
  if (!confirm(`${now ? `今の記録者は「${now}」です。` : ''}自分が記録しますか?`)) return;
  const { error } = await sb.from('live_matches').update({ recorder_id: state.me.id, recorder: state.me.name }).eq('id', m.id);
  if (error) state.flash = '交代できませんでした。電波を確かめて、もう一度押してください';
  render();
}
function liveCard(m, canEditLive) {
  const L = window.TeamLogic, playing = m.status === 'in_progress', us = liveName(m, 'us'), them = liveName(m, 'them');
  const where = [m.tournament, m.slot, m.opponent_school && `対 ${m.opponent_school}`].filter(Boolean).join(' ・ ');
  const card = el('div', { class: 'card live' + (playing ? canEditLive && !isMyLive(m) ? ' other' : '' : ' done') },
    el('span', { class: 'badge live-badge', textContent: playing ? '●' : m.winner === 'us' ? '勝' : '負' }),
    where ? el('div', { class: 'muted', textContent: where }) : null,
    playing ? null : el('h3', { textContent: `${us} vs ${them}` }),
    playing && recorderName(m) ? el('div', { class: 'muted', textContent: `記録: ${recorderName(m)}` }) : null,
    el('div', { class: 'live-sets', textContent: liveScoreLine(m) }));
  if (playing) {
    const pts = L.pointDisplay({ us: m.pts_us, them: m.pts_them, tiebreak: m.tiebreak }), sv = L.currentServer(m), last = (m.points || []).at(-1);
    const row = (side, name) => el('div', { class: 'live-row' + (sv === side ? ' serving' : '') },
      el('span', { class: 'live-name' }, txt(name), sv === side ? el('span', { class: 'chip ball', textContent: canEditLive && isSecond(m) ? '🎾 2nd' : '🎾 サーブ' }) : null), el('b', { textContent: pts[side] }));
    card.append(el('div', { class: 'live-points' }, row('us', us), row('them', them)));
    if (last && L.pointLabel(last)) card.append(el('p', { class: 'muted', textContent: `直前: ${liveName(m, last.how === 'error' || last.how === 'df' ? (last.w === 'us' ? 'them' : 'us') : last.w)}の${L.pointLabel(last)}` }));
    if (canEditLive && !isMyLive(m)) card.append(el('div', { class: 'actions' }, el('button', { class: 'ghost', type: 'button', textContent: 'この試合を自分が記録する', onclick: () => takeLive(m) })));
    else if (canEditLive) {
      const tb = el('input', { type: 'checkbox', checked: !!m.tiebreak });
      tb.addEventListener('change', () => saveLive(m, { pts_us: 0, pts_them: 0, tiebreak: tb.checked }));
      const ghost = (textContent, onclick) => el('button', { class: 'ghost', type: 'button', textContent, onclick });
      // どちらのサーブからの点か。点が入るたびに、ファーストに戻る(押さなければファースト)
      const serveBtn = (textContent, second) => el('button', { class: 'ghost' + (isSecond(m) === second ? ' on' : ''), type: 'button', textContent, ariaPressed: String(isSecond(m) === second), onclick: () => {
        state.liveFault = second ? { id: m.id, at: m.updated_at } : null; render();
      } });
      if (!m.server) card.append(el('p', { class: 'muted', textContent: '最初のサーブはどちらですか?' }), el('div', { class: 'actions' },
        ghost(us, () => saveLive(m, { server: 'us' })), ghost(them, () => saveLive(m, { server: 'them' }))));
      card.append(
        m.server ? el('div', { class: 'live-serve' }, serveBtn('ファースト', false), serveBtn('セカンド', true)) : '',
        el('div', { class: 'actions' },
          el('button', { class: 'btn ball', type: 'button', textContent: 'こちら +1', onclick: () => chooseLivePoint(m, 'us') }),
          el('button', { class: 'btn', type: 'button', textContent: '相手 +1', onclick: () => chooseLivePoint(m, 'them') }),
          undoBtn(m)),
        el('label', { class: 'check' }, tb, txt('タイブレーク中(点数をそのまま数える)')),
        el('div', { class: 'actions' },
          m.server ? ghost('サーブを入れ替える', () => saveLive(m, { server: m.server === 'us' ? 'them' : 'us' })) : null,
          ghost('このセットを終える', () => saveLive(m, L.closeSetPatch(m))),
          ghost('試合を終える', () => finishLiveMatch(m)), editLiveBtn(m)));
    }
  }
  const stats = liveStats(m); if (stats) card.append(stats);
  if (!playing && canEditLive) {
    card.append(el('div', { class: 'actions' },
      el('button', { class: 'btn ball', type: 'button', textContent: '試合記録に保存', onclick: () => saveLiveAsMatch(m) }),
      undoBtn(m), editLiveBtn(m),
      el('button', { class: 'btn danger', type: 'button', textContent: '削除', onclick: async () => {
        if (!confirm('削除しますか?(試合記録に出ている、ポイントの内訳も消えます)')) return;
        await sb.from('live_matches').delete().eq('id', m.id); render();
      } })));
  }
  return card;
}
// ライブスコアの設定(コーチだけ)。ショットの種類を、足す・外す・並べ替える。「保存する」を押すまでは変わらない
function openLiveSettings() {
  const L = window.TeamLogic; let list = L.cleanShots(state.liveShots);
  const rows = el('div'), msg = el('p', { class: 'msg' });
  const name = el('input', { type: 'text', id: 'shot-name', maxLength: L.SHOT_LEN, placeholder: '例: ロブ' });
  const ghost = (textContent, label, onclick, disabled = false) => el('button', { class: 'ghost', type: 'button', textContent, ariaLabel: label, title: label, disabled, onclick });
  const draw = () => rows.replaceChildren(...list.map((s, i) => el('div', { class: 'shot-row' }, el('span', { textContent: s }),
    ghost('↑', `${s}を上へ`, () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; draw(); }, i === 0),
    ghost('外す', `${s}を外す`, () => { list.splice(i, 1); draw(); }))));
  const add = () => {
    const s = name.value.normalize('NFKC').trim(); msg.textContent = '';
    if (!s) return true;
    if (list.includes(s)) { msg.textContent = `「${s}」は、もうあります`; return false; }
    if (list.length >= L.SHOTS_MAX) { msg.textContent = `種類は${L.SHOTS_MAX}個までです`; return false; }
    list.push(s); name.value = ''; draw(); return true;
  };
  const save = async () => {
    if (!add()) return; // 入力欄に書いたままの分も、足してから保存する
    if (!list.length) { msg.textContent = '1つは残してください'; return; }
    msg.textContent = '保存中…';
    const { error } = await sb.from('live_settings').upsert({ id: 1, shots: list });
    if (error) { msg.textContent = '保存できませんでした。電波を確かめて、もう一度押してください'; return; }
    closeSheet(); render();
  };
  draw();
  showSheet('ショットの種類', el('p', { class: 'muted', textContent: '全員の画面に反映されます。「リターン」とつく種類は、サーブを受ける側にだけ出ます。サービスエースとダブルフォルトは、いつも出ます。外しても、前に付けた記録は残ります。' }),
    rows, el('form', { class: 'shot-add', onsubmit: (e) => { e.preventDefault(); add(); } }, name, el('button', { class: 'btn', type: 'submit', textContent: '足す' })), msg,
    el('div', { class: 'actions' }, el('button', { class: 'btn ball', type: 'button', textContent: '保存する', onclick: save }),
      ghost('最初の状態に戻す', '最初の状態に戻す', () => { list = [...L.SHOTS]; draw(); })));
}
async function viewLive(main) {
  const [{ data, error }, setting] = await Promise.all([
    sb.from('live_matches').select('*').order('status', { ascending: false }).order('created_at', { ascending: false }),
    sb.from('live_settings').select('shots').eq('id', 1)]);
  if (!setting.error) state.liveShots = setting.data?.[0]?.shots || null; // 読めないときは、前に読んだもの(なければ最初の状態)を使う
  const canEditLive = isCoach() || role() === 'recorder';
  // 自分が記録している試合を、いつも一番上に。ほかの人が試合を始めても、ボタンの位置がずれない
  const rank = (m) => (m.status !== 'in_progress' ? 2 : canEditLive && isMyLive(m) ? 0 : 1), rows = (data || []).sort((a, b) => rank(a) - rank(b));
  main.append(el('p', { class: 'muted', textContent: 'コーチ・記録係が入力し、全員が見られます(10秒おきに更新)。' }));
  if (isCoach()) main.append(el('button', { class: 'ghost live-set', type: 'button', textContent: '⚙ ショットの種類', onclick: openLiveSettings }));
  if (error) main.append(empty('📶', '読み込めませんでした。自動で、もう一度読み込みます。'));
  else if (!rows.length) main.append(empty('🔴', '進行中の試合はありません。' + (canEditLive ? '下のボタンから始められます。' : '')));
  else main.append(...rows.map((m) => liveCard(m, canEditLive)));
  scheduleLiveRefresh();
}

async function viewTraining(main) {
  const [{ data: opts }, { data: logs }, { data: fit }] = await Promise.all([q('training_options', 'id', true), sb.from('training_logs').select('*'), !hidden('fitness') ? q('fitness_records', 'taken_on', false) : { data: [] }]);
  const options = opts || [], rows = logs || [], today = todayJst();
  if (!isCoach()) {
    if (!options.length) main.append(empty('🏋️', 'まだメニューがありません。下から追加できます。'));
    else {
      const mine = rows.filter((r) => r.player_id === state.me.id && r.done_on === today);
      main.append(el('p', { class: 'muted', textContent: '今日やった回数を入れてください(あとで変えられます)。' }),
        ...options.map((o) => trainingRow(o, mine.find((r) => r.option_id === o.id), today)));
    }
  } else {
    const ps = members(), did = new Set(rows.filter((r) => r.done_on === today && r.count > 0).map((r) => r.player_id));
    main.append(el('div', { class: 'card' }, el('h3', { textContent: `今日の報告: ${ps.filter((p) => did.has(p.id)).length}/${ps.length}` })));
    if (options.length) main.append(el('div', { class: 'card' }, el('h3', { textContent: 'メニュー一覧(押すと編集できます)' }),
      ...options.map((o) => el('button', { class: 'fit-row', type: 'button', onclick: () => openSheet(SECTIONS.training_options, o) },
        el('span', { textContent: o.label }), el('span', { class: 'muted', textContent: '編集 ›' })))));
  }
  main.append(trainingAddBox());
  if (options.length) main.append(trainingRanking(rows, options));
  if (hidden('fitness')) return;
  main.append(el('h2', { class: 'sec', textContent: '体力テスト' }));
  const fitRows = fit || [];
  if (fitRows.length) main.append(el('p', { class: 'muted', textContent: '各選手の最新の記録で、ランキングしています。選手のページからも、記録を見たり追加したりできます。' }), ...fitnessGroups(fitRows, SECTIONS.fitness));
  else main.append(empty('💪', 'まだ記録がありません。'));
}

// ---------- お知らせ(コーチ → チーム) ----------
const visibleTo = (a) => isCoach() || !a.team_ids?.length || a.team_ids.includes(state.me.team_id);
const recipientsOf = (a) => members().filter((p) => (!a.team_ids?.length || a.team_ids.includes(p.team_id)));
function noticeCard(a, reads, unread, sec) {
  const card = noticeCardBase(a, reads, unread, sec);
  if (!sec) { // ホームのカード: 押すとお知らせの一覧へ(本文中のリンクを押したときは、そのリンクを優先)
    card.style.cursor = 'pointer'; card.tabIndex = 0; card.setAttribute('role', 'link');
    const go = () => { location.hash = '#announcements'; };
    card.addEventListener('click', (e) => { if (!e.target.closest('a, button, summary')) go(); });
    card.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  }
  return card;
}
function noticeCardBase(a, reads, unread, sec) {
  const to = a.team_ids?.length ? a.team_ids.map(teamName).join('・') : '全員';
  const author = playerOf(a.created_by);
  const c = el('div', { class: 'card notice' + (a.pinned ? ' pin' : '') }, editBtn(sec, a),
    el('div', { class: 'cards-pad' }, a.pinned ? chip('📌 固定', 'ball') : null, unread ? chip('NEW', 'new') : null, chip('宛先: ' + to),
      el('p', { class: 'pre', style: 'margin:6px 0 0' }, linkText(a.body)),
      el('div', { class: 'muted', style: 'margin-top:6px', textContent: `${author ? author.name + ' ・ ' : ''}${fmtDate(a.created_at)}` })));
  if (isCoach()) {
    const rcp = recipientsOf(a), done = new Set(reads.filter((r) => r.announcement_id === a.id).map((r) => r.player_id));
    const un = rcp.filter((p) => !done.has(p.id));
    c.append(el('details', { class: 'reads' }, el('summary', { textContent: `既読 ${rcp.length - un.length}/${rcp.length}` + (un.length ? `(未読 ${un.length}人)` : ' ✓') }),
      un.length ? el('div', {}, el('b', { class: 'muted', textContent: '未読: ' }), un.map((p) => chip(p.name))) : null));
  } else c.append(el('div', { class: 'muted', style: 'margin-top:8px;font-size:12px', textContent: '開くと既読になり、コーチが確認できます' }));
  return c;
}
async function loadNotices() {
  const [a, r] = await Promise.all([q('announcements', 'created_at', false), sb.from('announcement_reads').select('*')]);
  const list = (a.data || []).filter(visibleTo).sort((x, y) => (y.pinned ? 1 : 0) - (x.pinned ? 1 : 0)), reads = r.data || [];
  const mine = new Set(reads.filter((x) => x.player_id === state.me.id).map((x) => x.announcement_id));
  const unread = new Set(isCoach() ? [] : list.filter((x) => !mine.has(x.id)).map((x) => x.id));
  return { list, reads, unread };
}
// 表示したお知らせだけを、自動で既読にする(ボタンは不要)。ホームは2件しか出さないので、出した2件だけ
function markRead(nt, shown) {
  const ids = shown.map((a) => a.id).filter((id) => nt.unread.has(id));
  if (ids.length) Promise.all(ids.map((id) => sb.from('announcement_reads').insert({ announcement_id: id, player_id: state.me.id })));
}

// ---------- 出欠 ----------
const ATT = [['yes', '行く'], ['late', '遅れる'], ['no', '行けない']];
function attendanceBlock(ev, att) {
  if (ev.coach_only || (ev.starts_on && ev.starts_on < todayJst())) return null; // コーチだけの予定に、出欠はいらない
  const rows = att.filter((a) => a.event_id === ev.id);
  if (isCoach()) {
    const players = recipientsOf(ev), by = (s) => players.filter((p) => rows.some((r) => r.player_id === p.id && r.status === s));
    const none = players.filter((p) => !rows.some((r) => r.player_id === p.id));
    return el('details', { class: 'reads' }, el('summary', { textContent: `行く ${by('yes').length} ・ 遅れる ${by('late').length} ・ 行けない ${by('no').length} ・ 未回答 ${none.length}` }),
      ...ATT.map(([s, l]) => by(s).length ? el('div', {}, el('b', { class: 'muted', textContent: l + ': ' }), by(s).map((p) => chip(p.name))) : null),
      none.length ? el('div', {}, el('b', { class: 'muted', textContent: '未回答: ' }), none.map((p) => chip(p.name))) : null);
  }
  if (ev.team_ids?.length && !ev.team_ids.includes(state.me.team_id)) return el('p', { class: 'muted', style: 'margin:10px 0 0', textContent: '対象外の予定です(出欠は不要)' });
  const mine = rows.find((r) => r.player_id === state.me.id);
  const mates = members().filter((p) => p.team_id === state.me.team_id), by = (s) => mates.filter((p) => rows.some((r) => r.player_id === p.id && r.status === s));
  const team = el('details', { class: 'reads' }, el('summary', { textContent: `チームの回答: 行く ${by('yes').length} ・ 遅れる ${by('late').length} ・ 行けない ${by('no').length}` }),
    ...ATT.map(([s, l]) => by(s).length ? el('div', {}, el('b', { class: 'muted', textContent: l + ': ' }), by(s).map((p) => chip(p.name))) : null));
  return el('div', {}, el('div', { class: 'chips att' }, ATT.map(([s, l]) => el('button', { class: 'pill' + (mine?.status === s ? ' on' : ''), type: 'button', textContent: l, onclick: async () => {
    await (mine ? sb.from('attendance').update({ status: s }).eq('id', mine.id) : sb.from('attendance').insert({ event_id: ev.id, player_id: state.me.id, status: s }));
    render();
  } }))), team);
}

// ---------- 問題(今日の一問・テスト共通) ----------
// イラスト問題用の、コートの図(ライン判定)。すべてコードに固定の絵で、DBには「どの絵を使うか」のキーだけを入れる(自由な文字を描かせない)
const DIAGRAMS = {
  in_line: [100, 75], // ボールの中心が、ラインのまさに真上(明らかにイン)
  in_edge: [109, 75], // ボールが、ラインにわずかに触れている(イン)
  out_edge: [122, 75], // ボールが、ラインから少しだけ離れている(アウト)
  out_gap: [150, 75], // ボールが、ラインから大きく離れている(明らかにアウト)
};
const DIAGRAM_NAMES = { in_line: 'ライン上(真ん中)', in_edge: 'ラインぎわ(かかっている)', out_edge: 'ラインの少し外', out_gap: 'ラインから離れている' };
function diagramSvg(key) {
  const ball = DIAGRAMS[key]; if (!ball) return null;
  const [cx, cy] = ball;
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 200 150'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'コートのラインと、落ちたボールの図');
  svg.style.cssText = 'width:100%;height:140px;background:var(--card);border-radius:8px';
  const rect = document.createElementNS(NS, 'rect'); Object.assign(rect, {}); rect.setAttribute('x', 10); rect.setAttribute('y', 10); rect.setAttribute('width', 180); rect.setAttribute('height', 130);
  rect.setAttribute('fill', 'none'); rect.setAttribute('stroke', 'var(--sub)'); rect.setAttribute('stroke-width', 2);
  const line = document.createElementNS(NS, 'line'); line.setAttribute('x1', 100); line.setAttribute('y1', 10); line.setAttribute('x2', 100); line.setAttribute('y2', 140);
  line.setAttribute('stroke', 'var(--text)'); line.setAttribute('stroke-width', 4);
  const circle = document.createElementNS(NS, 'circle'); circle.setAttribute('cx', cx); circle.setAttribute('cy', cy); circle.setAttribute('r', 10);
  circle.setAttribute('fill', '#f4d03f'); circle.setAttribute('stroke', '#8a6d00'); circle.setAttribute('stroke-width', 2);
  svg.append(rect, line, circle); return svg;
}
function askQuestion(qr, onAnswer) {
  const choices = (qr.choices || '').split('\n').filter((x) => x.trim()), box = el('div', { class: 'qbox' });
  const btns = choices.map((c, i) => el('button', { class: 'choice', type: 'button', textContent: c, onclick: () => {
    const ok = i + 1 === qr.answer;
    btns.forEach((b, j) => { b.disabled = true; if (j + 1 === qr.answer) b.classList.add('ok'); else if (j === i) b.classList.add('ng'); });
    box.append(el('div', { class: 'result ' + (ok ? 'ok' : 'ng') }, el('b', { textContent: ok ? '⭕ 正解!' : '❌ ざんねん' }),
      qr.explanation ? el('p', { class: 'pre', textContent: qr.explanation }) : null), onAnswer(ok) || '');
  } }));
  const diagram = qr.diagram ? diagramSvg(qr.diagram) : null;
  box.append(chip(qr.level, qr.level === 'ルール' ? '' : 'ball'), ...(diagram ? [diagram] : []), el('p', { class: 'pre qtext', textContent: qr.question }), ...btns);
  return box;
}
// コーチのホーム: 声をかけたほうがよい人・確認が必要なことを、人の名前つきで並べる
function coachChecks(nt, at, events, notes, goals, matches) {
  const players = members(), today = todayJst(), rows = [];
  const names = (ps) => (ps.length > 8 ? [...ps.slice(0, 8).map((p) => chip(p.name)), chip(`他${ps.length - 8}人`)] : ps.map((p) => chip(p.name)));
  const add = (label, ps) => { if (ps.length) rows.push(el('div', { class: 'check-row' }, el('b', { textContent: label }), el('div', {}, names(ps)))); };
  for (const a of nt.list.slice(0, 5)) {
    const done = new Set(nt.reads.filter((r) => r.announcement_id === a.id).map((r) => r.player_id));
    add(`お知らせ「${a.body.slice(0, 14)}${a.body.length > 14 ? '…' : ''}」が未読`, recipientsOf(a).filter((p) => !done.has(p.id)));
  }
  for (const ev of events.filter((x) => x.starts_on && x.starts_on >= today).slice(0, 2))
    add(`出欠が未回答: ${ev.title}`, recipientsOf(ev).filter((p) => !at.some((r) => r.event_id === ev.id && r.player_id === p.id)));
  if (!hidden('goals')) add('今月の目標が未記入', players.filter((p) => !goals.some((g) => g.player_id === p.id && g.month === today.slice(0, 7))));
  if (!hidden('notes')) add('ノートが14日以上ありません', players.filter((p) => !notes.some((n) => n.created_by === p.id && dayNum((n.noted_on || n.created_at || '0000-01-01').slice(0, 10)) >= dayNum(today) - 14)));
  add('試合記録が30日以上ありません', players.filter((p) => !matches.some((m) => involves(m, p.id) && dayNum(m.played_on) >= dayNum(today) - 30)));
  return el('div', { class: 'card' }, el('h3', { textContent: '確認が必要なこと' }), rows.length ? rows : el('p', { class: 'muted', textContent: 'いまのところ、ありません ✓' }));
}

// ---------- 各画面 ----------
async function viewHome(main) {
  const none = Promise.resolve({ data: [] });
  const [m, e, mt, n, nt, at, vd, nts, gls] = await Promise.all([q('matches', 'played_on', false), q('events', 'starts_on', true), !hidden('meetings') ? q('meetings', 'held_on', false) : none, q('news', 'created_at', false),
    loadNotices(), sb.from('attendance').select('*'), q('videos', 'created_at', false),
    isCoach() ? q('notes', 'created_at', false) : none, isCoach() ? q('goals', 'month', false) : none]);
  const allMatches = m.data || [], matches = allMatches.filter((x) => !x.pending), today = todayJst(); // 確認待ちは、まだ試合の記録ではない
  if (nt.list.length && !hidden('announcements')) {
    main.append(el('h2', { class: 'sec' }, txt('お知らせ'), el('a', { href: '#announcements', textContent: 'すべて →' })));
    const shown = nt.list.slice(0, 2);
    shown.forEach((a) => main.append(noticeCard(a, nt.reads, nt.unread.has(a.id), null)));
    markRead(nt, shown);
  }
  if (isCoach() && !hidden('checks')) main.append(el('h2', { class: 'sec', textContent: 'コーチのチェック' }), coachChecks(hidden('announcements') ? { ...nt, list: [] } : nt, at.data || [], (hidden('events') ? [] : e.data || []).filter(visibleTo), nts.data || [], gls.data || [], matches));
  const pending = isCoach() ? [['matches', '試合', allMatches.filter((x) => x.pending).map(() => ({ approved: false }))], ['news', 'ニュース', n.data], ['videos', '動画', vd.data]].filter(([k]) => !hidden(k)).map(([k, l, d]) => [k, l, (d || []).filter((x) => !x.approved).length]).filter((x) => x[2]) : [];
  if (pending.length) main.append(el('div', { class: 'card' }, el('b', { textContent: '承認待ちがあります' }), el('div', {}, pending.map(([k, l, c]) => el('a', { class: 'chip new', href: '#' + k, textContent: `${l} ${c}件` })))));
  const upcoming = (hidden('events') ? [] : e.data || []).filter((x) => x.starts_on && x.starts_on >= today);
  const next = upcoming.find((x) => isCoach() || !x.team_ids?.length || x.team_ids.includes(state.me.team_id)) || upcoming[0]; // 自分が対象の予定を優先
  if (next) {
    const days = dayNum(next.starts_on) - dayNum(today);
    main.append(el('h2', { class: 'sec' }, txt('次の予定'), el('a', { href: '#events', textContent: 'すべて →' })),
      el('div', { class: 'card' }, el('div', { class: 'next' }, el('div', { class: 'days' }, el('b', { textContent: days }), el('span', { textContent: days === 0 ? '今日!' : '日後' })),
        el('div', {}, next.kind ? chip(next.kind, next.kind === '大会' ? 'ball' : '') : null, el('h3', { textContent: next.title }), el('div', { class: 'muted', textContent: fmtDate(next.starts_on) + (next.place ? ' ・ ' + next.place : '') }))),
        attendanceBlock(next, at.data || [])));
  }
  main.append(el('h2', { class: 'sec' }, txt('最近の試合'), el('a', { href: '#matches', textContent: 'すべて →' })));
  if (matches.length) matches.slice(0, 3).forEach((x) => main.append(matchCard(x))); else main.append(empty('🎾', 'まだ試合の記録がありません。'));
  const last = (mt.data || [])[0];
  if (last) main.append(el('h2', { class: 'sec' }, txt('前回のミーティング'), el('a', { href: '#meetings', textContent: 'すべて →' })), genericCard('meetings', last, null));
  const nw = (hidden('news') ? [] : n.data || []).find((x) => x.approved);
  if (nw) main.append(el('h2', { class: 'sec' }, txt('新しいニュース'), el('a', { href: '#news', textContent: 'すべて →' })), genericCard('news', nw, null));
}

async function viewMatches(main, sec) {
  const { data } = await q('matches', 'played_on', false);
  const all = (data || []).filter((x) => !x.pending), waiting = (data || []).filter((x) => x.pending);
  const [{ data: srcs }, { data: lives }] = await Promise.all([
    sb.from('result_sources').select('tournament, title, url, file_path').order('id'),
    sb.from('live_matches').select('*').eq('status', 'finished')]);
  const liveOf = window.TeamLogic.attachLive(all, lives); // 会場でつけたライブスコアの、ポイントの内訳
  // 絞り込み: 全員 / 自分(コーチ以外) / 選手1人。選手が退部などで消えていたら、全員に戻す
  const ps = members();
  if (state.filter !== 'all' && state.filter !== 'mine' && !ps.some((p) => p.id === state.filter)) state.filter = 'all';
  const pick = el('select', { class: 'pick', 'aria-label': '選手で絞り込む', onchange: (e) => { state.filter = e.target.value; draw(); } },
    el('option', { value: 'all', textContent: '全員' }),
    isCoach() ? null : el('option', { value: 'mine', textContent: '自分' }),
    ps.map((p) => el('option', { value: p.id, textContent: p.name })));
  pick.value = state.filter;
  const tourPick = el('select', { class: 'pick', 'aria-label': '大会で絞り込む' });
  tourPick.addEventListener('change', (e) => { state.matchTournament = e.target.value; draw(); });
  const search = el('input', { type: 'search', placeholder: '相手・対戦校・大会名で検索', value: state.matchSearch || '' });
  search.addEventListener('input', () => { state.matchSearch = search.value; draw(); });
  const list = el('div');
  const assocBtn = isCoach() ? el('button', { class: 'pill', type: 'button', textContent: '🏆 大会結果を読み込む', onclick: () => runAssocResults(assocBtn, assocMsg) }) : null;
  const assocMsg = isCoach() ? el('div', { class: 'muted', style: 'width:100%' }) : null;
  main.append(el('div', { class: 'chips' }, pick, tourPick,
    canAdd(sec) ? el('button', { class: 'pill', type: 'button', style: 'margin-left:auto', textContent: '📋 まとめて記録', onclick: () => openBatchMatches() }) : null,
    canAdd(sec) ? el('button', { class: 'pill', type: 'button', textContent: '📥 シートから取り込み', onclick: openImportMatches }) : null,
    assocBtn, assocMsg),
    el('div', { style: 'margin-top:10px' }, search), ...(waiting.length ? [waitingBox(waiting, sec)] : []), list); // append に null を渡すと「null」と表示される

  // 絞り込み・検索(ネットには繋がず、手元のデータの中だけで探す。検索欄の文字を打つたびに、ここだけ描き直す)
  function draw() {
    const who = state.filter === 'mine' ? state.me.id : state.filter === 'all' ? null : state.filter;
    let rows = who ? all.filter((x) => involves(x, who)) : all;
    // 大会のプルダウンは、新しい大会から時系列で並べる(選手の絞り込みに合わせて、候補も変わる)
    const groupsAll = window.TeamLogic.groupByTournament(rows);
    if (state.matchTournament && !groupsAll.some((g) => g.name === state.matchTournament)) state.matchTournament = '';
    tourPick.replaceChildren(el('option', { value: '', textContent: 'すべての大会' }), ...groupsAll.map((g) => el('option', { value: g.name, textContent: g.name })));
    tourPick.value = state.matchTournament || '';
    if (state.matchTournament) rows = rows.filter((m) => (String(m.tournament || '').trim() || 'その他') === state.matchTournament);
    const term = (state.matchSearch || '').trim().toLowerCase();
    if (term) rows = rows.filter((m) => [m.opponent, m.opponent_school, m.tournament, playerOf(m.player_id)?.name, playerOf(m.partner_id)?.name]
      .some((t) => String(t || '').toLowerCase().includes(term)));
    list.replaceChildren();
    if (!rows.length) { list.append(empty('🎾', all.length ? '見つかりませんでした。' : 'まだ記録がありません。')); return; }
    // 大会ごとにまとめる。最初は大会名だけ見せて、中身はたたんでおく。
    // ただし大会を絞り込んだ・検索した直後は、すでに1件も開いていないと分かりにくいので開く
    const openAll = !!(state.matchTournament || term);
    window.TeamLogic.groupByTournament(rows).forEach((g) => {
      list.append(el('details', { class: 'tour', open: openAll },
        el('summary', {}, el('span', { class: 'tn', textContent: g.name })),
        sourceLinks((srcs || []).filter((r) => r.tournament === g.name)),
        g.matches.map((x) => matchCard(x, sec, true, liveOf[x.id]))));
    });
  }
  draw();
}
// 確認待ち(協会の結果の自動取り込み)を、一覧の上にまとめて出す。相手と結果が入っている分は、一度に承認できる
function waitingBox(list, sec) {
  const ready = list.filter((m) => !window.TeamLogic.needsOpponent(m));
  return el('div', {}, el('h2', { class: 'sec', textContent: `確認待ち ${list.length}件` }),
    ready.length > 1 ? el('button', { class: 'btn ball', type: 'button', textContent: `✓ 結果が入っている${ready.length}件をまとめて承認`, onclick: async (e) => {
      if (!confirm(`${ready.length}件を承認して、全員に表示しますか?`)) return;
      e.target.disabled = true;
      const { error } = await sb.from('matches').update({ pending: false }).in('id', ready.map((m) => m.id));
      if (error) { e.target.disabled = false; alert('承認できませんでした。もう一度試してください。'); return; }
      render();
    } }) : null,
    list.map((m) => matchCard(m, sec)));
}
// 「大会結果を読み込む」ボタン。GitHub Actions のワークフローを呼び出すだけで、
// 実際の取得・下書きの保存には数分かかる(終わったら、このページを開き直すと下書きが見える)
async function runAssocResults(btn, msg) {
  btn.disabled = true;
  msg.textContent = '呼び出し中…';
  const { data, error } = await sb.functions.invoke('assoc-results-run', { body: {} });
  btn.disabled = false;
  if (error || !data?.ok) { msg.textContent = '実行できませんでした。時間をおいて試すか、コーチに相談してください。'; return; }
  msg.textContent = '読み込みを始めました。数分後にこのページを開き直すと、見つかった分が「確認待ち」で出てきます。';
}
// 大会の結果PDFへのリンク。コーチは、こちらで保存した写し(公式から消えても残る)を開く。選手は公式のPDFを開く
function sourceLinks(list) {
  if (!list.length) return null;
  const row = el('div', { class: 'src' });
  list.forEach((r) => {
    const a = el('a', { class: 'pill', href: safeUrl(r.url) || '#', target: '_blank', rel: 'noopener', textContent: '📄 ' + (list.length > 1 ? r.title : '結果PDF') });
    if (isCoach() && r.file_path) sb.storage.from('results').createSignedUrl(r.file_path, 3600).then(({ data }) => { if (data?.signedUrl) a.href = data.signedUrl; });
    row.append(a);
  });
  return row;
}

async function viewPlayers(main, sec) {
  const [{ data }, { data: fit }] = await Promise.all([q('matches', 'played_on', false), !hidden('fitness') ? q('fitness_records', 'taken_on', false) : { data: [] }]);
  if (isCoach()) main.append(el('div', { class: 'actions', style: 'margin-top:8px;flex-wrap:wrap' },
    el('button', { class: 'btn ball', type: 'button', textContent: '＋ 選手を追加(コード発行)', onclick: () => openAddPlayer('player') }),
    el('button', { class: 'btn', type: 'button', textContent: '＋ コーチを追加', onclick: () => openAddPlayer('coach') })));
  const played = (data || []).filter((x) => !x.pending); // 確認待ちは、戦績に数えない
  const list = members(); // 学年(チーム)ごとに、あいうえお順
  const groups = state.teams.map((t) => [t.name, list.filter((p) => p.team_id === t.id)]);
  const rest = list.filter((p) => !state.teams.some((t) => t.id === p.team_id));
  if (rest.length) groups.push(['チーム未設定', rest]);
  const coaches = state.players.filter((p) => p.role === 'coach' && p.active !== false);
  if (isCoach() && coaches.length) groups.unshift(['コーチ', coaches]);
  const gone = state.players.filter((p) => p.role !== 'coach' && p.active === false);
  if (isCoach() && gone.length) groups.push(['退部した選手(コーチだけに表示)', gone]);
  for (const [name, ps] of groups) if (ps.length) main.append(el('h2', { class: 'sec', textContent: name }), el('div', { class: 'grid' }, ps.map((p) => playerCard(p, played, sec, fit || []))));
}

async function viewRanking(main) {
  const list = members().filter((p) => p.rank_order != null).sort((a, b) => a.rank_order - b.rank_order);
  // チームの追加は、ランクが決まった選手がいなくても使えるように、先に用意する(最初はチームも選手もいないため)
  const addTeam = isCoach() ? el('button', { class: 'btn', type: 'button', style: 'margin-top:8px', textContent: '＋ チームを追加', onclick: async () => {
    const name = prompt('チーム名'); if (!name) return;
    const { error } = await sb.from('teams').insert({ name }); if (error) alert('追加できませんでした'); else { await loadRefs(); render(); }
  } }) : null;
  if (!list.length) { main.append(empty('🏆', 'まだランクが決まっていません。コーチが設定します。'), addTeam, ...state.teams.map((t) => chip(t.name))); return; }
  const pod = list.slice(0, 3), order = [pod[1], pod[0], pod[2]].filter(Boolean);
  main.append(el('div', { class: 'podium' }, order.map((p) => {
    const place = pod.indexOf(p) + 1;
    return el('div', { class: 'pod p' + place }, avatar(p, 'lg'), el('b', { textContent: p.name }), el('span', { class: 'muted', textContent: p.rank_label || '' }), el('div', { class: 'step', textContent: place }));
  })));
  const rest = list.slice(3);
  if (rest.length) main.append(el('div', { class: 'card' }, rest.map((p, i) => el('div', { class: 'row' }, el('span', { class: 'n', textContent: i + 4 }), avatar(p, 'sm'),
    el('div', { class: 'grow' }, el('b', { textContent: p.name }), el('div', { class: 'muted', textContent: teamName(p.team_id) })), p.rank_label ? el('span', { class: 'rank', textContent: p.rank_label }) : null))));
  if (addTeam) main.append(addTeam);
}

const menuLabel = (k) => SECTIONS[k].menu || SECTIONS[k].label;
function viewMenu(main) {
  main.append(el('div', { class: 'tiles' }, MENU.filter((k) => !hidden(k) && (!SECTIONS[k].coachOnly || isCoach())).map((k, i) =>
    el('a', { class: 'tile t' + (i % 7), href: '#' + k }, el('i', { textContent: SECTIONS[k].icon }), txt(menuLabel(k)), el('small', { textContent: SECTIONS[k].menuHint || SECTIONS[k].hint })))));
  if (state.me?.is_director) main.append(el('button', { class: 'ghost menu-set', type: 'button', textContent: '⚙ メニューの表示', onclick: openMenuSettings }));
}
// メニューの表示・非表示(管理者だけ。ほかの人は、データベースの側でも変えられない)。「保存する」を押すまでは変わらない
function openMenuSettings() {
  const L = window.TeamLogic, msg = el('p', { class: 'msg' });
  const boxes = L.HIDEABLE.map((k) => ({ k, input: el('input', { type: 'checkbox', checked: !state.hidden.includes(k) }) }));
  const save = async () => {
    msg.textContent = '保存中…';
    const list = boxes.filter((b) => !b.input.checked).map((b) => b.k);
    const { error } = await sb.from('app_settings').upsert({ id: 1, hidden: list });
    if (error) { msg.textContent = '保存できませんでした。電波を確かめて、もう一度押してください'; return; }
    state.hidden = L.cleanHidden(list); closeSheet(); render();
  };
  showSheet('メニューの表示', el('p', { class: 'muted', textContent: 'チェックを外すと、全員の画面から隠れます(ほかの人には、アプリを開き直したときに反映)。記録は消えず、チェックを戻すと元どおり出ます。' }),
    boxes.map(({ k, input }) => el('label', { class: 'show-row' }, input, el('span', { textContent: k === 'checks' ? '🔔 ホームの「コーチのチェック」' : `${SECTIONS[k].icon} ${menuLabel(k)}${k === 'fitness' ? '(トレーニングと選手のページの中)' : ''}` }))), msg,
    el('div', { class: 'actions' }, el('button', { class: 'btn ball', type: 'button', textContent: '保存する', onclick: save })));
}

// メニューでは1つにまとめた2つの画面(予定とお知らせ・ノートと目標)を、上のボタンで切り替える
const switcher = (key, items) => el('div', { class: 'seg' }, items.map(([k, label]) =>
  el('a', { class: 'ghost' + (k === key ? ' on' : ''), href: '#' + k, ariaCurrent: k === key ? 'page' : null, textContent: label })));
const eventsOrNotices = (key, unread) => switcher(key, [['events', '予定'], ['announcements', 'お知らせ' + (unread ? `(未読 ${unread})` : '')]]);
async function viewAnnouncements(main, sec) {
  const nt = await loadNotices();
  main.append(eventsOrNotices('announcements', 0));
  if (!nt.list.length) { main.append(empty('📣', 'お知らせはまだありません。')); return; }
  nt.list.forEach((a) => main.append(noticeCard(a, nt.reads, nt.unread.has(a.id), sec)));
  markRead(nt, nt.list);
}

// 予定: 月のカレンダー(練習と大会の点つき)。日を押すと、その日の予定と出欠が下に出る。「リスト」で全部の一覧に切り替え
async function viewEvents(main, sec) {
  const [{ data }, at, nt] = await Promise.all([q('events', 'starts_on', true), sb.from('attendance').select('*'), loadNotices()]);
  main.append(eventsOrNotices('events', nt.unread.size));
  const rows = data || [], L = window.TeamLogic, today = todayJst();
  const cal = state.cal || (state.cal = { ym: today.slice(0, 7), day: today, list: false });
  if (cal.list !== true && cal.list !== 'sum' && cal.list !== 'courts') cal.list = false;
  if (cal.list === 'courts' && !isCoach()) cal.list = false;
  const card = (r) => { const c = genericCard('events', r, sec), a = r.coach_only ? null : attendanceBlock(r, at.data || []); if (a) c.querySelector('.cards-pad').append(a); return c; }; // コーチだけの予定に、出欠はいらない
  const rerender = () => render();
  main.append(el('div', { class: 'chips' },
    el('button', { class: 'pill' + (cal.list ? '' : ' on'), type: 'button', textContent: 'カレンダー', onclick: () => { cal.list = false; rerender(); } }),
    el('button', { class: 'pill' + (cal.list === true ? ' on' : ''), type: 'button', textContent: 'リスト', onclick: () => { cal.list = true; rerender(); } }),
    isCoach() ? el('button', { class: 'pill' + (cal.list === 'sum' ? ' on' : ''), type: 'button', textContent: '出欠まとめ', onclick: () => { cal.list = 'sum'; rerender(); } }) : null,
    isCoach() ? el('button', { class: 'pill' + (cal.list === 'courts' ? ' on' : ''), type: 'button', textContent: 'コート空き', onclick: () => { cal.list = 'courts'; rerender(); } }) : null));
  if (cal.list === 'courts') { await courtView(main, cal); return; }
  if (!rows.length) { main.append(empty('📅', 'まだ予定がありません。')); return; }
  if (cal.list === 'sum' && isCoach()) { attendanceSummaryView(main, rows, at.data || [], cal); return; }
  if (cal.list) { rows.forEach((r) => main.append(card(r))); return; }
  const byDate = L.eventsByDate(rows), [y, m] = cal.ym.split('-').map(Number);
  main.append(el('div', { class: 'cal-head' },
    el('button', { class: 'pill', type: 'button', ariaLabel: '前の月', textContent: '‹', onclick: () => { cal.ym = L.shiftMonth(cal.ym, -1); cal.day = null; rerender(); } }),
    el('b', { textContent: `${y}年${m}月` }),
    el('button', { class: 'pill', type: 'button', ariaLabel: '次の月', textContent: '›', onclick: () => { cal.ym = L.shiftMonth(cal.ym, 1); cal.day = null; rerender(); } }),
    cal.ym !== today.slice(0, 7) || cal.day !== today ? el('button', { class: 'pill', type: 'button', textContent: '今日', onclick: () => { cal.ym = today.slice(0, 7); cal.day = today; rerender(); } }) : null));
  const grid = el('div', { class: 'cal' }, [...'日月火水木金土'].map((w) => el('div', { class: 'cal-w', textContent: w })));
  for (const week of L.monthGrid(cal.ym)) for (const day of week) {
    if (!day) { grid.append(el('div', { class: 'cal-x' })); continue; }
    const evs = byDate.get(day) || [];
    grid.append(el('button', { class: 'cal-d' + (day === today ? ' today' : '') + (day === cal.day ? ' sel' : ''), type: 'button', ariaLabel: `${fmtDate(day)} 予定${evs.length}件`, onclick: () => { cal.day = day; rerender(); } },
      el('span', { textContent: Number(day.slice(8)) }),
      el('span', { class: 'dots' }, evs.slice(0, 3).map((e) => el('i', { class: e.coach_only ? 'c' : e.kind === '大会' ? 'g' : 'p' })))));
  }
  main.append(grid, el('p', { class: 'cal-key muted' }, el('i', { class: 'p' }), txt('練習  '), el('i', { class: 'g' }), txt('大会  '), ...(isCoach() ? [el('i', { class: 'c' }), txt('コーチだけ')] : [])));
  if (cal.day) {
    main.append(el('h2', { class: 'sec' }, txt(fmtDate(cal.day))));
    const evs = byDate.get(cal.day) || [];
    if (evs.length) evs.forEach((r) => main.append(card(r))); else main.append(el('p', { class: 'muted', textContent: 'この日の予定はありません。' }));
  } else {
    const inMonth = rows.filter((r) => r.starts_on && r.starts_on.startsWith(cal.ym));
    main.append(el('h2', { class: 'sec' }, txt('この月の予定')));
    if (inMonth.length) inMonth.forEach((r) => main.append(card(r))); else main.append(el('p', { class: 'muted', textContent: 'この月の予定はありません。' }));
  }
}

function courtCard(f) {
  const L = window.TeamLogic, span = (s) => L.courtTime(s.start) + '〜' + L.courtTime(s.end) + (s.off ? '(☎)' : '');
  return el('div', { class: 'card' }, el('div', { class: 'cards-pad' }, el('b', { textContent: f.facility }),
    ...f.courts.map((ct) => el('p', { class: 'muted', textContent: ct.court + ': ' + ct.spans.map(span).join(' / ') }))));
}
// コート空き(コーチだけ): 空き状況アプリが公開している data2.json を読んで、週・エリアごとに出す。更新時刻と、古いときの警告つき
// 注意: このデータは公開サイト上にあり、「コーチだけ」は表示を隠しているだけ(守っているのではない)
async function courtView(main, cal) {
  const L = window.TeamLogic, box = el('div');
  main.append(box);
  let d;
  try {
    const r = await fetch(window.TEAM_CONFIG.COURTS_URL + 'data2.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    d = await r.json();
    if (d.v !== 2 || !d.byDate || !d.courts) throw new Error('format');
  } catch { box.append(el('p', { class: 'muted', textContent: 'コートの空き状況を読み込めませんでした。しばらくしてからもう一度開いてください。' })); return; }
  const st = cal.courts || (cal.courts = { site: '', week: null, open: new Set() });
  const weeks = L.courtWeeks(Object.keys(d.byDate), todayJst());
  if (!weeks.some((w) => w.start === st.week)) st.week = weeks[0]?.start || null;
  if (st.site && !d.sites.includes(st.site)) st.site = '';
  const stale = L.isStaleData(d.updatedAt, Date.now());
  const when = new Date(d.updatedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const draw = () => {
    box.replaceChildren();
    box.append(el('p', { class: stale ? 'warn-box' : 'muted', textContent: (stale ? '⚠ データが古いかもしれません。更新: ' : '更新: ') + when }));
    const sel = el('select', { ariaLabel: 'エリア', onchange: (e) => { st.site = e.target.value; draw(); } }, el('option', { value: '', textContent: 'すべてのエリア' }), ...d.sites.map((s) => el('option', { value: s, textContent: s })));
    sel.value = st.site;
    box.append(sel);
    const at = weeks.findIndex((w) => w.start === st.week), week = weeks[at];
    if (!week) { box.append(el('p', { class: 'muted', textContent: '今日より先のデータがありません。' })); return; }
    const move = (label, to, mark) => el('button', { class: 'pill', type: 'button', ariaLabel: label, disabled: !weeks[to], textContent: mark, onclick: () => { st.week = weeks[to].start; draw(); } });
    box.append(el('div', { class: 'cal-head' }, move('前の週', at - 1, '‹'), el('b', { textContent: `${fmtDate(week.start)} 〜 ${fmtDate(week.end)}` }), move('次の週', at + 1, '›')));
    // 1日に100面をこえることがあるので、日ごとにたたんでおき、押した日だけ中身を作る
    for (const day of week.days) {
      const facs = L.courtSlotsByFacility(d, day, st.site), dow = new Date(day + 'T00:00:00Z').getUTCDay();
      const head = el('b', { class: dow === 0 ? 'sun' : dow === 6 ? 'sat' : '', textContent: fmtDate(day) });
      if (!facs.length) { box.append(el('div', { class: 'court-day none' }, head, el('span', { class: 'muted', textContent: L.courtUnknown(d, day, st.site) ? 'データなし(空き状況アプリで確認)' : '空きなし' }))); continue; }
      const body = el('div'), fill = () => { if (!body.childElementCount) body.append(...facs.map(courtCard)); };
      const row = el('details', { class: 'court-day', open: st.open.has(day) }, el('summary', {}, head, el('span', { class: 'muted', textContent: `${facs.length}か所に空き` })), body);
      if (row.open) fill();
      row.addEventListener('toggle', () => { if (row.open) { st.open.add(day); fill(); } else st.open.delete(day); });
      box.append(row);
    }
    box.append(el('p', { class: 'muted', textContent: '予約は各予約サイトから(☎は電話受付の枠)。詳しい案内は空き状況アプリで。' }));
  };
  draw();
}

// 出欠まとめ(コーチ): 月ごと・選手ごとに、回答の数と出席率(行く+遅れる)を出す。実際に来たかの記録ではなく、回答ベース
function attendanceSummaryView(main, events, att, cal) {
  const L = window.TeamLogic, [y, m] = cal.ym.split('-').map(Number);
  main.append(el('div', { class: 'cal-head' },
    el('button', { class: 'pill', type: 'button', ariaLabel: '前の月', textContent: '‹', onclick: () => { cal.ym = L.shiftMonth(cal.ym, -1); render(); } }),
    el('b', { textContent: `${y}年${m}月` }),
    el('button', { class: 'pill', type: 'button', ariaLabel: '次の月', textContent: '›', onclick: () => { cal.ym = L.shiftMonth(cal.ym, 1); render(); } })));
  const rows = L.attendanceSummary(events, att, members(), todayJst(), cal.ym);
  const n = Math.max(0, ...rows.map((r) => r.n));
  main.append(el('p', { class: 'muted', textContent: n ? `この月の、今日までの予定: ${n}件(選手ごとに、対象の予定だけを数えます)。出席率は、「行く」「遅れる」と答えた割合です。` : 'この月は、今日までの予定がありません。' }));
  if (!n) return;
  const groups = state.teams.map((t) => [t.name, rows.filter((r) => r.team_id === t.id)]);
  const rest = rows.filter((r) => !state.teams.some((t) => t.id === r.team_id)); if (rest.length) groups.push(['チーム未設定', rest]);
  for (const [name, list] of groups) {
    if (!list.length) continue;
    main.append(el('h2', { class: 'sec' }, txt(name)));
    list.sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101) || a.name.localeCompare(b.name, 'ja')).forEach((r) => main.append(el('div', { class: 'card att-row' },
      el('div', { class: 'att-main' }, el('b', { textContent: r.name }), el('div', { class: 'muted', textContent: r.n ? `行く${r.yes} ・ 遅れる${r.late} ・ 行けない${r.no} ・ 未回答${r.none}` : '対象の予定なし' })),
      el('div', { class: 'att-rate' + (r.rate != null && r.rate < 50 ? ' low' : ''), textContent: r.rate == null ? '–' : r.rate + '%' }))));
  }
}

// テスト: 画面で解答して自動採点。簡単=ルール、難しい=シチュエーション
async function viewTests(main, sec) {
  const [{ data: qs }, { data: rs }] = await Promise.all([q('quiz_questions', 'id', true), q('tests', 'taken_on', false)]);
  const run = state.quiz;
  if (run) {
    if (run.i >= run.qs.length) {
      const score = Math.round((run.ok / run.qs.length) * 100);
      sb.from('tests').insert({ taken_on: todayJst(), title: `${run.level}テスト`, kind: run.level, player_id: state.me.id, score });
      main.append(el('div', { class: 'card', style: 'text-align:center' }, ring(score, 120), el('h3', { textContent: `${run.qs.length}問中 ${run.ok}問 正解` }),
        el('p', { class: 'muted', textContent: '結果は「みんなの結果」に残りました。' }), el('button', { class: 'btn ball', type: 'button', textContent: '戻る', onclick: () => { state.quiz = null; render(); } })));
      return;
    }
    const qr = run.qs[run.i];
    main.append(el('div', { class: 'progress' }, el('span', { style: `width:${(run.i / run.qs.length) * 100}%` })), el('p', { class: 'muted', textContent: `${run.level}テスト ${run.i + 1} / ${run.qs.length}` }),
      el('div', { class: 'card' }, askQuestion(qr, (ok) => { if (ok) run.ok++; return el('button', { class: 'btn ball', type: 'button', style: 'margin-top:12px', textContent: run.i + 1 === run.qs.length ? '結果を見る' : '次の問題へ', onclick: () => { run.i++; render(); } }); })));
    return;
  }
  const start = (level) => { const pool = (qs || []).filter((x) => x.level === level).sort(() => Math.random() - 0.5).slice(0, 5); if (pool.length) { state.quiz = { level, qs: pool, i: 0, ok: 0 }; render(); } };
  main.append(el('div', { class: 'tiles' }, [['ルール', '簡単・基本のルール', 't0', '📖'], ['シチュエーション', '難しい・試合中の判断', 't1', '🧠']].map(([lv, hint, cls, ic]) => {
    const n = (qs || []).filter((x) => x.level === lv).length;
    const t = el('button', { class: 'tile ' + cls, type: 'button', disabled: !n, onclick: () => start(lv) }, el('i', { textContent: ic }), txt(`${lv}テスト`), el('small', { textContent: n ? `${hint}(最大5問)` : '問題がまだありません' }));
    return t;
  })));
  main.append(el('h2', { class: 'sec', textContent: 'みんなの結果' }));
  if (rs?.length) main.append(...testGroups(rs, sec)); else main.append(empty('✅', 'まだ結果がありません。'));
  if (isCoach()) {
    main.append(el('h2', { class: 'sec', textContent: '問題一覧(コーチ用。右下のボタンから追加できます)' }));
    if (qs?.length) qs.forEach((r) => main.append(genericCard('quiz', r, SECTIONS.quiz))); else main.append(empty('🧠', 'まだ問題がありません。'));
  }
}

async function viewList(main, key, sec) {
  if (key === 'notes' || key === 'goals') main.append(switcher(key, [['notes', 'ノート'], ['goals', '目標']]));
  const [col, asc] = sec.order;
  const { data, error } = await q(sec.table, col, asc), rows = visibleRows(sec, data || []);
  if (error) main.append(el('p', { class: 'msg', textContent: '読み込めませんでした' }));
  if (sec.private) main.append(el('p', { class: 'muted', textContent: isCoach() ? '選手が書いた内容は、本人とコーチだけが見られます。' : '自分とコーチだけが見られます。ほかの選手には見えません。' }));
  if (!rows.length) { main.append(empty(sec.icon || '🎾', canAdd(sec) ? 'まだありません。右下のボタンから追加できます。' : 'まだありません。')); return; }
  rows.forEach((r) => main.append(genericCard(key, r, sec)));
}

// アカウント(コーチ): 自分のパスワードを決める・変える。最初の仮のパスワードは、ここで自分のものに変える
function viewAccount(main) {
  const f1 = passwordField('pw1', 'new-password'), f2 = passwordField('pw2', 'new-password'), pw1 = f1.input, pw2 = f2.input;
  const msg = el('p', { class: 'msg' }), ok = el('p', { class: 'muted', style: 'color:var(--win);font-weight:700' });
  const form = el('form', {}, el('label', { htmlFor: 'pw1', textContent: '新しいパスワード(12文字以上。パスワード管理アプリで作ると安全です)' }), f1.wrap,
    el('label', { htmlFor: 'pw2', textContent: 'もう一度' }), f2.wrap, msg, ok, el('div', { class: 'actions' }, el('button', { class: 'btn ball', type: 'submit', textContent: 'パスワードを決める' })));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); ok.textContent = ''; msg.textContent = '';
    if (pw1.value.length < 12) { msg.textContent = 'パスワードは、12文字以上にしてください'; return; }
    if (pw1.value !== pw2.value) { msg.textContent = '2回の入力が、一致しません'; return; }
    const { error } = await sb.auth.updateUser({ password: pw1.value });
    if (error) { msg.textContent = 'できませんでした: ' + error.message; return; }
    pw1.value = ''; pw2.value = ''; ok.textContent = 'パスワードを決めました。次からは、メールアドレスとパスワードで入れます。';
  });
  main.append(el('div', { class: 'card' }, el('h3', { textContent: state.me.name }), el('div', { class: 'muted', textContent: roleName[state.me.role] || '' })),
    el('div', { class: 'card' }, el('h3', { textContent: 'ログイン用のパスワード' }), form),
    el('div', { class: 'card' }, el('h3', { textContent: 'この端末' }), el('p', { class: 'muted', textContent: '一度入ると、この端末が、ログインを覚えています。ログアウトしなければ、そのままです。ホーム画面に追加して使うと、より安定します。' }),
      el('button', { class: 'btn', type: 'button', textContent: 'ログアウト', onclick: () => $('logout').click() })));
}

// ---------- 全体 ----------
async function loadRefs() {
  const [p, t, h] = await Promise.all([sb.from('profiles').select('*'), sb.from('teams').select('*').order('id'), sb.from('app_settings').select('hidden').eq('id', 1)]); // 作った順(2年→1年の順で作ったので、2年が上に出る)
  state.players = window.TeamLogic.sortByKana(p.data); // どの画面でも、選手はあいうえお順
   state.teams = t.data || [];
  state.me = state.players.find((x) => x.id === state.session.user.id) || null;
  if (!h.error) state.hidden = window.TeamLogic.cleanHidden(h.data?.[0]?.hidden); // 読めないときは、今の状態のまま
}

async function render() {
  if (hidden(location.hash.slice(1))) { // 前に開いた住所や、ほかの画面のリンクからも、入れないようにする
    location.replace('#home'); return; }
  const key = location.hash.slice(1) || 'home', token = ++state.token;
  // 別の画面に移るときは、新しい内容が届くまで、前の画面の中身を残さない(同じ画面の更新では、ちらつかせない)
  if (state.shown !== key) $('main').replaceChildren(el('p', { class: 'muted', textContent: '読み込み中…' }));
  const sec = SECTIONS[key], tab = TABS.find((t) => t[0] === key)?.[0] || (MENU.includes(key) || IN_MENU.includes(key) ? 'menu' : 'home');
  $('title').textContent = key === 'home' ? 'HOME' : key === 'menu' ? 'MENU' : key === 'ranking' ? 'RANKING' : sec?.label || '';
  $('navin').replaceChildren(...TABS.map(([id, label, d]) => {
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); const path = document.createElementNS(NS, 'path'); path.setAttribute('d', d); svg.append(path);
    return el('a', { href: '#' + id, class: id === tab ? 'on' : '' }, el('span', { class: 'ic' }, svg), txt(label));
  }));
  const main = el('div');
  if (sec?.coachOnly && !isCoach()) main.append(empty('🔒', 'コーチだけが使えます。'));
  else if (key === 'home') await viewHome(main); else if (key === 'menu') viewMenu(main); else if (key === 'ranking') await viewRanking(main);
  else if (key === 'matches') await viewMatches(main, sec); else if (key === 'players') await viewPlayers(main, sec);
  else if (key === 'announcements') await viewAnnouncements(main, sec); else if (key === 'events') await viewEvents(main, sec);
  else if (key === 'account') viewAccount(main);
  else if (key === 'tests') await viewTests(main, sec); else if (key === 'fitness') await viewFitness(main, sec);
  else if (key === 'training') await viewTraining(main); else if (key === 'live') await viewLive(main);
  else if (sec) await viewList(main, key, sec);
  if (token !== state.token) return; // 画面を移動した後の古い結果は捨てる
  const fabSec = key === 'home' ? (canAdd(SECTIONS.matches) ? SECTIONS.matches : null) : key === 'tests' ? (isCoach() ? SECTIONS.quiz : null) : canAdd(sec) ? sec : null;
  $('fab').hidden = !fabSec || !!state.quiz; if (fabSec) { $('fab').textContent = fabSec.fab; $('fab').onclick = () => openSheet(fabSec); }
  if (state.flash) { main.prepend(el('p', { class: 'flash', textContent: state.flash })); state.flash = null; } // 保存した直後などの、一度だけのお知らせ
  $('main').replaceChildren(main); state.shown = key;
}

async function start() {
  const { data } = await sb.auth.getSession();
  state.session = data.session;
  if (!state.session) { showLogin(); hideSplash(); return; }
  await loadRefs();
  if (!state.me) { showLogin('プロフィールが見つかりません。コーチに連絡してください。'); hideSplash(); return; }
  $('nav').hidden = false; $('logout').hidden = false;
  render();
  hideSplash();
}

$('logout').addEventListener('click', async () => { await sb.auth.signOut(); state.session = null; state.me = null; location.hash = ''; showLogin(); }); // 先に session を空にして、古い情報で描き直されないようにする
window.addEventListener('hashchange', () => { closeSheet(); state.quiz = null; if (state.session) { scrollTo(0, 0); render(); } });
start();
