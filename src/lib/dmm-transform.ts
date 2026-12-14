import type { DmmItem } from "@/lib/dmm-types";
import { buildAffiliateUrl, resolveAffiliateUrl } from "@/lib/dmm-affiliate";
import { pickBestDmmImageUrl } from "@/lib/dmm-image";
import type { Circle, MediaType, Work } from "@/lib/types";
import { circleInitial } from "@/lib/types";
import { formatCampaignEnd, parseDmmAmount } from "@/lib/work-offer";

const GAME_GENRE_RE =
  /ゲーム|シミュレーション|デモ・体験版|RPG|SLG|アドベンチャー|アクション|格闘|パズル|育成/i;

/** タグ・カテゴリからゲーム作品か判定（同人フロアのシミュレーション系も含む） */
export function isGameLikeText(
  text: string,
  category = ""
): boolean {
  return category.includes("ゲーム") || GAME_GENRE_RE.test(text);
}

/** タグ・カテゴリから音声作品か判定（「音声付き」付きゲームは除外） */
export function isVoiceLikeText(
  text: string,
  category = "",
  hasVoiceActor = false
): boolean {
  if (isGameLikeText(text, category)) return false;

  if (category.includes("ボイス")) return true;
  if (category.includes("音声") && !category.includes("音声付")) return true;
  if (/ボイス|ASMR|言葉責め|耳舐|喘ぎ|淫語|シチュエーション音声/i.test(text)) {
    return true;
  }
  if (hasVoiceActor) return true;

  return false;
}

/** タグ・カテゴリ・タイトルから AI生成／一部AI 作品か判定（AI補助のみは除外） */
export function isAiLikeText(text: string, genreNames: string[] = []): boolean {
  if (
    genreNames.some(
      (g) =>
        g === "AI" ||
        g === "AI生成" ||
        g === "一部AI" ||
        g === "AI一部利用" ||
        g === "新規(AI)サークル"
    )
  ) {
    return true;
  }
  if (/AI生成|一部AI|AI一部利用|【AI生成】|【一部AI】|【AI】/i.test(text)) {
    return true;
  }
  // 「AI補助」だけの作品は媒体AIにしない
  return false;
}

export function detectMediaType(item: DmmItem): MediaType {
  if (
    item.service_code === "pcgame" ||
    item.floor_code === "digital_pcgame"
  ) {
    return "game";
  }

  const category = item.category_name ?? "";
  const genres = item.iteminfo?.genre?.map((g) => g.name) ?? [];
  const genreText = genres.join(" ");
  const text = `${category} ${genreText} ${item.title}`;
  const hasVoiceActor = (item.iteminfo?.voice_actor?.length ?? 0) > 0;

  // AI生成・一部AI は媒体として優先（漫画／CGにしない）
  if (isAiLikeText(text, genres)) {
    return "ai";
  }

  if (isGameLikeText(text, category)) {
    return "game";
  }

  if (isVoiceLikeText(text, category, hasVoiceActor)) {
    return "voice";
  }

  if (
    category.includes("CG") ||
    category.includes("イラスト") ||
    /CG集|CG・|イラスト集|画集|CGコミック|画像集/i.test(text)
  ) {
    return "cg";
  }

  return "manga";
}

function formatDmmDate(date?: string): string {
  if (!date) return "—";
  const [ymd] = date.split(" ");
  return ymd.replace(/-/g, "/");
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^\w\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf-]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "unknown"
  );
}

export function extractSampleImages(item: DmmItem): string[] {
  const large = item.sampleImageURL?.sample_l?.image ?? [];
  const small = item.sampleImageURL?.sample_s?.image ?? [];
  const count = Math.max(large.length, small.length);
  const images: string[] = [];

  for (let i = 0; i < count; i++) {
    const best = pickBestDmmImageUrl(large[i], small[i]);
    if (best) images.push(best);
  }

  return [...new Set(images)];
}

