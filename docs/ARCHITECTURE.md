# Architecture

This document is for people who want to understand or change the code.
For installation and everyday use see the [README](../README.md) (the app) and [the bot guide](bot.en.md).

## Principles

1. **No AI arithmetic.** Balances, limits, debts and penalties are computed in plain TypeScript
   (`packages/core/src/engine/finance.ts`). The language model only turns numbers that were already calculated
   into friendly text, and it is optional.
2. **Integer cents.** All money is stored and calculated in integer cents to avoid floating-point drift.
3. **Everything persists.** Purchases, confirmations, cancellations, overrides and cool-down timers
   are stored in SQLite, so a restart never loses state.
4. **Works offline.** Without an LLM the bot uses a regex parser and built-in answer templates.

## Module map

The repository is an npm workspace. The budget engine lives in `packages/core` (`@bublik/core`) so that
the bot, the Mini App API and the desktop app share one implementation of the money math.
It has no Telegram, HTTP or `.env` code: whoever opens the SQLite file passes the database in.

```
packages/core/src/            @bublik/core: imported as "@bublik/core/<path>.js"
├── db/
│   ├── schema.ts             tables (drizzle-orm)
│   ├── migrate.ts            CREATE TABLE + additive column migrations (run on every start)
│   ├── reclassify.ts         once per classifier version: stored bank operations follow the new rules
│   └── types.ts              DatabaseInstance, the drizzle database every service takes
├── engine/
│   ├── finance.ts            pure math: payday calendar, DSTS, overdraft penalty, debt snowball
│   ├── cashflow.ts           pure math of the balance-based limit: income streams, bills, checkpoints
│   ├── ledger.ts             how each transaction kind affects spending (one place for all sums)
│   ├── time.ts               day / week boundaries in the household time zone
│   ├── service.ts            FinanceService: database operations and "telemetry" for a budget
│   ├── bank_ledger.ts        linked accounts, imported operations, rules, transfer pairs, bills, salary
│   ├── household.ts          family access: members, invite links
│   ├── categories.ts         categories and kinds a person can set by hand (every app)
│   ├── reports.ts            what Analytics and Plans show: any stretch, one category, limits, bills, goals
│   └── types.ts
├── services/
│   ├── monobank.ts           Monobank personal API, loan detection
│   ├── merchant_categories.ts  merchant name and MCC → category (names matched at word start)
│   ├── bank_classifier.ts    expense / refund / income / transfer / savings / cash
│   ├── currency.ts           USD/EUR → UAH with Monobank's public rates
│   └── monobank_sync.ts      Monobank sync: per-token rate limit, safe cursor, holds, webhook
├── security/secrets.ts       AES-256-GCM encryption of bank tokens at rest
└── i18n/
    ├── translations.ts       keys (TranslationDictionary), t(), language helpers
    └── locales/              en.ts, uk.ts, ru.ts

src/                          the Telegram bot
├── index.ts                  startup: config checks, DB, encryption key, schedulers, bot
├── config/env.ts             .env parsing and validation (zod)
├── db/index.ts               opens the SQLite file from DATABASE_URL
├── llm/
│   ├── client.ts             OpenAI-compatible client, pause after failures, startup check
│   ├── parser.ts             intent parsing: LLM → regex fallback
│   ├── auditor.ts            mentor answers: LLM → template fallback
│   ├── prompts.ts            system prompts
│   └── session.ts            short in-memory dialogue history
├── bot/
│   ├── bot.ts                grammY bot, access control (ALLOWED_USER_IDS / BOT_PASSWORD / family)
│   ├── household-context.ts  which shared budget an update belongs to
│   ├── bank_notifications.ts card operation messages and their buttons
│   ├── commands-menu.ts      commands shown in Telegram's "Menu" button
│   ├── keyboards.ts          reply and inline keyboards
│   ├── wizard.ts             multi-step wizard state (memory, mirrored to SQLite)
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
│   └── monobank_sync.ts      the core Monobank sync with Telegram messages and buttons
├── server/
│   ├── http.ts               optional web server (PUBLIC_URL): Monobank webhook, Mini App, API
│   ├── api.ts                Mini App JSON API (/api/*)
│   ├── telegram-auth.ts      Mini App sign-in: Telegram initData signature check
│   └── static.ts             serves the built Mini App at /app/
├── services/charts.ts        doughnut chart drawn locally (SVG to PNG, nothing leaves the computer)
└── security/
    ├── auth.ts               password comparison and brute-force limiter
    └── access.ts             who may use the bot / Mini App (family, allowlist, password)

webapp/                       the Telegram Mini App (Preact + Vite)
apps/desktop/                 the desktop app (Electron + Vue), see "Desktop app" below
tests/                        Vitest; "@bublik/core" resolves to its sources here, no build needed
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

## Money math (`packages/core/src/engine/finance.ts`)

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

### Balance mode (Monobank linked)

As soon as a tracked card has a known balance, the limit follows the real money
(`packages/core/src/engine/cashflow.ts`) instead of the typed income:

```
Start of day = Σ own money on tracked cards (balance − credit limit) + today's card spending
For every expected income date E (each salary stream's next payment):
  Free(E)  = Start of day + incomes before E − unpaid bills due before E − planned savings
  Limit(E) = Free(E) / days until E
DSTS = min over E of Limit(E)       (then the savings mode applies)
```

- *Income streams* come from salaries the household marked once ("💼 This is a salary"):
  typical day = median day of recent payments, amount = the smallest recent one. An employer that pays
  an advance and a salary becomes two streams. A late salary is still expected for 3 days.
- *Bills* are fixed obligations not yet paid this month. A card payment is matched to a bill by a learned
  merchant pattern or by the bill name (and a close amount); a used credit limit is skipped because the
  card balance already shows it.
- Adding today's card spending back keeps the limit stable during the day.
- With two salaries on different days the minimum makes the money last until the bigger one.

### What counts as spending (`packages/core/src/engine/ledger.ts`)

| Kind | Effect |
|---|---|
| `expense` | + amount (a typed cash purchase only adds what the withdrawn cash did not cover) |
| `cash_withdrawal` | + amount |
| `refund` | − amount |
| `income`, `transfer`, `savings` | 0 |

A payment linked to a fixed obligation does not reduce the daily limit (the money was set aside),
but it is part of the analytics.

## Database (`packages/core/src/db/schema.ts`)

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
| `monobank_accounts` | linked cards and jars, balances, which ones count; tokens are encrypted (`enc:v1:…`) |
| `household_members` | family access: member → household (the owner's Telegram ID), partner alerts |
| `household_invites` | one-time invite links (24 h) |
| `merchant_rules` | what the household taught the bot: category, kind or "salary" per merchant / IBAN |
| `obligation_payments` | which fixed obligation was paid in which month (and by which transaction) |
| `wizard_states` | unfinished wizard steps (forgotten after an hour; a bank token is never stored here) |

Migrations are additive and idempotent: `initDatabaseTables()` creates missing tables and
adds missing columns on every start, so old databases keep working after an update.

## Monobank sync (`packages/core/src/services/monobank_sync.ts`)

The bot and the desktop app share one scheduler. The host decides what a new operation turns into:
the bot sends a chat message with buttons (`src/scheduler/monobank_sync.ts`), the app redraws.

- Monobank allows one request per token per minute. Each tick gives every token at most one request:
  a client-info refresh (balances, new jars, webhook check, every 30 min) or the statement of its most
  overdue card.
- The cursor (`last_sync_time`) moves only after every operation of the window was stored; windows that
  return 500 operations are re-read in halves; the last 3 days are re-read every 6 hours so holds get
  their final amount.
- Operations older than 30 minutes are imported silently (first sync, catching up after downtime).
- A payment to a person waits 3 minutes before the notification: if the partner's card receives the same
  amount, both halves become a transfer and nobody is notified.
- With `PUBLIC_URL` the bot registers a webhook at `PUBLIC_URL/mono/<secret>`; polling then only
  double-checks twice an hour.

## Family access

The household ID is the owner's Telegram ID: their `financial_profile` row is the shared budget.
`householdMiddleware` resolves it for every update; data is read with the household ID, while wizards and
AI dialogues stay per person. Invite links (`/start join_<code>`) pass the allowlist and the password.

## Mini App (`webapp/`, `src/server/`)

- Frontend: Preact + Vite in `webapp/`, built by `npm run build` into `dist/webapp` (~25 KB gzipped) and served
  by the bot at `PUBLIC_URL/app/`. Colors come from Telegram's theme variables; chart colors are validated
  categorical slots (one per partner) and one hue for magnitude.
- Sign-in: every API call sends `Authorization: tma <initData>`; `telegram-auth.ts` checks the HMAC with the bot
  token (24 h freshness). The user is then resolved to their household and checked with the same rules as the bot.
- API: `/api/bootstrap`, `/api/summary`, `/api/transactions` (feed, cash entry, re-labeling — the same
  `bank_ledger` methods as the bot buttons), `/api/stats`, `/api/plans`, `/api/settings`, family and goals.
- The bot sets the chat menu button to the app and adds "open in the app" to card notifications
  (`?tx=<id>` opens that operation).
- Development: run the bot with `PUBLIC_URL` set, then `npm run dev:webapp` (Vite proxies `/api` to the bot).

## Desktop app (`apps/desktop/`)

- Electron + electron-vite, Vue 3, Tailwind CSS 4 and reka-ui, the same setup as InputSplit. It is a separate
  npm package with its own lockfile, not a workspace: it needs TypeScript 5 for `vue-tsc`, while the root uses
  TypeScript 7.
- The main process bundles `@bublik/core` from its sources (a Vite alias) and type-checks against
  `packages/core/dist`, so the root is built first. `drizzle-orm` and `better-sqlite3` come from the app's own
  `node_modules` (deduped in Vite, mapped in `tsconfig.node.json`), so there is one copy of each.
- The app opens its own `bublik.db` in the user data folder, or the bot's `finance.db` when the person connects it
  (first-launch wizard or Settings). The path is set only by the main process after a system file dialog. The
  `.encryption-key` next to the open database is used, and `PRAGMA data_version` is polled every 4 seconds so the
  app redraws after the bot writes.
  `BUBLIK_DEMO=1` (`npm run dev:demo`, never in the packaged app) uses an in-memory database with a demo household.
- With its own database the app syncs Monobank itself with the core scheduler and redraws after each stored
  operation. With the bot's database it does not sync, so the two never share Monobank's per-token limit.
- Backups (`src/main/backup.ts`): a daily copy of the open database in `userData/backups` (the last 7 kept), a copy
  saved anywhere, and a restore that replaces only the app's own `bublik.db`. The restored file is first copied
  aside with SQLite's online backup and checked, the current data is saved as a `-before-restore-` copy, and tokens
  encrypted with the key next to the source (the bot's) are re-encrypted with the app's key
  (`reencryptSecret` in `@bublik/core/security/secrets`).
- The renderer is sandboxed and reaches the main process only through `window.bublik` (preload), with the channels
  in `src/shared/ipc-contract.ts`. Every input is parsed with Zod; calls from other frames or pages are refused.
- Commands and layout: [apps/desktop/README.md](../apps/desktop/README.md).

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
