// A cash (or other off-card) purchase. Card purchases arrive by themselves.
import { useEffect, useRef, useState } from "preact/hooks";
import { ApiError, api, type Tx } from "../api";
import { categoryOf, useApp } from "../context";
import { money, time } from "../format";
import { t } from "../i18n";
import { haptic } from "../telegram";
import { Sheet } from "./Sheet";

function parseAmount(text: string): number {
  const value = parseFloat(text.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : 0;
}

export function AddCashSheet(props: { onClose: () => void }) {
  const app = useApp();
  const [amountText, setAmountText] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("groceries");
  const [busy, setBusy] = useState(false);
  const [duplicate, setDuplicate] = useState<Tx | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTimeout(() => amountRef.current?.focus(), 250);
  }, []);

  const amount = parseAmount(amountText);
  const name = title.trim() || categoryOf(app.boot, category).title;

  const save = async (force = false) => {
    if (!amount || busy) return;
    setBusy(true);
    try {
      await api.addCash({ amount, title: name, category, force });
      haptic("success");
      app.toast(t("saved"));
      app.changed();
      props.onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.payload?.duplicate) {
        haptic("warning");
        setDuplicate(err.payload.duplicate);
      } else {
        haptic("error");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title={t("add_title")} onClose={props.onClose}>
      {duplicate ? (
        <div class="card">
          <b>{t("duplicate_title")}</b>
          <p class="muted">
            {t("duplicate_text", {
              title: duplicate.title,
              amount: money(duplicate.amount),
              time: time(duplicate.date),
            })}
          </p>
          <div class="grid-2">
            <button class="btn secondary" onClick={props.onClose}>
              {t("cancel")}
            </button>
            <button class="btn" disabled={busy} onClick={() => save(true)}>
              {t("duplicate_keep")}
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label class="field">
            <span>{t("amount")}</span>
            <input
              ref={amountRef}
              class="amount-input"
              inputMode="decimal"
              placeholder="0 ₴"
              value={amountText}
              onInput={(e) => setAmountText((e.target as HTMLInputElement).value)}
            />
          </label>
          <label class="field">
            <span>{t("what")}</span>
            <input
              placeholder={t("what_placeholder")}
              value={title}
              maxLength={100}
              onInput={(e) => setTitle((e.target as HTMLInputElement).value)}
            />
          </label>
          <div class="field">
            <span>{t("category")}</span>
            <div class="category-grid">
              {app.boot.pickableCategories
                .filter((key) => key !== "transfers" && key !== "loans")
                .map((key) => {
                  const c = categoryOf(app.boot, key);
                  return (
                    <button
                      type="button"
                      key={key}
                      class={category === key ? "active" : ""}
                      onClick={() => {
                        haptic("select");
                        setCategory(key);
                      }}
                    >
                      <span>{c.icon}</span>
                      <span>{c.title}</span>
                    </button>
                  );
                })}
            </div>
          </div>
          <p class="small muted">{t("add_hint")}</p>
          <button class="btn block" type="submit" disabled={!amount || busy}>
            {t("save")}
            {amount ? ` · ${money(amount)}` : ""}
          </button>
        </form>
      )}
    </Sheet>
  );
}
