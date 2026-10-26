/**
 * Channel names only (no schemas), so the sandboxed preload script stays tiny and does not
 * bundle Zod. `ipc-contract.test.ts` checks that these lists match the contract exactly.
 */
export const INVOKE_CHANNEL_NAMES = [
  "app:getInfo",
  "app:openExternal",
  "settings:get",
  "settings:update",
  "budget:summary",
  "setup:createBudget",
  "setup:connectBotDatabase",
  "setup:disconnectBotDatabase",
  "bank:state",
  "bank:connectMonobank",
  "bank:removeAccount",
  "bank:setTracked",
  "bank:syncNow",
  "operations:list",
  "operations:add",
  "operations:update",
  "operations:delete",
  "analytics:report",
  "analytics:category",
  "analytics:limits",
  "analytics:setLimit",
  "plans:get",
  "plans:addBill",
  "plans:updateBill",
  "plans:markBillPaid",
  "plans:deleteBill",
  "plans:addGoal",
  "plans:updateGoal",
  "plans:deleteGoal",
  "backup:state",
  "backup:save",
  "backup:reveal",
  "backup:pick",
  "backup:restore",
] as const;

export const EVENT_CHANNEL_NAMES = ["settings:changed", "budget:changed", "ui:command"] as const;
