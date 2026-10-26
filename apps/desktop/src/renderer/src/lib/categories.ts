/**
 * Category icons. The engine names categories and their titles; the app draws them with
 * Lucide icons and a soft colour, instead of the emoji the bot uses.
 */
import {
  Banknote,
  CarTaxiFront,
  Clapperboard,
  Gem,
  Gift,
  House,
  Landmark,
  Lightbulb,
  Package,
  PawPrint,
  PiggyBank,
  Pill,
  Pin,
  Scissors,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Tv,
  Users,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
} from "@lucide/vue";

export type CategoryTone = "accent" | "success" | "info" | "danger" | "warning" | "neutral";

const CATEGORIES: Record<string, { icon: LucideIcon; tone: CategoryTone }> = {
  fun_food: { icon: UtensilsCrossed, tone: "accent" },
  groceries: { icon: ShoppingCart, tone: "success" },
  electronics: { icon: Smartphone, tone: "info" },
  transport: { icon: CarTaxiFront, tone: "warning" },
  entertainment: { icon: Clapperboard, tone: "danger" },
  clothes: { icon: Shirt, tone: "info" },
  clothing: { icon: Shirt, tone: "info" },
  beauty: { icon: Scissors, tone: "danger" },
  health: { icon: Pill, tone: "success" },
  home: { icon: House, tone: "warning" },
  housing_utilities: { icon: Lightbulb, tone: "warning" },
  subscriptions: { icon: Tv, tone: "info" },
  shopping: { icon: ShoppingBag, tone: "accent" },
  pets: { icon: PawPrint, tone: "success" },
  saved: { icon: Gem, tone: "accent" },
  transfers: { icon: Users, tone: "neutral" },
  cash: { icon: Banknote, tone: "success" },
  loans: { icon: Landmark, tone: "danger" },
  income: { icon: Wallet, tone: "success" },
  cashback: { icon: Gift, tone: "accent" },
  savings: { icon: PiggyBank, tone: "accent" },
  bills: { icon: Pin, tone: "warning" },
};

export function categoryVisual(category: string): { icon: LucideIcon; tone: CategoryTone } {
  return CATEGORIES[category] ?? { icon: Package, tone: "neutral" };
}

export const TONE_CLASSES: Record<CategoryTone, string> = {
  accent: "bg-accent-soft text-accent-text",
  success: "bg-success-soft text-success",
  info: "bg-info-soft text-info",
  danger: "bg-danger-soft text-danger",
  warning: "bg-warning-soft text-warning",
  neutral: "bg-surface-3 text-text-muted",
};

/** Monthly bills by kind (`BILL_CATEGORIES`). */
const BILLS: Record<string, { icon: LucideIcon; tone: CategoryTone }> = {
  housing: { icon: House, tone: "warning" },
  utilities: { icon: Lightbulb, tone: "info" },
  sub: { icon: Tv, tone: "accent" },
  debt: { icon: Landmark, tone: "danger" },
};

export function billVisual(category: string): { icon: LucideIcon; tone: CategoryTone } {
  return BILLS[category] ?? { icon: Pin, tone: "neutral" };
}
