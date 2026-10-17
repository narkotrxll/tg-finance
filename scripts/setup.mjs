#!/usr/bin/env node
// Interactive setup wizard: `npm run setup` — creates .env step by step.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import {
  CLOUD_PROVIDERS,
  DEFAULT_OLLAMA_MODEL,
  isValidBotToken,
  isYes,
  parseUserIds,
  renderEnvFile,
} from "./setup-lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// SETUP_ENV_PATH / SETUP_OFFLINE exist for automated dry runs of the wizard.
const ENV_PATH = process.env.SETUP_ENV_PATH ? path.resolve(process.env.SETUP_ENV_PATH) : path.join(ROOT, ".env");
const OFFLINE = process.env.SETUP_OFFLINE === "1";

const MESSAGES = {
  en: {
    choice: "Your choice",
    invalidChoice: "Please enter one of the numbers above.",
    yesNo: "y/N",
    envExists: "A .env file already exists. Replace it? (a backup copy will be kept)",
    cancelled: "Nothing changed.",
    keepCurrent: "Enter = keep current",
    tokenHelp:
      "\nStep 1. Telegram bot token\n" +
      "  1) Open @BotFather in Telegram: https://t.me/BotFather\n" +
      "  2) Send /newbot and follow the instructions\n" +
      "  3) Copy the token (looks like 123456789:AAE...)",
    tokenPrompt: "Bot token",
    tokenInvalid: "This does not look like a bot token. Copy it from @BotFather exactly.",
    tokenOk: (u) => `  ✅ Token works: @${u}`,
    tokenRejected: "  ❌ Telegram rejected this token. Check it and try again.",
    tokenUnverified: "  ⚠️  Could not reach Telegram to check the token (no internet?). Saving it anyway.",
    runModeQ: "Step 2. How will you run the bot?",
    runDocker: "Docker (recommended: one command, restarts automatically)",
    runNode: "Node.js directly on this computer",
    dockerMissing:
      "  ⚠️  Docker was not found. Install Docker Desktop: https://www.docker.com/products/docker-desktop/",
    accessQ: "Step 3. Who can use the bot?",
    accessIds: "Only me (by Telegram ID) — recommended",
    accessPassword: "Anyone who knows a password",
    accessOpen: "Anyone (not recommended: the bot stores financial data)",
    idsHelp:
      "  Your Telegram ID is a number. Get it from @userinfobot: https://t.me/userinfobot\n  Several IDs can be separated by commas.",
    idsPrompt: "Telegram ID(s)",
    idsInvalid: "IDs must be numbers, e.g. 123456789 or 123456789,987654321",
    idsLater: "  ⚠️  No IDs entered: the bot will be open to everyone until you set ALLOWED_USER_IDS in .env.",
    passwordPrompt: "Password",
    passwordInvalid: "The password must not be empty.",
    aiQ: "Step 4. AI mentor (optional — the bot fully works without it)",
    aiNone: "No AI — built-in parser and answers (works everywhere, nothing to install)",
    aiOllama: "Local AI with Ollama (private, needs ~4 GB free RAM)",
    aiCloud: "Cloud AI (OpenRouter, Groq, OpenAI...; needs an API key)",
    ollamaModelHelp: `  Default model: ${DEFAULT_OLLAMA_MODEL} (fast, ~2 GB). For better answers: qwen2.5:7b (~5 GB, needs 8 GB RAM).`,
    ollamaModelPrompt: "Model",
    ollamaWhereQ: "Where should Ollama run?",
    ollamaInDocker: "In Docker next to the bot (recommended, installed automatically)",
    ollamaOnHost: "Ollama is already installed on this computer",
    ollamaNotRunning:
      "  ⚠️  Ollama is not running at localhost:11434. Install it from https://ollama.com and start it.",
    ollamaPull: (m) => `  ⚠️  Model ${m} is not downloaded yet. Run:  ollama pull ${m}`,
    ollamaReady: (m) => `  ✅ Ollama is running and model ${m} is available.`,
    cloudPrivacy: "  ℹ️  With cloud AI your purchase texts and budget figures are sent to the provider.",
    cloudProviderQ: "Provider",
    cloudOther: "Other OpenAI-compatible API",
    cloudBaseUrlPrompt: "API base URL (e.g. https://example.com/v1)",
    cloudKeysAt: (url) => `  Create an API key here: ${url}`,
    cloudKeyPrompt: "API key",
    cloudModelsAt: (url) => `  Model list: ${url}`,
    cloudModelPrompt: "Model ID",
    required: "This value is required.",
    backupSaved: (f) => `  Previous settings saved to ${f}`,
    saved: "\n✅ Settings saved to .env",
    nextSteps: "\nNext steps:",
    dockerStart: "  Start the bot:",
    dockerStartAi: "  Start the bot with local AI (first start downloads the model, may take a few minutes):",
    dockerLogs: "  View logs:",
    nodeInstall: "  Install dependencies (once):",
    nodeStart: "  Build and start:",
    nodeAutostart: "  Windows autostart: double-click scripts\\install-autostart.bat",
    openBot: (u) => `\nThen open https://t.me/${u} and send /start 🎉`,
    openBotGeneric: "\nThen open your bot in Telegram and send /start 🎉",
  },
  uk: {
    choice: "Ваш вибір",
    invalidChoice: "Введіть один із номерів вище.",
    yesNo: "т/Н",
    envExists: "Файл .env вже існує. Замінити його? (буде збережено резервну копію)",
    cancelled: "Нічого не змінено.",
    keepCurrent: "Enter = залишити поточний",
    tokenHelp:
      "\nКрок 1. Токен Telegram-бота\n" +
      "  1) Відкрийте @BotFather у Telegram: https://t.me/BotFather\n" +
      "  2) Надішліть /newbot і дотримуйтесь інструкцій\n" +
      "  3) Скопіюйте токен (виглядає як 123456789:AAE...)",
    tokenPrompt: "Токен бота",
    tokenInvalid: "Це не схоже на токен бота. Скопіюйте його з @BotFather повністю.",
    tokenOk: (u) => `  ✅ Токен працює: @${u}`,
    tokenRejected: "  ❌ Telegram не прийняв цей токен. Перевірте його та спробуйте ще раз.",
    tokenUnverified: "  ⚠️  Не вдалося перевірити токен (немає інтернету?). Зберігаю як є.",
    runModeQ: "Крок 2. Як ви запускатимете бота?",
    runDocker: "Docker (рекомендовано: одна команда, автоматичний перезапуск)",
    runNode: "Node.js напряму на цьому комп'ютері",
    dockerMissing:
      "  ⚠️  Docker не знайдено. Встановіть Docker Desktop: https://www.docker.com/products/docker-desktop/",
    accessQ: "Крок 3. Хто може користуватися ботом?",
    accessIds: "Тільки я (за Telegram ID) — рекомендовано",
    accessPassword: "Будь-хто, хто знає пароль",
    accessOpen: "Будь-хто (не рекомендовано: бот зберігає фінансові дані)",
    idsHelp:
      "  Ваш Telegram ID — це число. Дізнайтеся його в @userinfobot: https://t.me/userinfobot\n  Кілька ID можна вказати через кому.",
    idsPrompt: "Telegram ID",
    idsInvalid: "ID мають бути числами, напр. 123456789 або 123456789,987654321",
    idsLater: "  ⚠️  ID не вказано: бот буде відкритий для всіх, доки ви не заповните ALLOWED_USER_IDS у .env.",
    passwordPrompt: "Пароль",
    passwordInvalid: "Пароль не може бути порожнім.",
    aiQ: "Крок 4. ШІ-наставник (необов'язково — бот повністю працює без нього)",
    aiNone: "Без ШІ — вбудований розбір і відповіді (працює всюди, нічого не треба встановлювати)",
    aiOllama: "Локальний ШІ через Ollama (приватно, потрібно ~4 ГБ вільної пам'яті)",
    aiCloud: "Хмарний ШІ (OpenRouter, Groq, OpenAI...; потрібен API-ключ)",
    ollamaModelHelp: `  Модель за замовчуванням: ${DEFAULT_OLLAMA_MODEL} (швидка, ~2 ГБ). Якісніше: qwen2.5:7b (~5 ГБ, потрібно 8 ГБ ОЗП).`,
    ollamaModelPrompt: "Модель",
    ollamaWhereQ: "Де запускати Ollama?",
    ollamaInDocker: "У Docker поруч із ботом (рекомендовано, встановиться автоматично)",
    ollamaOnHost: "Ollama вже встановлена на цьому комп'ютері",
    ollamaNotRunning: "  ⚠️  Ollama не запущена на localhost:11434. Встановіть її з https://ollama.com і запустіть.",
    ollamaPull: (m) => `  ⚠️  Модель ${m} ще не завантажена. Виконайте:  ollama pull ${m}`,
    ollamaReady: (m) => `  ✅ Ollama працює, модель ${m} доступна.`,
    cloudPrivacy: "  ℹ️  З хмарним ШІ тексти покупок і цифри бюджету надсилаються провайдеру.",
    cloudProviderQ: "Провайдер",
    cloudOther: "Інший OpenAI-сумісний API",
    cloudBaseUrlPrompt: "Базова адреса API (напр. https://example.com/v1)",
    cloudKeysAt: (url) => `  Створіть API-ключ тут: ${url}`,
    cloudKeyPrompt: "API-ключ",
    cloudModelsAt: (url) => `  Список моделей: ${url}`,
    cloudModelPrompt: "ID моделі",
    required: "Це поле обов'язкове.",
    backupSaved: (f) => `  Попередні налаштування збережено у ${f}`,
    saved: "\n✅ Налаштування збережено у .env",
    nextSteps: "\nЩо далі:",
    dockerStart: "  Запустити бота:",
    dockerStartAi: "  Запустити бота з локальним ШІ (перший запуск завантажить модель, це може зайняти кілька хвилин):",
    dockerLogs: "  Переглянути логи:",
    nodeInstall: "  Встановити залежності (один раз):",
    nodeStart: "  Зібрати та запустити:",
    nodeAutostart: "  Автозапуск у Windows: двічі клацніть scripts\\install-autostart.bat",
    openBot: (u) => `\nПотім відкрийте https://t.me/${u} і надішліть /start 🎉`,
    openBotGeneric: "\nПотім відкрийте свого бота в Telegram і надішліть /start 🎉",
  },
  ru: {
    choice: "Ваш выбор",
    invalidChoice: "Введите один из номеров выше.",
    yesNo: "д/Н",
    envExists: "Файл .env уже существует. Заменить его? (будет сохранена резервная копия)",
    cancelled: "Ничего не изменено.",
    keepCurrent: "Enter = оставить текущий",
    tokenHelp:
      "\nШаг 1. Токен Telegram-бота\n" +
      "  1) Откройте @BotFather в Telegram: https://t.me/BotFather\n" +
      "  2) Отправьте /newbot и следуйте инструкциям\n" +
      "  3) Скопируйте токен (выглядит как 123456789:AAE...)",
    tokenPrompt: "Токен бота",
    tokenInvalid: "Это не похоже на токен бота. Скопируйте его из @BotFather полностью.",
    tokenOk: (u) => `  ✅ Токен работает: @${u}`,
    tokenRejected: "  ❌ Telegram не принял этот токен. Проверьте его и попробуйте снова.",
    tokenUnverified: "  ⚠️  Не удалось проверить токен (нет интернета?). Сохраняю как есть.",
    runModeQ: "Шаг 2. Как вы будете запускать бота?",
    runDocker: "Docker (рекомендуется: одна команда, автоматический перезапуск)",
    runNode: "Node.js напрямую на этом компьютере",
    dockerMissing: "  ⚠️  Docker не найден. Установите Docker Desktop: https://www.docker.com/products/docker-desktop/",
    accessQ: "Шаг 3. Кто может пользоваться ботом?",
    accessIds: "Только я (по Telegram ID) — рекомендуется",
    accessPassword: "Любой, кто знает пароль",
    accessOpen: "Любой (не рекомендуется: бот хранит финансовые данные)",
    idsHelp:
      "  Ваш Telegram ID — это число. Узнайте его в @userinfobot: https://t.me/userinfobot\n  Несколько ID можно указать через запятую.",
    idsPrompt: "Telegram ID",
    idsInvalid: "ID должны быть числами, например 123456789 или 123456789,987654321",
    idsLater: "  ⚠️  ID не указан: бот будет открыт для всех, пока вы не заполните ALLOWED_USER_IDS в .env.",
    passwordPrompt: "Пароль",
    passwordInvalid: "Пароль не может быть пустым.",
    aiQ: "Шаг 4. ИИ-наставник (необязательно — бот полностью работает без него)",
    aiNone: "Без ИИ — встроенный разбор и ответы (работает везде, ничего не нужно устанавливать)",
    aiOllama: "Локальный ИИ через Ollama (приватно, нужно ~4 ГБ свободной памяти)",
    aiCloud: "Облачный ИИ (OpenRouter, Groq, OpenAI...; нужен API-ключ)",
    ollamaModelHelp: `  Модель по умолчанию: ${DEFAULT_OLLAMA_MODEL} (быстрая, ~2 ГБ). Качественнее: qwen2.5:7b (~5 ГБ, нужно 8 ГБ ОЗУ).`,
    ollamaModelPrompt: "Модель",
    ollamaWhereQ: "Где запускать Ollama?",
    ollamaInDocker: "В Docker рядом с ботом (рекомендуется, установится автоматически)",
    ollamaOnHost: "Ollama уже установлена на этом компьютере",
    ollamaNotRunning: "  ⚠️  Ollama не запущена на localhost:11434. Установите её с https://ollama.com и запустите.",
    ollamaPull: (m) => `  ⚠️  Модель ${m} ещё не скачана. Выполните:  ollama pull ${m}`,
    ollamaReady: (m) => `  ✅ Ollama работает, модель ${m} доступна.`,
    cloudPrivacy: "  ℹ️  С облачным ИИ тексты покупок и цифры бюджета отправляются провайдеру.",
    cloudProviderQ: "Провайдер",
    cloudOther: "Другой OpenAI-совместимый API",
    cloudBaseUrlPrompt: "Базовый адрес API (например https://example.com/v1)",
    cloudKeysAt: (url) => `  Создайте API-ключ здесь: ${url}`,
    cloudKeyPrompt: "API-ключ",
    cloudModelsAt: (url) => `  Список моделей: ${url}`,
    cloudModelPrompt: "ID модели",
    required: "Это поле обязательно.",
    backupSaved: (f) => `  Прежние настройки сохранены в ${f}`,
    saved: "\n✅ Настройки сохранены в .env",
    nextSteps: "\nЧто дальше:",
    dockerStart: "  Запустить бота:",
    dockerStartAi: "  Запустить бота с локальным ИИ (первый запуск скачает модель, это может занять несколько минут):",
    dockerLogs: "  Посмотреть логи:",
    nodeInstall: "  Установить зависимости (один раз):",
    nodeStart: "  Собрать и запустить:",
    nodeAutostart: "  Автозапуск в Windows: дважды щёлкните scripts\\install-autostart.bat",
    openBot: (u) => `\nЗатем откройте https://t.me/${u} и отправьте /start 🎉`,
    openBotGeneric: "\nЗатем откройте своего бота в Telegram и отправьте /start 🎉",
  },
};

