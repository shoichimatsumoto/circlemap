export type MediaType = "manga" | "cg" | "voice" | "game" | "ai";

export type Work = {
  id: string;
  title: string;
  mediaType: MediaType;
  price: number;
  /** 通常価格。現在価格より高いときだけセール表示に使う */
  listPrice?: number;
  /** セール終了日（"M/D"）。DMM API の campaign.date_end から。セール中だけ表示 */
  saleEndsAt?: string;
  duration?: string;
  pages?: number;
  date: string;
  tags: string[];
  circleId: string;
  circleName: string;
  affiliateUrl?: string;
  thumbnailUrl?: string;
  sampleImages?: string[];
  description?: string;
  /** FANZA 人気順（1 = 最上位）。人気API同期時のみ付与 */
  popularityRank?: number;
};

export type Circle = {
  id: string;
  name: string;
  initial: string;
  description: string;
  workCount: number;
  latestDate: string;
  avgPrice: number;
  mangaCount: number;
  cgCount: number;
  voiceCount: number;
  gameCount: number;
  aiCount: number;
  tags: string[];
};

export type DataSource = "mock" | "dmm" | "supabase";

export const MEDIA_LABELS: Record<MediaType, string> = {
  manga: "📕",
  cg: "🎨",
  voice: "🎧",
  game: "🎮",
  ai: "✨",
};

export const MEDIA_NAMES: Record<MediaType, string> = {
  manga: "漫画",
  cg: "CG",
  voice: "音声",
  game: "ゲーム",
  ai: "AI",
};

export function formatPrice(price: number): string {
  return `¥${price.toLocaleString("ja-JP")}`;
}

export function formatWorkMeta(work: Work): string {
  const parts = [formatPrice(work.price)];
  if (work.duration) parts.push(work.duration);
  if (work.pages) parts.push(`${work.pages}P`);
  return parts.join(" · ");
}

export function circleInitial(name: string): string {
  return name.charAt(0) || "?";
}
