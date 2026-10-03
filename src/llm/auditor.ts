import { completeChat, LlmChatMessage } from "./client.js";
import {
  FINANCIAL_MENTOR_SYSTEM_PROMPT,
  FINANCIAL_CONSULTATION_SYSTEM_PROMPT,
} from "./prompts.js";
import { PurchaseEvaluation, FinancialTelemetry } from "../engine/types.js";
import { FinanceEngine } from "../engine/finance.js";
import { DialogueMessage } from "./session.js";
import { env } from "../config/env.js";
import { escapeMarkdown, formatMinutes, t } from "../i18n/translations.js";

export interface AuditorContext {
  item: string;
  evaluation: PurchaseEvaluation;
  telemetry: FinancialTelemetry;
  activeDebts?: { name: string; amountCents: number }[];
  activeGoals?: { name: string; targetCents: number; currentCents: number }[];
  isWhatIfSimulation?: boolean;
}

export interface ConsultationContext {
  query: string;
  telemetry: FinancialTelemetry;
  activeDebts?: { name: string; amountCents: number }[];
  activeGoals?: { name: string; targetCents: number; currentCents: number }[];
  history?: DialogueMessage[];
}

/**
 * Deterministic fallback audit messages guaranteeing zero hallucinations,
 * empathetic understanding, and wise guidance if the LLM is offline.
 */
export function generateDeterministicVerdict(context: AuditorContext): string {
  const { item, evaluation, telemetry, activeDebts = [], activeGoals = [], isWhatIfSimulation } = context;
  const currency = telemetry.currency;
  const lang = telemetry.language || "en";
  const fmt = (cents: number) => FinanceEngine.formatCents(cents, currency);
  const safeItem = escapeMarkdown(item);

  const header = t(
    lang,
    isWhatIfSimulation ? "verdict_header_sim" : evaluation.isSafe ? "verdict_header_safe" : "verdict_header_over"
  );

  // 1. SAFE PURCHASE (Within Daily Allowance)
  if (evaluation.isSafe) {
    const streakNote =
      telemetry.streakCount > 0 ? t(lang, "verdict_streak", { count: telemetry.streakCount }) : "";

    let goalNote = "";
    if (activeGoals.length > 0) {
      const topGoal = activeGoals[0];
      goalNote = t(lang, "verdict_goal_note", {
        name: escapeMarkdown(topGoal.name),
        remaining: fmt(Math.max(0, topGoal.targetCents - topGoal.currentCents)),
      });
    }

    return (
      `${header}\n\n` +
      t(lang, "verdict_safe_body", {
        item: safeItem,
        amount: fmt(evaluation.purchaseAmount),
        allowance: fmt(evaluation.todayAllowance),
        remaining: fmt(evaluation.remainingTodayAfter),
      }) +
      streakNote +
      t(lang, "verdict_safe_outro") +
      goalNote
    );
  }

  // 2. IMPULSE OVERDRAFT
  let debtSection = "";
  if (activeDebts.length > 0) {
    const mainDebt = activeDebts[0];
    const debtRatio = Number(((evaluation.purchaseAmount / mainDebt.amountCents) * 100).toFixed(1));
    debtSection = t(lang, "verdict_debt_section", {
      name: escapeMarkdown(mainDebt.name),
      payment: fmt(mainDebt.amountCents),
      ratio: debtRatio,
    });
  }

  let goalSection = "";
  if (activeGoals.length > 0) {
    const topGoal = activeGoals[0];
    goalSection = t(lang, "verdict_goal_section", {
      name: escapeMarkdown(topGoal.name),
      remaining: fmt(Math.max(0, topGoal.targetCents - topGoal.currentCents)),
      amount: fmt(evaluation.purchaseAmount),
    });
  }

  return (
    `${header}\n\n` +
    t(lang, "verdict_over_body", {
      item: safeItem,
      amount: fmt(evaluation.purchaseAmount),
      remainingToday: fmt(evaluation.remainingToday),
      deficit: fmt(evaluation.deficitDelta),
      days: evaluation.daysRemaining,
      currentDsts: fmt(evaluation.currentDsts),
      newDsts: fmt(evaluation.newDsts),
      subsequentDays: evaluation.subsequentDays,
      dailyCut: fmt(evaluation.dailyCut),
    }) +
    debtSection +
    goalSection +
    t(lang, "verdict_over_outro", { minutes: formatMinutes(env.COOLDOWN_MINUTES) })
  );
}