let T = MESSAGES.en;

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
// The async iterator buffers lines, so piped input is never lost between questions.
const lines = rl[Symbol.asyncIterator]();

async function ask(question, { defaultValue = "", defaultLabel = defaultValue } = {}) {
  rl.setPrompt(`${question}${defaultLabel ? ` [${defaultLabel}]` : ""}: `);
  rl.prompt();
  const { value, done } = await lines.next();
  if (done) throw new Error("Input closed before the wizard finished.");
  return String(value).trim() || defaultValue;
}

async function askRequired(question) {
  for (;;) {
    const answer = await ask(question);
    if (answer) return answer;
    console.log(T.required);
  }
}

async function choose(question, options, defaultIndex = 1) {
  console.log(`\n${question}`);
  options.forEach((option, i) => console.log(`  ${i + 1}) ${option}`));
  for (;;) {
    const n = Number(await ask(T.choice, { defaultValue: String(defaultIndex) }));
    if (Number.isInteger(n) && n >= 1 && n <= options.length) return n;
    console.log(T.invalidChoice);
  }
}

async function checkBotToken(token) {
  if (OFFLINE) return { status: "unreachable" };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(8000) });
    const body = await res.json();
    return body.ok ? { status: "ok", username: body.result.username } : { status: "rejected" };
  } catch {
    return { status: "unreachable" };
  }
}

