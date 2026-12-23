import { decideRefresh, decideScheduled, ghHeaders, isAllowedOrigin, isFreshIngest, safeEqual, validateIngest, type Env, type RunInfo } from "./logic";

const json = (body: unknown, status: number, origin: string) =>
  new Response(status === 204 ? null : JSON.stringify(body), { // 204 は本文を持てない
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

async function lastRun(env: Env): Promise<RunInfo | undefined> {
  const url = `https://api.github.com/repos/${env.GH_OWNER}/${env.GH_REPO}/actions/workflows/${env.GH_WORKFLOW}/runs?per_page=1`;
  const res = await fetch(url, { headers: ghHeaders(env.GH_TOKEN) });
  if (!res.ok) throw new Error(`github runs ${res.status}`);
  const j = (await res.json()) as { workflow_runs?: RunInfo[] };
  return j.workflow_runs?.[0];
}

/** 取得の実行を GitHub に頼む。GitHub の応答コードを返す(成功は 204) */
async function dispatch(env: Env): Promise<number> {
  const res = await fetch(
    `https://api.github.com/repos/${env.GH_OWNER}/${env.GH_REPO}/actions/workflows/${env.GH_WORKFLOW}/dispatches`,
    { method: "POST", headers: { ...ghHeaders(env.GH_TOKEN), "content-type": "application/json" }, body: JSON.stringify({ ref: env.GH_REF }) },
  );
  return res.status;
}

// Cloudflare の型を読み込まずに済むよう、使う分だけ宣言する
interface CronEvent { cron?: string; scheduledTime?: number }
interface Ctx { waitUntil(p: Promise<unknown>): void }

/** 時計(Cron Trigger)から呼ばれる。GitHub の定期実行が動いていなければ、起動する。結果は、ログにだけ出す */
export async function runScheduled(env: Env, nowMs = Date.now()): Promise<string> {
  try {
    const d = decideScheduled(await lastRun(env), nowMs);
    if (d.result !== "go") return `見送り: ${d.result}`;
    const status = await dispatch(env);
    return status === 204 ? "起動しました" : `起動に失敗(GitHub の応答 ${status}。鍵の期限切れ・権限を確認)`;
  } catch {
    return "失敗(GitHub に繋がらない、または鍵の期限切れ)";
  }
}

export default {
  async scheduled(event: CronEvent, env: Env, ctx: Ctx): Promise<void> {
    ctx.waitUntil(runScheduled(env).then((m) => console.log(`時計 ${event.cron ?? ""}: ${m}`)));
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const path0 = new URL(request.url).pathname;

    // --- ブラウザ以外(自宅PC・GitHub のビルド)用。Origin は見ない。CORS は "*"(公開データの読み書き) ---
    // 自宅PCから、奈良市・生駒市の空きを受け取る(合言葉が必要)
    if (request.method === "POST" && path0 === "/ingest") {
      let body: unknown = null;
      try { body = await request.json(); } catch { /* 壊れた本文 */ }
      const pass = body && typeof (body as { passcode?: unknown }).passcode === "string" ? (body as { passcode: string }).passcode : "";
      if (!env.REFRESH_PASSCODE || !(await safeEqual(pass, env.REFRESH_PASSCODE))) {
        await new Promise((r) => setTimeout(r, 800));
        return json({ error: "bad_passcode" }, 401, "*");
      }
      if (!env.INGEST) return json({ error: "kv_not_configured" }, 500, "*");
      const data = validateIngest(body, ["奈良市", "生駒市"]);
      if (!data) return json({ error: "bad_data" }, 400, "*");
      await env.INGEST.put("kashikan", JSON.stringify(data), { expirationTtl: 86400 }); // 24時間で自然に消える
      return json({ ok: true, updatedAt: data.updatedAt, sites: data.sites, slots: data.slots.length }, 200, "*");
    }
    // スマホのブックマークレットから、奈良市・生駒市の空きを受け取る(緊急用。自宅PCが止まっている間だけ使われる)。
    // 合言葉は不要(ブックマークレットの中に秘密を書けないため)。その代わり、自宅PCのデータが新しければ、そちらを優先する
    if (request.method === "POST" && path0 === "/ingest-phone") {
      let body: unknown = null;
      try { body = await request.json(); } catch { /* 壊れた本文 */ }
      if (!env.INGEST) return json({ error: "kv_not_configured" }, 500, "*");
      const data = validateIngest(body, ["奈良市", "生駒市"], 500); // スマホの取り込みは、せいぜい1〜2日分なので件数は絞る
      if (!data) return json({ error: "bad_data" }, 400, "*");
      await env.INGEST.put("kashikan-phone", JSON.stringify(data), { expirationTtl: 86400 });
      return json({ ok: true, updatedAt: data.updatedAt, sites: data.sites, slots: data.slots.length }, 200, "*");
    }
    // ビルドが、取り込んだデータを読む(公開データなので、合言葉は不要)。
    // 自宅PCのデータが新しければそれを使う。古い・無いときだけ、スマホの取り込みに切り替える
    if (request.method === "GET" && path0 === "/ingest-data") {
      const pcRaw = env.INGEST ? await env.INGEST.get("kashikan") : null;
      const pc = pcRaw ? JSON.parse(pcRaw) : null;
      if (pc && isFreshIngest(pc.updatedAt, Date.now())) return json(pc, 200, "*");
      const phoneRaw = env.INGEST ? await env.INGEST.get("kashikan-phone") : null;
      const phone = phoneRaw ? JSON.parse(phoneRaw) : null;
      return json(phone ?? pc ?? null, 200, "*");
    }

    const origin = request.headers.get("origin");
    // 画面を置いているサイト以外からは、受け付けない
    if (!isAllowedOrigin(origin, env.ALLOWED_ORIGIN)) return new Response("forbidden", { status: 403 });
    const o = origin as string;
    const path = new URL(request.url).pathname;

    if (request.method === "OPTIONS") return json({}, 204, o);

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
          pass = String(((await request.json()) as { passcode?: unknown }).passcode ?? "");
        } catch {
          /* 本文が壊れていたら、合言葉なし扱い */
        }
        if (!env.REFRESH_PASSCODE || !(await safeEqual(pass, env.REFRESH_PASSCODE))) {
          await new Promise((r) => setTimeout(r, 800)); // 総当たりを遅くする
          return json({ error: "bad_passcode" }, 401, o);
        }
        const d = decideRefresh(await lastRun(env), Date.now(), Number(env.COOLDOWN_SEC ?? 600));
        if (d.result !== "go") return json(d, 200, o);
        const status = await dispatch(env);
        if (status !== 204) return json({ error: "github_dispatch", status }, 502, o);
        return json({ result: "started" }, 200, o);
      }
      return json({ error: "not_found" }, 404, o);
    } catch {
      return json({ error: "github" }, 502, o);
    }
  },
};
