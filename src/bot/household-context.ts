// Which shared budget an incoming update belongs to.
// Data (profile, transactions, cards...) is read and written with the household ID;
// per-person state (open wizards, AI dialogue) stays keyed by the member's own Telegram ID.
import type { Context, NextFunction } from "grammy";
import type { FinanceService } from "@bublik/core/engine/service.js";

interface HouseholdInfo {
  householdId: string;
  memberId: string;
}

const contexts = new WeakMap<Context, HouseholdInfo>();

/** Telegram ID of the person who sent the update. */
export function memberIdOf(ctx: Context): string {
  return contexts.get(ctx)?.memberId ?? String(ctx.from?.id ?? "");
}

/** ID of the shared budget (the owner's Telegram ID); the user's own ID when they are not in a family. */
export function householdIdOf(ctx: Context): string {
  return contexts.get(ctx)?.householdId ?? memberIdOf(ctx);
}

export function setHouseholdContext(ctx: Context, info: HouseholdInfo): void {
  contexts.set(ctx, info);
}

export function householdMiddleware(financeService: FinanceService) {
  return async (ctx: Context, next: NextFunction) => {
    if (ctx.from?.id) {
      const memberId = String(ctx.from.id);
      const householdId = await financeService.household.resolveHouseholdId(memberId);
      setHouseholdContext(ctx, { householdId, memberId });
    }
    await next();
  };
}
