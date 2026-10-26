/**
 * Draws the schematic pictures of the token guide (docs/guide/images, also shown in the desktop
 * app). They are drawings, not screenshots: no real tokens, no bank branding. The app's copies
 * use the theme variables, so they follow the theme when inlined; the docs' copies use the dark
 * theme's colours.
 *
 * Run: node scripts/guide-images.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "docs/guide/images");
const appOut = join(root, "apps/desktop/src/renderer/src/assets/guide");

const c = {
  panel: "var(--app-surface-2, #1d1a17)",
  surface: "var(--app-surface, #161412)",
  raised: "var(--app-surface-3, #26221e)",
  line: "var(--app-line-strong, rgb(255 244 230 / 0.12))",
  text: "var(--app-text, #f1ece6)",
  muted: "var(--app-text-muted, #a8a29a)",
  faint: "var(--app-text-faint, #736d65)",
  accent: "var(--app-accent, #f0a83c)",
  accentSoft: "var(--app-accent-soft, rgb(240 168 60 / 0.14))",
  accentText: "var(--app-accent-text, #f5b95c)",
  success: "var(--app-success, #4cc98c)",
  info: "var(--app-info, #6aaeff)",
};
const W = 360;
const H = 220;
const font = `font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"`;
const mono = `font-family="ui-monospace, 'Cascadia Mono', Consolas, monospace"`;
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function svg(title, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="${c.panel}" stroke="${c.line}"/>
${body}
</svg>
`;
}

function text(x, y, s, { size = 12, fill = c.text, weight = 400, anchor = "start", family = font } = {}) {
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" ${family}>${esc(s)}</text>`;
}

/** A chat bubble with lines of text; `me` sits on the right. */
function bubble(y, lines, { me = false, width, extra = "", lineHeight = 16 } = {}) {
  const w = width ?? Math.max(...lines.map((l) => l.length)) * 6.3 + 24;
  const h = lines.length * lineHeight + 14;
  const x = me ? W - 20 - w : 20;
  const fill = me ? c.accentSoft : c.raised;
  const color = me ? c.accentText : c.text;
  const rows = lines.map((l, i) => text(x + 12, y + 20 + i * lineHeight, l, { fill: color })).join("");
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${fill}"/>${rows}${extra}`;
}

function chatFrame(body) {
  return `
<circle cx="32" cy="24" r="12" fill="${c.info}" opacity="0.9"/>
${text(32, 28, "BF", { size: 10, weight: 700, fill: c.surface, anchor: "middle" })}
${text(52, 22, "BotFather", { size: 12.5, weight: 600 })}
<circle cx="117" cy="18" r="5" fill="${c.info}"/><path d="M114.6 18.1l1.7 1.7 3.1-3.2" fill="none" stroke="${c.surface}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
${text(52, 36, "bot", { size: 10.5, fill: c.faint })}
<line x1="0" y1="48" x2="${W}" y2="48" stroke="${c.line}"/>
${body}`;
}

const copyIcon = (x, y, color) =>
  `<rect x="${x + 4}" y="${y}" width="9" height="11" rx="2" fill="none" stroke="${color}" stroke-width="1.4"/><rect x="${x}" y="${y + 4}" width="9" height="11" rx="2" fill="${c.raised}" stroke="${color}" stroke-width="1.4"/>`;

/** A browser window with an address bar. */
function browser(address, body) {
  return `
<rect x="18" y="16" width="${W - 36}" height="${H - 32}" rx="10" fill="${c.surface}" stroke="${c.line}"/>
<circle cx="34" cy="31" r="3.5" fill="${c.faint}"/><circle cx="46" cy="31" r="3.5" fill="${c.faint}"/><circle cx="58" cy="31" r="3.5" fill="${c.faint}"/>
<rect x="74" y="22" width="${W - 110}" height="18" rx="9" fill="${c.raised}"/>
<path d="M85 29.5v-1.6a2.6 2.6 0 0 1 5.2 0v1.6" fill="none" stroke="${c.muted}" stroke-width="1.2"/><rect x="83.6" y="29.3" width="8" height="5.6" rx="1.2" fill="${c.muted}"/>
${text(98, 35, address, { size: 11, fill: c.muted })}
<line x1="18" y1="48" x2="${W - 18}" y2="48" stroke="${c.line}"/>
${body}`;
}

