// Thin bridge to Telegram's Mini App runtime. Works without it too (a plain browser, tests):
// launch data and theme are then read from the URL hash the way Telegram passes them.

interface TelegramWebApp {
  initData: string;
  colorScheme: "light" | "dark";
  themeParams: Record<string, string>;
  version: string;
  ready(): void;
  expand(): void;
  close(): void;
  isVersionAtLeast(version: string): boolean;
  onEvent(event: string, cb: () => void): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  setBottomBarColor?(color: string): void;
  disableVerticalSwipes?(): void;
  openTelegramLink(url: string): void;
  showConfirm?(message: string, cb: (ok: boolean) => void): void;
  BackButton: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
  HapticFeedback?: {
    impactOccurred(style: "light" | "medium" | "heavy" | "rigid" | "soft"): void;
    notificationOccurred(type: "error" | "success" | "warning"): void;
    selectionChanged(): void;
  };
}

const webApp: TelegramWebApp | undefined = (window as any).Telegram?.WebApp;
const hash = new URLSearchParams(location.hash.slice(1));

/** Signed launch data; the API checks it with the bot token. */
export const initData: string = webApp?.initData || hash.get("tgWebAppData") || "";

/** Screen to open right away, e.g. ?tx=42 from a card notification. */
export const launchParams = new URLSearchParams(location.search);

function themeParams(): Record<string, string> {
  if (webApp?.themeParams && Object.keys(webApp.themeParams).length > 0) return webApp.themeParams;
  try {
    return JSON.parse(hash.get("tgWebAppThemeParams") || "{}");
  } catch {
    return {};
  }
}

function isDarkColor(hex: string | undefined): boolean | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
}

/** Copies Telegram's colors into CSS variables and marks the page light or dark. */
function applyTheme() {
  const params = themeParams();
  const root = document.documentElement;
  if (!webApp) {
    // Telegram's script sets these itself; without it we do the same from the URL
    for (const [key, value] of Object.entries(params)) {
      root.style.setProperty(`--tg-theme-${key.replace(/_/g, "-")}`, value);
    }
  }
  const dark =
    webApp?.colorScheme === "dark" ||
    (webApp ? false : (isDarkColor(params.bg_color) ?? window.matchMedia("(prefers-color-scheme: dark)").matches));
  root.dataset.theme = dark ? "dark" : "light";
  const surface = params.secondary_bg_color;
  if (surface) {
    webApp?.setHeaderColor?.(surface);
    webApp?.setBackgroundColor?.(surface);
    webApp?.setBottomBarColor?.(surface);
  }
}

export function initTelegram() {
  applyTheme();
  webApp?.onEvent("themeChanged", applyTheme);
  webApp?.ready();
  webApp?.expand();
  // Scrolling a long list should not close the app
  if (webApp?.isVersionAtLeast("7.7")) webApp.disableVerticalSwipes?.();
}

export const insideTelegram = Boolean(webApp?.initData);

export function haptic(kind: "tap" | "select" | "success" | "error" | "warning") {
  const h = webApp?.isVersionAtLeast("6.1") ? webApp.HapticFeedback : undefined;
  if (!h) return;
  if (kind === "tap") h.impactOccurred("light");
  else if (kind === "select") h.selectionChanged();
  else h.notificationOccurred(kind);
}

/** Telegram's native back button; returns a function that removes the handler. */
export function showBackButton(onBack: () => void): () => void {
  if (!webApp?.isVersionAtLeast("6.1")) return () => {};
  webApp.BackButton.onClick(onBack);
  webApp.BackButton.show();
  return () => {
    webApp.BackButton.offClick(onBack);
    webApp.BackButton.hide();
  };
}

export function confirmAction(message: string): Promise<boolean> {
  if (webApp?.showConfirm && webApp.isVersionAtLeast("6.2")) {
    return new Promise((resolve) => webApp.showConfirm!(message, resolve));
  }
  return Promise.resolve(window.confirm(message));
}

/** Opens Telegram's "share" screen with the link (the partner picks the chat). */
export function shareLink(link: string, text: string) {
  const url = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
  if (webApp) webApp.openTelegramLink(url);
  else window.open(url, "_blank");
}

export function closeApp() {
  webApp?.close();
}
