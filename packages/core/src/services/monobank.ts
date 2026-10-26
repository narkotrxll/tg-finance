import { SupportedLanguage, t } from "../i18n/translations.js";
import { merchantCategory } from "./merchant_categories.js";

export interface MonobankAccountInfo {
  id: string;
  sendId?: string;
  balance: number;
  creditLimit: number;
  type: string; // "black", "white", "platinum", "iron", "fop", "yellow", etc.
  currencyCode: number; // 980 = UAH, 840 = USD, 978 = EUR
  cashbackType?: string;
  maskedPan?: string[];
  iban?: string;
}

export interface MonobankJarInfo {
  id: string;
  sendId?: string;
  title: string;
  description?: string;
  currencyCode: number;
  balance: number;
  goal?: number;
}

export interface MonobankClientInfo {
  clientId: string;
  name: string;
  webHookUrl?: string;
  permissions?: string;
  accounts: MonobankAccountInfo[];
  jars?: MonobankJarInfo[];
}

export interface MonobankStatementItem {
  id: string;
  time: number; // Unix seconds
  description: string;
  mcc: number;
  originalMcc: number;
  amount: number; // in kopecks/cents. Negative for spending!
  operationAmount: number;
  currencyCode: number;
  commissionRate: number;
  cashbackAmount: number;
  balance: number;
  hold: boolean;
  receiptId?: string;
  invoiceId?: string;
  counterEdrpou?: string;
  counterIban?: string;
  counterName?: string;
}

export interface MonobankCurrencyRate {
  currencyCodeA: number;
  currencyCodeB: number;
  date: number;
  rateBuy?: number;
  rateSell?: number;
  rateCross?: number;
}

export interface DetectedCreditItem {
  id: string;
  name: string;
  monthlyAmountCents: number;
  dueDayOfMonth: number;
  suggestedDueDay?: number;
  isEarlyPayment?: boolean;
  totalBalanceCents?: number;
  sourceType: "installment" | "credit_limit" | "external_bank";
  rawDescription: string;
  lastPaymentDate: string; // YYYY-MM-DD
  cardLabel?: string;
  isAlreadyImported?: boolean;
}

export class MonobankService {
  private static readonly BASE_URL = "https://api.monobank.ua";

  /**
   * Validates a Monobank personal API token and returns client details and UAH accounts.
   */
  public static async getClientInfo(token: string): Promise<MonobankClientInfo> {
    const trimmedToken = token.trim();
    if (!trimmedToken) {
      throw new Error("Token cannot be empty");
    }

    const response = await fetch(`${this.BASE_URL}/personal/client-info`, {
      method: "GET",
      headers: {
        "X-Token": trimmedToken,
        "User-Agent": "AntiImpulseFinanceBot/2.0",
      },
    });

    if (response.status === 403) {
      throw new Error("INVALID_TOKEN");
    }

    if (response.status === 429) {
      throw new Error("RATE_LIMIT");
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(`Monobank API error: ${response.status} ${errText}`);
    }

    const data = (await response.json()) as MonobankClientInfo;
    return data;
  }

  /**
   * Fetches account statement for a given time window (seconds).
   * Note: Monobank limits window to 31 days + 1 hour, and limits requests to 1 req / 60 sec per token.
   */
  public static async getStatement(params: {
    token: string;
    accountId: string;
    fromSec: number;
    toSec?: number;
  }): Promise<MonobankStatementItem[]> {
    const { token, accountId, fromSec } = params;
    const toSec = params.toSec || Math.floor(Date.now() / 1000);

    const url = `${this.BASE_URL}/personal/statement/${accountId}/${fromSec}/${toSec}`;

    const response = await fetch(url, {
      method: "GET",
      headers: {
        "X-Token": token.trim(),
        "User-Agent": "AntiImpulseFinanceBot/2.0",
      },
    });

    if (response.status === 429) {
      throw new Error("RATE_LIMIT");
    }

    if (response.status === 403) {
      throw new Error("INVALID_TOKEN");
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(`Monobank statement error: ${response.status} ${errText}`);
    }

    const data = (await response.json()) as MonobankStatementItem[];
    return Array.isArray(data) ? data : [];
  }

