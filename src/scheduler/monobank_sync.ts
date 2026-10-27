// The bot's Monobank sync: the shared scheduler from @bublik/core, with messages sent to
// Telegram chats together with the buttons that teach the bot.
import type { InlineKeyboard } from "grammy";
import type { FinanceService } from "@bublik/core/engine/service.js";
import {
  MonobankSync,
  type NotificationSender as CoreNotificationSender,
} from "@bublik/core/services/monobank_sync.js";
import { createBankTxKeyboard, formatBankNotification } from "../bot/bank_notifications.js";

export { accountTypeName } from "@bublik/core/services/monobank_sync.js";

export type NotificationSender = CoreNotificationSender<InlineKeyboard>;

export class MonobankSyncScheduler extends MonobankSync<InlineKeyboard> {
  constructor(financeService: FinanceService, notificationSender?: NotificationSender) {
    super(financeService, {
      // The bot sends the Telegram messages, so it syncs whenever it runs; the desktop app waits.
      lease: { holder: "bot", preferred: true },
      notificationSender,
      operationMessage: (notice) => ({
        message: formatBankNotification(notice),
        extra: createBankTxKeyboard(notice.tx, notice.lang, notice.hasObligations),
      }),
    });
  }
}
