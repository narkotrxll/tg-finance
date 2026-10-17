# Contributing

Thanks for helping! Bug reports, translations and pull requests are all welcome.

## Development setup

Requirements: Node.js 22+.

```bash
npm install
npm run setup      # creates .env (or copy .env.example to .env)
npm run dev        # starts the bot and restarts it on every file change
```

For development, create a **separate test bot** with @BotFather so you don't disturb your real one.
Set `COOLDOWN_MINUTES=0.5` in `.env` to test the cool-down quickly.

## Useful commands

| Command | What it does |
|---|---|
| `npm test` | run all tests (Vitest) |
| `npm run test:watch` | re-run tests on change |
| `npm run typecheck` | TypeScript check without building |
| `npm run build` / `npm start` | production build and run |

Please run `npm run typecheck` and `npm test` before opening a pull request.

## Ground rules

- **Money is integer cents.** Never use floating point amounts in calculations.
- **No math in prompts.** The LLM may only phrase numbers calculated in `packages/core/src/engine/finance.ts`.
  Every AI feature must keep working without an LLM (template fallback).
- **No hard-coded user-facing text.** Add a key to `TranslationDictionary` in
  `packages/core/src/i18n/translations.ts` and a value in every file in `packages/core/src/i18n/locales/`.
- **Escape user text** inserted into Markdown messages with `escapeMarkdown()`.
- **Never log or echo secrets** (bot token, bank tokens, passwords).
- Add or update tests in `tests/` for behavior changes.

An overview of the code is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Adding a language

1. Copy `packages/core/src/i18n/locales/en.ts` to `packages/core/src/i18n/locales/<code>.ts` (e.g. `pl.ts`),
   rename the exported constant and translate every value.
   Keep `{placeholders}`, Markdown (`*bold*`, `_italic_`, `` `code` ``) and emoji.
2. Register it in `packages/core/src/i18n/translations.ts`:
   - add the code to `SupportedLanguage`;
   - add it to `translations` and `DATE_LOCALES`.
3. Add the code to the `language` enum in `packages/core/src/db/schema.ts` (TypeScript type only; no migration needed).
4. Add translated command descriptions to `BOT_COMMANDS` in `src/bot/commands-menu.ts`.
5. Run `npm test` — the i18n test fails if any key is missing.

The new language then appears automatically in the language picker, and users whose Telegram
app uses that language get it by default.

Note: the offline expense parser (`src/llm/parser.ts`) recognizes Russian/Ukrainian/English words.
Adding keywords for your language there improves parsing without an LLM.

## Reporting bugs

Open an issue with steps to reproduce, what you expected and what happened.
Include the relevant part of the log, **with tokens and personal data removed**.
