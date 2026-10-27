/**
 * The Plans screen: monthly bills with this month's payment state, and savings goals that can
 * follow a Monobank jar. The numbers are the core's (`plansReport`), as in the Mini App.
 */
import { plansReport } from "@bublik/core/engine/reports.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { AddBillInput, AddGoalInput, Plans, UpdateBillInput, UpdateGoalInput } from "@shared/domain";
import { AddBillInputSchema, AddGoalInputSchema, UpdateBillInputSchema, UpdateGoalInputSchema } from "@shared/domain";
import { AppException } from "@shared/errors";
import { currencyLetters } from "./bank";

async function household(finance: FinanceService): Promise<string> {
  const profile = await finance.getBudgetProfile();
  if (!profile) throw new AppException("noBudget", "There is no budget yet.");
  return profile.userId;
}

function found(ok: boolean | object | null, what: string): void {
  if (!ok) throw new AppException("notFound", `No such ${what}.`);
}

export async function getPlans(finance: FinanceService, now = new Date()): Promise<Plans | null> {
  const profile = await finance.getBudgetProfile();
  if (!profile) return null;
  const report = await plansReport(finance, profile.userId, now);
  return {
    bills: report.bills.map((b) => ({
      ...b,
      category: b.category as Plans["bills"][number]["category"],
      source: b.source as Plans["bills"][number]["source"],
      nextDate: b.nextDate.toISOString(),
    })),
    goals: report.goals,
    jars: report.jars.map(({ currencyCode, ...jar }) => ({ ...jar, currency: currencyLetters(currencyCode) })),
  };
}

export async function addBill(finance: FinanceService, raw: AddBillInput): Promise<void> {
  const input = AddBillInputSchema.parse(raw);
  await finance.addFixedObligation({
    userId: await household(finance),
    name: input.name,
    amountCents: input.amountCents,
    category: input.category,
    dueDayOfMonth: input.dueDay,
  });
}

export async function updateBill(finance: FinanceService, raw: UpdateBillInput): Promise<void> {
  const input = UpdateBillInputSchema.parse(raw);
  const userId = await household(finance);
  const bill = (await finance.getFixedObligations(userId)).find((o) => o.id === input.id);
  found(bill ?? null, "bill");
  if (input.variable !== undefined) {
    found(await finance.bank.setObligationAmountMode(userId, input.id, input.variable ? "variable" : "fixed"), "bill");
  }
  if (input.dueDay !== undefined)
    found(await finance.updateFixedObligationDueDay(input.id, userId, input.dueDay), "bill");
}

export async function markBillPaid(finance: FinanceService, id: number, now = new Date()): Promise<void> {
  found(await finance.bank.markObligationPaid(await household(finance), id, now), "bill");
}

export async function deleteBill(finance: FinanceService, id: number): Promise<void> {
  found(await finance.removeFixedObligation(id, await household(finance)), "bill");
}

export async function addGoal(finance: FinanceService, raw: AddGoalInput): Promise<void> {
  const input = AddGoalInputSchema.parse(raw);
  const userId = await household(finance);
  const goal = await finance.createGoal({ userId, name: input.name, targetAmountCents: input.targetCents });
  if (input.jarId !== null && !(await finance.linkGoalToJar(goal.id, userId, input.jarId))) {
    await finance.deleteGoal(goal.id, userId);
    throw new AppException("notFound", "No such jar.");
  }
}

export async function updateGoal(finance: FinanceService, raw: UpdateGoalInput): Promise<void> {
  const input = UpdateGoalInputSchema.parse(raw);
  const userId = await household(finance);
  const goal = await finance.getGoal(input.id, userId);
  found(goal, "goal");
  // A goal that follows a jar counts the jar's balance; money is put aside in the bank app.
  const followsJar = input.jarId !== undefined ? input.jarId !== null : goal!.jarAccountRef !== null;
  if (input.depositCents !== undefined && followsJar) {
    throw new AppException("goalFollowsJar", "This goal follows a jar.");
  }
  if (input.jarId !== undefined) found(await finance.linkGoalToJar(input.id, userId, input.jarId), "jar");
  if (input.depositCents !== undefined) await finance.depositToGoal(input.id, userId, input.depositCents);
}

export async function deleteGoal(finance: FinanceService, id: number): Promise<void> {
  found(await finance.deleteGoal(id, await household(finance)), "goal");
}