/** A made-up QR-like pattern: finder squares and a fixed scatter of modules. */
function qr(x, y, size) {
  const n = 21;
  const m = size / n;
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const finder = (i, j) => (i < 7 && j < 7) || (i < 7 && j >= n - 7) || (i >= n - 7 && j < 7);
  let cells = "";
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const r = rand();
      if (finder(i, j) || r < 0.48) continue;
      cells += `<rect x="${(x + j * m).toFixed(2)}" y="${(y + i * m).toFixed(2)}" width="${m.toFixed(2)}" height="${m.toFixed(2)}"/>`;
    }
  }
  const eye = (ex, ey) =>
    `<rect x="${ex + m / 2}" y="${ey + m / 2}" width="${6 * m}" height="${6 * m}" rx="${m}" fill="none" stroke="${c.text}" stroke-width="${m}"/><rect x="${ex + 2 * m}" y="${ey + 2 * m}" width="${3 * m}" height="${3 * m}" rx="${m / 2}" fill="${c.text}"/>`;
  return `<rect x="${x - 8}" y="${y - 8}" width="${size + 16}" height="${size + 16}" rx="8" fill="${c.raised}"/>
<g fill="${c.text}">${cells}</g>${eye(x, y)}${eye(x + (n - 7) * m, y)}${eye(x, y + (n - 7) * m)}`;
}

const bar = (x, y, w, fill = c.raised, h = 7) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${fill}"/>`;

