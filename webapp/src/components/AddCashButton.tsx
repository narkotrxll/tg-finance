import { useApp } from "../context";
import { t } from "../i18n";
import { IconPlus } from "./icons";

/** "+ Cash" in the screen header: card purchases arrive by themselves, cash is typed here. */
export function AddCashButton() {
  const app = useApp();
  return (
    <button class="btn small add-cash" onClick={app.openAddCash}>
      <IconPlus />
      {t("add_cash")}
    </button>
  );
}
