# Tokens: the Telegram bot and Monobank

[Русский](tokens.md) · **English**

Bublik needs two tokens. Both are free and take a couple of minutes to get:

- **a Telegram bot token**, if you run your own bot (there is no shared bot: everyone makes their own);
- **a Monobank token**, so card operations and balances come in by themselves. Without it everything still works, you just type your spending in.

The pictures below are drawings: the real Telegram and Monobank screens look a little different, and the tokens in them are made up.

## The Telegram bot token

### 1. Message @BotFather

Open [@BotFather](https://t.me/BotFather) in Telegram (Telegram's official bot for making bots, with a blue check mark), press **Start** and send `/newbot`.

![BotFather asks for the bot's name](images/botfather-1-newbot.svg)

### 2. Pick a name and an address

First the name, which people see in the chat; anything will do, for example "Bublik". Then the address (username): Latin letters, no spaces, and it must end in `bot`, for example `my_bublik_bot`. If it is taken, BotFather asks for another one.

![The bot's name and an address ending in bot](images/botfather-2-name.svg)

### 3. Copy the token

BotFather sends a message with a token like `1234567890:AAE...`. Tap the token and Telegram copies it.

![BotFather's message with the token](images/botfather-3-token.svg)

> ⚠️ Never show the token to anyone: whoever has it can control your bot. If it leaks, send BotFather `/revoke`, pick the bot and use the new token instead of the old one.

### 4. Paste the token into the setup wizard

Run `scripts\setup.bat` (or `npm run setup`). The first step asks for the token: paste it (right-click or Ctrl+V in the command window) and press Enter. The wizard checks that the token works.

![The setup wizard accepted the bot token](images/setup-token.en.svg)

If you set things up by hand, put the token into `.env`: `TELEGRAM_BOT_TOKEN=1234567890:AAE...`.

Next the wizard asks for your Telegram ID, so the bot answers only you. [@userinfobot](https://t.me/userinfobot) tells you yours.

## The Monobank token

### 1. Open api.monobank.ua

Open [api.monobank.ua](https://api.monobank.ua) on your computer. The page shows a QR code.

![api.monobank.ua with a QR code](images/monobank-1-site.svg)

### 2. Scan the QR code with your phone

Scan the QR code with the Monobank app on your phone and confirm the sign-in.

![The phone scans the QR code and confirms](images/monobank-2-phone.svg)

### 3. Copy the token

The site shows your personal token, a long line of letters and digits. Copy all of it.

![The site shows the token](images/monobank-3-token.svg)

### 4. Paste the token

- **In the Bublik app:** **Settings → Cards → Connect Monobank** (or the button in the first-launch wizard). The window shows the same steps with pictures; paste the token into the field at the bottom.
- **In the bot:** **Settings → 💳 Monobank Cards → Link Monobank** (or the `/monobank` command) and send the token as a message. The bot deletes that message straight away.

One token connects all of a client's cards and jars. If two people in the family have their own cards, each connects their own token.

The token only lets Bublik see balances and statements; it cannot move money. Bublik keeps it encrypted, only on your computer (the key is `.encryption-key` next to the database). If you move the database to another computer without that key, you will need to paste the token again.

---

The pictures are drawn by `node scripts/guide-images.mjs`; they are plain SVG files.
