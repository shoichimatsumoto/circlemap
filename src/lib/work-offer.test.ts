import assert from "node:assert/strict";
import test from "node:test";
import type { DmmItem } from "./dmm-types";
import { dmmItemToWork } from "./dmm-transform";
import {
  discountPercent,
  formatCampaignEnd,
  mergeFreshWorkCommerce,
  parseDmmAmount,
  workPriceView,
} from "./work-offer";

const storedAffiliate =
  "https://al.fanza.co.jp/?lurl=https%3A%2F%2Fwww.dmm.co.jp%2Fdc%2Fdoujin%2F-%2Fdetail%2F%3D%2Fcid%3Dd_1%2F&af_id=example-005&ch=api";
const freshAffiliate =
  "https://al.fanza.co.jp/?lurl=https%3A%2F%2Fwww.dmm.co.jp%2Fdc%2Fdoujin%2F-%2Fdetail%2F%3D%2Fcid%3Dd_1%2F&af_id=example-990&ch=api";

test("parseDmmAmount keeps positive numbers and drops blanks", () => {
  assert.equal(parseDmmAmount("1320"), 1320);
  assert.equal(parseDmmAmount(" 660 "), 660);
  assert.equal(parseDmmAmount(""), undefined);
  assert.equal(parseDmmAmount("0"), undefined);
  assert.equal(parseDmmAmount("abc"), undefined);
});

test("fresh affiliate URL replaces a stored 005 link", () => {
  const commerce = mergeFreshWorkCommerce(
    { price: 1320, affiliateUrl: storedAffiliate },
    { price: 660, affiliateUrl: freshAffiliate, listPrice: 1320 }
  );

  assert.equal(commerce.affiliateUrl, freshAffiliate);
  assert.equal(commerce.price, 660);
  assert.equal(commerce.listPrice, 1320);
});

test("missing fresh affiliate URL falls back to the stored URL", () => {
  const commerce = mergeFreshWorkCommerce(
    { price: 880, affiliateUrl: storedAffiliate },
    { price: 880, affiliateUrl: "  " }
  );

  assert.equal(commerce.affiliateUrl, storedAffiliate);
  assert.equal(commerce.listPrice, undefined);
});

test("a non-affiliate fresh URL does not replace a stored affiliate URL", () => {
  const commerce = mergeFreshWorkCommerce(
    { price: 880, affiliateUrl: storedAffiliate },
    {
      price: 880,
      affiliateUrl: "https://www.dmm.co.jp/dc/doujin/-/detail/=/cid=d_1/",
    }
  );

  assert.equal(commerce.affiliateUrl, storedAffiliate);
});

test("zero or missing fresh price falls back to the stored price without a sale", () => {
  const commerce = mergeFreshWorkCommerce(
    { price: 1320, affiliateUrl: storedAffiliate },
    { price: 0, affiliateUrl: freshAffiliate, listPrice: 1320 }
  );

  assert.equal(commerce.price, 1320);
  assert.equal(commerce.listPrice, undefined);
  assert.equal(commerce.affiliateUrl, freshAffiliate);
});

test("sale is 50% when list price is 1320 and current price is 660", () => {
  const view = workPriceView({ price: 660, listPrice: 1320 });
  assert.equal(view.onSale, true);
  assert.equal(view.discountPercent, 50);
  assert.equal(discountPercent(660, 1320), 50);
});

test("regular price has no sale fields", () => {
  const view = workPriceView({ price: 880 });
  assert.equal(view.onSale, false);
  assert.equal(view.listPrice, undefined);
  assert.equal(view.discountPercent, undefined);
  assert.equal(view.price, 880);
});

test("list price that is not higher is not a sale", () => {
  const commerce = mergeFreshWorkCommerce(
    { price: 880 },
    { price: 990, listPrice: 990 }
  );
  assert.equal(commerce.price, 990);
  assert.equal(commerce.listPrice, undefined);
  assert.equal(workPriceView(commerce).onSale, false);
});

test("dmmItemToWork keeps the current price and stores list_price", () => {
  const work = dmmItemToWork(dmmItem({ price: "660", list_price: "1320" }));
  assert.equal(work.price, 660);
  assert.equal(work.listPrice, 1320);
});

test("dmmItemToWork ignores a missing list price", () => {
  const work = dmmItemToWork(dmmItem({ price: "880" }));
  assert.equal(work.price, 880);
  assert.equal(work.listPrice, undefined);
});

function dmmItem(prices: { price?: string; list_price?: string }): DmmItem {
  return {
    service_code: "doujin",
    service_name: "同人",
    floor_code: "digital_doujin",
    floor_name: "同人",
    content_id: "d_1",
    product_id: "d_1",
    title: "テスト作品",
    URL: "https://www.dmm.co.jp/dc/doujin/-/detail/=/cid=d_1/",
    affiliateURL: freshAffiliate,
    prices,
  };
}

test("price strings with ~ or commas are parsed", () => {
  assert.equal(parseDmmAmount("660~"), 660);
  assert.equal(parseDmmAmount("1,320"), 1320);
});

test("campaign end date is shown only while on sale", () => {
  assert.equal(formatCampaignEnd("2026-12-25 10:00:00"), "12/25");
  assert.equal(formatCampaignEnd("bad"), undefined);

  const onSale = mergeFreshWorkCommerce(
    { price: 1320 },
    { price: 660, listPrice: 1320, saleEndsAt: "12/25" }
  );
  assert.equal(onSale.saleEndsAt, "12/25");
  assert.equal(workPriceView({ price: 660, listPrice: 1320, saleEndsAt: "12/25" }).saleEndsAt, "12/25");

  const notOnSale = mergeFreshWorkCommerce(
    { price: 1320 },
    { price: 1320, listPrice: 1320, saleEndsAt: "12/25" }
  );
  assert.equal(notOnSale.saleEndsAt, undefined);
  assert.equal(workPriceView({ price: 1320, saleEndsAt: "12/25" }).saleEndsAt, undefined);
});

test("dmmItemToWork reads campaign end date", () => {
  const work = dmmItemToWork({
    service_code: "doujin",
    service_name: "同人",
    floor_code: "digital_doujin",
    floor_name: "同人",
    content_id: "d_1",
    product_id: "d_1",
    title: "t",
    URL: "https://www.dmm.co.jp/dc/doujin/-/detail/=/cid=d_1/",
    affiliateURL: freshAffiliate,
    prices: { price: "660", list_price: "1320" },
    campaign: [{ date_end: "2026-12-25 10:00:00", title: "セール" }],
  } as DmmItem);
  assert.equal(work.price, 660);
  assert.equal(work.listPrice, 1320);
  assert.equal(work.saleEndsAt, "12/25");
});
