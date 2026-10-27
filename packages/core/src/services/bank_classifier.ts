// Decides what a bank operation is before it touches the budget:
// a purchase, a refund, income, a transfer between the household's own cards, savings or cash.
import type { MerchantRule, TransactionKind } from "../db/schema.js";
import { MonobankService } from "./monobank.js";

export interface BankOperation {
  amount: number; // minor units, negative = money left the account
  description: string;
  mcc: number;
  counterIban?: string;
  counterEdrpou?: string;
  counterName?: string;
}

export interface ClassifierContext {
  /** IBANs of every account in the household (both partners' cards). */
  householdIbans: Set<string>;
  /** Titles of the household's Monobank jars. */
  jarTitles: string[];
  /** Rules the household taught the bot, most recent first. */
  rules: MerchantRule[];
}

export interface Classification {
  kind: TransactionKind;
  direction: "out" | "in";
  category: string;
  isSalary: boolean;
  ruleId: number | null;
}

/** Money transfers between people: MCC 4829 and the Visa/Mastercard P2P codes. */
const P2P_MCC = new Set([4829, 6536, 6537, 6538, 6540]);
const CASH_MCC = new Set([6010, 6011]);
/** Money arriving with a bank's own code is a transfer from another bank, not a shop's refund. */
const TRANSFER_IN_MCC = new Set([6012]);

// \b does not work with Cyrillic, so word boundaries are spelled out.
const L = "a-zа-яіїєґ0-9";
const word = (body: string) => new RegExp(`(^|[^${L}])(${body})($|[^${L}])`, "i");

const JAR_RE = word("на банку|з банки|із банки|у банку|поповнення банки|банка|банку|jar");
const OWN_ACCOUNT_RE =
  /^(з|із|на)\s+(чорн|біл|залізн|платинов|жовт|фоп|долар|євро|гривнев|єпідтримк|дитяч|кредитн|власн)\S*\s+(картк|рахун)/i;
const OWN_TRANSFER_RE = /переказ між власними рахунками|між своїми рахунками|between own accounts/i;
const CURRENCY_SAVINGS_RE =
  /(купівля|продаж|обмін|покупка)\s.*(валют|usd|eur|долар|євро)|^(usd|eur)\s*→|→\s*(usd|eur)$/i;
const CASHBACK_RE = /кешбек|кешбэк|cashback|cash back/i;
const REFUND_RE = /повернення|возврат|refund|скасування|відміна|reversal|chargeback/i;
const P2P_TEXT_RE = /^(переказ|переказ на картку|на картку|від:|p2p|send\.monobank)/i;
const LOAN_RE =
  /погашення (наступного платежу|кредиту|заборгованості)|оплата частинами|покупка частинами|розстрочк|щомісячний платіж|ежемесячный платеж/i;

