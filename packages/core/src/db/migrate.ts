import type Database from "better-sqlite3";
import { removeDuplicateBankOperations } from "./dedupe.js";
import { reclassifyBankHistory } from "./reclassify.js";

export function initDatabaseTables(sqlite: Database.Database): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS financial_profile (
      user_id TEXT PRIMARY KEY,
      currency TEXT NOT NULL DEFAULT 'UAH',
      timezone TEXT NOT NULL DEFAULT 'Europe/Kyiv',
      payday_schedule_type TEXT NOT NULL DEFAULT 'monthly',
      payday_day_of_month INTEGER DEFAULT 0,
      payday_anchor_date TEXT,
      payday_second_day INTEGER,
      monthly_income INTEGER NOT NULL,
      mandatory_savings INTEGER NOT NULL DEFAULT 0,
      savings_mode TEXT NOT NULL DEFAULT 'normal',
      custom_daily_limit INTEGER,
      language TEXT NOT NULL DEFAULT 'en',
      streak_count INTEGER NOT NULL DEFAULT 0,
      last_streak_date TEXT,
      digest_enabled INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fixed_obligations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES financial_profile(user_id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      amount INTEGER NOT NULL,
      due_day_of_month INTEGER NOT NULL DEFAULT 1,
      category TEXT NOT NULL CHECK(category IN ('debt', 'housing', 'utilities', 'sub')),
      total_balance INTEGER
    );

    CREATE TABLE IF NOT EXISTS daily_budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES financial_profile(user_id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      base_allowance INTEGER NOT NULL,
      spent_amount INTEGER NOT NULL DEFAULT 0,
      is_overdrawn INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES financial_profile(user_id) ON DELETE CASCADE,
      amount INTEGER NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      item_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending_approval' CHECK(status IN ('pending_approval', 'approved_spent', 'cancelled_saved', 'forced_override', 'cancelled_mistake')),
      is_impulse_override INTEGER NOT NULL DEFAULT 0,
      external_id TEXT,
      source TEXT NOT NULL DEFAULT 'manual',
      card_label TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS saved_capital (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES financial_profile(user_id) ON DELETE CASCADE,
      amount INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS impulse_cooldowns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      chat_id TEXT NOT NULL,
      trigger_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'completed', 'cancelled', 'expired', 'resolved')),
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS financial_goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES financial_profile(user_id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      target_amount INTEGER NOT NULL,
      current_amount INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS extra_incomes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES financial_profile(user_id) ON DELETE CASCADE,
      amount INTEGER NOT NULL,
      source TEXT NOT NULL DEFAULT 'Дополнительный доход',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS authorized_users (
      user_id TEXT PRIMARY KEY,
      authorized_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS monobank_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES financial_profile(user_id) ON DELETE CASCADE,
      token TEXT NOT NULL,
      account_name TEXT NOT NULL,
      account_id TEXT NOT NULL,
      masked_pan TEXT,
      currency_code INTEGER NOT NULL DEFAULT 980,
      last_sync_time INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS household_members (
      user_id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      display_name TEXT,
      partner_alerts TEXT NOT NULL DEFAULT 'large',
      spending_limit INTEGER,
      joined_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS household_invites (
      code TEXT PRIMARY KEY,
      household_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_by TEXT,
      used_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS merchant_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      household_id TEXT NOT NULL,
      match_field TEXT NOT NULL,
      match_value TEXT NOT NULL,
      category TEXT,
      kind TEXT,
      is_salary INTEGER NOT NULL DEFAULT 0,
      label TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_lease (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      holder TEXT NOT NULL,
      renewed_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS category_limits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES financial_profile(user_id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      amount INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS skipped_bank_operations (
      user_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      reason TEXT NOT NULL CHECK(reason IN ('deleted', 'duplicate')),
      transaction_id INTEGER,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, external_id)
    );

    CREATE TABLE IF NOT EXISTS obligation_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      obligation_id INTEGER NOT NULL REFERENCES fixed_obligations(id) ON DELETE CASCADE,
      household_id TEXT NOT NULL,
      period_key TEXT NOT NULL,
      transaction_id INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wizard_states (
      kind TEXT NOT NULL,
      key TEXT NOT NULL,
      payload TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (kind, key)
    );

    CREATE INDEX IF NOT EXISTS idx_daily_budgets_user_date ON daily_budgets(user_id, date);
    CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id);
    CREATE INDEX IF NOT EXISTS idx_transactions_external_id ON transactions(external_id);
    CREATE INDEX IF NOT EXISTS idx_cooldowns_status_trigger ON impulse_cooldowns(status, trigger_at);
    CREATE INDEX IF NOT EXISTS idx_financial_goals_user ON financial_goals(user_id);
    CREATE INDEX IF NOT EXISTS idx_extra_incomes_user ON extra_incomes(user_id);
    CREATE INDEX IF NOT EXISTS idx_monobank_accounts_user ON monobank_accounts(user_id);
    CREATE INDEX IF NOT EXISTS idx_household_members_household ON household_members(household_id);
    CREATE INDEX IF NOT EXISTS idx_merchant_rules_household ON merchant_rules(household_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_category_limits_category ON category_limits(user_id, category);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_obligation_payments_period ON obligation_payments(obligation_id, period_key);
  `);

  // Safe migration additions for existing databases
  const safeAddColumns = [
    `ALTER TABLE financial_profile ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Europe/Kyiv'`,
    `ALTER TABLE financial_profile ADD COLUMN payday_schedule_type TEXT NOT NULL DEFAULT 'monthly'`,
    `ALTER TABLE financial_profile ADD COLUMN payday_anchor_date TEXT`,
    `ALTER TABLE financial_profile ADD COLUMN payday_second_day INTEGER`,
    `ALTER TABLE financial_profile ADD COLUMN streak_count INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE financial_profile ADD COLUMN last_streak_date TEXT`,
    `ALTER TABLE financial_profile ADD COLUMN digest_enabled INTEGER NOT NULL DEFAULT 1`,
    `ALTER TABLE financial_profile ADD COLUMN savings_mode TEXT NOT NULL DEFAULT 'normal'`,
    `ALTER TABLE financial_profile ADD COLUMN custom_daily_limit INTEGER`,
    `ALTER TABLE financial_profile ADD COLUMN language TEXT NOT NULL DEFAULT 'en'`,
    `ALTER TABLE fixed_obligations ADD COLUMN total_balance INTEGER`,
    `ALTER TABLE transactions ADD COLUMN external_id TEXT`,
    `ALTER TABLE transactions ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'`,
    `ALTER TABLE transactions ADD COLUMN card_label TEXT`,
    `ALTER TABLE transactions ADD COLUMN kind TEXT NOT NULL DEFAULT 'expense'`,
    `ALTER TABLE transactions ADD COLUMN direction TEXT NOT NULL DEFAULT 'out'`,
    `ALTER TABLE transactions ADD COLUMN member_id TEXT`,
    `ALTER TABLE transactions ADD COLUMN account_ref INTEGER`,
    `ALTER TABLE transactions ADD COLUMN mcc INTEGER`,
    `ALTER TABLE transactions ADD COLUMN counter_iban TEXT`,
    `ALTER TABLE transactions ADD COLUMN counter_name TEXT`,
    `ALTER TABLE transactions ADD COLUMN is_hold INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE transactions ADD COLUMN original_amount INTEGER`,
    `ALTER TABLE transactions ADD COLUMN original_currency INTEGER`,
    `ALTER TABLE transactions ADD COLUMN obligation_id INTEGER`,
    `ALTER TABLE transactions ADD COLUMN cash_covered INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE transactions ADD COLUMN is_salary INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE transactions ADD COLUMN rule_id INTEGER`,
    `ALTER TABLE fixed_obligations ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'`,
    `ALTER TABLE fixed_obligations ADD COLUMN match_pattern TEXT`,
    `ALTER TABLE fixed_obligations ADD COLUMN amount_mode TEXT NOT NULL DEFAULT 'fixed'`,
    `ALTER TABLE financial_goals ADD COLUMN jar_account_ref INTEGER`,
    `ALTER TABLE monobank_accounts ADD COLUMN member_id TEXT`,
    `ALTER TABLE monobank_accounts ADD COLUMN iban TEXT`,
    `ALTER TABLE monobank_accounts ADD COLUMN account_type TEXT`,
    `ALTER TABLE monobank_accounts ADD COLUMN is_jar INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE monobank_accounts ADD COLUMN is_tracked INTEGER NOT NULL DEFAULT 1`,
    `ALTER TABLE monobank_accounts ADD COLUMN balance INTEGER`,
    `ALTER TABLE monobank_accounts ADD COLUMN credit_limit INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE monobank_accounts ADD COLUMN balance_updated_at INTEGER`,
    `ALTER TABLE household_members ADD COLUMN spending_limit INTEGER`,
  ];

  for (const sql of safeAddColumns) {
    try {
      sqlite.exec(sql);
    } catch (error: any) {
      // Column already exists — expected on every start after the first one
      if (!String(error?.message).includes("duplicate column")) {
        throw error;
      }
    }
  }

  // Indexes on columns that older databases get from the ALTERs above
  sqlite.exec(`
    CREATE INDEX IF NOT EXISTS idx_transactions_user_created ON transactions(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(account_ref);
    CREATE INDEX IF NOT EXISTS idx_transactions_obligation ON transactions(obligation_id);
  `);

  // A bank operation is stored once per budget, even if the webhook and polling deliver it together
  try {
    sqlite.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_user_external
        ON transactions(user_id, external_id) WHERE external_id IS NOT NULL;
    `);
  } catch (error) {
    console.warn("Could not create the unique index on bank operations (duplicates in old data?):", error);
  }

  // One-time data fixes, safe to repeat
  sqlite.exec(`
    -- Monobank cards linked before family access: the person who linked them is the owner
    UPDATE monobank_accounts SET member_id = user_id WHERE member_id IS NULL;
    UPDATE transactions SET member_id = user_id WHERE member_id IS NULL;
    -- Older versions imported a used credit limit as a regular debt
    UPDATE fixed_obligations SET source = 'credit_limit'
      WHERE source = 'manual' AND category = 'debt'
        AND (name LIKE 'Кредитний ліміт%' OR name LIKE 'Кредитный лимит%' OR lower(name) LIKE 'credit limit%');
  `);

  reclassifyBankHistory(sqlite);
  removeDuplicateBankOperations(sqlite);
}
