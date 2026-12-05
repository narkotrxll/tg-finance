# Security

Bublik handles bank data, so security reports are very welcome.

## Reporting a vulnerability

Please **do not open a public issue**. Use **Security → Report a vulnerability** on this
repository (GitHub's private vulnerability reporting). Describe what you found and how to
reproduce it; you will get an answer within a few days.

## What Bublik protects, and how

- **No server.** Bublik has no backend and no accounts. The app, the bot and their databases run on
  the user's own computer; nothing is sent to the authors.
- **Bank tokens are encrypted at rest.** Monobank tokens are stored in the database with
  AES-256-GCM. The
  key is generated at random on the first start and kept in `.encryption-key` next to the database
  (or taken from `ENCRYPTION_KEY`). Every installation has its own key. The bot's own token lives
  only in the bot's `.env`.
- **The bot answers only its owner.** `ALLOWED_USER_IDS` and/or `BOT_PASSWORD` limit who can use a
  bot; partners join only by an invite link from the owner. The Mini App checks Telegram's signed
  `initData` with the bot's own token.
- **The desktop window is sandboxed.** Context isolation, no Node.js in the page, a strict
  Content-Security-Policy, and every IPC call validated with Zod.
- **Nothing secret in the repository.** `.env`, `.encryption-key`, `*.db` and backups are ignored by
  git and left out of the Docker image.

## Keeping your own installation safe

- Keep `.env`, `.encryption-key` and your database private, and back them up together.
- Set `ALLOWED_USER_IDS` (or `BOT_PASSWORD`) for your bot; otherwise anyone who finds it can use it.
- If a token leaks, revoke it: `/revoke` in @BotFather for the bot, and a new token on
  [api.monobank.ua](https://api.monobank.ua) for Monobank.