const images = {
  "botfather-1-newbot": svg(
    "BotFather: send /newbot",
    chatFrame(`
${bubble(62, ["/newbot"], { me: true })}
${bubble(100, ["Alright, a new bot. How are we going", "to call it? Please choose a name", "for your bot."], { width: 250 })}
<rect x="20" y="178" width="${W - 40}" height="28" rx="14" fill="${c.surface}" stroke="${c.line}"/>
${text(36, 196, "Message", { size: 11.5, fill: c.faint })}
<circle cx="${W - 36}" cy="192" r="9" fill="${c.info}"/><path d="M${W - 40} 192h7m-3-3l3 3-3 3" fill="none" stroke="${c.surface}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`)
  ),
  "botfather-2-name": svg(
    "BotFather: a name and a username ending in bot",
    chatFrame(`
${bubble(58, ["Бублик"], { me: true })}
${bubble(94, ["Good. Now let's choose a username", "for your bot. It must end in “bot”."], { width: 250 })}
${bubble(152, ["my_bublik_bot"], { me: true })}`)
  ),
  "botfather-3-token": svg(
    "BotFather: the message with the token",
    chatFrame(`
<rect x="20" y="60" width="${W - 40}" height="146" rx="12" fill="${c.raised}"/>
${text(32, 81, "Done! Congratulations on your new bot.")}
${text(32, 97, "You will find it at t.me/my_bublik_bot.")}
${text(32, 117, "Use this token to access the HTTP API:")}
<rect x="30" y="127" width="${W - 60}" height="30" rx="8" fill="${c.accentSoft}" stroke="${c.accent}" stroke-width="1.5"/>
${text(42, 147, "1234567890:AAE•••••••••••••••", { size: 12.5, fill: c.accentText, family: mono, weight: 600 })}
${copyIcon(W - 56, 134, c.accentText)}
${text(32, 179, "Keep your token secure and store it", { fill: c.muted })}
${text(32, 195, "safely, it can be used by anyone…", { fill: c.muted })}`)
  ),
  "monobank-1-site": svg(
    "api.monobank.ua shows a QR code",
    browser(
      "api.monobank.ua",
      `
${bar(44, 66, 120, c.text, 9)}
${bar(44, 84, 150)}
${bar(44, 98, 128)}
${bar(44, 112, 140)}
${qr(228, 70, 92)}
<rect x="44" y="138" width="96" height="26" rx="8" fill="${c.raised}"/>${bar(58, 148, 68, c.muted, 6)}`
    )
  ),
  "monobank-2-phone": svg(
    "Scan the QR code with the phone and confirm in the bank's app",
    `
<g transform="translate(36 30)">${qr(8, 8, 104).replace(/<rect x="0" y="0"[^>]*>/, "")}</g>
<rect x="196" y="14" width="112" height="192" rx="18" fill="${c.surface}" stroke="${c.line}" stroke-width="1.5"/>
<rect x="232" y="22" width="40" height="6" rx="3" fill="${c.raised}"/>
<rect x="212" y="44" width="80" height="80" rx="12" fill="${c.raised}"/>
<path d="M222 64v-10h10M282 64v-10h-10M222 104v10h10M282 104v10h-10" fill="none" stroke="${c.accent}" stroke-width="2.5" stroke-linecap="round"/>
<g transform="translate(228 60)"><circle cx="24" cy="24" r="18" fill="${c.success}" opacity="0.18"/><path d="M15 24.5l6 6 12-12.5" fill="none" stroke="${c.success}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></g>
${bar(214, 140, 76, c.raised)}
${bar(222, 154, 60, c.raised)}
<rect x="210" y="172" width="84" height="22" rx="11" fill="${c.success}"/>
<path d="M244 183l3.5 3.5 7-7" fill="none" stroke="${c.surface}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M162 110h22m-6-6l6 6-6 6" fill="none" stroke="${c.faint}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  "monobank-3-token": svg(
    "The site shows the token: copy it",
    browser(
      "api.monobank.ua",
      `
${bar(44, 66, 96, c.text, 9)}
${bar(44, 84, 180)}
<rect x="40" y="104" width="${W - 80}" height="34" rx="9" fill="${c.accentSoft}" stroke="${c.accent}" stroke-width="1.5"/>
${text(54, 126, "uK3x••••••••••••••••••••••7Qa", { size: 12.5, fill: c.accentText, family: mono, weight: 600 })}
${copyIcon(W - 70, 114, c.accentText)}
${bar(44, 156, 150)}
${bar(44, 170, 110)}`
    )
  ),
};

/** Where the bot token goes: the setup wizard (scripts/setup.bat), in the guide's language. */
const wizard = {
  ru: {
    title: "Мастер установки: вставьте токен бота",
    step: "Шаг 1. Токен Telegram-бота",
    hint: "Токен выглядит как 123456789:AAE...",
    prompt: "Токен бота:",
    ok: "✅ Токен работает: @my_bublik_bot",
  },
  en: {
    title: "The setup wizard: paste the bot token",
    step: "Step 1. Telegram bot token",
    hint: "The token looks like 123456789:AAE...",
    prompt: "Bot token:",
    ok: "✅ The token works: @my_bublik_bot",
  },
};
for (const [lang, t] of Object.entries(wizard)) {
  images[`setup-token.${lang}`] = svg(
    t.title,
    `
<rect x="18" y="16" width="${W - 36}" height="${H - 32}" rx="10" fill="${c.surface}" stroke="${c.line}"/>
<circle cx="34" cy="31" r="3.5" fill="${c.faint}"/><circle cx="46" cy="31" r="3.5" fill="${c.faint}"/><circle cx="58" cy="31" r="3.5" fill="${c.faint}"/>
${text(W / 2, 35, "setup.bat", { size: 11, fill: c.muted, anchor: "middle" })}
<line x1="18" y1="48" x2="${W - 18}" y2="48" stroke="${c.line}"/>
${text(34, 72, t.step, { size: 12, weight: 600, family: mono })}
${text(34, 92, t.hint, { size: 10.5, fill: c.muted, family: mono })}
${text(34, 122, t.prompt, { size: 12, family: mono })}
<rect x="${lang === "ru" ? 120 : 110}" y="108" width="${W - (lang === "ru" ? 156 : 146)}" height="22" rx="5" fill="${c.accentSoft}" stroke="${c.accent}" stroke-width="1.3"/>
${text(lang === "ru" ? 128 : 118, 123, "1234567890:AAE••••••••", { size: 11.5, fill: c.accentText, family: mono, weight: 600 })}
${text(34, 154, t.ok, { size: 11.5, fill: c.success, family: mono })}
<rect x="34" y="166" width="8" height="14" fill="${c.muted}"/>`
  );
}

mkdirSync(out, { recursive: true });
mkdirSync(appOut, { recursive: true });
/** The docs copy has plain colours: not every browser takes var() in SVG attributes of an <img>. */
const plain = (content) => content.replace(/var\(--[\w-]+, ([^)]+\)?)\)/g, "$1");
for (const [name, content] of Object.entries(images)) {
  writeFileSync(join(out, `${name}.svg`), plain(content));
  if (name.startsWith("monobank-")) writeFileSync(join(appOut, `${name}.svg`), content);
}
console.log(`Wrote ${Object.keys(images).length} pictures to ${out}`);
