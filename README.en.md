# 🛡️ Anti-Impulse Finance Bot

[Русский](README.md) · **English**

A Telegram bot that helps you stop overspending. Tell it your income and fixed bills — every day it tells you how much you can safely spend. When a purchase goes over the limit, it shows what it will cost your next days and suggests a pause, so you don't buy on impulse.

![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-339933?logo=node.js&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Languages](https://img.shields.io/badge/languages-EN%20%7C%20UK%20%7C%20RU-orange)

## Features

- 📊 **Daily limit** — how much you can spend today so the money lasts until payday (rent, loans, subscriptions and extra income included).
- 💬 **Plain-text logging** — "coffee 80", "bought sneakers for 2500", "what if I buy headphones for 3000?".
- ⏰ **Impulse cool-down** — over-budget purchases show how much your next days get cut, and the bot asks again after 15 minutes.
- 🎯 **Goals and piggy banks** with progress.
- 💳 **Debts and a payoff plan** (snowball and avalanche).
- 🏦 **Monobank** — card purchases are added automatically, loans and installments imported in one tap.
- 🌅 **Reports** — morning brief at 09:00 and evening summary at 22:00.
- 🌐 **English, Ukrainian, Russian** — picked from your Telegram language.
- 🧠 **Optional AI mentor** — local (Ollama) or cloud. The bot fully works without AI.

All calculations are plain code, not a neural network: AI only turns numbers that were already calculated into friendly text.

## Quick start

First create a Telegram bot:

1. Open [@BotFather](https://t.me/BotFather) and send `/newbot`.
2. Pick a name — BotFather replies with a **token** like `123456789:AAE...`. You'll need it during setup.

Then choose how to run it.

### Option 1. Windows, no command line

1. Install [Node.js](https://nodejs.org) 20 or newer (the LTS button).
2. Download the project: green **Code → Download ZIP** button, then unzip.
3. Double-click `scripts\setup.bat` — it installs dependencies and asks a few questions.
4. Run `scripts\run-bot.bat`. To start with Windows: `scripts\install-autostart.bat`.

More about the scripts: [scripts/README.md](scripts/README.md).

### Option 2. Docker (Windows, macOS, Linux)

Requires [Docker](https://www.docker.com/products/docker-desktop/).

```bash
git clone https://github.com/USERNAME/tg-finance.git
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
git clone https://github.com/USERNAME/tg-finance.git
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

Every option is documented in [`.env.example`](.env.example). The main ones:

| Option | Purpose |
|---|---|
| `TELEGRAM_BOT_TOKEN` | token from @BotFather (required) |
| `ALLOWED_USER_IDS` | your Telegram ID — the bot answers only you. Get it from [@userinfobot](https://t.me/userinfobot) |
| `BOT_PASSWORD` | a password instead of (or in addition to) the ID list |
| `LLM_ENABLED`, `LLM_BASE_URL`, `LLM_MODEL` | AI connection (see above) |
| `COOLDOWN_MINUTES` | pause before an impulse purchase (15 by default) |
| `DATABASE_URL` | database file path |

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
| `/settings`, `/language` | settings and language |
| `/cancel` | cancel the current action |
| `/help` | help |

## Monobank

1. Open [api.monobank.ua](https://api.monobank.ua) and scan the QR code with the Monobank app.
2. Copy your personal token.
3. In the bot: **Settings → Monobank Cards → Add Card**, send the token.

The bot deletes the message with the token right away and stores the token encrypted. You can link several cards (e.g. yours and your partner's) for a shared budget.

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

**`npm install` fails building `better-sqlite3`.** Use Node.js LTS (20 or 22), or Docker.

**Can I run it on a server or a Raspberry Pi?** Yes — Docker is the easiest; without AI the bot needs very few resources.

## For developers

- Code structure and formulas: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Running tests, adding a language, contributing: [CONTRIBUTING.md](CONTRIBUTING.md)

## License

[MIT](LICENSE) — free to use, modify and share.
