import {
  fetchDoujinCgItems,
  fetchDoujinGameItems,
  fetchDoujinMangaItems,
  fetchDoujinVoiceItems,
  fetchItemByContentId,
  fetchItemsByMaker,
  fetchPopularDoujinItems,
  hasDmmCredentials,
  MEDIA_FETCHERS,
  searchByKeyword,
} from "@/lib/dmm";
import type { DmmItemListResponse } from "@/lib/dmm-types";
import {
  buildCircleFromWorks,
  dedupeWorks,
  dmmItemsToWorks,
  filterWorksByMedia,
  isUsefulWorkDescription,
} from "@/lib/dmm-transform";
import { resolveWorkDescription } from "@/lib/fanza-comment";
import {
  DEMO_CIRCLE,
  DEMO_WORKS,
  FEATURED_WORK,
} from "@/lib/mock-data";
import {
  dbGetCircle,
  dbGetCircleWorks,
  dbGetCircles,
  dbGetLatestWorks,
  dbGetPopularWorks,
  dbGetRelatedByTags,
  dbGetRelatedWorks,
  dbGetTopCircle,
  dbGetWork,
  dbGetWorksByMedia,
  dbHasData,
  dbSearchWorks,
} from "@/lib/supabase-db";
import {
  finalizeRelatedByTagWorks,
  pickSystemTags,
  RELATED_BY_TAG_FETCH,
} from "@/lib/related-by-tag";
import { getNewMangaSeoAbGroup } from "@/lib/new-manga-seo-ab-group";
import type { NewMangaSeoAbGroup } from "@/lib/new-manga-seo-ab";
import { shouldShowAnalysisSection } from "@/lib/new-manga-seo-ab-seo";
import { shouldShowWorkAnalysis } from "@/lib/seo-pilot";
import {
  buildWorkAnalysisFromCircleWorks,
  getWorkAnalysis,
  type WorkAnalysis,
} from "@/lib/work-analysis";
import type { Circle, DataSource, MediaType, Work } from "@/lib/types";
import { mergeFreshWorkCommerce } from "@/lib/work-offer";
import { cache } from "react";

async function readAbGroup(workId: string): Promise<NewMangaSeoAbGroup | null> {
  try {
    return await getNewMangaSeoAbGroup(workId);
  } catch (error) {
    console.error(
      "[new-manga-seo-ab] グループ取得に失敗したため通常表示にします",
      workId,
      error
    );
    return null;
  }
}

function parseResponse(json: unknown): Work[] {
  const data = json as DmmItemListResponse;
  if (!data?.result?.items?.length) return [];
  return dmmItemsToWorks(data.result.items);
}

function sortByDateDesc(works: Work[]): Work[] {
  return [...works].sort((a, b) => b.date.localeCompare(a.date));
}

async function enrichWorkFromDmm(work: Work, id: string): Promise<Work> {
  if (!hasDmmCredentials()) {
    if (isUsefulWorkDescription(work.description)) return work;
    const description = await resolveWorkDescription({
      workId: id,
      dbDescription: work.description,
    });
    return description ? { ...work, description } : work;
  }

  try {
    const json = await fetchItemByContentId(id);
    const dmmWork = parseResponse(json)[0];
    if (!dmmWork) {
      const description = await resolveWorkDescription({
        workId: id,
        dbDescription: work.description,
      });
      return description ? { ...work, description } : work;
    }

    const description = await resolveWorkDescription({
      workId: id,
      dbDescription: work.description,
      apiDescription: dmmWork.description,
    });
    const commerce = mergeFreshWorkCommerce(work, dmmWork);


    return {
      ...work,
      thumbnailUrl: dmmWork.thumbnailUrl ?? work.thumbnailUrl,
      sampleImages: dmmWork.sampleImages?.length
        ? dmmWork.sampleImages
        : work.sampleImages,
      affiliateUrl: commerce.affiliateUrl,
      price: commerce.price,
      ...(commerce.listPrice != null ? { listPrice: commerce.listPrice } : {}),
      ...(commerce.saleEndsAt ? { saleEndsAt: commerce.saleEndsAt } : {}),
      tags: work.tags.length > 0 ? work.tags : dmmWork.tags,
      description,
    };
  } catch {
    const description = await resolveWorkDescription({
      workId: id,
      dbDescription: work.description,
    });
    return description ? { ...work, description } : work;
  }
}

