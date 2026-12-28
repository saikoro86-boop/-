/**
 * 「いつでも貸館」(PASTORALE 社 / k6.p-kashikan.jp) 系の公共施設予約サイトの、
 * 「目的で検索」画面(HTML)を読む純粋関数。取得(通信)の部分は ./kashikan-fetch に分けてある
 * (ここは通信をしないので、ブックマークレットにもそのまま含められる)。
 */

export interface Slot {
  /** 開始時刻(時) */
  start: number;
  /** 終了時刻(時) */
  end: number;
  /** 〇=空き / ×=予約済み / その他の記号(抽選・休止など)はそのまま */
  mark: string;
}

export interface CourtAvailability {
  facility: string;
  court: string;
  slots: Slot[];
  /** どの目的コード(035=硬式テニス など)の検索で出たか。公式サイトの検索結果を同じ条件で開くために使う */
  code?: string;
}

export interface KashikanSite {
  id: string;
  name: string;
  /** 例: https://k6.p-kashikan.jp/nara-city/index.php */
  url: string;
}

const FIRST_HOUR = 9;

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/<[^>]+>/g, "")
    .trim();

/** 検索結果 HTML を施設・コート・時間帯ごとの空きに変換する(純粋関数) */
export function parseAvailability(html: string): CourtAvailability[] {
  const result: CourtAvailability[] = [];
  const areas = html.split('<div class="koma-area">').slice(1);
  for (const area of areas) {
    const facility = decode(area.match(/<h3[^>]*>(.*?)<\/h3>/s)?.[1] ?? "");
    const rows = area.match(/<table class="koma-table"[^>]*>[\s\S]*?<\/table>/g) ?? [];
    for (const row of rows) {
      const court = row.match(/<td[^>]*class="name"[^>]*>(.*?)<\/td>/s);
      if (!court) continue; // ヘッダ行
      let hour = FIRST_HOUR;
      const slots: Slot[] = [];
      const cells = row.matchAll(/<td\b([^>]*?)>([\s\S]*?)<\/td>/g);
      for (const c of cells) {
        const attrs = c[1];
        if (/class="name"/.test(attrs)) continue;
        const width = attrs.match(/width:\s*(\d+)px/); // ブラウザが書き直した形(width: 49px)も読む
        if (!width) continue;
        // 1時間 = 49px。複数時間にまたがるセルは 49 + 50*(n-1) px
        const hours = Math.max(1, Math.round((Number(width[1]) + 1) / 50));
        // 予約操作できるセルには '09001200' 形式の時間枠が入っている。あればそちらを優先
        const range = attrs.match(/'(\d{2})(\d{2})(\d{2})(\d{2})'/);
        const start = range ? Number(range[1]) + Number(range[2]) / 60 : hour;
        const end = range ? Number(range[3]) + Number(range[4]) / 60 : hour + hours;
        slots.push({ start, end, mark: decode(c[2]) });
        hour += hours;
      }
      result.push({ facility, court: decode(court[1]), slots });
    }
  }
  return result;
}

/**
 * 「利用目的 = テニス」で検索した結果は、すべてテニスの扱い(球技場・運動場・庭球場なども含む)。
 * ただし、会議室・研修室・トレーニング室などの「部屋」は、コートではないので除く。
 */
const NOT_A_PLAYING_SPACE = /会議|研修|トレーニング|控室|更衣|和室|作法|調理|視聴覚|本部|事務|ロッカー|倉庫|談話|ホール|ロビー/;
export const isPlayingSpace = (c: { court: string }) => !NOT_A_PLAYING_SPACE.test(c.court);
export const isTennisCourt = (c: CourtAvailability) => isPlayingSpace(c);

// 〇(U+3007) / ○(U+25CB) / ◯(U+25EF) の表記ゆれを吸収する
export const isOpen = (s: Slot) => /^[\u3007\u25cb\u25ef]$/.test(s.mark);
