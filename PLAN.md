# Stocked — Product Plan

Personal meal planner and pantry tracker. Mobile-friendly web app, mainly for Chris's own phone, public later. Single user, no sharing.

**Stack:** GitHub + Vercel + Supabase (accounts + cloud sync).

**Guiding rule:** low upkeep. No weighing, no ounces, no daily logging. One quick planning session a week plus one receipt photo per shopping trip. Tracking is a rough estimate, not exact.

**Repo rule:** commits are authored and pushed as Chris only. No Claude co-author or session trailers.

---

## Core loop

1. Scan a receipt → pantry fills up.
2. Plan meals into the week → pantry counts down.
3. Shopping list builds itself → shop (any day) → scan the receipt → repeat.

## Week view

- Breakfast / lunch / dinner slots per day.
- Planned weekly; shopping usually on Sunday, but any day works (e.g. a Thursday top-up). Every scanned receipt updates the pantry whenever it happens.
- Skipped meals do **not** roll over to the next day.

## Pantry

Three kinds of items:

| Kind | How it's counted | Example |
|---|---|---|
| Food items | Servings, from the package label | 5-serving box planned 3×/week → 2 left |
| Staples (sauces, spices) | Not counted. Chris marks "low" by hand | Buffalo sauce |
| Household (non-food) | Own section, no servings. Marked "low" by hand | Paper towels, soap |

- Snacks / single items (e.g. chips) can be planned like food; added to the pantry manually.
- Can't plan more in-stock servings than owned; extras become "to buy".
- Low / out warnings.

## Receipt scanning

- Photo of a receipt → items added to the pantry.
- Quick **confirm screen** after each scan: fix messy names ("GV CHKN BRST" → chicken breast), enter servings.
- Servings are entered the **first time** a product shows up; Stocked remembers them for that item afterwards.
- Stores: mostly Publix, sometimes Food Lion and Costco. Receipt formats differ by store; Costco packs are large (servings per pack matter).
- Prices are saved from each receipt.

## Recipes

Added by pasting a link **or** typing manually. Recipes are tied to pantry ingredients. Only two types:

### 1. Serving recipe
- Each time it's planned, takes one serving from the pantry. The rest stays, no rush.
- Example: pasta box with 4 servings → make 1, 3 left for any time.

### 2. Batch recipe
- Uses up its ingredients and creates a leftover item.
- Stores how many meals/days it feeds (set when the recipe is created).
- Has its own **shelf life / use-by window**, entered and editable per recipe (food safety).
- When added to the week, asks which days to put the leftovers on. Chris picks; they don't need to be in a row (e.g. make Monday, eat Wednesday + Friday). Limited to within 7 days.
- Example: rotisserie chicken + buffalo sauce + 16-pack Hawaiian rolls → 16 buffalo chicken sliders ≈ 3 days of meals.

## "Didn't eat" button

- Skipped **serving** meal → ignored; servings stay in the pantry.
- Skipped **batch** meal that was covering later days → on-screen visual alert (not a push notification), e.g. "Tomorrow and Wednesday depended on this", with an easy way to adjust (like "make it tomorrow").

## Shopping list

- Built automatically: planned meals − what's in the pantry + staples/household items marked low.
- Checking items off adds them to the pantry (receipt scan also does this).
- Shows an **estimated cost**, based on prices paid before.
- Weekly spending tracked from receipt prices.

## Earlier decisions (still apply)

- One serving per meal for now; real units maybe later.