function paginate<T>(items: T[], limit: number): { items: T[]; hasMore: boolean } {
  return { items, hasMore: items.length === limit };
}

export async function getLatestWorks(
  limit = 8,
  offset = 0
): Promise<{
  works: Work[];
  hasMore: boolean;
  source: DataSource;
}> {
  try {
    const dbWorks = await dbGetLatestWorks(limit, "manga", offset);
    if (dbWorks.length > 0 || offset > 0) {
      return { ...paginate(dbWorks, limit), works: dbWorks, source: "supabase" };
    }
  } catch (error) {
    console.error("[CircleMap] Supabase fetch failed:", error);
  }

  if (hasDmmCredentials()) {
    try {
      const manga = await fetchDoujinMangaItems(offset + limit + 12, offset + 1);
      const works = sortByDateDesc(
        filterWorksByMedia(parseResponse(manga), "manga")
      ).slice(0, limit);

      if (works.length > 0) {
        return { ...paginate(works, limit), works, source: "dmm" };
      }
    } catch (error) {
      console.error("[CircleMap] DMM fetch failed, using mock:", error);
    }
  }

  const works = DEMO_WORKS.slice(offset, offset + limit);
  return { ...paginate(works, limit), works, source: "mock" };
}

export async function getPopularWorks(
  limit = 12,
  offset = 0
): Promise<{
  works: Work[];
  hasMore: boolean;
  source: DataSource;
}> {
  try {
    const dbWorks = await dbGetPopularWorks(limit, offset);
    if (dbWorks.length > 0 || offset > 0) {
      return { ...paginate(dbWorks, limit), works: dbWorks, source: "supabase" };
    }
  } catch (error) {
    console.error("[CircleMap] Supabase popular fetch failed:", error);
  }

  if (hasDmmCredentials()) {
    try {
      const json = await fetchPopularDoujinItems(limit, offset + 1);
      const works = dedupeWorks(parseResponse(json)).slice(0, limit);

      if (works.length > 0) {
        return { ...paginate(works, limit), works, source: "dmm" };
      }
    } catch (error) {
      console.error("[CircleMap] DMM popular fetch failed:", error);
    }
  }

  const works = DEMO_WORKS.slice(offset, offset + limit);
  return { ...paginate(works, limit), works, source: "mock" };
}

type CircleSort = "popular" | "name";

function collectCirclesFromWorks(
  works: Work[],
  limit: number,
  sort: CircleSort = "popular"
): Circle[] {
  const grouped = new Map<string, Work[]>();
  for (const work of works) {
    const list = grouped.get(work.circleId) ?? [];
    list.push(work);
    grouped.set(work.circleId, list);
  }

  const circles = [...grouped.entries()]
    .map(([id, circleWorks]) => buildCircleFromWorks(id, circleWorks))
    .filter((circle): circle is Circle => circle !== null);

  const sorted =
    sort === "name"
      ? [...circles].sort((a, b) => a.name.localeCompare(b.name, "ja"))
      : [...circles].sort((a, b) => {
          if (b.workCount !== a.workCount) {
            return b.workCount - a.workCount;
          }
          return b.latestDate.localeCompare(a.latestDate);
        });

  return sorted.slice(0, limit);
}

async function fetchWorksForCircleDiscovery(): Promise<Work[]> {
  const results = await Promise.allSettled([
    fetchPopularDoujinItems(100, 1),
    fetchPopularDoujinItems(100, 101),
    fetchDoujinMangaItems(100, 1),
    fetchDoujinMangaItems(100, 101),
  ]);

  return dedupeWorks(
    results.flatMap((result) =>
      result.status === "fulfilled" ? parseResponse(result.value) : []
    )
  );
}

export async function getDiscoverableCircles(
  limit = 50,
  sort: CircleSort = "name",
  offset = 0
): Promise<{
  circles: Circle[];
  hasMore: boolean;
  source: DataSource;
}> {
  try {
    const circles = await dbGetCircles(limit, sort, offset);
    if (circles.length > 0 || offset > 0) {
      return { ...paginate(circles, limit), circles, source: "supabase" };
    }
  } catch (error) {
    console.error("[CircleMap] Supabase discover circles failed:", error);
  }

  if (hasDmmCredentials()) {
    try {
      const works = await fetchWorksForCircleDiscovery();
      const circles = collectCirclesFromWorks(
        works,
        offset + limit,
        sort
      ).slice(offset, offset + limit);

      if (circles.length > 0) {
        return { ...paginate(circles, limit), circles, source: "dmm" };
      }
    } catch (error) {
      console.error("[CircleMap] DMM discover circles failed:", error);
    }
  }

  const circles = offset === 0 ? [DEMO_CIRCLE] : [];
  return { ...paginate(circles, limit), circles, source: "mock" };
}

