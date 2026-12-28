/**
 * 空きの取り込み用ブックマークレットを生成する(木津川市・奈良市・生駒市)。
 *   npm run bookmarklet            (APP_URL を環境変数で上書き可能)
 * 出力: public/bookmarklet.html(登録用ページ)
 *
 * ブックマークレットは、ユーザーが自分のブラウザで開いている空き状況画面の HTML を読み、
 * アプリの URL の #import=<base64> に載せて開くだけ。サイトへの追加リクエストはしない。
 *
 * 奈良市・生駒市(かしかん方式)と木津川市は、別々のブックマークレットにする(2026-12 に変更)。
 * 1つにまとめると文字数が長くなりすぎ、iPhone のブックマーク編集画面で貼り付けた住所が
 * 途中で切れて動かなくなることがあったため。使う側は、自分の市のものだけ登録すればよい。
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as ts from "typescript";

export type BookmarkletTarget = "kashikan" | "kizugawa";

/**
 * ブックマークレットに入れるファイル(依存の順)。import 文は取り除いて、1つにつなげる。
 * ここにないファイルの関数は、ブックマークレットの中では使えない(tests/bookmarklet.test.ts が、実際に動かして確かめる)
 */
const SOURCES: Record<BookmarkletTarget, string[]> = {
  kashikan: ["src/courts/kashikan.ts", "src/courts/kashikan-page.ts"],
  kizugawa: ["src/courts/keys.ts", "src/courts/kizugawa.ts"],
};

const transpile = (file: string) =>
  ts
    .transpileModule(readFileSync(file, "utf-8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.ESNext, removeComments: true },
    })
    .outputText.replace(/^import [^;]*;\s*$/gm, "") // 型の import と、上でつなげるファイルからの import だけなので除去
    .replace(/\bexport\s+/g, "");

const kashikanEntry = (appUrl: string, workerUrl: string) => `
var html = document.documentElement.outerHTML;
var site = kashikanSiteOf(location.href);
if (!site) {
  alert("奈良市・生駒市の「目的で検索」の結果(1日表示)が出ている画面で押してください。");
} else {
  var page = parseKashikanPage(html, site);
  if (!page) {
    alert("読み取れませんでした。「目的で検索」でテニスを選び、表示を「1日」にした、○や×の表が出ている画面で押してください。(日付: " + kashikanPageDate(html) + " / 表の数: " + (html.split('class="koma-area"').length - 1) + ")");
  } else {
    var payload = { source: "import", importedAt: new Date().toISOString(), slots: page.slots, covers: [{ s: page.site, d: page.date }] };
    // 自宅PCが止まっている間だけ使われる、緊急の共有(詳しくは worker/README.md)。送れなくても取り込み自体は続ける
    if (${JSON.stringify(workerUrl)} && navigator.sendBeacon) {
      try {
        var shareBody = JSON.stringify({ sites: [page.site], slots: page.slots, status: [], contacts: {}, courtCodes: {}, facilityUrls: {} });
        navigator.sendBeacon(${JSON.stringify(workerUrl)} + "/ingest-phone", new Blob([shareBody], { type: "application/json" }));
      } catch (e) { /* 共有できなくても、このスマホへの取り込みは続ける */ }
    }
    var b64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
    location.href = ${JSON.stringify(appUrl)} + "#import=" + b64;
  }
}`;

const kizugawaEntry = (appUrl: string) => `
var html = document.documentElement.outerHTML;
var slots = parseKizugawaHtml(html);
if (!slots.length) {
  alert("空き情報が見つかりませんでした。木津川市の「施設別空き状況照会」の表が出ている画面で押してください。");
} else {
  var sites = {}; slots.forEach(function (x) { sites[x.site] = 1; });
  var payload = { source: "import", importedAt: new Date().toISOString(), slots: slots, covers: Object.keys(sites).map(function (s) { return { s: s }; }) };
  var b64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
  location.href = ${JSON.stringify(appUrl)} + "#import=" + b64;
}`;

/** ブックマークレットの中身(JavaScript)。appUrl は、取り込んだ結果を渡すアプリの住所。workerUrl は、奈良市・生駒市の分を、自宅PCが止まっている間だけ全員と共有するための中継役の住所(空なら共有しない。木津川市では使わない) */
export function bookmarkletCode(appUrl: string, workerUrl = "", target: BookmarkletTarget = "kashikan"): string {
  const entry = target === "kashikan" ? kashikanEntry(appUrl, workerUrl) : kizugawaEntry(appUrl);
  return `(function(){${SOURCES[target].map(transpile).join("\n")}\n${entry}\n})();`;
}

