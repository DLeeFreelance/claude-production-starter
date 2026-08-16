# claude-production-starter

A small, hardened starter for shipping Claude/GPT features to production. Most AI demos
work once and break on day 90. This one ships the four things that keep an LLM feature
alive under real traffic:

1. **Rate limiting** so one client can't drain your quota or your wallet.
2. **Prompt-injection guards** so user text can't hijack your instructions.
3. **Structured-output validation** so you never trust raw model text as data.
4. **Cost control** so spend is capped per request and per day, before the call.

It runs with **no API key** in mock mode, so you can clone it and see the whole pipeline
work offline in 30 seconds. Add your own key to talk to the real model.

> Portfolio note: this is a reference implementation, not a product. See `LICENSE`.

## The pipeline

```mermaid
flowchart LR
  A[POST /chat] --> B{Rate limit\ntoken bucket}
  B -- over limit --> R1[429 Retry-After]
  B -- ok --> C{Prompt-injection\nguard}
  C -- high risk --> R2[400 rejected]
  C -- ok --> D{Cost gate\nper-request + daily}
  D -- over budget --> R3[402 budget]
  D -- ok --> E[LLM call\noutput capped]
  E --> F{Schema validate\n+ one repair}
  F -- invalid --> R4[422 invalid]
  F -- valid --> G[200 typed JSON + cost]
```

The demo task is support-ticket classification: a message in, a validated
`{category, sentiment, priority, summary}` object out.

## Quickstart (no key, mock mode)

```bash
npm install
npm start
# in another terminal:
curl -s localhost:3000/chat -H 'content-type: application/json' \
  -d '{"message":"My order arrived damaged and I need a refund asap"}'
```

Response:

```json
{ "data": { "category": "complaint", "sentiment": "negative", "priority": "high", "summary": "..." },
  "costUsd": 0.0003, "provider": "mock" }
```

Mock mode makes no network call and spends no real money. `costUsd` shows what the call
would cost at your configured `MODEL` price, so the cost math is visible without spending.
Set `MODEL=mock` for a strict zero.

## Use the real model (bring your own key)

```bash
cp .env.example .env
# put your key in .env:
#   ANTHROPIC_API_KEY=sk-ant-...
npm start
```

With a key present it calls the Anthropic Messages API over native `fetch` (no SDK to lock
into). Swap in OpenAI or a local model by writing one class against `LLMProvider`.

## Endpoints

| Method | Path      | Purpose                                  |
| ------ | --------- | ---------------------------------------- |
| GET    | `/health` | liveness + which provider is active      |
| POST   | `/chat`   | run the guarded classification pipeline  |

`POST /chat` body: `{ "message": string }`. The rate limiter is keyed on the caller's
IP address. An `x-api-key` header is accepted as an identity label for logging, never
as a limiter key, because the client controls it (see Known limitations).

Status codes map to the guard that stopped the request: `429` rate limit, `400` injection,
`402` budget, `422` unparseable output, `200` success.

## The four guards, and why they matter

- **Rate limiting** (`src/guards/rateLimit.ts`) - token bucket per client IP. Without it,
  one loop or one bad actor exhausts your model quota and your budget in minutes. Idle
  buckets that have refilled are evicted, so cycling keys cannot grow memory without bound.
- **Prompt-injection guards** (`src/guards/promptInjection.ts`) - heuristics catch the
  common attacks, and the structural defense wraps every user message as untrusted data so
  it is never read as instructions. Honest scope: heuristics are defense-in-depth, not a
  guarantee. The wrapping is the real protection.
- **Structured-output validation** (`src/schema/structured.ts`) - a Zod schema is the
  contract. Model output is parsed, validated, and given one bounded repair attempt. Bad
  output is rejected, never passed downstream as if it were clean.
- **Cost control** (`src/guards/cost.ts`) - estimate tokens, price the call against a
  pricing table, and refuse before spending if it breaks the per-request cap or the daily
  budget. Output tokens are capped on every call.

## Configuration

All via env (see `.env.example`): `ANTHROPIC_API_KEY`, `MODEL`, `PORT`,
`MAX_COST_PER_REQUEST_USD`, `DAILY_BUDGET_USD`, `MAX_OUTPUT_TOKENS`, `RATE_CAPACITY`,
`RATE_REFILL_PER_SEC`.

## Tests

```bash
npm test        # vitest, runs offline against the mock provider
npm run typecheck
```

Coverage spans each guard in isolation plus the full pipeline (200 / 400 / 402 / 429 paths).

## Known limitations & threat model

These are deliberate scope cuts. Each one is documented instead of half-built, so you
know exactly where the edges are before you rely on this in production.

- **Single instance only.** The rate limiter and the budget tracker are in-memory. Run
  two server processes and you get two independent limits and two independent budgets.
  The distributed shape is documented, not built: back the buckets with Redis
  (INCR + EXPIRE per client key) and the budget with a shared counter, keeping the same
  interfaces.
- **Injection heuristics have known false negatives.** The regex set catches the common
  attack shapes and misses paraphrases of them (for example "forget the above" or
  "developer message:"). It is defense in depth, useful for logging and cheap early
  rejection, and it is not a guarantee. The real defense is structural: user text is
  wrapped in `<user_data>` tags, presented as data to classify, and never concatenated
  into the instructions.
- **`x-api-key` is a label, not an identity.** The limiter keys on `req.ip` because the
  caller cannot freely forge the transport identity, while any caller can rotate a header
  value and mint fresh buckets. Before an API key can drive per-key policy it must be
  verified by upstream authentication, which this scaffold does not include. Related:
  behind a reverse proxy, `req.ip` is the proxy unless you configure Express
  `trust proxy` correctly.
- **The daily budget resets at the UTC day boundary**, not the operator's local
  midnight. A team at UTC-8 sees the reset at 4pm local time. Fine for a scaffold; a
  real deployment should pin the reset to an explicit timezone or a rolling window.
  A related edge: a request that reserves budget before the reset and settles after
  it is charged to the day it settles in (the roll discards the old day's
  reservation along with the rest of that day's spend), so a call spanning midnight
  mis-charges by at most its own cost, once, at the boundary.
- **Token estimation is a ~4 chars/token heuristic**, used only for the pre-flight gate.
  The budget reserves the estimate (priced at the full output-token ceiling, so it
  usually overshoots), then settles to the actual usage the API reports. What is
  recorded is always the real number, and the pre-flight guess can be wrong in both
  directions on unusual input.
- **Cost caps are enforced pre-flight, on that estimate.** Both `MAX_COST_PER_REQUEST_USD`
  and `DAILY_BUDGET_USD` gate before the call, using the estimate above; the actual
  usage the provider reports is reconciled afterwards, when the money is already
  spent. So a single request's real cost can land above the per-request cap, and the
  daily total can overshoot the budget by at most one in-flight request's
  actual-minus-estimate. This is inherent to pre-flight budgeting: you cannot know
  the true cost before making the call. Output cost is bounded by `MAX_OUTPUT_TOKENS`
  on every call; an unbounded input-side overrun would require the provider to report
  far more input tokens than were sent, which is outside this trust model. When a
  settlement lands over either cap, the overshoot is logged via `console.warn`, so
  overspend is observable rather than silent. The real fix is documented, not built:
  a provider that supports pre-commit or streaming cost checks, or a hard
  server-side clamp on input size before the call.
- **The pricing table is configuration.** Update it when prices change. An unknown model
  name currently falls back to the mock (zero) price, which under-records spend; pin
  your model names.
- **No auth, request logging, or tracing.** Add them at the edge for production.

## License

Source-available for evaluation. All rights reserved. See `LICENSE`.