export async function getPopularCircles(
  limit = 8,
  offset = 0
): Promise<{
  circles: Circle[];
  hasMore: boolean;
  source: DataSource;
}> {
  return getDiscoverableCircles(limit, "popular", offset);
}

export async function getWorksByMedia(
  mediaType: MediaType,
  limit = 24,
  offset = 0
): Promise<{ works: Work[]; hasMore: boolean; source: DataSource }> {
  try {
    const dbWorks = await dbGetWorksByMedia(mediaType, limit, offset);
    if (dbWorks.length > 0 || offset > 0) {
      return { ...paginate(dbWorks, limit), works: dbWorks, source: "supabase" };
    }
  } catch (error) {
    console.error(`[CircleMap] Supabase ${mediaType} fetch failed:`, error);
  }

  if (hasDmmCredentials()) {
    try {
      const json = await MEDIA_FETCHERS[mediaType](limit, offset + 1);
      const works = sortByDateDesc(
        filterWorksByMedia(parseResponse(json), mediaType)
      ).slice(0, limit);

      if (works.length > 0) {
        return { ...paginate(works, limit), works, source: "dmm" };
      }
    } catch (error) {
      console.error(`[CircleMap] DMM ${mediaType} fetch failed:`, error);
    }
  }

  const filtered = DEMO_WORKS.filter((w) => w.mediaType === mediaType);
  const pool = filtered.length > 0 ? filtered : DEMO_WORKS;
  const works = pool.slice(offset, offset + limit);
  return { ...paginate(works, limit), works, source: "mock" };
}

export async function searchWorks(
  keyword: string,
  limit = 24,
  offset = 0
): Promise<{ works: Work[]; hasMore: boolean; source: DataSource }> {
  const trimmed = keyword.trim();
  if (!trimmed) {
    return { works: [], hasMore: false, source: "mock" };
  }

  try {
    const dbWorks = await dbSearchWorks(trimmed, limit, offset);
    if (dbWorks.length > 0 || offset > 0) {
      return { ...paginate(dbWorks, limit), works: dbWorks, source: "supabase" };
    }
  } catch (error) {
    console.error("[CircleMap] Supabase search failed:", error);
  }

  if (hasDmmCredentials()) {
    try {
      const json = await searchByKeyword(trimmed, limit);
      const works = dedupeWorks(sortByDateDesc(parseResponse(json))).slice(
        offset,
        offset + limit
      );

      if (works.length > 0) {
        return { ...paginate(works, limit), works, source: "dmm" };
      }
    } catch (error) {
      console.error("[CircleMap] DMM search failed:", error);
    }
  }

  const lower = trimmed.toLowerCase();
  const mock = DEMO_WORKS.filter(
    (w) =>
      w.title.toLowerCase().includes(lower) ||
      w.circleName.toLowerCase().includes(lower)
  );
  const works = mock.slice(offset, offset + limit);
  return { ...paginate(works, limit), works, source: "mock" };
}

