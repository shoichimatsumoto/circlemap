import type { Work } from "@/lib/types";

/** DMMの価格文字列。空・非数・0以下は欠損として扱う */
export function parseDmmAmount(value?: string): number | undefined {
  if (value == null) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  // "660~"（複数版あり）や "1,320" の表記にも対応する
  const amount = Number(trimmed.replace(/,/g, "").replace(/[~〜]$/, ""));
  if (!Number.isFinite(amount) || amount <= 0) return undefined;
  return amount;
}

function positiveAmount(value: number | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  return value;
}

function cleanUrl(url?: string): string | undefined {
  const value = url?.trim();
  return value ? value : undefined;
}

function isAffiliateUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.searchParams.get("af_id")) return true;
    return (
      parsed.hostname === "al.fanza.co.jp" || parsed.hostname === "al.dmm.co.jp"
    );
  } catch {
    return /(?:^|[?&])af_id=/.test(url);
  }
}

/**
 * 作品ページでは今回取得した購入URLを使う。
 * APIのURLが無い、またはアフィリエイトリンクでない場合だけDBのURLへ戻す。
 */
export function preferFreshAffiliateUrl(
  fresh?: string,
  stored?: string
): string | undefined {
  const next = cleanUrl(fresh);
  const previous = cleanUrl(stored);
  if (!next) return previous;
  if (!previous) return next;
  if (isAffiliateUrl(next) || !isAffiliateUrl(previous)) return next;
  return previous;
}

/** 正の最新価格を優先。0や欠損はDB価格へ戻す */
export function preferFreshPrice(fresh: number | undefined, stored: number): number {
  return (
    positiveAmount(fresh) ??
    positiveAmount(stored) ??
    (Number.isFinite(stored) ? stored : 0)
  );
}

export function discountPercent(
  price: number,
  listPrice: number
): number | undefined {
  if (!(listPrice > price) || price <= 0 || listPrice <= 0) return undefined;
  const percent = Math.round(((listPrice - price) / listPrice) * 100);
  return percent >= 1 ? percent : undefined;
}

export type FreshWorkCommerce = {
  affiliateUrl?: string;
  price: number;
  listPrice?: number;
  saleEndsAt?: string;
};

/** 作品ページ表示時だけ、DBより今回のDMM価格・購入URLを優先する */
export function mergeFreshWorkCommerce(
  stored: Pick<Work, "affiliateUrl" | "price">,
  fresh: Pick<Work, "affiliateUrl" | "price" | "listPrice" | "saleEndsAt">
): FreshWorkCommerce {
  const freshPrice = positiveAmount(fresh.price);
  const price = preferFreshPrice(fresh.price, stored.price);
  const listPrice = positiveAmount(fresh.listPrice);
  const onSale =
    freshPrice != null && listPrice != null && listPrice > price && price > 0;

  return {
    affiliateUrl: preferFreshAffiliateUrl(fresh.affiliateUrl, stored.affiliateUrl),
    price,
    ...(onSale ? { listPrice } : {}),
    ...(onSale && fresh.saleEndsAt ? { saleEndsAt: fresh.saleEndsAt } : {}),
  };
}

/** "2026-12-25 10:00:00" → "12/25"。形式が違えば undefined */
export function formatCampaignEnd(value?: string): string | undefined {
  const m = value?.match(/^\d{4}-(\d{2})-(\d{2})/);
  if (!m) return undefined;
  return `${Number(m[1])}/${Number(m[2])}`;
}

export type WorkPriceView = {
  price: number;
  listPrice?: number;
  discountPercent?: number;
  saleEndsAt?: string;
  onSale: boolean;
};

export function workPriceView(
  work: Pick<Work, "price" | "listPrice" | "saleEndsAt">
): WorkPriceView {
  const price = Number.isFinite(work.price) ? work.price : 0;
  const listPrice = positiveAmount(work.listPrice);
  const onSale = listPrice != null && price > 0 && listPrice > price;
  return {
    price,
    ...(onSale ? { listPrice } : {}),
    ...(onSale ? { discountPercent: discountPercent(price, listPrice) } : {}),
    ...(onSale && work.saleEndsAt ? { saleEndsAt: work.saleEndsAt } : {}),
    onSale,
  };
}
