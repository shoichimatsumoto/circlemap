"use client";

import { track } from "@vercel/analytics/react";

export const FANZA_CLICK_SOURCES = [
  "work_page",
  "work_page_after_sample",
  "work_page_sticky",
  "circle_page",
] as const;

export type FanzaClickSource = (typeof FANZA_CLICK_SOURCES)[number];

type Gtag = (
  command: "event",
  eventName: "fanza_click",
  params: { work_id: string; source: FanzaClickSource }
) => void;

/** Vercelは2プロパティまで。GA4は同じクリックを work_id / source で送る */
export function fanzaClickPayloads(workId: string, source: FanzaClickSource) {
  return {
    vercel: { workId, source },
    ga4: { work_id: workId, source },
  } as const;
}

export function trackFanzaClick(workId: string, source: FanzaClickSource): void {
  const payloads = fanzaClickPayloads(workId, source);

  try {
    track("fanza_click", payloads.vercel);
  } catch {
    // 計測失敗で購入リンクを止めない
  }

  if (typeof window === "undefined") return;

  const gtag = (window as Window & { gtag?: Gtag }).gtag;
  if (typeof gtag !== "function") return;

  try {
    gtag("event", "fanza_click", payloads.ga4);
  } catch {
    // GA4未設定・未読込でも購入リンクはそのまま開く
  }
}
