import type { CategoryTone } from "./categories";

/** The name to show for a household member; the owner and members added without one get a word instead. */
export function memberLabel(member: { name: string | null; owner?: boolean }, t: (key: string) => string): string {
  return member.name ?? (member.owner ? t("family.owner") : t("family.unnamed"));
}

const TONES: CategoryTone[] = ["accent", "info", "success", "warning", "danger"];

/** A colour for the initial by place in the list (the owner first), so neighbours never look alike. */
export const memberTone = (index: number): CategoryTone => TONES[index % TONES.length]!;