export const getWork = cache(async function getWork(id: string): Promise<{
  work: Work | null;
  relatedWorks: Work[];
  relatedByTagWorks: Work[];
  relatedByTagLabels: string[];
  analysis: WorkAnalysis | null;
  abGroup: NewMangaSeoAbGroup | null;
  source: DataSource;
}> {
  try {
    const work = await dbGetWork(id);
    if (work) {
      const enriched = await enrichWorkFromDmm(work, id);
      const systemTags = pickSystemTags(enriched.tags);
      const legacyPilot = shouldShowWorkAnalysis(enriched.id);
      const [relatedWorks, relatedRaw, abGroup, legacyAnalysis] = await Promise.all([
        dbGetRelatedWorks(enriched.circleId, enriched.id, 6),
        systemTags.length > 0
          ? dbGetRelatedByTags(
              systemTags,
              enriched.id,
              enriched.circleId,
              RELATED_BY_TAG_FETCH
            )
          : Promise.resolve([]),
        readAbGroup(enriched.id),
        legacyPilot ? getWorkAnalysis(enriched) : Promise.resolve(null),
      ]);
      const analysis =
        legacyAnalysis ??
        (abGroup === "A" ? await getWorkAnalysis(enriched) : null);
      return {
        work: enriched,
        relatedWorks,
        relatedByTagWorks: finalizeRelatedByTagWorks(relatedRaw),
        relatedByTagLabels: systemTags,
        analysis,
        abGroup,
        source: "supabase",
      };
    }
  } catch (error) {
    console.error("[CircleMap] Supabase work fetch failed:", error);
  }

  if (hasDmmCredentials()) {
    try {
      const json = await fetchItemByContentId(id);
      const works = parseResponse(json);
      const work = works[0] ?? null;

      if (work) {
        const description = await resolveWorkDescription({
          workId: id,
          apiDescription: work.description,
          persist: false,
        });
        const enrichedWork = description
          ? { ...work, description }
          : work;

        let related: Work[] = [];

        if (/^\d+$/.test(enrichedWork.circleId)) {
          try {
            const [makerItems, gameItems] = await Promise.allSettled([
              fetchItemsByMaker(enrichedWork.circleId, 12),
              fetchDoujinGameItems(12, 1),
            ]);

            const makerWorks =
              makerItems.status === "fulfilled"
                ? parseResponse(makerItems.value)
                : [];
            const gameWorks =
              gameItems.status === "fulfilled"
                ? parseResponse(gameItems.value).filter(
                    (w) => w.circleId === enrichedWork.circleId
                  )
                : [];

            related = dedupeWorks(
              sortByDateDesc([...makerWorks, ...gameWorks])
            ).filter((w) => w.id !== enrichedWork.id);
          } catch {
            related = [];
          }
        }

        const systemTags = pickSystemTags(enrichedWork.tags);
        const abGroup = await readAbGroup(enrichedWork.id);
        const legacyPilot = shouldShowWorkAnalysis(enrichedWork.id);
        const analysis = legacyPilot
          ? buildWorkAnalysisFromCircleWorks(enrichedWork, [
              enrichedWork,
              ...related,
            ])
          : abGroup === "A"
            ? (await getWorkAnalysis(enrichedWork)) ??
              buildWorkAnalysisFromCircleWorks(enrichedWork, [
                enrichedWork,
                ...related,
              ])
            : null;
        return {
          work: enrichedWork,
          relatedWorks: related.slice(0, 6),
          relatedByTagWorks: [],
          relatedByTagLabels: systemTags,
          analysis,
          abGroup,
          source: "dmm",
        };
      }
    } catch (error) {
      console.error("[CircleMap] DMM work fetch failed:", error);
    }
  }

  const mockWork = DEMO_WORKS.find((w) => w.id === id);
  if (mockWork) {
    const systemTags = pickSystemTags(mockWork.tags);
    const relatedByTagRaw = DEMO_WORKS.filter(
      (w) =>
        w.id !== mockWork.id &&
        w.circleId !== mockWork.circleId &&
        w.thumbnailUrl &&
        systemTags.some((t) => w.tags.includes(t))
    );
    const circlePeers = DEMO_WORKS.filter(
      (w) => w.circleId === mockWork.circleId
    );
    const abGroup = await readAbGroup(mockWork.id);
    const analysis = shouldShowAnalysisSection(
      abGroup,
      shouldShowWorkAnalysis(mockWork.id)
    )
      ? buildWorkAnalysisFromCircleWorks(mockWork, circlePeers)
      : null;
    return {
      work: mockWork,
      relatedWorks: DEMO_WORKS.filter(
        (w) => w.circleId === mockWork.circleId && w.id !== mockWork.id
      ).slice(0, 3),
      relatedByTagWorks: finalizeRelatedByTagWorks(relatedByTagRaw),
      relatedByTagLabels: systemTags,
      analysis,
      abGroup,
      source: "mock",
    };
  }

  return {
    work: null,
    relatedWorks: [],
    relatedByTagWorks: [],
    relatedByTagLabels: [],
    analysis: null,
    abGroup: null,
    source: "mock",
  };
});

