// Vercel serverless function: POST /api/receipt  { image: "<base64 JPEG>", store?: "Publix" }
// Reads a grocery receipt photo with Claude and returns { lines: [{ name, quantity, price }] }.
// Needs ANTHROPIC_API_KEY in the Vercel project's environment variables; without it this returns 501
// and the app offers "paste the receipt text" instead. See QUESTIONS.md.
import Anthropic from '@anthropic-ai/sdk'

const SCHEMA = {
  type: 'object',
  properties: {
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Item name exactly as printed, e.g. "GV CHKN BRST"' },
          quantity: { type: 'integer', description: 'Packages bought (1 unless the receipt shows more)' },
          price: { type: 'number', description: 'What was paid for this line in dollars, after any discount on it' },
        },
        required: ['name', 'quantity', 'price'],
        additionalProperties: false,
      },
    },
  },
  required: ['lines'],
  additionalProperties: false,
}

const PROMPT = (store) =>
  `This is a photo of a grocery receipt${store ? ` from ${store}` : ''}. List every purchased item line.
Leave out totals, subtotals, tax, payment, change, savings summaries, loyalty and coupon lines; fold a discount
that applies to one item into that item's price. Weighed items are one package at the price paid. Costco receipts
start lines with an item number: leave it out of the name.`

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST a receipt photo.' })
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(501).json({ error: 'Receipt photos aren’t set up yet. Paste the receipt text instead.' })
  }
  const { image, store } = req.body ?? {}
  if (typeof image !== 'string' || image.length < 100) return res.status(400).json({ error: 'No photo received.' })

  try {
    const client = new Anthropic()
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      // If the model declines, the API retries on a fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
            { type: 'text', text: PROMPT(typeof store === 'string' ? store : '') },
          ],
        },
      ],
    })
    if (response.stop_reason === 'refusal') return res.status(422).json({ error: 'Couldn’t read that receipt.' })
    const text = response.content.find((b) => b.type === 'text')?.text ?? ''
    const parsed = JSON.parse(text)
    res.status(200).json({ lines: Array.isArray(parsed.lines) ? parsed.lines : [] })
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return res.status(429).json({ error: 'Busy right now, try again in a minute.' })
    if (e instanceof Anthropic.APIError) return res.status(502).json({ error: `Receipt reader error (${e.status}).` })
    res.status(422).json({ error: 'Couldn’t read that receipt. Try a sharper photo or paste the text.' })
  }
}

// Photos are sent as base64 JSON; allow a few MB.
export const config = { api: { bodyParser: { sizeLimit: '6mb' } } }