/** Lowercase, trimmed, single spaces, without card-number tails: used to match merchants. */
export function normalizeMerchant(description: string): string {
  return description
    .toLowerCase()
    .replace(/\*+\d{2,}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function findRule(op: BankOperation, rules: MerchantRule[]): MerchantRule | null {
  const merchant = normalizeMerchant(op.description || "");
  // Most specific field first: an IBAN beats a tax ID beats the merchant text.
  const byField = (field: MerchantRule["matchField"], value: string | undefined) =>
    value ? rules.find((r) => r.matchField === field && r.matchValue === value) : undefined;
  return (
    byField("counter_iban", op.counterIban) ||
    byField("counter_edrpou", op.counterEdrpou) ||
    byField("description", merchant) ||
    null
  );
}

/** True for a payment to a person (card-to-card or IBAN transfer), not a purchase in a shop. */
export function isPersonToPerson(op: Pick<BankOperation, "mcc" | "description" | "counterIban">): boolean {
  return P2P_MCC.has(op.mcc) || P2P_TEXT_RE.test(op.description.trim()) || Boolean(op.counterIban);
}

function mentionsJar(description: string, jarTitles: string[]): boolean {
  const text = description.toLowerCase();
  if (JAR_RE.test(text)) return true;
  return jarTitles.some((title) => {
    const t = title.trim().toLowerCase();
    return t.length >= 3 && text.includes(t);
  });
}

export function classifyBankOperation(op: BankOperation, ctx: ClassifierContext): Classification {
  const builtIn = classifyBuiltIn(op, ctx);

  // What the household taught the bot always wins
  const rule = findRule(op, ctx.rules);
  if (!rule) return builtIn;

  if (!rule.kind) {
    // A category rule: keep the detected kind (a shop's refund stays a refund), use the category
    const spending = builtIn.kind === "expense" || builtIn.kind === "refund";
    return {
      ...builtIn,
      category: spending && rule.category ? rule.category : builtIn.category,
      ruleId: rule.id,
    };
  }

  let kind: TransactionKind = rule.kind;
  // A rule made from a purchase must not turn the shop's refund into a new purchase
  if (rule.kind === "expense" && builtIn.direction === "in") kind = "refund";
  if (rule.kind === "income" && builtIn.direction === "out") kind = "expense";
  return {
    direction: builtIn.direction,
    kind,
    category: rule.category ?? (kind === "income" ? "income" : builtIn.category),
    isSalary: rule.isSalary && builtIn.direction === "in",
    ruleId: rule.id,
  };
}

function classifyBuiltIn(op: BankOperation, ctx: ClassifierContext): Classification {
  const direction: "out" | "in" = op.amount < 0 ? "out" : "in";
  const description = (op.description || "").trim();
  const base = { direction, isSalary: false, ruleId: null as number | null };
  const merchantCategory = () => MonobankService.mapMccToCategory(op.mcc, description);

  // 1. Between the household's own cards — the money stays in the family
  if (
    (op.counterIban && ctx.householdIbans.has(op.counterIban)) ||
    OWN_ACCOUNT_RE.test(description) ||
    OWN_TRANSFER_RE.test(description)
  ) {
    return { ...base, kind: "transfer", category: "transfers" };
  }

  // 2. Jars and buying currency are savings, not spending
  // (only for transfer-like codes, so a bar called "Банка" stays a bar)
  const transferLike = P2P_MCC.has(op.mcc) || !op.mcc || op.mcc === 6012;
  if (transferLike && mentionsJar(description, ctx.jarTitles)) {
    return { ...base, kind: "savings", category: "savings" };
  }
  if (CURRENCY_SAVINGS_RE.test(description)) {
    return { ...base, kind: "savings", category: "savings" };
  }

  // 3. Cash
  if (CASH_MCC.has(op.mcc)) {
    // Putting cash back on the card undoes part of an earlier withdrawal
    return { ...base, kind: direction === "out" ? "cash_withdrawal" : "refund", category: "cash" };
  }

  // 4. Money coming in
  if (direction === "in") {
    if (CASHBACK_RE.test(description)) {
      return { ...base, kind: "income", category: "cashback" };
    }
    // "Від: Олена" is a person paying us, whatever code the sending bank put on it (often 6012)
    const fromMerchant = op.mcc > 0 && !isPersonToPerson(op) && !TRANSFER_IN_MCC.has(op.mcc);
    if (REFUND_RE.test(description) || fromMerchant) {
      return { ...base, kind: "refund", category: merchantCategory() };
    }
    return { ...base, kind: "income", category: "income" };
  }

  // 5. Money going out
  if (LOAN_RE.test(description)) {
    return { ...base, kind: "expense", category: "loans" };
  }
  if (isPersonToPerson(op)) {
    return { ...base, kind: "expense", category: "transfers" };
  }
  return { ...base, kind: "expense", category: merchantCategory() };
}

/**
 * Two halves of one transfer between the household's cards: money left one card and the same
 * amount arrived on another card within a few minutes. Only payments to a person qualify,
 * so a café bill paid at the moment a partner sends money is never mistaken for a transfer.
 */
export function isTransferPair(
  outgoing: {
    amount: number;
    time: number;
    accountRef: number | null;
    mcc: number | null;
    itemName: string;
    counterIban: string | null;
  },
  incoming: { amount: number; time: number; accountRef: number | null },
  windowSeconds = 15 * 60
): boolean {
  if (outgoing.accountRef !== null && outgoing.accountRef === incoming.accountRef) return false;
  if (outgoing.amount !== incoming.amount) return false;
  if (Math.abs(outgoing.time - incoming.time) > windowSeconds) return false;
  return isPersonToPerson({
    mcc: outgoing.mcc ?? 0,
    description: outgoing.itemName,
    counterIban: outgoing.counterIban ?? undefined,
  });
}
