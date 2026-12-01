import assert from "node:assert/strict";
import test from "node:test";
import { fanzaClickPayloads, trackFanzaClick } from "./fanza-click";

test("fanza_click keeps two properties and drops mediaType", () => {
  const payloads = fanzaClickPayloads("d_836306", "work_page_sticky");

  assert.deepEqual(payloads.vercel, {
    workId: "d_836306",
    source: "work_page_sticky",
  });
  assert.equal(Object.keys(payloads.vercel).length, 2);
  assert.equal("mediaType" in payloads.vercel, false);
  assert.deepEqual(payloads.ga4, {
    work_id: "d_836306",
    source: "work_page_sticky",
  });
});

test("trackFanzaClick does nothing harmful when GA4 is unset", () => {
  assert.doesNotThrow(() => trackFanzaClick("d_1", "circle_page"));
});
