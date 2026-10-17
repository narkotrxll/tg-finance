// Who may use the bot and the Mini App: family members, then the ID allowlist and the password.
import type { FinanceService } from "@bublik/core/engine/service.js";

export interface AccessPolicy {
  allowedUserIds: Set<string>;
  password: string;
}

export async function isAllowedUser(
  userId: string,
  policy: AccessPolicy,
  financeService: FinanceService
): Promise<boolean> {
  if (await financeService.household.isMemberOfAnyHousehold(userId)) return true;
  if (policy.allowedUserIds.size > 0 && !policy.allowedUserIds.has(userId)) return false;
  if (policy.password && !(await financeService.isUserAuthorized(userId))) return false;
  return true;
}
