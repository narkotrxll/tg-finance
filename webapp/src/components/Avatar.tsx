import type { Member } from "../api";
import { memberColor, memberName } from "../context";

export function Avatar(props: { member: Member | undefined; large?: boolean }) {
  const initial = memberName(props.member).trim().charAt(0).toUpperCase() || "•";
  return (
    <span
      class={`avatar${props.large ? " lg" : ""}`}
      style={{ background: memberColor(props.member) }}
      title={memberName(props.member)}
    >
      {initial}
    </span>
  );
}