/**
 * Fallback consultation response if LLM is temporarily unreachable.
 */
export function generateDeterministicConsultation(context: ConsultationContext): string {
  const { query, telemetry, activeDebts = [] } = context;
  const cur = telemetry.currency;
  const lang = telemetry.language || "en";

  let debtInfo = "";
  if (activeDebts.length > 0) {
    const debtsList = activeDebts
      .map((d) =>
        t(lang, "consult_debt_line", {
          name: escapeMarkdown(d.name),
          amount: FinanceEngine.formatCents(d.amountCents, cur),
        })
      )
      .join("\n");
    debtInfo = t(lang, "consult_debts_header") + debtsList + "\n";
  }

  return (
    t(lang, "consult_intro", { query: escapeMarkdown(query) }) +
    debtInfo +
    t(lang, "consult_outro", { budget: FinanceEngine.formatCents(telemetry.dailySafeToSpend, cur) })
  );
}

/**
 * Phase B: Psychological Mentor & Verdict Presentation for Purchases.
 */
export async function auditPurchaseIntent(context: AuditorContext): Promise<string> {
  const { item, evaluation, telemetry, activeDebts = [], activeGoals = [], isWhatIfSimulation } = context;
  const currency = telemetry.currency;
  const lang = telemetry.language || "en";

  let metricsPayload = "";

  if (evaluation.isSafe) {
    metricsPayload = `
PURCHASE STATUS: SAFE (WITHIN DAILY BUDGET)
Simulation Mode: ${isWhatIfSimulation ? "YES" : "NO"}
Item: "${item}"
Purchase Amount: ${FinanceEngine.formatCents(evaluation.purchaseAmount, currency)}
Today Safe Allowance: ${FinanceEngine.formatCents(evaluation.todayAllowance, currency)}
Remaining Today Before: ${FinanceEngine.formatCents(evaluation.remainingToday, currency)}
Remaining Today After: ${FinanceEngine.formatCents(evaluation.remainingTodayAfter, currency)}
Days Until Payday: ${evaluation.daysRemaining}
User Discipline Streak: ${telemetry.streakCount} days without impulse/overdraft
Active Goals: ${
      activeGoals.length > 0
        ? activeGoals
            .map(
              (g) =>
                `"${g.name}" (Current: ${FinanceEngine.formatCents(g.currentCents, currency)}, Target: ${FinanceEngine.formatCents(g.targetCents, currency)})`
            )
            .join("; ")
        : "None"
    }
`.trim();
  } else {
    metricsPayload = `
PURCHASE STATUS: OVERDRAFT (IMPULSE DENIAL TRIGGERED)
Simulation Mode: ${isWhatIfSimulation ? "YES" : "NO"}
Item: "${item}"
Purchase Amount: ${FinanceEngine.formatCents(evaluation.purchaseAmount, currency)}
Remaining Safe Allowance Today: ${FinanceEngine.formatCents(evaluation.remainingToday, currency)}
Deficit / Overdraft: ${FinanceEngine.formatCents(evaluation.deficitDelta, currency)}
Current Daily Safe To Spend (DSTS): ${FinanceEngine.formatCents(evaluation.currentDsts, currency)}
New Slashed DSTS if Bought: ${FinanceEngine.formatCents(evaluation.newDsts, currency)}
Daily Penalty Cut: -${FinanceEngine.formatCents(evaluation.dailyCut, currency)} per day
Days Affected: ${evaluation.subsequentDays} days (out of ${evaluation.daysRemaining} days until payday)
Cool-down Pause: ${formatMinutes(env.COOLDOWN_MINUTES)} minutes
User Discipline Streak: ${telemetry.streakCount} days
Active Debts: ${
      activeDebts.length > 0
        ? activeDebts
            .map(
              (d) =>
                `"${d.name}": monthly payment ${FinanceEngine.formatCents(d.amountCents, currency)}`
            )
            .join("; ")
        : "None"
    }
Active Goals: ${
      activeGoals.length > 0
        ? activeGoals
            .map(
              (g) =>
                `"${g.name}" (Current: ${FinanceEngine.formatCents(g.currentCents, currency)}, Target: ${FinanceEngine.formatCents(g.targetCents, currency)})`
            )
            .join("; ")
        : "None"
    }
Debt Percentage Ratio: ${
      evaluation.debtRatio !== null ? `${evaluation.debtRatio}% of monthly debt payment` : "N/A"
    }
`.trim();
  }

  const langInstruction = t(lang, "llm_language_instruction");

  const prompt = `
Language Directive: ${langInstruction}
User wants to buy: "${item}"
Exact Hard Metrics from Ledger (DO NOT MODIFY OR HALLUCINATE NUMBERS, QUOTE ONLY THESE):
${metricsPayload}

Provide the empathetic, wise, and motivating mentor response to the user in Markdown.
`.trim();

  const output = await completeChat("Purchase audit", {
    messages: [
      { role: "system", content: `${FINANCIAL_MENTOR_SYSTEM_PROMPT}\n\nIMPORTANT: ${langInstruction}` },
      { role: "user", content: prompt },
    ],
    temperature: 0.4,
    maxTokens: 450,
  });

  if (output && output.length > 30) {
    return cleanTextForTelegram(output);
  }

  return generateDeterministicVerdict(context);
}

