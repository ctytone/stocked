# Open questions for Chris

Decisions I made a default for so the work could keep going. Each one works today; change it if you'd like
something else.

## 1. Which service reads receipt photos? (needs your call + a key)

**Default:** `api/receipt.js` sends the photo to Claude (model `claude-opus-5-5`, low effort, structured JSON output,
with the API's automatic fallback model if it declines) and gets back item lines (name, quantity, price).

**Stubbed until you decide:** it only runs if `ANTHROPIC_API_KEY` is set in the Vercel project's environment
variables. Without it, the photo button says photos aren't set up yet, and the app falls back to **"Paste the
receipt text"** (parsed in the browser, no service needed) or **"Try a sample receipt"**. Everything after that
(confirm screen, remembered servings, prices, spending) works either way.

Questions:
- OK to use the Claude API for this, or would you prefer another OCR service (Google Vision, Veryfi, Taggun,
  Mindee)? Dedicated receipt APIs cost per scan and still need the name cleanup the confirm screen does.
- If Claude: create a key at console.anthropic.com and add it to Vercel as `ANTHROPIC_API_KEY` (server-side only,
  never `VITE_`). Rough cost is a few cents per receipt at most. A cheaper model (`claude-haiku-5-5`) is a one-line
  change in `api/receipt.js` if you'd rather.
- Photos are sent to the service and not stored anywhere by Stocked. Fine with that?

## 2. Should the receipt endpoint be locked to signed-in users?

Right now `/api/receipt` accepts any request, so once a key is set, anyone who finds the URL could use your API
credit. Before the app goes public, it should check the Supabase session token. I left it open for now because it's
a single-user app with an unlisted URL. Want me to add the check?

## 3. Shopping list window

PLAN says shopping is usually Sunday but can be any day. I kept the list covering **meals through the next Sunday**
(a Sunday trip covers the coming week; a Thursday top-up covers through Sunday). Alternative: always "the next 7
days". Which do you prefer?

## 4. What counts as a batch's servings

A batch recipe "feeds N meals", and that **includes the meal on cooking day**, so a batch that feeds 4 gives 3
leftover meals. Leftover days are limited to the shelf life and 7 days, whichever is shorter. Is that how you think
about it, or should "feeds N" mean N leftover meals on top of cooking day?

## 5. Older recipes

Saved recipes from before this change became **batch** recipes if they made more than one meal (with a 4-day shelf
life), otherwise **serving** recipes. Worth a quick look in Recipes to set the right type and shelf life.

## 6. Spending per store

Each purchase saves its store (Publix / Food Lion / Costco / Other), but the Spending section only shows weekly
totals. Want a per-store breakdown?

## No database migration was needed

All app data lives in the one `planner_state.data` JSON column per user, so the new fields (item kinds, recipe types,
leftovers, receipt names, prices) needed no table change. Older saves are upgraded in the app when they load
(`normalize()` in `src/store.ts`). Nothing was run against your Supabase project.
