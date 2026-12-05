<div align="center">

<img src="apps/desktop/resources/icons/icon.png" width="88" alt="Bublik logo" />

# Bublik

**Know how much you can spend today and still make it to payday.**

Free and open source · Windows 10/11 · Monobank · MIT License

[**Download Bublik for Windows**](https://github.com/narkotrxll/tg-finance/releases/latest) ·
[Telegram bot](docs/bot.en.md) ·
[Українською](README.uk.md) ·
[Русский](README.ru.md)

[![CI](https://github.com/narkotrxll/tg-finance/actions/workflows/ci.yml/badge.svg)](https://github.com/narkotrxll/tg-finance/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/narkotrxll/tg-finance?label=release&color=e39a1f)](https://github.com/narkotrxll/tg-finance/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-e39a1f)](LICENSE)
![Languages](https://img.shields.io/badge/languages-UK%20%C2%B7%20RU%20%C2%B7%20EN-e39a1f)

</div>

![Bublik: how much you can spend today, next to your Monobank cards](docs/assets/hero.png)

> [!IMPORTANT]
> **Status: early preview (0.1.x).** Bublik is young and grows from everyday use. Bank sync works
> with **Monobank** for now; other banks come later, and until then you type your spending in.
> The installer is not code-signed yet. Screenshots show made-up demo data.

## Is this for you?

Bublik is for you if you have caught yourself thinking:

- **"How much can I actually spend today?"** The card shows a balance, but part of it is rent,
  loans and the internet bill due before payday.
- **"Where did the money go this month?"** You want it by category and by shop, without typing in
  every coffee.
- **"We share one budget."** Two people, two Monobank accounts, one plan, and you want to see who
  spent what.
- **"I buy things on impulse."** You want a pause before a purchase that eats tomorrow's money.
- **"I don't want my bank data on someone else's server."** Everything stays on your computer.

## What it does

Bublik takes your income, your monthly bills and the money on your cards, and every day works out
one number: **how much you can spend today** so that the money lasts until payday. The bagel on
the first screen fills with glaze as you spend, and turns strawberry when you go over.

| | |
|---|---|
| 🍩 **Daily limit** | Money on your cards, minus bills still due before payday, minus savings, spread over the days left. Recounted after every payment. |
| 🏦 **Monobank, nothing to type in** | One token links all your cards and jars. Payments come in about once a minute. Transfers between your own cards, jar top-ups, refunds and cash withdrawals are told apart from spending. |
| 💼 **Knows your salary** | Mark one salary payment and Bublik finds the employer's earlier payments, learns the day and the amount. |
| 🧾 **Operations** | Search, filters, who paid, cash expenses (Ctrl+N) and income typed in by hand. A new category is remembered for that shop. |
| 📊 **Analytics** | By day against the limit, by category and by shop, for this pay period, the previous one or any dates, compared with the same stretch before. |
| 🎯 **Limits by category** | Set a monthly limit for groceries or dining out and see it fill up on the first screen. |
| 📌 **Plans** | Monthly bills with this month's state, savings goals that follow a Monobank jar, debts with a snowball or avalanche payoff plan. |
| ⏳ **Think it over** | A purchase over today's limit shows what it costs the next days, and comes back in 15 minutes for a second look. |
| 👨‍👩‍👧 **Family** | One budget for two or more, who paid what, personal limits. A partner with Telegram joins by an invite to your bot. |
| 🔔 **Quietly in the tray** | Notifications for card payments and money coming in, start with Windows, daily backups, automatic updates. |
| 🌍 **3 languages, light and dark** | Українська, Русский, English. Follows your system language and theme. |

<table>
<tr>
<td><img src="docs/screenshots/operations-light.png" alt="Operations" /></td>
<td><img src="docs/screenshots/analytics-light.png" alt="Analytics" /></td>
</tr>
<tr>
<td><img src="docs/screenshots/plans-dark.png" alt="Plans: bills, goals and debts" /></td>
<td><img src="docs/screenshots/cards-dark.png" alt="Monobank cards" /></td>
</tr>
<tr>
<td><img src="docs/screenshots/family-light.png" alt="Family" /></td>
<td><img src="docs/screenshots/settings-dark.png" alt="Settings" /></td>
</tr>
</table>

## The Telegram bot (optional)

The desktop app is the main thing; the bot is a companion for your phone. It runs the same budget
in Telegram: write "coffee 80", get a morning summary and an evening total, a card notification
for every payment, and a Mini App with the same screens.

There is **no shared public bot**. Everyone makes their own with [@BotFather](https://t.me/BotFather)
in two minutes, so your budget never passes through anyone else's bot. The app can then work on
the bot's database, and both show the same numbers.

- [How to run the bot](docs/bot.en.md)
- [How to get the Telegram and Monobank tokens, with pictures](docs/guide/tokens.en.md)

## Your data stays yours

There is no Bublik server, no account and no telemetry. Everything lives in one SQLite file on
your computer:

- **The app** keeps `bublik.db` in its user data folder (`%APPDATA%\Bublik` on Windows), with
  backups in `backups\` next to it.
- **The bot** keeps `data/finance.db` in its own folder.
- **Monobank tokens** are stored encrypted with a key made at random on the first start
  (`.encryption-key` next to the database). No two installations share a key. Your bot's token
  stays in the bot's own `.env` file.

This repository holds no tokens, databases or keys. When someone downloads Bublik or clones the
repository, they start with an empty budget, their own key and, if they want one, their own bot.
Nothing connects their data with yours.

Bublik talks only to: `api.monobank.ua` with your token (read-only: a Monobank personal token can
see the statement but cannot move money), `api.telegram.org` if you run the bot, and GitHub to check
for updates. The bot can also use an AI model, local through Ollama or a cloud provider, only if you
turn it on.

## Install

1. Download `Bublik-Setup-<version>.exe` from the
   [latest release](https://github.com/narkotrxll/tg-finance/releases/latest) and run it. No
   administrator rights are needed.
2. A short wizard asks for your income and payday, or connects your bot's database if you already
   run the bot.
3. Link Monobank in **Cards**: the app shows each step of getting the token.

Windows SmartScreen may warn about the installer because it is not code-signed yet. Choose
**More info → Run anyway** if you downloaded it from the link above. After that Bublik keeps
itself up to date: new versions download in the background and install when you quit it.

macOS and Linux builds work but are not published yet: build them from source (`npm run dist`).

## Build from source

Requirements: Node.js 22 or newer.

```bash
git clone https://github.com/narkotrxll/tg-finance.git
cd tg-finance
npm ci
npm run build          # the shared engine and the bot

cd apps/desktop
npm ci
npm run dev            # the app with hot reload, on your own data
npm run dev:demo       # the same with a made-up family, in memory
npm run dist           # an installer for this system, in dist/
```

Checks: `npm run lint`, `npm run typecheck` and `npm test` in the root, and `npm run typecheck` and
`npm test` in `apps/desktop`.

## Project structure

```
apps/desktop/   the desktop app: Electron, Vue 3, Tailwind CSS 4, reka-ui
packages/core/  the budget engine shared by the app and the bot (@bublik/core):
                database schema, daily limit, reports, Monobank sync, encryption
src/            the Telegram bot (grammY)
webapp/         the Telegram Mini App (Vite)
docs/           architecture, bot guide, token guide, screenshots
scripts/        setup wizard and Windows scripts for the bot
tests/          tests of the engine and the bot
```

- [Architecture and formulas](docs/ARCHITECTURE.md)
- [The desktop app in detail](apps/desktop/README.md)
- [The Telegram bot](docs/bot.en.md)
- [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## License

[MIT](LICENSE) © 2026 narkotrxll
