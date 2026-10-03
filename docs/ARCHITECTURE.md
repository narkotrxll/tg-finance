# Architecture

This document is for people who want to understand or change the code.
For installation and everyday use see the [README](../README.md).

## Principles

1. **No AI arithmetic.** Balances, limits, debts and penalties are computed in plain TypeScript
   (`src/engine/finance.ts`). The language model only turns numbers that were already calculated
   into friendly text, and it is optional.
2. **Integer cents.** All money is stored and calculated in integer cents to avoid floating-point drift.
3. **Everything persists.** Purchases, confirmations, cancellations, overrides and cool-down timers
   are stored in SQLite, so a restart never loses state.
4. **Works offline.** Without an LLM the bot uses a regex parser and built-in answer templates.

## Module map

```
src/
├── index.ts                  startup: config checks, DB, encryption key, schedulers, bot
├── config/env.ts             .env parsing and validation (zod)
├── db/
│   ├── schema.ts             tables (drizzle-orm)
│   ├── migrate.ts            CREATE TABLE + additive column migrations (run on every start)
│   └── index.ts              SQLite connection
├── engine/
│   ├── finance.ts            pure math: payday calendar, DSTS, overdraft penalty, debt snowball
│   ├── service.ts            FinanceService: database operations and "telemetry" for a user
│   └── types.ts
├── llm/
│   ├── client.ts             OpenAI-compatible client, pause after failures, startup check
│   ├── parser.ts             intent parsing: LLM → regex fallback
│   ├── auditor.ts            mentor answers: LLM → template fallback
│   ├── prompts.ts            system prompts
│   └── session.ts            short in-memory dialogue history
├── bot/
│   ├── bot.ts                grammY bot, access control (ALLOWED_USER_IDS / BOT_PASSWORD)
│   ├── commands-menu.ts      commands shown in Telegram's "Menu" button
│   ├── keyboards.ts          reply and inline keyboards
│   ├── wizard.ts             in-memory state of multi-step wizards
│   └── handlers/
│       ├── commands.ts       slash commands (/start, /status, /cancel...)
│       ├── callbacks.ts      inline button presses
│       ├── expenses.ts       free text: menu buttons → wizard steps → expense flow
│       ├── wizard-steps.ts   text answers inside wizards
│       ├── menu-buttons.ts   recognizing reply-keyboard labels in every language
│       └── views/            screens: status, goals, debts, settings, Monobank, wizards
├── scheduler/
│   ├── cooldown.ts           cool-down queue for over-budget purchases (SQLite-backed)
│   ├── digests.ts            morning (09:00) and evening (22:00) summaries
│   └── monobank_sync.ts      polling linked Monobank cards
├── services/
│   ├── monobank.ts           Monobank personal API, MCC → category, loan detection
│   └── charts.ts             doughnut chart via QuickChart
├── security/
│   ├── secrets.ts            AES-256-GCM encryption of bank tokens at rest
│   └── auth.ts               password comparison and brute-force limiter
└── i18n/
    ├── translations.ts       keys (TranslationDictionary), t(), language helpers
    └── locales/              en.ts, uk.ts, ru.ts
```

## How a message is processed

```mermaid
flowchart TD
  A[Telegram message] --> B{Access allowed?}
  B -- no --> B1[Password prompt / private bot notice]
  B -- yes --> C{Slash command?}
  C -- yes --> C1[commands.ts]
  C -- no --> D{Menu button?}
  D -- yes --> D1[views/*]
  D -- no --> E{Active wizard?}
  E -- yes --> E1[wizard-steps.ts]
  E -- no --> F[parser.ts: intent + amount]
  F --> G[FinanceService + FinanceEngine: exact numbers]
  G --> H[auditor.ts: text from LLM or template]
  H --> I{Within today's limit?}
  I -- yes --> J[Confirm / cancel buttons]
  I -- no --> K[Cool-down timer, then 'still want it?']
```

## Money math (`src/engine/finance.ts`)

**Free disposable income** for the pay period:

```
Free = Monthly income + Extra income in period − Σ Fixed obligations − Mandatory savings
```

**Daily safe-to-spend (DSTS):**

```
Remaining = Free − Σ Confirmed spending in period
DSTS      = max(0, ⌊ Remaining / Days until payday ⌋)
```

Savings modes reserve part of the free money before the division
(moderate −15%, hardcore −35%) or replace DSTS with a custom daily limit.

**Over-budget purchase** (price `P` greater than what is left today):

```
Deficit     = P − Remaining today
New DSTS    = max(0, ⌊ (Remaining − P) / max(1, Days until payday − 1) ⌋)
Daily cut   = Current DSTS − New DSTS
Debt ratio  = P / Minimum monthly debt payment × 100%
```

Payday schedules: fixed day of month, last day of month, twice a month, every 14 days.
The calendar handles month lengths, leap years and year boundaries.

## Database (`src/db/schema.ts`)

| Table | Purpose |
|---|---|
| `financial_profile` | income, currency, timezone, payday schedule, savings mode, language, streak |
| `fixed_obligations` | rent, utilities, subscriptions, loans (with optional remaining balance) |
| `daily_budgets` | per-day allowance snapshot and amount spent |
| `transactions` | every purchase intent and its outcome |
| `saved_capital` | money kept by declining impulse purchases |
| `impulse_cooldowns` | pending cool-down timers (survive restarts) |
| `financial_goals` | savings goals |
| `extra_incomes` | bonuses, cashback, side income |
| `authorized_users` | users who entered the correct password |
| `monobank_accounts` | linked cards; tokens are encrypted (`enc:v1:…`) |

Migrations are additive and idempotent: `initDatabaseTables()` creates missing tables and
adds missing columns on every start, so old databases keep working after an update.

## AI pipeline (`src/llm/`)

1. **Intent parsing** — the model returns JSON validated with zod
   (`EXPENSE_REQUEST`, `WHAT_IF_QUERY`, `ADVICE_QUERY`, ...). On any error the regex parser is used.
2. **Mentor answer** — the model receives only numbers that were already calculated and must quote them.
   If it fails or is disabled, a template with the same numbers is used.

`completeChat()` is the single entry point. After a failed call the model is skipped for 60 seconds,
so an offline server never slows the bot down.

## Security

- Monobank tokens are encrypted with AES-256-GCM. The key comes from `ENCRYPTION_KEY` or the
  auto-generated `.encryption-key` next to the database. Plain-text tokens from older versions
  are encrypted on start.
- Messages containing the bank token or the bot password are deleted from the chat.
- Password attempts are rate-limited (5 attempts, then a 15-minute lock).
- `ALLOWED_USER_IDS` restricts the bot to specific Telegram accounts.

## Translations

All user-facing text lives in `src/i18n/locales/*.ts`; code only references keys through `t()`.
A test checks that every locale has exactly the same keys.
See [CONTRIBUTING.md](../CONTRIBUTING.md#adding-a-language).
