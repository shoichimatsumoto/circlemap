"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { WorkAnalysisSection } from "@/components/WorkAnalysisSection";
import { WorkCard } from "@/components/WorkCard";
import { WorkSampleGallery } from "@/components/WorkSampleGallery";
import { trackFanzaClick, type FanzaClickSource } from "@/lib/fanza-click";
import { relatedByTagHeading } from "@/lib/related-by-tag";
import type { WorkAnalysis } from "@/lib/work-analysis";
import {
  formatPrice,
  formatWorkMeta,
  MEDIA_NAMES,
  type Work,
} from "@/lib/types";
import { isUsefulWorkDescription } from "@/lib/dmm-transform";
import { workPriceView } from "@/lib/work-offer";

type Props = {
  work: Work;
  relatedWorks: Work[];
  relatedByTagWorks?: Work[];
  relatedByTagLabels?: string[];
  analysis?: WorkAnalysis | null;
  /** 購入CTAより下に出す（同人ログなど） */
  doujinLogBanner?: ReactNode;
};

function WorkPrice({
  work,
  taxIncluded = false,
  showEnds = false,
}: {
  work: Pick<Work, "price" | "listPrice" | "saleEndsAt">;
  taxIncluded?: boolean;
  showEnds?: boolean;
}) {
  const view = workPriceView(work);
  if (!view.onSale || view.listPrice == null) {
    return (
      <>
        {formatPrice(view.price)}
        {taxIncluded ? "（税込）" : null}
      </>
    );
  }

  return (
    <>
      {view.discountPercent != null && (
        <span className="work-sale-off">{view.discountPercent}%OFF</span>
      )}
      <s className="work-sale-list">{formatPrice(view.listPrice)}</s>
      <span aria-hidden="true"> → </span>
      <span className="work-sale-now">{formatPrice(view.price)}</span>
      {taxIncluded ? <span className="work-sale-tax">（税込）</span> : null}
      {showEnds && view.saleEndsAt ? (
        <span className="work-sale-ends">{view.saleEndsAt}までセール</span>
      ) : null}
    </>
  );
}

/** セール中は割引率をボタンにも出す（購入直前の後押し） */
function buyLabel(discount: number | undefined, base: string): string {
  return discount != null ? `${base}（${discount}%OFF）` : base;
}

export function WorkPageClient({
  work,
  relatedWorks,
  relatedByTagWorks = [],
  relatedByTagLabels = [],
  analysis = null,
  doujinLogBanner,
}: Props) {
  const priceView = workPriceView(work);

  function trackClick(source: FanzaClickSource) {
    trackFanzaClick(work.id, source);
  }

  return (
    <>
      <article className="work-detail">
        <div className="work-detail-main">
          <div className="work-detail-info">
            <p className="work-detail-type">
              {MEDIA_NAMES[work.mediaType]}作品 · {work.circleName}
            </p>
            <h1>{work.title}</h1>
            <p className="work-detail-meta">
              {formatWorkMeta(work)} · {work.date} 発売
            </p>
            <p className="work-detail-price">
              <WorkPrice work={work} taxIncluded showEnds />
            </p>

            <div className="work-detail-actions">
              {work.affiliateUrl ? (
                <a
                  href={work.affiliateUrl}
                  className="btn btn-fanza btn-lg"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackClick("work_page")}
                >
                  {buyLabel(priceView.discountPercent, "FANZAで購入する")}
                </a>
              ) : (
                <button className="btn btn-fanza btn-lg" type="button" disabled>
                  FANZAで購入する
                </button>
              )}
            </div>

            <p className="affiliate-note">
              ※ 購入はFANZAで完結します
            </p>
          </div>

          <WorkSampleGallery
            key={work.id}
            workId={work.id}
            title={work.title}
            thumbnailUrl={work.thumbnailUrl}
            sampleImages={work.sampleImages}
            mediaType={work.mediaType}
          />

          <div className="work-detail-extra">
            {work.affiliateUrl && (
              <div className="work-after-sample-cta">
                <a
                  href={work.affiliateUrl}
                  className="btn btn-fanza btn-lg work-after-sample-btn"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackClick("work_page_after_sample")}
                >
                  {priceView.discountPercent != null
                    ? `サンプルを見たら ${priceView.discountPercent}%OFFで購入する`
                    : "サンプルを見たら FANZAで購入する"}
                </a>
              </div>
            )}

            <div className="tag-row">
              {work.tags.map((tag) => (
                <Link
                  key={tag}
                  href={`/search?q=${encodeURIComponent(tag)}`}
                  className="tag tag-link"
                >
                  #{tag}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </article>

      {analysis && <WorkAnalysisSection analysis={analysis} />}

      {doujinLogBanner}

      {relatedWorks.length > 0 && (
        <section className="work-section">
          <div className="section-head">
            <h2>{work.circleName}の他作品</h2>
            <Link href={`/circle?id=${work.circleId}`} className="link-more">
              サークルページ →
            </Link>
          </div>
          <div className="yt-grid">
            {relatedWorks.map((w) => (
              <WorkCard key={w.id} work={w} />
            ))}
          </div>
        </section>
      )}

      {relatedByTagWorks.length > 0 && (
        <section className="work-section">
          <div className="section-head">
            <h2>{relatedByTagHeading(relatedByTagLabels)}</h2>
            {relatedByTagLabels[0] && (
              <Link
                href={`/search?q=${encodeURIComponent(relatedByTagLabels[0])}`}
                className="link-more"
              >
                「#{relatedByTagLabels[0]}」をもっと見る →
              </Link>
            )}
          </div>
          <p className="related-by-tag-lead">
            #{relatedByTagLabels.join(" #")}{" "}
            などでつながる、別サークルの作品です。
          </p>
          <div className="yt-grid">
            {relatedByTagWorks.map((w) => (
              <WorkCard key={w.id} work={w} />
            ))}
          </div>
        </section>
      )}

      {/* FANZA由来コメントは補足。CircleMap分析・関連より下位 */}
      {isUsefulWorkDescription(work.description) && (
        <section className="work-description work-description-supplement">
          <h2>作品公式コメント</h2>
          <p className="work-description-note">
            FANZAに掲載されている紹介文です。CircleMapの独自分析ではありません。
          </p>
          <p className="work-comment">{work.description}</p>
          <dl className="info-list">
            <dt>サークル</dt>
            <dd>
              <Link href={`/circle?id=${work.circleId}`}>{work.circleName}</Link>
            </dd>
            <dt>価格</dt>
            <dd>
              <WorkPrice work={work} taxIncluded />
            </dd>
          </dl>
        </section>
      )}

      {work.affiliateUrl && (
        <div className="work-fanza-sticky" role="region" aria-label="購入">
          <div className="work-fanza-sticky-inner">
            <div
              className={`work-fanza-sticky-meta${priceView.onSale ? " is-sale" : ""}`}
            >
              <span className="work-fanza-sticky-price">
                <WorkPrice work={work} />
              </span>
              <span className="work-fanza-sticky-title">{work.title}</span>
            </div>
            <a
              href={work.affiliateUrl}
              className="btn btn-fanza work-fanza-sticky-btn"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackClick("work_page_sticky")}
            >
              {priceView.discountPercent != null
                ? `${priceView.discountPercent}%OFFで購入`
                : "FANZAで購入する"}
            </a>
          </div>
        </div>
      )}
    </>
  );
}
