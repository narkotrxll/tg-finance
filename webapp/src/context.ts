// Data every screen needs: who is in the budget, categories, and app-wide actions.
import { createContext } from "preact";
import { useContext } from "preact/hooks";
import type { Bootstrap, Category, Member, Tx } from "./api";

export type Tab = "home" | "ops" | "stats" | "plans" | "more";

export interface OpsFilter {
  category?: string;
}

export interface AppContextValue {
  boot: Bootstrap;
  /** Increases after every change, so screens reload their data. */
  version: number;
  changed(): void;
  toast(message: string): void;
  openTx(tx: Tx | number): void;
  openAddCash(): void;
  goTo(tab: Tab, filter?: OpsFilter): void;
}

export const AppContext = createContext<AppContextValue>(null as unknown as AppContextValue);

export function useApp(): AppContextValue {
  return useContext(AppContext);
}

export function memberOf(boot: Bootstrap, id: string | null | undefined): Member | undefined {
  return boot.members.find((m) => m.id === id);
}

/** Validated categorical slot of a member (the same color everywhere in the app). */
export function memberColor(member: Member | undefined): string {
  return `var(--series-${((member?.colorIndex ?? 0) % 4) + 1})`;
}

export function memberName(member: Member | undefined): string {
  return member?.name || "—";
}

export function categoryOf(boot: Bootstrap, key: string): Category {
  return boot.categories.find((c) => c.key === key) ?? { key, icon: "📦", title: key };
}
