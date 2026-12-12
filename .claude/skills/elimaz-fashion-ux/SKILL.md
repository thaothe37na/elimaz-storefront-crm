---
name: elimaz-fashion-ux
description: Researched UX rules for the ELIMAZ fashion storefront (product list and filters, product page size/colour, cart and checkout for Vietnam, search, mobile). Use when designing, reviewing or changing any shopper-facing page, or when asked "is this good UX?", to check the work against Baymard / NN/g findings and Vietnamese shopper habits.
---

# ELIMAZ fashion UX rules

ELIMAZ sells women's office wear in Vietnam: 92% of shoppers on phones, mid-range prices, one Zalo OA for contact.
These rules are evidence (Baymard Institute, Nielsen Norman Group, Vietnamese market studies), each one line with
its source, so you can check a design or explain a suggestion. Collected 05/11/2026.

## How to use

1. Read `DESIGN.md` first: how things look is decided there and by the approved lab. This skill is about how pages
   work, never about colours or fonts.
2. Load only the reference file for the page you touch:
   - product list, categories, filters, sort → `references/plp-filters.md`
   - product page, size, colour, photos, reviews, add to cart → `references/pdp-size-colour.md`
   - cart, checkout, shipping fee, vouchers, payment, address → `references/cart-checkout-vn.md`
   - search box, suggestions, results, no-results → `references/search.md`
   - phone layout, bottom bars, sheets, taps, speed → `references/mobile-patterns.md`
3. Check the current code and dev site (4180 / 4175) before saying something is missing; mark what you checked.

## Rules for acting on these findings

- **A finding is a proposal, not a task.** Most fixes change how a page behaves. List the gap with its source line,
  show a mockup if it changes what shoppers see, and wait for the owner's OK per item (see `DESIGN.md` §0 and §5).
- **Owner decisions beat research.** Where a rule conflicts with a recorded owner choice, follow the owner and say
  so in one line (e.g. no "buy 2" blocks even if bundles raise order value; the owner chose search-first although
  Baymard saw only 10% of apparel shoppers use search on US/EU sites).
- **Core before fancy** (NN/g tiers): never propose "fancy" features (virtual try-on, 360°, video reviews) while a
  core item on that page is missing.
- **Truth only**: never invent reviews, fit scores, sold counts, stock or delivery promises to satisfy a rule. If the
  data does not exist in Nhanh, the rule waits.
- Baymard's full guidelines are paywalled: keep only these short paraphrases and links in the repo.

## Sources (short names used in the reference files)

- **Baymard-apparel**: apparel study launched 30/10/2024, 1,765 h of testing, 18 US/EU sites, 500+ guidelines —
  https://baymard.com/blog/apparel-ecommerce-ux-research-launch
- **Baymard-5**: "5 apparel best practices", updated 25/02/2025; 90% of apparel sites fail at least one —
  https://baymard.com/blog/apparel-5-best-practices
- **Baymard-cart**: cart abandonment list, average 70.22% (updated 28/10/2026) —
  https://baymard.com/lists/cart-abandonment-rate
- **NNg-pdp**: product page guidelines, 24/11/2019 — https://www.nngroup.com/articles/ecommerce-product-pages/
- **NNg-plp**: homepages and listing pages, 12/08/2018 —
  https://www.nngroup.com/articles/ecommerce-homepages-listing-pages/
- **TGM-2025**: Vietnam e-commerce insights 2025 — https://tgmresearch.com/vietnam-e-commerce-insights-2025.html
- **Momentum-2024**: Shopee 65%, TikTok Shop 28% of 2024 GMV —
  https://theinvestor.vn/vietnamese-consumers-spend-16-bln-on-online-platforms-in-2024-report-d16128.html
- **DecisionLab-social**: social commerce in Vietnam (2022) —
  https://www.decisionlab.co/blog/the-state-of-social-commerce-in-vietnam
