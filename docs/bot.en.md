# The Bublik Telegram bot

[Русский](bot.md) · **English** · [← Bublik](../README.md)

The bot is a companion to the [Bublik](../README.md) desktop app: the same budget in Telegram. Run it next to the app (on one database) or on its own. It helps you stop overspending. Tell it your income and fixed bills — every day it tells you how much you can safely spend. When a purchase goes over the limit, it shows what it will cost your next days and suggests a pause, so you don't buy on impulse.

![Node.js 22+](https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Languages](https://img.shields.io/badge/languages-EN%20%7C%20UK%20%7C%20RU-orange)

## Features

- 📊 **Daily limit** — how much you can spend today so the money lasts until payday (rent, loans, subscriptions and extra income included).
- 💬 **Plain-text logging** — "coffee 80", "bought sneakers for 2500", "what if I buy headphones for 3000?".
- ⏰ **Impulse cool-down** — over-budget purchases show how much your next days get cut, and the bot asks again after 15 minutes.
- 🎯 **Goals and piggy banks** with progress.
- 💳 **Debts and a payoff plan** (snowball and avalanche).
- 🏦 **Monobank, nothing to type** — every card and jar from one token; the daily limit follows the real money on the cards, the bot learns your salary day and amount, recognizes transfers between your own cards, jar top-ups, refunds, cash and bills paid by card.
- 📱 **Telegram Mini App** — today's limit, all activity with search and filters, analytics by category, day and partner, bills and goals. Opens with the “💰 Budget” button next to the message field; no passwords.
- 👨‍👩‍👧 **Family access** — one shared budget for two (or more) people via an invite link; each links their own card, the bot shows who spent what.
- 🌅 **Reports** — morning brief at 09:00 and evening summary at 22:00.
- 🌐 **English, Ukrainian, Russian** — picked from your Telegram language.
- 🧠 **Optional AI mentor** — local (Ollama) or cloud. The bot fully works without AI.

All calculations are plain code, not a neural network: AI only turns numbers that were already calculated into friendly text.

## Quick start

First create a Telegram bot:

1. Open [@BotFather](https://t.me/BotFather) and send `/newbot`.
2. Pick a name — BotFather replies with a **token** like `123456789:AAE...`. You'll need it during setup.

Step by step with pictures: [getting the bot and Monobank tokens](guide/tokens.en.md).

Then choose how to run it.

### Option 1. Windows, no command line

1. Install [Node.js](https://nodejs.org) 22 or newer (the LTS button).
2. Download the project: green **Code → Download ZIP** button, then unzip.
3. Double-click `scripts\setup.bat` — it installs dependencies and asks a few questions.
4. Run `scripts\run-bot.bat`. To start with Windows: `scripts\install-autostart.bat`.

More about the scripts: [scripts/README.md](../scripts/README.md).

### Option 2. Docker (Windows, macOS, Linux)

Requires [Docker](https://www.docker.com/products/docker-desktop/).

```bash
git clone https://github.com/narkotrxll/tg-finance.git
cd tg-finance
cp .env.example .env        # fill in TELEGRAM_BOT_TOKEN and ALLOWED_USER_IDS
docker compose up -d --build
```

With local AI (in `.env`: `LLM_ENABLED=true` and `LLM_BASE_URL=http://ollama:11434/v1`):

```bash
docker compose --profile ollama up -d --build
```

The first start downloads the model — it takes a few minutes. Logs: `docker compose logs -f bot`. The database is stored in `./data`.

### Option 3. Node.js manually

```bash
git clone https://github.com/narkotrxll/tg-finance.git
cd tg-finance
npm install
npm run setup     # the wizard creates .env
npm run build
npm start
```

Then open your bot in Telegram and send `/start`.

## AI: do you need it?

The bot **fully works without AI**: a built-in parser understands messages like "coffee 80" and answers come from built-in templates. AI adds understanding of free-form questions ("should I buy a phone in installments?") and more natural advice.

| Mode | Requirements | Privacy |
|---|---|---|
| **No AI** (default) | nothing | everything stays on your computer |
| **Local AI — [Ollama](https://ollama.com)** | ~4 GB free RAM | everything stays on your computer |
| **Cloud AI** (OpenRouter, Groq, OpenAI...) | an API key | purchase texts and budget figures are sent to the provider |

The easiest way is `npm run setup`. Manually, in `.env`:

```env
# Local via Ollama (first run: ollama pull qwen2.5:3b)
LLM_ENABLED=true
LLM_BASE_URL=http://localhost:11434/v1
LLM_API_KEY=ollama
LLM_MODEL=qwen2.5:3b
```

Model tips: `qwen2.5:3b` is fast even on weak computers; `qwen2.5:7b` gives noticeably better answers and needs ~8 GB RAM. Any OpenAI-compatible server works (Ollama, LM Studio, llama.cpp, vLLM).

On startup the bot logs whether AI is connected. If it becomes unavailable, the bot keeps working with templates and retries a minute later.

## Configuration (`.env`)

Every option is documented in [`.env.example`](../.env.example). The main ones:

| Option | Purpose |
|---|---|
| `TELEGRAM_BOT_TOKEN` | token from @BotFather (required) |
| `ALLOWED_USER_IDS` | your Telegram ID — the bot answers only you. Get it from [@userinfobot](https://t.me/userinfobot) |
| `BOT_PASSWORD` | a password instead of (or in addition to) the ID list |
| `LLM_ENABLED`, `LLM_BASE_URL`, `LLM_MODEL` | AI connection (see above) |
| `COOLDOWN_MINUTES` | pause before an impulse purchase (15 by default) |
| `DATABASE_URL` | database file path |
| `PUBLIC_URL` | optional public HTTPS address for instant Monobank notifications (see below) |

> ⚠️ Without `ALLOWED_USER_IDS` or `BOT_PASSWORD`, anyone who finds the bot can use it.

## Commands

Also available from the **Menu** button next to the message field.

| Command | What it does |
|---|---|
| `/start` | main menu |
| `/status` | today's limit and budget |
| `/stats` | spending analytics with a chart |
| `/history` | recent transactions |
| `/undo` | undo the last purchase |
| `/goals`, `/goal` | goals, create a goal |
| `/debts`, `/snowball` | debts and payoff plan |
| `/list_fixed` | fixed monthly payments |
| `/income` | add extra income |
| `/monobank` | linked Monobank cards |
| `/family`, `/invite` | shared budget, invite link for your partner |
| `/settings`, `/language` | settings and language |
| `/cancel` | cancel the current action |
| `/help` | help |

## Monobank

1. Open [api.monobank.ua](https://api.monobank.ua) and scan the QR code with the Monobank app.
2. Copy your personal token ([step by step with pictures](guide/tokens.en.md#the-monobank-token)).
3. In the bot: **Settings → Monobank Cards → Link Monobank** (or the button on the first start), send the token.

One token links all your cards and jars. The bot deletes the message with the token right away and stores the token encrypted; the token can only read statements.

What happens next:

- **The daily limit follows the real money.** Own money on the tracked cards − bills still due before the next salary − planned savings, divided by the days until the salary. With two salaries on different days the money has to last until the bigger one.
- **The salary is learned.** Tap *“💼 This is a salary”* under the first salary notification: the bot finds earlier payments from the same employer and from then on knows the day and the amount.
- **Not every movement is spending.** Transfers between your cards and your partner's, jar top-ups and buying currency do not count; refunds reduce spending; an ATM withdrawal counts once (cash purchases typed later use that cash).
- **Bills paid by card** (rent, internet, installments) are matched to fixed obligations and do not cut the daily limit twice. Tap *“📌 This is a fixed bill”* once and the bot recognizes it next month.
- **Bills that change every month** (utilities). When a linked payment is far from the typed amount, the bill becomes variable: actual payments count (several per month — water, gas, power — each payee is linked once), the expected amount is the average of recent months, and only the unpaid rest is set aside until payday. Switch it by hand in the Mini App (Plans → the bill).
- **Teach it once.** *“🏷 Category”* and *“🚫 Not spending”* under a notification apply to the merchant's history and all future payments.
- **Which accounts count** — **Monobank Cards → Which accounts count** (a business or currency account is off by default).

## Family: one budget for two

1. The person who set up the budget opens **Settings → Family → Invite partner** (or `/invite`) and sends the link.
2. The partner opens it and taps *Start* — they are in the shared budget right away (`ALLOWED_USER_IDS` does not have to list them).
3. The partner links their own Monobank card.

You share the daily limit, goals, bills and analytics; the status and the evening summary show who spent what. Each person chooses which of the partner's payments they are notified about: all, large ones (1,000 ₴+) or none.

## Mini App and instant notifications (optional)

Without extra setup the bot asks Monobank for new operations about once a minute and everything works in the chat. Give the computer a public HTTPS address and you also get:

- **the Mini App** — a “💰 Budget” button next to the message field: *Today* (limit, who spent what, where the money is), *Activity* (search, filters, one-tap category and “not spending”), *Analytics* (by day with the limit line, by category, by partner, vs the previous period), *Plans* (this month's bills, goals with jars) and *More* (family, cards). Sign-in is Telegram's signature, no passwords; a card notification opens that operation in the app;
- **instant notifications** — Monobank pushes every purchase within a second (webhook).

The bot stays on your computer; only its small web server is exposed:

1. Install [Tailscale](https://tailscale.com/download) and run `tailscale funnel --bg 8787`. It prints an address like `https://my-pc.tail1234.ts.net`; the TLS connection ends on your computer.
2. Put that address into `.env` as `PUBLIC_URL=` and restart the bot.

The app is built together with the bot (`npm run build`); nothing else to install. The webhook path contains a secret derived from your encryption key. If the computer is off, nothing is lost: after a restart the bot loads everything it missed (up to 31 days at a time) and sends one short summary instead of a flood of messages.

## Your data and backups

All data stays **with you**:

- the database file (`finance.db` or `data/finance.db`);
- the encryption key (`.encryption-key` next to the database) — without it Monobank cards must be re-linked.

Back up both files together. If you set `ENCRYPTION_KEY` in `.env`, keep it as well.

## Updating

```bash
git pull
npm install && npm run build   # or: docker compose up -d --build
```

The database is upgraded automatically on start; your data is kept.

## FAQ

**The bot doesn't answer.** Check the logs (`scripts\view-logs.bat`, `docker compose logs -f bot` or the console). Make sure the token is correct and your ID is in `ALLOWED_USER_IDS`.

**"AI server is not reachable" in the log.** Ollama isn't running or the model isn't downloaded. The bot keeps working with templates; set `LLM_ENABLED=false` if you don't need AI.

**`npm install` fails building `better-sqlite3`.** Use Node.js LTS (22 or 24), or Docker.

**Can I run it on a server or a Raspberry Pi?** Yes — Docker is the easiest; without AI the bot needs very few resources.

## For developers

- Code structure and formulas: [docs/ARCHITECTURE.md](ARCHITECTURE.md)
- Running tests, adding a language, contributing: [CONTRIBUTING.md](../CONTRIBUTING.md)

## License

[MIT](../LICENSE) — free to use, modify and share.