export async function getCirclePage(circleId = "demo"): Promise<{
  circle: Circle;
  works: Work[];
  featured: Work;
  source: DataSource;
} | null> {
  let lookupFailed = false;
  const isDemo = circleId === "demo" || circleId === DEMO_CIRCLE.id;

  try {
    if (!isDemo) {
      const [circle, works] = await Promise.all([
        dbGetCircle(circleId),
        dbGetCircleWorks(circleId),
      ]);

      if (circle && works.length > 0) {
        return {
          circle,
          works,
          featured: works[0],
          source: "supabase",
        };
      }
    } else {
      const topCircle = await dbGetTopCircle();
      if (topCircle) {
        const works = await dbGetCircleWorks(topCircle.id);
        if (works.length > 0) {
          return {
            circle: topCircle,
            works,
            featured: works[0],
            source: "supabase",
          };
        }
      }
    }
  } catch (error) {
    lookupFailed = true;
    console.error("[CircleMap] Supabase circle fetch failed:", error);
  }

  if (isDemo) {
    if (!hasDmmCredentials()) {
      return {
        circle: DEMO_CIRCLE,
        works: DEMO_WORKS,
        featured: FEATURED_WORK,
        source: "mock",
      };
    }
  }

  // 実在 maker ID のみ DMM から取得。見つからなければ null（別サークルへのすり替禁止）
  if (!isDemo && hasDmmCredentials() && /^\d+$/.test(circleId)) {
    try {
      const [makerItems, gameItems] = await Promise.allSettled([
        fetchItemsByMaker(circleId, 40),
        fetchDoujinGameItems(40, 1),
      ]);

      for (const result of [makerItems, gameItems]) {
        if (result.status === "rejected") {
          lookupFailed = true;
        } else {
          const response = result.value as DmmItemListResponse;
          if (Number(response?.result?.status) !== 200 ||
              !Array.isArray(response?.result?.items)) {
            throw new Error("Invalid DMM circle response");
          }
        }
      }

      const allWorks = dedupeWorks(
        sortByDateDesc([
          ...(makerItems.status === "fulfilled"
            ? parseResponse(makerItems.value)
            : []),
          ...(gameItems.status === "fulfilled"
            ? parseResponse(gameItems.value).filter(
                (w) => w.circleId === circleId
              )
            : []),
        ])
      );

      if (allWorks.length > 0) {
        const circle = buildCircleFromWorks(circleId, allWorks);
        if (circle) {
          return {
            circle,
            works: allWorks,
            featured: allWorks[0],
            source: "dmm",
          };
        }
      }
    } catch (error) {
      lookupFailed = true;
      console.error("[CircleMap] DMM circle fetch failed:", error);
    }
  }

  if (isDemo && hasDmmCredentials()) {
    try {
      const results = await Promise.allSettled([
        fetchDoujinMangaItems(40, 1),
        fetchDoujinVoiceItems(40, 1),
        fetchDoujinCgItems(40, 1),
        fetchDoujinGameItems(20, 1),
      ]);

      const allWorks = dedupeWorks(
        sortByDateDesc(
          results.flatMap((result) =>
            result.status === "fulfilled" ? parseResponse(result.value) : []
          )
        )
      );

      if (allWorks.length > 0) {
        const grouped = new Map<string, Work[]>();
        for (const work of allWorks) {
          const list = grouped.get(work.circleId) ?? [];
          list.push(work);
          grouped.set(work.circleId, list);
        }
        const targetWorks =
          [...grouped.entries()].sort((a, b) => b[1].length - a[1].length)[0]?.[1] ??
          [];
        const resolvedCircleId = targetWorks[0]?.circleId ?? circleId;
        const circle = buildCircleFromWorks(resolvedCircleId, targetWorks);
        if (circle && targetWorks.length > 0) {
          return {
            circle,
            works: targetWorks,
            featured: targetWorks[0],
            source: "dmm",
          };
        }
      }
    } catch (error) {
      console.error("[CircleMap] DMM demo circle fetch failed:", error);
    }

    return {
      circle: DEMO_CIRCLE,
      works: DEMO_WORKS,
      featured: FEATURED_WORK,
      source: "mock",
    };
  }

  if (lookupFailed) {
    throw new Error("Circle data temporarily unavailable");
  }
  return null;
}

export async function getDataMode(): Promise<{
  hasCredentials: boolean;
  hasSupabaseData: boolean;
  mode: DataSource;
}> {
  const hasCredentials = hasDmmCredentials();
  let hasSupabaseData = false;

  try {
    hasSupabaseData = await dbHasData();
  } catch {
    hasSupabaseData = false;
  }

  return {
    hasCredentials,
    hasSupabaseData,
    mode: hasSupabaseData ? "supabase" : hasCredentials ? "dmm" : "mock",
  };
}
