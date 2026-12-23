// 自動生成: npm run worker:build(worker/src/*.ts から作られます。直接は編集しないでください)
/**
 * 「手動更新ボタン」と「3時間おきの時計」の中継役(Cloudflare Worker)の、判断の部分。
 * 画面には GitHub の鍵を置けないので、鍵はこの中継役だけが持つ。
 *   画面のボタン → 中継役(合言葉・連続実行の確認) → GitHub Actions を起動
 *   時計(Cron Trigger) → 中継役(直近の実行が新しければ何もしない) → GitHub Actions を起動
 * GitHub の定期実行(schedule)は、混んでいると遅れたり飛ばされたりする(実際に8〜10時間おきになった)。
 * 時計は、それが予定どおり動かなかったときだけ、補う。
 */
/** 自宅PCから届く、奈良市・生駒市の空き。合言葉で認証したあと、型と範囲を検査してから保存する */
function validateIngest(body, allowedSites, maxItems = 20000) {
    const b = body;
    if (!b || typeof b !== "object")
        return null;
    const str = (v, n) => typeof v === "string" && v.length > 0 && v.length <= n;
    const sites = (Array.isArray(b.sites) ? b.sites : []).filter((x) => allowedSites.includes(x));
    if (!sites.length)
        return null;
    const inSites = new Set(sites);
    const slots = (Array.isArray(b.slots) ? b.slots : [])
        .filter((s) => !!s && typeof s === "object" && inSites.has(s.site)
        && /^\d{4}-\d{2}-\d{2}$/.test(s.date) && str(s.facility, 60) && str(s.court, 60)
        && typeof s.start === "number" && typeof s.end === "number"
        && s.start >= 0 && s.end <= 30 && s.start < s.end)
        .slice(0, maxItems)
        .map((s) => ({ date: s.date, site: s.site, facility: s.facility, court: s.court, start: s.start, end: s.end, ...(s.offline === true ? { offline: true } : {}) }));
    const status = (Array.isArray(b.status) ? b.status : [])
        .filter((r) => !!r && typeof r === "object" && inSites.has(r.s)
        && /^\d{4}-\d{2}-\d{2}$/.test(r.d) && str(r.f, 60) && str(r.t, 10))
        .slice(0, maxItems)
        .map((r) => ({ d: r.d, s: r.s, f: r.f, t: r.t, ...(str(r.l, 40) ? { l: r.l } : {}) }));
    const map = (o, ok) => {
        const out = {};
        if (o && typeof o === "object")
            for (const [k, v] of Object.entries(o).slice(0, 5000))
                if (str(k, 120) && inSites.has(k.split("|")[0]) && ok(v))
                    out[k] = v;
        return out;
    };
    return {
        updatedAt: new Date().toISOString(), sites, slots, status,
        contacts: map(b.contacts, (v) => !!v && typeof v === "object"),
        courtCodes: map(b.courtCodes, (v) => str(v, 20)),
        facilityUrls: map(b.facilityUrls, (v) => str(v, 300)),
    };
}
const ACTIVE = new Set(["queued", "in_progress", "waiting", "requested", "pending"]);
/** 直近の実行の状態から、新しく起動してよいかを決める(純粋関数) */
function decideRefresh(last, nowMs, cooldownSec = 600) {
    if (!last)
        return { result: "go" };
    if (ACTIVE.has(last.status))
        return { result: "running", since: last.created_at };
    const finished = Date.parse(last.updated_at);
    const wait = Math.ceil(cooldownSec - (nowMs - finished) / 1000);
    return wait > 0 ? { result: "cooldown", waitSec: wait } : { result: "go" };
}
/** 時計が、起動を見送る目安(分)。直近の実行が終わってから、これより新しければ何もしない */
const FRESH_MIN = 150;
/**
 * 時計(3時間おき)が起動してよいかを決める(純粋関数)。
 *   実行中 → 見送る(GitHub の定期実行が動いている)
 *   直近の実行が終わってから freshMin 分未満 → 見送る(GitHub の定期実行が、予定どおり動いた)
 *   それより古い(または実行の記録がない) → 起動する(GitHub の定期実行が飛ばされた)
 */
