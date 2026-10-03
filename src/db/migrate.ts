import type Database from "better-sqlite3";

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

    CREATE INDEX IF NOT EXISTS idx_daily_budgets_user_date ON daily_budgets(user_id, date);
    CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id);
    CREATE INDEX IF NOT EXISTS idx_transactions_external_id ON transactions(external_id);
    CREATE INDEX IF NOT EXISTS idx_cooldowns_status_trigger ON impulse_cooldowns(status, trigger_at);
    CREATE INDEX IF NOT EXISTS idx_financial_goals_user ON financial_goals(user_id);
    CREATE INDEX IF NOT EXISTS idx_extra_incomes_user ON extra_incomes(user_id);
    CREATE INDEX IF NOT EXISTS idx_monobank_accounts_user ON monobank_accounts(user_id);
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
}
