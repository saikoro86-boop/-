// 奈良県テニス協会(nara-tennis.com)の大会一覧ページを読む、通信をしない純粋な部分。
// 「結果」と書かれた PDF へのリンクだけを拾う(ラベルの文字、もしくは URL のどちらかに「結果」が含まれるもの)。

/** 大会一覧ページの HTML から、「結果」と書かれた PDF へのリンク一覧を返す(重複は除く) */
export function extractResultPdfLinks(html, baseUrl) {
  const out = new Set();
  const re = /<a[^>]+href="([^"]+?\.pdf)"[^>]*>([^<]*)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const [, href, label] = m;
    if (/結果/.test(label) || /結果/.test(href)) out.add(new URL(href, baseUrl).toString());
  }
  return [...out];
}