function decideScheduled(last, nowMs, freshMin = FRESH_MIN) {
    if (!last)
        return { result: "go" };
    if (ACTIVE.has(last.status))
        return { result: "running", since: last.created_at };
    const ageMin = (nowMs - Date.parse(last.updated_at)) / 60000;
    return ageMin < freshMin ? { result: "cooldown", waitSec: Math.ceil((freshMin - ageMin) * 60) } : { result: "go" };
}
/** 呼び出し元(画面を置いているサイト)だけを許可する */
function isAllowedOrigin(origin, allowed) {
    return !!origin && !!allowed && origin === allowed;
}
/** 合言葉の比較。長さや一致の速さから、中身を推測されないように、ハッシュにして比べる */
async function safeEqual(a, b) {
    const enc = new TextEncoder();
    const [ha, hb] = await Promise.all([
        crypto.subtle.digest("SHA-256", enc.encode(a)),
        crypto.subtle.digest("SHA-256", enc.encode(b)),
    ]);
    const x = new Uint8Array(ha), y = new Uint8Array(hb);
    let diff = 0;
    for (let i = 0; i < x.length; i++)
        diff |= x[i] ^ y[i];
    return diff === 0;
}
/**
 * 自宅PCの取り込みデータが、まだ新しいか(この時間以内か)。
 * 新しければそちらを優先し、古ければ(PCが止まっている間だけ)スマホの取り込みに切り替える。
 * src/courts/ingest.ts の mergeIngest の maxAgeH(既定6時間)と合わせてある
 */
function isFreshIngest(updatedAt, nowMs, maxAgeH = 6) {
    const t = Date.parse(updatedAt);
    if (isNaN(t))
        return false;
    const ageH = (nowMs - t) / 3600e3;
    return ageH >= 0 && ageH <= maxAgeH;
}
const ghHeaders = (token) => ({
    authorization: `Bearer ${token}`,
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    "user-agent": "tennis-court-refresh-worker",
});


