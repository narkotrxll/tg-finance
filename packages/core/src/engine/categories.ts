/** What a person can set on an operation by hand, in every app (bot buttons, Mini App, desktop). */
import type { TransactionKind } from "../db/schema.js";

/** Categories offered when a purchase is re-categorized (order = button order). */
export const PICKABLE_CATEGORIES = [
  "groceries",
  "fun_food",
  "transport",
  "home",
  "housing_utilities",
  "health",
  "beauty",
  "clothes",
  "electronics",
  "entertainment",
  "subscriptions",
  "shopping",
  "pets",
  "transfers",
  "loans",
  "general",
] as const;
export type PickableCategory = (typeof PICKABLE_CATEGORIES)[number];

/** "Not spending" and back: a transfer between us, savings, an expense, an income. */
export const SETTABLE_KINDS: TransactionKind[] = ["transfer", "savings", "expense", "income"];
