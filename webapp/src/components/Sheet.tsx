import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import { showBackButton } from "../telegram";
import { t } from "../i18n";

/** Bottom sheet; Telegram's back button and a tap outside close it. */
export function Sheet(props: { title?: string; onClose: () => void; children: ComponentChildren }) {
  useEffect(() => {
    const hide = showBackButton(props.onClose);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      hide();
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, []);

  return (
    <>
      <div class="sheet-backdrop" onClick={props.onClose} />
      <div class="sheet" role="dialog" aria-modal="true" aria-label={props.title}>
        <div class="sheet-grabber" />
        <div class="sheet-header">
          <h2>{props.title}</h2>
          <button class="sheet-close" onClick={props.onClose} aria-label={t("close")}>
            ✕
          </button>
        </div>
        {props.children}
      </div>
    </>
  );
}