  /**
   * Asks Monobank to POST every new operation of this client to `url` (instant updates).
   * Monobank checks the URL with a GET first and turns the webhook off after repeated failures.
   */
  public static async setWebhook(token: string, url: string): Promise<void> {
    const response = await fetch(`${this.BASE_URL}/personal/webhook`, {
      method: "POST",
      headers: {
        "X-Token": token.trim(),
        "Content-Type": "application/json",
        "User-Agent": "AntiImpulseFinanceBot/2.0",
      },
      body: JSON.stringify({ webHookUrl: url }),
    });
    if (response.status === 429) throw new Error("RATE_LIMIT");
    if (response.status === 403) throw new Error("INVALID_TOKEN");
    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(`Monobank webhook error: ${response.status} ${errText}`);
    }
  }

  /** Public exchange rates (no token, rate-limited by Monobank to about one call per 5 minutes). */
  public static async getCurrencyRates(): Promise<MonobankCurrencyRate[]> {
    const response = await fetch(`${this.BASE_URL}/bank/currency`, {
      headers: { "User-Agent": "AntiImpulseFinanceBot/2.0" },
    });
    if (response.status === 429) throw new Error("RATE_LIMIT");
    if (!response.ok) throw new Error(`Monobank currency error: ${response.status}`);
    const data = (await response.json()) as MonobankCurrencyRate[];
    return Array.isArray(data) ? data : [];
  }

  /** The category of a purchase from its merchant name and MCC; see merchant_categories.ts. */
  public static mapMccToCategory(mcc: number, description: string = ""): string {
    return merchantCategory(mcc, description);
  }

  /**
   * Detects potential credit obligations and installments from linked card accounts and statement history.
   */
  public static detectCreditsAndInstallments(params: {
    accounts: Array<{
      id: string;
      name: string;
      creditLimit: number;
      balance: number;
      maskedPan?: string[] | null;
    }>;
    statementItems: Array<MonobankStatementItem & { cardLabel?: string }>;
    existingDebts: Array<{ name: string; amount: number; totalBalance?: number | null }>;
    /** Language for generated loan names (stored as obligation names). */
    lang?: SupportedLanguage;
  }): DetectedCreditItem[] {
    const detected: DetectedCreditItem[] = [];
    const { accounts, statementItems, existingDebts } = params;
    const lang = params.lang ?? "ru";

    // 1. Detect used credit limit from accounts
    for (const acc of accounts) {
      if (acc.creditLimit > 0 && acc.balance < acc.creditLimit) {
        const totalBalanceCents = acc.creditLimit - acc.balance;
        // 5% minimum payment, minimum 100 UAH (10,000 cents)
        const monthlyAmountCents = Math.max(10000, Math.round(totalBalanceCents * 0.05));
        const cleanName = t(lang, "credit_limit_name", { card: acc.name });

        const isAlreadyImported = existingDebts.some(
          (d) =>
            Math.abs(d.amount - monthlyAmountCents) < 500 ||
            /кредитн|credit limit/i.test(d.name) ||
            d.name.toLowerCase().includes(acc.name.toLowerCase())
        );

        detected.push({
          id: `credit_limit_${acc.id}`,
          name: cleanName,
          monthlyAmountCents,
          dueDayOfMonth: 25, // Standard Monobank grace period cutoff
          totalBalanceCents,
          sourceType: "credit_limit",
          rawDescription: t(lang, "credit_limit_desc", {
            used: Math.round(totalBalanceCents / 100),
            limit: Math.round(acc.creditLimit / 100),
          }),
          lastPaymentDate: new Date().toISOString().slice(0, 10),
          cardLabel: acc.name,
          isAlreadyImported,
        });
      }
    }

    // 2. Detect installments and credit payments from statement
    const installmentRegex =
      /погашення наступного платежу|оплата частинами|розстрочка|покупка частинами|погашення кредиту|списання sense|sense bank|a-bank|кредит/i;

    // Filter statement items
    const candidates = statementItems.filter((item) => item.amount < 0 && installmentRegex.test(item.description));

    // Group by distinct monthly amount (e.g. 2499, 2149, 156)
    const grouped = new Map<number, (typeof candidates)[0]>();
    for (const item of candidates) {
      const absAmount = Math.abs(item.amount);
      const current = grouped.get(absAmount);
      if (!current || item.time > current.time) {
        grouped.set(absAmount, item);
      }
    }

    let installmentIndex = 1;
    for (const [amountCents, item] of grouped.entries()) {
      const txDate = new Date(item.time * 1000);
      const dayOfMonth = txDate.getDate();
      const dateStr = txDate.toISOString().slice(0, 10);

      let name = t(lang, "installment_name", { n: installmentIndex });
      let sourceType: "installment" | "external_bank" = "installment";
      let isEarlyPayment = false;
      let suggestedDueDay: number | undefined = undefined;

      if (/sense/i.test(item.description)) {
        name = t(lang, "loan_sense");
        sourceType = "external_bank";
      } else if (/a-bank/i.test(item.description)) {
        name = t(lang, "loan_abank");
        sourceType = "external_bank";
      } else if (/оплата частинами/i.test(item.description)) {
        name = t(lang, "pay_in_parts_name", { n: installmentIndex });
      } else if (/погашення наступного платежу/i.test(item.description)) {
        name = t(lang, "installment_mono_name", { n: installmentIndex });
        isEarlyPayment = true;
        // User paid manually ahead of schedule; regular auto-debit is typically ~7 days later
        suggestedDueDay = Math.min(28, (dayOfMonth + 7) % 31 || 1);
      }

      installmentIndex++;

      const isAlreadyImported = existingDebts.some(
        (d) =>
          d.amount === amountCents ||
          (Math.abs(d.amount - amountCents) < 100 &&
            /рассроч|розстроч|кредит|частин|частям|installment|loan|pay in parts/i.test(d.name))
      );

      detected.push({
        id: `stmt_inst_${amountCents}_${dayOfMonth}`,
        name,
        monthlyAmountCents: amountCents,
        dueDayOfMonth: dayOfMonth,
        suggestedDueDay,
        isEarlyPayment,
        sourceType,
        rawDescription: item.description.trim(),
        lastPaymentDate: dateStr,
        cardLabel: item.cardLabel,
        isAlreadyImported,
      });
    }

    return detected;
  }
}
