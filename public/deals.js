/* OG · sale deals. Shared by the storefront (window.OGDeals) and the server (require), so the cart
   always shows the same discount the server charges. Deal prices are fixed here; product prices come
   from the catalogue. A deal only applies when it is cheaper than buying its items at the usual price. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OGDeals = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DEALS = [
    { id: "whey-2", kind: "pair", name: "Buy 2 Whey", parts: { "og-whey": 2 }, price: 6999 },
    { id: "yeast-2", kind: "pair", name: "Buy 2 Yeast Protein", parts: { "og-yeast": 2 }, price: 4999 },
    { id: "creatine-2", kind: "pair", name: "Buy 2 Creatine", parts: { "og-creatine": 2 }, price: 1399 },
    { id: "whey-creatine", kind: "combo", name: "Whey + Creatine", parts: { "og-whey": 1, "og-creatine": 1 }, price: 3999 },
    { id: "yeast-creatine", kind: "combo", name: "Yeast Protein + Creatine", parts: { "og-yeast": 1, "og-creatine": 1 }, price: 2999 },
  ];

  const sumParts = (deal, prices) => Object.entries(deal.parts).reduce((a, [id, n]) => a + prices[id] * n, 0);

  /**
   * Best set of deals for a cart. counts: { productId: qty }, prices: { productId: usual price }.
   * Returns { discount, applied: [{ id, name, times, saving }] }, choosing the combination that saves most.
   */
  function best(counts, prices, deals = DEALS) {
    const usable = deals.filter((d) => Object.keys(d.parts).every((id) => Number.isFinite(prices[id])) && d.price < sumParts(d, prices));
    const ids = [...new Set(usable.flatMap((d) => Object.keys(d.parts)))];
    const start = ids.map((id) => Math.max(0, Math.floor(counts[id] || 0)));
    const memo = new Map();
    const go = (vec) => {
      const key = vec.join(",");
      if (memo.has(key)) return memo.get(key);
      let out = { saving: 0, picks: [] };
      for (const d of usable) {
        const next = vec.slice();
        let ok = true;
        ids.forEach((id, i) => { next[i] -= d.parts[id] || 0; if (next[i] < 0) ok = false; });
        if (!ok) continue;
        const r = go(next), s = sumParts(d, prices) - d.price;
        if (r.saving + s > out.saving) out = { saving: r.saving + s, picks: [d, ...r.picks] };
      }
      memo.set(key, out);
      return out;
    };
    const r = go(start);
    const applied = [];
    r.picks.forEach((d) => {
      const a = applied.find((x) => x.id === d.id);
      const s = sumParts(d, prices) - d.price;
      if (a) { a.times += 1; a.saving += s; } else applied.push({ id: d.id, name: d.name, times: 1, saving: s });
    });
    return { discount: r.saving, applied };
  }

  /** The single item that would add the most saving if added to the cart, or null. */
  function nudge(counts, prices, deals = DEALS) {
    const now = best(counts, prices, deals).discount;
    let top = null;
    [...new Set(deals.flatMap((d) => Object.keys(d.parts)))].forEach((id) => {
      if (!Number.isFinite(prices[id])) return;
      const gain = best({ ...counts, [id]: (counts[id] || 0) + 1 }, prices, deals).discount - now;
      if (gain > 0 && (!top || gain > top.gain || (gain === top.gain && prices[id] < prices[top.productId]))) top = { productId: id, gain };
    });
    return top;
  }

  return { DEALS, best, nudge, sumParts };
});