/** FANZA 作品コメント（HTML混在あり）。なければ undefined */
export function cleanDmmComment(comment?: string): string | undefined {
  if (!comment?.trim()) return undefined;
  const text = comment
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return text.length >= 12 ? text : undefined;
}

/** 旧データで category_name が入っているだけの description を除外 */
export function isUsefulWorkDescription(text?: string): boolean {
  if (!text?.trim()) return false;
  const t = text.trim();
  if (t.length < 20) return false;
  if (/^同人(\s*[（(].*[）)])?$/.test(t)) return false;
  if (/^(デジタル本|PCゲーム|同人誌)/.test(t) && t.length < 40) return false;
  return true;
}

export function dmmItemToWork(item: DmmItem): Work {
  const maker = item.iteminfo?.maker?.[0];
  const circleName = maker?.name ?? "不明なサークル";
  const circleId = maker?.id ? String(maker.id) : slugify(circleName);
  const genres = item.iteminfo?.genre?.map((g) => g.name) ?? [];
  const thumbnailUrl = pickBestDmmImageUrl(
    item.imageURL?.large,
    item.imageURL?.small
  );
  const sampleImages = extractSampleImages(item);
  const pages = Number(item.volume);
  const description = cleanDmmComment(item.comment);
  const listPrice = parseDmmAmount(item.prices?.list_price);
  const campaign = Array.isArray(item.campaign) ? item.campaign[0] : item.campaign;
  const saleEndsAt = formatCampaignEnd(campaign?.date_end);


  return {
    id: item.content_id,
    title: item.title,
    mediaType: detectMediaType(item),
    price: parseDmmAmount(item.prices?.price) ?? 0,
    ...(listPrice != null ? { listPrice } : {}),
    ...(saleEndsAt ? { saleEndsAt } : {}),
    date: formatDmmDate(item.date),
    tags: genres.slice(0, 6),
    circleId,
    circleName,
    affiliateUrl:
      resolveAffiliateUrl(item.affiliateURL) ?? buildAffiliateUrl(item.URL),
    thumbnailUrl,
    sampleImages: sampleImages.length > 0 ? sampleImages : undefined,
    description,
    pages: Number.isFinite(pages) && pages > 0 ? pages : undefined,
  };
}

export function dmmItemsToWorks(items: DmmItem[]): Work[] {
  return items.map(dmmItemToWork);
}

export function filterWorksByMedia(works: Work[], mediaType: MediaType): Work[] {
  return works.filter((work) => work.mediaType === mediaType);
}

export function dedupeWorks(works: Work[]): Work[] {
  const seen = new Set<string>();
  return works.filter((work) => {
    if (seen.has(work.id)) return false;
    seen.add(work.id);
    return true;
  });
}

export function buildCircleFromWorks(
  circleId: string,
  works: Work[]
): Circle | null {
  if (works.length === 0) return null;

  const name = works[0].circleName;
  const counts: Record<MediaType, number> = {
    manga: 0,
    cg: 0,
    voice: 0,
    game: 0,
    ai: 0,
  };

  for (const work of works) {
    counts[work.mediaType]++;
  }

  const prices = works.map((w) => w.price).filter((p) => p > 0);
  const avgPrice =
    prices.length > 0
      ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length)
      : 0;

  const tagSet = new Set<string>();
  works.forEach((w) => w.tags.slice(0, 3).forEach((t) => tagSet.add(t)));

  return {
    id: circleId,
    name,
    initial: circleInitial(name),
    description: `${name} の作品を漫画・CG・音声・ゲーム・AI横断で一覧`,
    workCount: works.length,
    latestDate: works[0]?.date ?? "—",
    avgPrice,
    mangaCount: counts.manga,
    cgCount: counts.cg,
    voiceCount: counts.voice,
    gameCount: counts.game,
    aiCount: counts.ai,
    tags: Array.from(tagSet).slice(0, 8),
  };
}
