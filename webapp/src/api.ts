// Client of the bot's JSON API. Every call is signed with Telegram's launch data.
import { initData } from "./telegram";

export type Kind = "expense" | "refund" | "income" | "transfer" | "savings" | "cash_withdrawal";

export interface Member {
  id: string;
  name: string | null;
  role: "owner" | "member";
  colorIndex: number;
  isMe: boolean;
}

export interface Category {
  key: string;
  icon: string;
  title: string;
}

export interface Bootstrap {
  me: string;
  householdId: string;
  configured: boolean;
  lang: "ru" | "uk" | "en";
  currency: string;
  members: Member[];
  categories: Category[];
  pickableCategories: string[];
}

export interface Tx {
  id: number;
  date: string;
  amount: number;
  kind: Kind;
  direction: "out" | "in";
  category: string;
  title: string;
  card: string | null;
  memberId: string | null;
  source: string | null;
  status: string;
  isSalary: boolean;
  isHold: boolean;
  obligationId: number | null;
  spending: number;
}

export interface CashflowItem {
  id?: number;
  label: string;
  amount: number;
  date: string;
  overdue?: boolean;
}

export interface Summary {
  mode: "balance" | "income";
  today: { limit: number; spent: number; remaining: number; byMember: Record<string, number> };
  until: { date: string; days: number; label: string | null };
  week: { spent: number; limit: number };
  period: { spent: number; free: number; remaining: number; shortfall: number };
  income: { monthly: number; extra: number; obligations: number };
  bank: {
    onCards: number;
    reservedBills: number;
    savingsReserve: number;
    unallocatedCash: number;
    salaryRecognized: boolean;
    updatedAt: string | null;
    bills: CashflowItem[];
    incomes: CashflowItem[];
  } | null;
  savings: { mode: string; buffer: number; saved: number };
  streak: number;
  recent: Tx[];
}

export interface ObligationRef {
  id: number;
  name: string;
  amount: number;
}

export interface Stats {
  period: "current" | "previous";
  from: string;
  to: string;
  total: number;
  previousTotal: number;
  byMember: Record<string, number>;
  categories: Array<Category & { amount: number; share: number; count: number; previous: number }>;
  daily: Array<{ date: string; amount: number }>;
  dailyLimit: number | null;
  topMerchants: Array<{ title: string; amount: number; count: number }>;
  savedByDeclining: number;
}

export interface Bill {
  id: number;
  name: string;
  /** Expected per month: learned from the payments for a variable bill. */
  amount: number;
  typedAmount: number;
  variable: boolean;
  /** Card payments linked this month. */
  paidAmount: number;
  learnedMerchants: number;
  category: string;
  dueDay: number;
  source: string;
  paidThisMonth: boolean | null;
  overdue: boolean;
  nextDate: string;
  totalBalance: number | null;
}

export interface Plans {
  bills: Bill[];
  goals: Array<{ id: number; name: string; target: number; current: number; jar: string | null; jarId: number | null }>;
  jars: Array<{ id: number; name: string; balance: number; currencyCode: number }>;
}

export interface Settings {
  accounts: Array<{
    id: number;
    name: string;
    memberId: string | null;
    isJar: boolean;
    tracked: boolean;
    balance: number | null;
    creditLimit: number;
    currencyCode: number;
    lastSync: number | null;
    linked: boolean;
  }>;
  family: { isOwner: boolean; myAlerts: "all" | "large" | "off"; members: Member[] };
  savingsMode: string;
  customDailyLimit: number | null;
  digests: boolean;
  timezone: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public payload: any
  ) {
    super(payload?.error || `HTTP ${status}`);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: {
      Authorization: `tma ${initData}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, payload);
  return payload as T;
}

export const api = {
  bootstrap: () => request<Bootstrap>("GET", "/api/bootstrap"),
  summary: () => request<Summary>("GET", "/api/summary"),
  transactions: (params: Record<string, string | number | undefined>) => {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") query.set(k, String(v));
    return request<{ items: Tx[]; obligations: ObligationRef[] }>("GET", `/api/transactions?${query}`);
  },
  transaction: (id: number) => request<{ tx: Tx; obligations: ObligationRef[] }>("GET", `/api/transactions/${id}`),
  addCash: (body: { amount: number; title: string; category: string; force?: boolean }) =>
    request<{ tx: Tx }>("POST", "/api/transactions", body),
  updateTx: (id: number, body: Record<string, unknown>) =>
    request<{ tx: Tx; affected: number; link: { becameVariable: boolean; alsoLinked: number } | null }>(
      "POST",
      `/api/transactions/${id}`,
      body
    ),
  deleteTx: (id: number) => request<{ ok: true }>("DELETE", `/api/transactions/${id}`),
  stats: (period: "current" | "previous") => request<Stats>("GET", `/api/stats?period=${period}`),
  plans: () => request<Plans>("GET", "/api/plans"),
  billPaid: (id: number) => request<{ ok: true }>("POST", `/api/bills/${id}/paid`),
  setBillMode: (id: number, amountMode: "fixed" | "variable") =>
    request<{ ok: true }>("POST", `/api/bills/${id}`, { amountMode }),
  createGoal: (body: { name: string; target: number; jarId?: number | null }) =>
    request<{ id: number }>("POST", "/api/goals", body),
  updateGoal: (id: number, body: { jarId?: number | null; deposit?: number }) =>
    request<{ ok: true }>("POST", `/api/goals/${id}`, body),
  deleteGoal: (id: number) => request<{ ok: true }>("DELETE", `/api/goals/${id}`),
  settings: () => request<Settings>("GET", "/api/settings"),
  setTracked: (id: number, tracked: boolean) => request<{ ok: true }>("POST", `/api/accounts/${id}`, { tracked }),
  setAlerts: (mode: "all" | "large" | "off") => request<{ ok: true }>("POST", "/api/family/alerts", { mode }),
  invite: () => request<{ link: string }>("POST", "/api/family/invite"),
};