export function cleanTextForTelegram(text: string): string {
  let cleaned = text.trim();
  // Strip code block wrappers like ```markdown or ```
  if (cleaned.startsWith("```markdown")) {
    cleaned = cleaned.replace(/^```markdown\s*/i, "");
  } else if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```[a-z]*\s*/i, "");
  }
  if (cleaned.endsWith("```")) {
    cleaned = cleaned.replace(/\s*```$/, "");
  }
  // Convert Markdown headers #, ##, ### to bold *Header*
  cleaned = cleaned.replace(/^#{1,4}\s*(.+)$/gm, "*$1*");

  // Balance unclosed backticks
  const backtickCount = (cleaned.match(/`/g) || []).length;
  if (backtickCount % 2 !== 0) {
    cleaned += "`";
  }

  return cleaned.trim();
}

/**
 * Phase C: Conversational Financial Consultation & Strategy Advice.
 */
export async function consultFinancialMentor(context: ConsultationContext): Promise<string> {
  const { query, telemetry, activeDebts = [], activeGoals = [], history = [] } = context;
  const currency = telemetry.currency;
  const lang = telemetry.language || "en";

  const langInstruction = t(lang, "llm_language_instruction");

  const telemetryContext = `
User Financial Context:
- Language: ${lang}
- Currency: ${currency}
- Monthly Income: ${FinanceEngine.formatCents(telemetry.monthlyIncome, currency)}
- Fixed Obligations: ${FinanceEngine.formatCents(telemetry.totalFixedObligations, currency)}
- Free Disposable Income: ${FinanceEngine.formatCents(telemetry.freeDisposableIncome, currency)}
- Daily Safe To Spend (DSTS): ${FinanceEngine.formatCents(telemetry.dailySafeToSpend, currency)}
- Days Until Next Payday: ${telemetry.daysUntilPayday} days
- Active Debts: ${
    activeDebts.length > 0
      ? activeDebts
          .map((d) => `"${d.name}" (${FinanceEngine.formatCents(d.amountCents, currency)}/mo)`)
          .join(", ")
      : "None"
  }
- Active Goals: ${
    activeGoals.length > 0
      ? activeGoals
          .map(
            (g) =>
              `"${g.name}" (saved: ${FinanceEngine.formatCents(g.currentCents, currency)} of ${FinanceEngine.formatCents(g.targetCents, currency)})`
          )
          .join(", ")
      : "None"
  }
- Discipline Streak: ${telemetry.streakCount} days without overdraft
`.trim();

  const systemContent = `${FINANCIAL_CONSULTATION_SYSTEM_PROMPT}\n\nIMPORTANT: ${langInstruction}\n\n${telemetryContext}`;

  const messages: LlmChatMessage[] = [
    { role: "system", content: systemContent },
    ...history.map((msg) => ({ role: msg.role, content: msg.content })),
    { role: "user", content: query },
  ];

  const output = await completeChat("Financial consultation", {
    messages,
    temperature: 0.4,
    maxTokens: 1200,
  });

  if (output && output.length > 30) {
    return cleanTextForTelegram(output);
  }

  return generateDeterministicConsultation(context);
}
