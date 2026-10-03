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

class WizardStore {
  private states = new Map<string, WizardState>();
  private tempPayloads = new Map<string, Record<string, any>>();

  public getState(userId: string): WizardState | undefined {
    return this.states.get(userId);
  }

  public setState(userId: string, state: WizardState): void {
    this.states.set(userId, state);
  }

  public clearState(userId: string): void {
    this.states.delete(userId);
  }

  public setTemp(key: string, data: Record<string, any>): void {
    this.tempPayloads.set(key, data);
  }

  public getTemp(key: string): Record<string, any> | undefined {
    return this.tempPayloads.get(key);
  }

  public deleteTemp(key: string): void {
    this.tempPayloads.delete(key);
  }
}

export const wizardStore = new WizardStore();
