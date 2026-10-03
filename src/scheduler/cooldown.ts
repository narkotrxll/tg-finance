import { eq, and, lte } from "drizzle-orm";
import { DatabaseInstance } from "../db/index.js";
import { impulseCooldowns, transactions, ImpulseCooldown } from "../db/schema.js";
import { env } from "../config/env.js";

export type CooldownNotificationHandler = (cooldown: ImpulseCooldown) => Promise<void>;

export class CooldownManager {
  private timer: NodeJS.Timeout | null = null;
  private isProcessing = false;
  private handler: CooldownNotificationHandler | null = null;

  constructor(
    private db: DatabaseInstance,
    private cooldownMinutes: number = env.COOLDOWN_MINUTES || 15
  ) {}

  public setHandler(handler: CooldownNotificationHandler) {
    this.handler = handler;
  }

  /**
   * Schedules a cool-down barrier in the SQLite queue.
   */
  public async scheduleCooldown(params: {
    transactionId: number;
    userId: string;
    chatId: string;
    overrideMinutes?: number;
  }): Promise<ImpulseCooldown> {
    const minutes = params.overrideMinutes ?? this.cooldownMinutes;
    const triggerAt = Date.now() + Math.round(minutes * 60 * 1000);

    const [record] = await this.db
      .insert(impulseCooldowns)
      .values({
        transactionId: params.transactionId,
        userId: params.userId,
        chatId: params.chatId,
        triggerAt,
        status: "pending",
        createdAt: Date.now(),
      })
      .returning();

    return record;
  }

  /**
   * Cancels a pending cool-down job for a transaction (e.g. when user clicks "Не покупаю").
   */
  public async cancelCooldown(transactionId: number): Promise<void> {
    await this.db
      .update(impulseCooldowns)
      .set({ status: "cancelled" })
      .where(
        and(
          eq(impulseCooldowns.transactionId, transactionId),
          eq(impulseCooldowns.status, "pending")
        )
      );
  }

  /**
   * Processes all pending cool-downs whose trigger_at has elapsed.
   */
  public async processDueCooldowns(): Promise<number> {
    if (this.isProcessing) return 0;
    this.isProcessing = true;

    try {
      const now = Date.now();
      const dueRecords = await this.db
        .select()
        .from(impulseCooldowns)
        .where(
          and(
            eq(impulseCooldowns.status, "pending"),
            lte(impulseCooldowns.triggerAt, now)
          )
        );

      let processedCount = 0;

      for (const record of dueRecords) {
        // Double check transaction status
        const txRows = await this.db
          .select()
          .from(transactions)
          .where(eq(transactions.id, record.transactionId))
          .limit(1);

        const tx = txRows[0];
        if (!tx || tx.status !== "pending_approval") {
          // Already resolved or cancelled
          await this.db
            .update(impulseCooldowns)
            .set({ status: "resolved" })
            .where(eq(impulseCooldowns.id, record.id));
          continue;
        }

        // Trigger notification handler
        if (this.handler) {
          try {
            await this.handler(record);
            await this.db
              .update(impulseCooldowns)
              .set({ status: "completed" })
              .where(eq(impulseCooldowns.id, record.id));
            processedCount++;
          } catch (err) {
            console.error(`Error executing cool-down handler for record ${record.id}:`, err);
          }
        }
      }

      return processedCount;
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Starts the background queue worker.
   * Checks every intervalMs (default 5 seconds).
   */
  public start(intervalMs = 5000) {
    if (this.timer) return;
    this.timer = setInterval(async () => {
      try {
        await this.processDueCooldowns();
      } catch (err) {
        console.error("Error in cool-down manager background polling:", err);
      }
    }, intervalMs);
  }

  public stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
