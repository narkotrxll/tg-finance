# Bublik for desktop

The desktop app of Bublik: the same budget engine as the Telegram bot, in a calm window for
Windows, macOS and Linux. Built with Electron, Vue 3, Tailwind CSS 4 and reka-ui.

All five screens work on the real budget: Today, Operations, Analytics, Plans and Settings.

## Run it

The app bundles the shared engine from `packages/core`, and type-checks against its build,
so install and build the repository root first:

```bash
# in the repository root
npm install
npm run build

# then here
cd apps/desktop
npm install
npm run dev        # your own data, kept in the app's user data folder
npm run dev:demo   # made-up data in memory, for trying it out and screenshots
```

| Command             | What it does                                         |
| ------------------- | ---------------------------------------------------- |
| `npm run dev`       | Starts the app with hot reload                       |
| `npm run dev:demo`  | The same with a demo household                       |
| `npm run typecheck` | Type-checks the renderer and the main process        |
| `npm test`          | Runs the unit tests                                  |
| `npm run build`     | Builds into `out/`                                   |
| `npm run dist`      | Builds an installer for the current system (`dist/`) |
| `npm run icons`     | Renders the app icon PNGs from `resources/icons/icon.svg` |

## Try an installer

Every CI run builds a Windows installer: open the run under **Actions**, then download
**Bublik-Setup-windows** at the bottom. It is not code-signed yet, so Windows SmartScreen may
say *"Windows protected your PC"*: click **More info → Run anyway**.

## Release a version

1. Raise `version` in `apps/desktop/package.json` (and its lockfile: `npm version 0.2.0 --no-git-tag-version`).
2. Merge it, then tag that commit `v0.2.0` and push the tag.

The **Release** workflow builds the installer and publishes it as a GitHub Release with
`latest.yml`. Installed apps look there a little after they start and every six hours: the new
version downloads by itself and installs when the app quits, or at once from Settings. The
repository has to be public for that; while it is private, the check fails quietly and Settings
says so.

## How it is put together

```
src/
  main/       Electron main process: window, database, budget summary, IPC handlers
  preload/    The bridge: exposes only whitelisted channels as window.bublik
  shared/     IPC contract (Zod schemas), domain types, language rules
  renderer/   The Vue app: screens, components, translations (uk, ru, en)
```

- **Security.** The window is sandboxed with context isolation and no Node.js in the page.
  The page talks to the main process only through the channels in
  `src/shared/ipc-contract.ts`; every input is checked with Zod, and calls from any other
  frame or page are refused. The page itself has a strict Content-Security-Policy with no
  network access.
- **Data.** On first launch a short wizard either creates a budget in the app's own SQLite
  database (`bublik.db` in the user data folder) or connects the bot's `data/finance.db`, picked
  in a system dialog. Both use the same schema and migrations, opened through `@bublik/core`.
  With the bot's database the app sees the bot's changes within a few seconds
  (`PRAGMA data_version`), and the bot keeps syncing Monobank. The path can be changed in
  Settings, Data.
- **Backups.** Once a day the app copies the open database to `backups/` in the user data folder
  and keeps the last 7 (`src/main/backup.ts`). Settings, Data, also saves a copy anywhere and
  restores the app's own database from a copy or from the bot's `finance.db`, after a safety copy
  of the current data. Copies are made with SQLite's online backup, so they are consistent while
  the bot writes. Bank tokens imported from the bot are moved to the app's key; a copy made on
  another computer needs the Monobank token again.
- **Monobank.** Cards are linked with the person's Monobank token (the Cards section, or the first-launch
  wizard), with drawings of each step from [the token guide](../../docs/guide/tokens.en.md). The main process checks it with Monobank, stores it encrypted, and runs the same sync as
  the bot (`@bublik/core/services/monobank_sync`), one request per token a minute. The token never
  stays in the page. With the bot's database cards are linked from either program, and a lease
  row in the database (`sync_lease`) decides who polls Monobank: the bot whenever it runs, so its
  Telegram messages go out, and the app while the bot is stopped.
- **Operations.** The feed, cash expenses (Ctrl+N), new categories and "not spending" use the
  same rules as the bot and the Mini App: a bank operation's new category is remembered for the
  merchant, a typed amount that matches a fresh card payment asks first, and only typed operations
  can be deleted.
- **Analytics.** The pay period (or the previous one) by day, category and merchant, from the
  same report as the Mini App (`@bublik/core/engine/reports`). A running period is compared with
  the same number of days of the one before. The daily chart leaves bills out, like the daily
  limit, and has a table for screen readers.
- **Plans.** Monthly bills (rent, utilities, subscriptions, loans) with this month's payment state,
  and savings goals that can follow a Monobank jar. A card payment can be linked to a bill from its
  operation, as in the Mini App: the merchant is learned and next months' payments count by
  themselves.
- **Tray and notifications.** Closing the window leaves the app in the tray (Settings can turn
  that off), so cards keep updating. A desktop notification comes for each fresh card payment or
  money coming in, whoever synced it (`src/main/notifier.ts` watches new rows, not the sync), with
  today's limit and a category close to its limit; history a new card brings stays quiet. With
  "Start with Windows" the installed app registers itself at login with `--hidden` and starts in
  the tray.
- **Motion.** Transitions are short and ease out; everything respects the system's reduced
  motion setting.
