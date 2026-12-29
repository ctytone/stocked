# Stocked — Product Plan

Personal pantry tracker: what's in stock, and what you can eat from it right now. Mobile-friendly web app, mainly for Chris's own phone, public later. Single user, no sharing.

**Stack:** GitHub + Vercel + Supabase (accounts + cloud sync).

**Guiding rule:** low upkeep. No weighing, no ounces, no planning ahead. One tap per meal plus one receipt photo per shopping trip. Tracking is a rough estimate, not exact.

**Repo rule:** commits are authored and pushed as Chris only. No Claude co-author or session trailers.

---

## Core loop

1. Scan a receipt → pantry fills up.
2. Open the app at mealtime, tap what you're having → pantry counts down.
3. Shopping list builds itself → shop (any day) → scan the receipt → repeat.

## Today

- Big clock, then one day with four boxes: breakfast, lunch, dinner, extra. The clock marks the current meal; the time ranges are set on the Account tab.
- Tapping a box lists recipes first (leftovers, ones the pantry covers, ones missing something), then individual items.
- Picking one takes it out of the pantry right away. Undo puts it back.
- No weekly planning (dropped December 2026: too tedious to keep up).

## Pantry

Three kinds of items:

| Kind | How it's counted | Example |
|---|---|---|
| Food items | Servings, from the package label | 5-serving box eaten 3 times → 2 left |
| Staples (sauces, spices) | Not counted. Chris marks "low" by hand | Buffalo sauce |
| Household (non-food) | Own section, no servings. Marked "low" by hand | Paper towels, soap |

- Snacks / single items (e.g. chips) can be eaten like food; added to the pantry manually.
- Low / out warnings.

## Receipt scanning

- Photo of a receipt → items added to the pantry.
- Quick **confirm screen** after each scan: fix messy names ("GV CHKN BRST" → chicken breast), enter servings.
- Servings are entered the **first time** a product shows up; Stocked remembers them for that item afterwards.
- Stores: mostly Publix, sometimes Food Lion and Costco. Receipt formats differ by store; Costco packs are large (servings per pack matter).
- Prices are saved from each receipt.

## Recipes

Each recipe can be labeled for breakfast, lunch, dinner and/or extra; Today only offers it for those (no label = any meal).

Added by pasting a link **or** typing manually. Recipes are tied to pantry ingredients. Only two types:

### 1. Serving recipe
- Each time it's eaten, takes one serving from the pantry. The rest stays, no rush.
- Example: pasta box with 4 servings → make 1, 3 left for any time.

### 2. Batch recipe
- Uses up its ingredients and creates a leftover item.
- Stores how many meals/days it feeds (set when the recipe is created).
- Has its own **shelf life / use-by window**, entered and editable per recipe (food safety).
- Cooked when tapped on Today; the leftovers then show up there until their use-by day.
- Example: rotisserie chicken + buffalo sauce + 16-pack Hawaiian rolls → 16 buffalo chicken sliders ≈ 3 days of meals.

## Shopping list

- Built automatically: food that's out or low (under half a package) + staples/household items marked low.
- Checking items off adds them to the pantry (receipt scan also does this).
- Shows an **estimated cost**, based on prices paid before.
- Weekly spending tracked from receipt prices.

## Earlier decisions (still apply)

- One serving per meal for now; real units maybe later.
