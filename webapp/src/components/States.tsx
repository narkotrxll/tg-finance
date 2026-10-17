import { ApiError } from "../api";
import { t } from "../i18n";

export function Skeleton(props: { blocks: number[] }) {
  return (
    <div aria-busy="true" aria-label={t("loading")}>
      <div class="screen-title">&nbsp;</div>
      {props.blocks.map((h, i) => (
        <div key={i} class="skeleton" style={{ height: h, marginBottom: 12 }} />
      ))}
    </div>
  );
}

export function LoadError(props: { error: unknown; onRetry: () => void }) {
  const status = props.error instanceof ApiError ? props.error.status : 0;
  const text =
    status === 401 ? t("error_unauthorized") : status === 403 ? t("error_forbidden") : t("error_generic");
  return (
    <div class="center-screen">
      <div class="big-emoji">{status === 401 || status === 403 ? "🔒" : "📡"}</div>
      <div>{text}</div>
      {status !== 401 && status !== 403 && (
        <button class="btn secondary" onClick={props.onRetry}>
          {t("retry")}
        </button>
      )}
    </div>
  );
}
