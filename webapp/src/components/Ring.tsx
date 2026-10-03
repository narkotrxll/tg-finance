// Today's limit as a meter: the track is a light step of the same hue, the fill shows what is left.
export function Ring(props: { remaining: number; limit: number; over: boolean; size?: number }) {
  const size = props.size ?? 220;
  const stroke = 14;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const share = props.limit > 0 ? Math.max(0, Math.min(1, props.remaining / props.limit)) : 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--track)" stroke-width={stroke} />
      {props.over ? (
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--critical)" stroke-width={stroke} />
      ) : (
        share > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--series-1)"
            stroke-width={stroke}
            stroke-linecap="round"
            stroke-dasharray={`${c * share} ${c}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: "stroke-dasharray 0.6s ease" }}
          />
        )
      )}
    </svg>
  );
}