function main() {
  const APP_URL = process.env.APP_URL ?? "https://saikoro86-boop.github.io/-/";
  const WORKER_URL = process.env.WORKER_URL ?? "https://sweet-bird-6d99.saikoro86.workers.dev";
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const toBookmarklet = (target: BookmarkletTarget) => "javascript:" + encodeURIComponent(bookmarkletCode(APP_URL, WORKER_URL, target).replace(/\n\s*/g, " "));

  const kashikanBm = toBookmarklet("kashikan");
  const kizugawaBm = toBookmarklet("kizugawa");

  writeFileSync(
    "public/bookmarklet.html",
    `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>空きを取り込む</title>
<style>body{font:16px/1.6 -apple-system,"Hiragino Sans",sans-serif;margin:0;padding:16px;max-width:640px}
a.bm{display:inline-block;padding:10px 18px;border-radius:999px;background:#1a7a43;color:#fff;text-decoration:none;font-weight:600}
textarea{width:100%;height:8em;font:12px monospace}h2{font-size:18px;margin-top:1.6em}li{margin:.3em 0}
section{border-top:1px solid #ccc;margin-top:2em;padding-top:1em}</style></head>
<body>
<h1>空きを取り込む</h1>
<p>この3つの市の予約サイトは、自動で空きを取りに行けません。代わりに、<b>あなたが自分のスマホで開いた画面</b>から、ボタン1つで空きを読み取ります。予約サイトへの追加のアクセスはしません。ログインも不要です。使う市のものだけ、登録してください(両方登録してもかまいません)。</p>

<section>
<h2>奈良市・生駒市</h2>
<p><b>1. 最初に1回だけ: ブックマークに登録する</b></p>
<p><b>iPhone(Safari):</b></p>
<ol>
<li>下の枠の文字を長押しして、「すべてを選択」→「コピー」。</li>
<li>このページを、共有ボタン →「ブックマークを追加」で保存する(名前は「奈良・生駒の空き」など)。</li>
<li>ブックマークの一覧を開き、「編集」→ いま保存したブックマーク → 2行目(住所)を全部消して、コピーした文字を貼り付けて「完了」。</li>
</ol>
<textarea readonly onclick="this.select()">${esc(kashikanBm)}</textarea>
<p><b>パソコン:</b> 下のボタンを、ブックマークバーへドラッグします。</p>
<p><a class="bm" href="${esc(kashikanBm)}">奈良・生駒の空きを取り込む</a></p>
<p><b>2. 使う</b></p>
<ol>
<li>予約サイトを開き、「目的で検索」でテニス(硬式テニスなど)と、見たい日を選んで検索する。</li>
<li>表示が<b>「1日」</b>で、○や×の表が出ている画面で、登録したブックマークを押す。</li>
<li>このアプリが開き、その日の空きが出ます。ほかの日も見たいときは、日を変えて、もう一度押します(取り込んだ日は、たまっていきます)。</li>
</ol>
<p>自宅PCが止まっている間だけ、この取り込みがほかの2人にも共有されます(自宅PCが動いていれば、そちらが優先されます)。</p>
</section>

<section>
<h2>木津川市</h2>
<p><b>1. 最初に1回だけ: ブックマークに登録する</b></p>
<p><b>iPhone(Safari):</b></p>
<ol>
<li>下の枠の文字を長押しして、「すべてを選択」→「コピー」。</li>
<li>このページを、共有ボタン →「ブックマークを追加」で保存する(名前は「木津川の空き」など)。</li>
<li>ブックマークの一覧を開き、「編集」→ いま保存したブックマーク → 2行目(住所)を全部消して、コピーした文字を貼り付けて「完了」。</li>
</ol>
<textarea readonly onclick="this.select()">${esc(kizugawaBm)}</textarea>
<p><b>パソコン:</b> 下のボタンを、ブックマークバーへドラッグします。</p>
<p><a class="bm" href="${esc(kizugawaBm)}">木津川の空きを取り込む</a></p>
<p><b>2. 使う</b></p>
<ol>
<li>予約システムで、「施設別空き状況照会」の表(○と×の画像)が出ている画面を開く。</li>
<li>ブックマークを押す。画面に出ている期間(7日間または31日間)が、まとめて取り込まれます。</li>
</ol>
</section>

<p style="margin-top:2em;">押してすぐアプリに出る分は、<b>このスマホにだけ</b>保存されます(ほかの人の画面にはすぐには出ません)。24時間たつと「古い可能性」と表示されます。奈良市・生駒市は、上の通り別経路でも送られ、自宅PCが止まっていれば、次の自動更新(最大3時間後)でほかの2人の画面にも反映されます。</p>
<p>押しても何も起きないときは、予約サイトがこの仕組みを止めている可能性があります。そのときは教えてください。</p>
<p><a href="./">アプリに戻る</a></p>
</body></html>`,
  );
  console.log(`public/bookmarklet.html を生成(奈良・生駒 ${kashikanBm.length} 文字 / 木津川 ${kizugawaBm.length} 文字, APP_URL=${APP_URL})`);
}

if (require.main === module) main();