const json = (body, status, origin) => new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: {
        "content-type": "application/json; charset=utf-8",
        "access-control-allow-origin": origin,
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "content-type",
        "access-control-max-age": "600",
        vary: "origin",
        "cache-control": "no-store",
    },
});
async function lastRun(env) {
    const url = `https://api.github.com/repos/${env.GH_OWNER}/${env.GH_REPO}/actions/workflows/${env.GH_WORKFLOW}/runs?per_page=1`;
    const res = await fetch(url, { headers: ghHeaders(env.GH_TOKEN) });
    if (!res.ok)
        throw new Error(`github runs ${res.status}`);
    const j = (await res.json());
    return j.workflow_runs?.[0];
}
/** 取得の実行を GitHub に頼む。GitHub の応答コードを返す(成功は 204) */
async function dispatch(env) {
    const res = await fetch(`https://api.github.com/repos/${env.GH_OWNER}/${env.GH_REPO}/actions/workflows/${env.GH_WORKFLOW}/dispatches`, { method: "POST", headers: { ...ghHeaders(env.GH_TOKEN), "content-type": "application/json" }, body: JSON.stringify({ ref: env.GH_REF }) });
    return res.status;
}
/** 時計(Cron Trigger)から呼ばれる。GitHub の定期実行が動いていなければ、起動する。結果は、ログにだけ出す */
async function runScheduled(env, nowMs = Date.now()) {
    try {
        const d = decideScheduled(await lastRun(env), nowMs);
        if (d.result !== "go")
            return `見送り: ${d.result}`;
        const status = await dispatch(env);
        return status === 204 ? "起動しました" : `起動に失敗(GitHub の応答 ${status}。鍵の期限切れ・権限を確認)`;
    }
    catch {
        return "失敗(GitHub に繋がらない、または鍵の期限切れ)";
    }
}
export default {
    async scheduled(event, env, ctx) {
        ctx.waitUntil(runScheduled(env).then((m) => console.log(`時計 ${event.cron ?? ""}: ${m}`)));
    },
    async fetch(request, env) {
        const path0 = new URL(request.url).pathname;
        // --- ブラウザ以外(自宅PC・GitHub のビルド)用。Origin は見ない。CORS は "*"(公開データの読み書き) ---
        // 自宅PCから、奈良市・生駒市の空きを受け取る(合言葉が必要)
        if (request.method === "POST" && path0 === "/ingest") {
            let body = null;
            try {
                body = await request.json();
            }
            catch { /* 壊れた本文 */ }
            const pass = body && typeof body.passcode === "string" ? body.passcode : "";
            if (!env.REFRESH_PASSCODE || !(await safeEqual(pass, env.REFRESH_PASSCODE))) {
                await new Promise((r) => setTimeout(r, 800));
                return json({ error: "bad_passcode" }, 401, "*");
            }
            if (!env.INGEST)
                return json({ error: "kv_not_configured" }, 500, "*");
            const data = validateIngest(body, ["奈良市", "生駒市"]);
            if (!data)
                return json({ error: "bad_data" }, 400, "*");
            await env.INGEST.put("kashikan", JSON.stringify(data), { expirationTtl: 86400 }); // 24時間で自然に消える
            return json({ ok: true, updatedAt: data.updatedAt, sites: data.sites, slots: data.slots.length }, 200, "*");
        }
        // スマホのブックマークレットから、奈良市・生駒市の空きを受け取る(緊急用。自宅PCが止まっている間だけ使われる)。
        // 合言葉は不要(ブックマークレットの中に秘密を書けないため)。その代わり、自宅PCのデータが新しければ、そちらを優先する
        if (request.method === "POST" && path0 === "/ingest-phone") {
            let body = null;
            try {
                body = await request.json();
            }
            catch { /* 壊れた本文 */ }
            if (!env.INGEST)
                return json({ error: "kv_not_configured" }, 500, "*");
            const data = validateIngest(body, ["奈良市", "生駒市"], 500); // スマホの取り込みは、せいぜい1〜2日分なので件数は絞る
            if (!data)
                return json({ error: "bad_data" }, 400, "*");
            await env.INGEST.put("kashikan-phone", JSON.stringify(data), { expirationTtl: 86400 });
            return json({ ok: true, updatedAt: data.updatedAt, sites: data.sites, slots: data.slots.length }, 200, "*");
        }
        // ビルドが、取り込んだデータを読む(公開データなので、合言葉は不要)。
        // 自宅PCのデータが新しければそれを使う。古い・無いときだけ、スマホの取り込みに切り替える
        if (request.method === "GET" && path0 === "/ingest-data") {
            const pcRaw = env.INGEST ? await env.INGEST.get("kashikan") : null;
            const pc = pcRaw ? JSON.parse(pcRaw) : null;
            if (pc && isFreshIngest(pc.updatedAt, Date.now()))
                return json(pc, 200, "*");
            const phoneRaw = env.INGEST ? await env.INGEST.get("kashikan-phone") : null;
            const phone = phoneRaw ? JSON.parse(phoneRaw) : null;
            return json(phone ?? pc ?? null, 200, "*");
        }
        const origin = request.headers.get("origin");
        // 画面を置いているサイト以外からは、受け付けない
        if (!isAllowedOrigin(origin, env.ALLOWED_ORIGIN))
            return new Response("forbidden", { status: 403 });
        const o = origin;
        const path = new URL(request.url).pathname;
        if (request.method === "OPTIONS")
            return json({}, 204, o);
        try {
            // 取得の状態(合言葉は不要。GitHub の実行の状態だけを返す)
            if (request.method === "GET" && path === "/status") {
                const r = await lastRun(env);
                const running = !!r && ["queued", "in_progress", "waiting", "requested", "pending"].includes(r.status);
                return json({ running, lastUpdatedAt: r?.updated_at ?? null, conclusion: r?.conclusion ?? null }, 200, o);
            }
            // 取得し直す依頼(合言葉が必要)
            if (request.method === "POST" && path === "/refresh") {
                let pass = "";
                try {
                    pass = String((await request.json()).passcode ?? "");
                }
                catch {
                    /* 本文が壊れていたら、合言葉なし扱い */
                }
                if (!env.REFRESH_PASSCODE || !(await safeEqual(pass, env.REFRESH_PASSCODE))) {
                    await new Promise((r) => setTimeout(r, 800)); // 総当たりを遅くする
                    return json({ error: "bad_passcode" }, 401, o);
                }
                const d = decideRefresh(await lastRun(env), Date.now(), Number(env.COOLDOWN_SEC ?? 600));
                if (d.result !== "go")
                    return json(d, 200, o);
                const status = await dispatch(env);
                if (status !== 204)
                    return json({ error: "github_dispatch", status }, 502, o);
                return json({ result: "started" }, 200, o);
            }
            return json({ error: "not_found" }, 404, o);
        }
        catch {
            return json({ error: "github" }, 502, o);
        }
    },
};
