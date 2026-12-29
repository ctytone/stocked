# Stocked — Implementation plan (bringing the app in line with PLAN.md)

> History: this describes the weekly planner. In December 2026 the week was replaced by the Today screen (see PLAN.md).

PLAN.md is the product plan. SPEC.md is the older v1 spec; where they disagree, PLAN.md wins.

## What already exists

- **Stack:** React + Vite + TypeScript, zustand store saved to localStorage, Supabase login + cloud sync
  (one `planner_state` row per user holding the whole app state as JSON), Vercel function for recipe link import.
- **Week:** 7 days × breakfast/lunch/dinner, plan a recipe or a pantry item into a slot, "repeat on days",
  covered vs. "to buy" badges, "I ate it", automatic eating when a day ends, "Didn't eat it" undo on eaten meals.
- **Pantry:** items counted in servings (`servingsPerPackage`, `stock`), grouped Fridge/Freezer/Pantry,
  yellow/red stock colors, +/- steppers, Quick add of common items, "Cook a batch" (turns a recipe's ingredients
  into a "Cooked: X" item).
- **Recipes:** link import (schema.org), paste-the-ingredients, type-in; ingredients linked to pantry items in
  servings for the whole recipe, plus `makes` (meals per recipe); steps and notes.
- **Shop:** list of what planned meals need through next Sunday minus pantry, in whole packages; checking an item
  adds packages to the pantry (with undo); a "running low" section derived from stock levels.
- **Tests:** planner rules (shopping math, eating, skipping, batches), ingredient parsing, recipe parser, sync.

## Gaps and conflicts with PLAN.md

| PLAN.md | Today | Change |
|---|---|---|
| Three pantry kinds: food (servings), staples (not counted, mark low), household (own section, mark low) | Everything is a counted food item | Add `kind` to items and a manual `low` flag; staples/household have no servings |
| Two recipe types: **serving** (takes 1 serving per plan) and **batch** (uses up ingredients, makes a leftover item, feeds N meals, own shelf life) | One recipe type with `makes`; ingredients divided by `makes` | Add `type`, `feeds`, `shelfLifeDays`; serving recipes list servings per meal |
| Adding a batch recipe asks which days get the leftovers (any days, within 7 days) | Batch cooking is a separate manual "Cook a batch" action | Planning a batch recipe creates a cook meal + chosen leftover meals linked by a `batchId` |
| "Didn't eat" on a serving meal: ignored, servings stay | Only available after a meal was eaten (puts servings back) | "Didn't eat" also available on planned meals today/past: marks skipped, nothing leaves the pantry |
| Skipped batch meal → on-screen alert naming the days that depended on it, with an easy fix | Nothing | Week banner: "Tue and Thu depended on this", actions "Make it <day>" / "Clear those leftovers" |
| Shopping list = planned − pantry + staples/household marked low | Planned − pantry; low section is computed from stock | Add low staples/household; checking one off clears "low" |
| Shop any day; every receipt updates the pantry | List covers meals through the next Sunday | Keep: a Sunday shop covers the coming week and a Thursday top-up covers through Sunday. Receipts (phase 5) update the pantry any day |
| Receipt photo → confirm screen (fix names, servings first time, remembered after) | Nothing | Receipt scan sheet, confirm screen, receipt-name aliases remembered per item |
| Prices saved; estimated cost on the list; weekly spending | No prices | `price` on purchases, `lastPrice` on items, estimate on Shop, weekly spending |
| Low / out warnings | Yellow/red for food | Keep; leftovers also show their use-by date |

Things that stay as they are (no conflict): weekly planning, auto-eating at day end (no daily logging),
one serving per meal, link/paste/type recipe entry, cloud sync.

## Data and database

All app data lives in the `planner_state.data` JSON column, so new fields need no table change.
`normalize()` in `src/store.ts` upgrades old saved data (old items become `kind: 'food'`; old recipes become
serving or batch recipes depending on `makes`). If a phase does need a real database change it goes in
`supabase/migrations/` as a new SQL file; nothing is run against the live project.

## Phases (each one leaves the app building, linting and tested)

1. **Pantry kinds + mark low.** `Item.kind` (food / staple / household) and `Item.low`. Pantry screen gets a
   Household section and a Staples section with a one-tap "Low" toggle; item form picks the kind (servings only
   for food). Planner ignores non-food items when counting. Data upgrade in `normalize()`.
2. **Two recipe types.** `Recipe.type` (serving / batch), `feeds`, `shelfLifeDays`. Recipe form switches between
   "per meal" servings (serving) and "whole batch" servings + feeds + use-by days (batch). Planning a batch recipe
   asks for leftover days (within 7 days and within its shelf life). Cook meal uses all ingredients and creates a
   "Leftovers: X" pantry item with a use-by date; leftover meals take one serving from it. Pantry "Cook a batch"
   uses the same rules. Old data upgrades.
3. **"Didn't eat" + batch alert.** "Didn't eat" on any planned meal that is today or past (and on eaten meals to
   undo). Skipped cook meal → leftover meals that depended on it are flagged, Week shows an alert with "Make it
   <day>" (moves the cooking to the first leftover day) and "Clear leftovers".
4. **Auto shopping list with low items.** List still covers through the next Sunday; adds staples/household marked low;
   checking off adds to the pantry (food: packages; staple/household: clears low). Undo kept.
5. **Receipt scanning, remembered servings, prices, cost.** Receipt sheet (photo → `/api/receipt`, or paste the
   receipt text as a fallback that is parsed in the browser), confirm screen (match/rename items, kind, servings
   per package first time only, quantity, price), aliases remember receipt names per item, prices stored on
   purchases and items, estimated cost on the shopping list, weekly spending on Shop. The photo-reading service is
   a stub until the open question in QUESTIONS.md is answered.

## Status

All five phases are built, each in its own commit, with build, lint and tests passing after each one.
Stubbed: reading receipt **photos** needs `ANTHROPIC_API_KEY` on Vercel (see QUESTIONS.md); pasting receipt text and
the sample receipt work without it. No database migration was needed (everything lives in the JSON column).
