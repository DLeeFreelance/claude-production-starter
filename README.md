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

`POST /chat` body: `{ "message": string }`. Send `x-api-key` to key the rate limiter per
client (falls back to IP).

Status codes map to the guard that stopped the request: `429` rate limit, `400` injection,
`402` budget, `422` unparseable output, `200` success.

## The four guards, and why they matter

- **Rate limiting** (`src/guards/rateLimit.ts`) - token bucket per client key. Without it,
  one loop or one bad actor exhausts your model quota and your budget in minutes.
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

## What is intentionally simple

Kept obvious so the engineering is easy to read. For a real deployment:

- Rate limiter and budget tracker are **in-memory / single-instance**. Back them with Redis
  or a shared store to enforce limits across multiple instances.
- Token estimation is a **~4 chars/token heuristic** for pre-flight budgeting; actual usage
  comes back from the API and is what gets recorded.
- The pricing table is **configuration**. Update it when prices change.
- Add auth, request logging, and tracing at the edge for production.

## License

Source-available for evaluation. All rights reserved. See `LICENSE`.