async function listLocalOllamaModels() {
  if (OFFLINE) return null;
  try {
    const res = await fetch("http://localhost:11434/api/tags", { signal: AbortSignal.timeout(3000) });
    const body = await res.json();
    return (body.models || []).map((m) => m.name);
  } catch {
    return null;
  }
}

function hasDocker() {
  const result = spawnSync("docker", ["--version"], { stdio: "ignore" });
  return result.status === 0;
}

async function main() {
  console.log("\n🛡️  Anti-Impulse Finance Bot — setup\n");
  const langIndex = await choose("Language / Мова / Язык", ["English", "Українська", "Русский"], 1);
  T = MESSAGES[["en", "uk", "ru"][langIndex - 1]];

  const previous = fs.existsSync(ENV_PATH) ? dotenv.parse(fs.readFileSync(ENV_PATH)) : null;
  if (previous && !isYes(await ask(`\n${T.envExists}`, { defaultLabel: T.yesNo }))) {
    console.log(T.cancelled);
    return;
  }

  // Step 1: Telegram token
  console.log(T.tokenHelp);
  const previousToken = previous && isValidBotToken(previous.TELEGRAM_BOT_TOKEN) ? previous.TELEGRAM_BOT_TOKEN : "";
  let telegramToken = "";
  let botUsername = "";
  for (;;) {
    telegramToken = await ask(T.tokenPrompt, {
      defaultValue: previousToken,
      defaultLabel: previousToken ? T.keepCurrent : "",
    });
    if (!isValidBotToken(telegramToken)) {
      console.log(T.tokenInvalid);
      continue;
    }
    const check = await checkBotToken(telegramToken);
    if (check.status === "rejected") {
      console.log(T.tokenRejected);
      continue;
    }
    if (check.status === "ok") {
      botUsername = check.username;
      console.log(T.tokenOk(botUsername));
    } else {
      console.log(T.tokenUnverified);
    }
    break;
  }

  // Step 2: run mode
  const dockerAvailable = hasDocker();
  const useDocker = (await choose(T.runModeQ, [T.runDocker, T.runNode], dockerAvailable ? 1 : 2)) === 1;
  if (useDocker && !dockerAvailable) console.log(T.dockerMissing);

  // Step 3: access
  const access = await choose(T.accessQ, [T.accessIds, T.accessPassword, T.accessOpen], 1);
  let allowedUserIds = [];
  let botPassword = "";
  if (access === 1) {
    console.log(T.idsHelp);
    for (;;) {
      const ids = parseUserIds(await ask(T.idsPrompt, { defaultValue: previous?.ALLOWED_USER_IDS || "" }));
      if (ids === null) {
        console.log(T.idsInvalid);
        continue;
      }
      allowedUserIds = ids;
      if (ids.length === 0) console.log(T.idsLater);
      break;
    }
  } else if (access === 2) {
    for (;;) {
      botPassword = await ask(T.passwordPrompt);
      if (botPassword && !/[\r\n]/.test(botPassword)) break;
      console.log(T.passwordInvalid);
    }
  }

  // Step 4: AI
  const aiMode = await choose(T.aiQ, [T.aiNone, T.aiOllama, T.aiCloud], 1);
  const llm = { enabled: false, baseUrl: "http://localhost:11434/v1", apiKey: "ollama", model: DEFAULT_OLLAMA_MODEL };
  let useOllamaProfile = false;
  let ollamaPullHint = "";

  if (aiMode === 2) {
    console.log(T.ollamaModelHelp);
    llm.enabled = true;
    llm.model = await ask(T.ollamaModelPrompt, { defaultValue: DEFAULT_OLLAMA_MODEL });

    let checkHostOllama = true;
    if (useDocker) {
      useOllamaProfile = (await choose(T.ollamaWhereQ, [T.ollamaInDocker, T.ollamaOnHost], 1)) === 1;
      llm.baseUrl = useOllamaProfile ? "http://ollama:11434/v1" : "http://host.docker.internal:11434/v1";
      checkHostOllama = !useOllamaProfile;
    }

    if (checkHostOllama) {
      const models = await listLocalOllamaModels();
      if (models === null) {
        console.log(T.ollamaNotRunning);
        ollamaPullHint = `ollama pull ${llm.model}`;
      } else if (!models.some((m) => m === llm.model || m === `${llm.model}:latest`)) {
        console.log(T.ollamaPull(llm.model));
        ollamaPullHint = `ollama pull ${llm.model}`;
      } else {
        console.log(T.ollamaReady(llm.model));
      }
    }
  } else if (aiMode === 3) {
    console.log(T.cloudPrivacy);
    const providerIndex = await choose(T.cloudProviderQ, [...CLOUD_PROVIDERS.map((p) => p.label), T.cloudOther], 1);
    const provider = CLOUD_PROVIDERS[providerIndex - 1];
    llm.enabled = true;
    llm.baseUrl = provider ? provider.baseUrl : await askRequired(T.cloudBaseUrlPrompt);
    if (provider) console.log(T.cloudKeysAt(provider.keysUrl));
    llm.apiKey = await askRequired(T.cloudKeyPrompt);
    if (provider) console.log(T.cloudModelsAt(provider.modelsUrl));
    llm.model = await askRequired(T.cloudModelPrompt);
  }

  // Save
  if (previous) {
    const backupName = `.env.backup-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    fs.copyFileSync(ENV_PATH, path.join(path.dirname(ENV_PATH), backupName));
    console.log(T.backupSaved(backupName));
  }
  fs.writeFileSync(ENV_PATH, renderEnvFile({ telegramToken, allowedUserIds, botPassword, llm }, previous || {}), {
    mode: 0o600,
  });
  console.log(T.saved);

  // Next steps
  console.log(T.nextSteps);
  if (useDocker) {
    if (useOllamaProfile) {
      console.log(T.dockerStartAi);
      console.log("    docker compose --profile ollama up -d --build");
    } else {
      console.log(T.dockerStart);
      console.log("    docker compose up -d --build");
    }
    console.log(T.dockerLogs);
    console.log("    docker compose logs -f bot");
  } else {
    if (ollamaPullHint) console.log(`    ${ollamaPullHint}`);
    console.log(T.nodeInstall);
    console.log("    npm install");
    console.log(T.nodeStart);
    console.log("    npm run build");
    console.log("    npm start");
    if (process.platform === "win32") console.log(T.nodeAutostart);
  }
  console.log(botUsername ? T.openBot(botUsername) : T.openBotGeneric);
}

main()
  .catch((error) => {
    console.error(`\n❌ ${error?.message || error}`);
    process.exitCode = 1;
  })
  .finally(() => rl.close());
