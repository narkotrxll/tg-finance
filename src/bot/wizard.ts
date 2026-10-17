import type Database from "better-sqlite3";

export type WizardStep =
  | "awaiting_income_amount"
  | "awaiting_biweekly_anchor"
  | "awaiting_twice_second_day"
  | "awaiting_fixed_name"
  | "awaiting_fixed_amount"
  | "awaiting_extra_income_amount"
  | "awaiting_extra_income_source"
  | "awaiting_goal_name"
  | "awaiting_goal_target"
  | "awaiting_goal_deposit_amount"
  | "awaiting_custom_daily_limit"
  | "awaiting_mono_token"
  | "awaiting_mono_label"
  | "awaiting_debt_balance";

export interface WizardState {
  step: WizardStep;
  data?: {
    name?: string;
    amountCents?: number;
    category?: "debt" | "housing" | "utilities" | "sub";
    goalId?: number;
    source?: string;
    incomeCents?: number;
    paydayDay?: number;
    anchorDate?: string;
    monoToken?: string;
    monoAccountId?: string;
    monoMaskedPan?: string;
    monoCurrencyCode?: number;
    obligationId?: number;
  };
}

/** An unfinished wizard is forgotten after an hour, like a conversation the person walked away from. */
const STATE_TTL_MS = 60 * 60_000;

type Kind = "state" | "temp";

/**
 * Wizard steps and temporary payloads (a bill being added, etc.).
 * Kept in memory for speed and mirrored to SQLite once `attach()` is called, so a restart
 * in the middle of a wizard does not lose it. A bank token typed into a wizard is never written to disk.
 */
class WizardStore {
  private states = new Map<string, WizardState>();
  private tempPayloads = new Map<string, Record<string, any>>();
  private sqlite: Database.Database | null = null;

  public attach(sqlite: Database.Database): void {
    this.sqlite = sqlite;
    sqlite
      .prepare("DELETE FROM wizard_states WHERE updated_at < ?")
      .run(Date.now() - STATE_TTL_MS);
    const rows = sqlite.prepare("SELECT key, kind, payload FROM wizard_states").all() as Array<{
      key: string;
      kind: Kind;
      payload: string;
    }>;
    for (const row of rows) {
      try {
        const value = JSON.parse(row.payload);
        if (row.kind === "state") this.states.set(row.key, value);
        else this.tempPayloads.set(row.key, value);
      } catch {
        // A damaged row is just a forgotten wizard
      }
    }
  }

  private persist(kind: Kind, key: string, value: object | null): void {
    if (!this.sqlite) return;
    try {
      if (value === null) {
        this.sqlite.prepare("DELETE FROM wizard_states WHERE kind = ? AND key = ?").run(kind, key);
      } else {
        this.sqlite
          .prepare(
            "INSERT INTO wizard_states (kind, key, payload, updated_at) VALUES (?, ?, ?, ?) " +
              "ON CONFLICT(kind, key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at"
          )
          .run(kind, key, JSON.stringify(value), Date.now());
      }
    } catch (err) {
      console.warn("Could not save the wizard step:", err);
    }
  }

  public getState(userId: string): WizardState | undefined {
    return this.states.get(userId);
  }

  public setState(userId: string, state: WizardState): void {
    this.states.set(userId, state);
    this.persist("state", userId, state.data?.monoToken ? null : state);
  }

  public clearState(userId: string): void {
    this.states.delete(userId);
    this.persist("state", userId, null);
  }

  public setTemp(key: string, data: Record<string, any>): void {
    this.tempPayloads.set(key, data);
    this.persist("temp", key, data);
  }

  public getTemp(key: string): Record<string, any> | undefined {
    return this.tempPayloads.get(key);
  }

  public deleteTemp(key: string): void {
    this.tempPayloads.delete(key);
    this.persist("temp", key, null);
  }
}

export const wizardStore = new WizardStore();
