import { z } from "zod";
import { completeChat } from "./client.js";
import { INTENT_PARSER_SYSTEM_PROMPT } from "./prompts.js";

export const parsedExpenseSchema = z.object({
  intent: z.enum(["EXPENSE_REQUEST", "WHAT_IF_QUERY", "ADVICE_QUERY", "QUERY_STATUS", "OTHER"]),
  amount: z.number().nullable().optional(),
  currency: z
    .string()
    .nullable()
    .optional()
    .transform((v) => v || "UAH"),
  item: z.string().nullable().optional(),
  category: z
    .enum([
      "fun_food",
      "groceries",
      "electronics",
      "clothes",
      "entertainment",
      "transport",
      "beauty",
      "health",
      "home",
      "general",
    ])
    .nullable()
    .optional()
    .transform((v) => v || "general"),
});

export type RawParsedExpense = z.infer<typeof parsedExpenseSchema>;

export interface ParsedExpenseResult {
  isExpense: boolean;
  isWhatIf?: boolean;
  isAdvice?: boolean;
  queryText?: string;
  amountCents: number;
  currency: string;
  item: string;
  category: string;
}

/**
 * Deterministic fallback regex parser when local LLM is offline or unreachable.
 */
export function fallbackParseExpense(text: string): ParsedExpenseResult | null {
  let trimmed = text.trim();
  if (!trimmed) return null;

  // Detect questions or complex financial advice queries
  const isQuestion = trimmed.includes("?");
  const hasAdviceKeywords = /(кредит|рассрочк|в месяц|зимой|отключени|посоветуй|как лучше|стоит ли|выгодно ли|накопить или|закрыть долг)/i.test(trimmed);

  if (isQuestion && hasAdviceKeywords) {
    return {
      isExpense: false,
      isAdvice: true,
      queryText: trimmed,
      amountCents: 0,
      currency: "UAH",
      item: "",
      category: "general",
    };
  }

  // Check if it's a simple what-if simulation query
  let isWhatIf = false;
  if (/^(\/sim|что\s+если|могу\s+ли\s+(?:я\s+)?позволить|стоит\s+ли\s+брать|симуляция)/i.test(trimmed)) {
    isWhatIf = true;
    trimmed = trimmed
      .replace(/^(\/sim|что\s+если|могу\s+ли\s+(?:я\s+)?позволить|стоит\s+ли\s+брать|симуляция)\s*/i, "")
      .trim();
  } else if (trimmed.startsWith("/")) {
    return null;
  }

  // Currency detection
  let currency = "UAH";
  if (/(usd|\$|долл)/i.test(trimmed)) currency = "USD";
  else if (/(eur|€|евро)/i.test(trimmed)) currency = "EUR";
  else if (/(pln|zł|злотых)/i.test(trimmed)) currency = "PLN";

  // Category detection heuristics
  let category = "general";
  if (
    /(суши|sushi|пицц|pizza|бургер|burger|кофе|coffee|чай|tea|бар|bar|ресторан|restaurant|мак|mcdonalds|kfc|доставк|glovo|bolt\s*food|обед|lunch|ужин|dinner|вкусняшк|шаурм|шаверм|морожен|чипс|снек|круассан|сладост|пирожн|торт|десерт|фастфуд|донер|хотдог|кафе|beer|пиво|вино)/i.test(
      trimmed
    )
  ) {
    category = "fun_food";
  } else if (
    /(продукт|groceries|супермаркет|сильпо|атб|ашан|metro|фора|хлеб|молок|сыр|мяс|рыб|овощ|фрукт|яйц|круп|макарон|масло|рынок)/i.test(
      trimmed
    )
  ) {
    category = "groceries";
  } else if (
    /(наушник|headphones|телефон|phone|айфон|iphone|ноутбук|laptop|клавиатур|мышь|мышка|гаджет|чехол|станци|ecoflow|зарядк|кабел|телевизор|монитор|компьютер|планшет|ipad)/i.test(
      trimmed
    )
  ) {
    category = "electronics";
  } else if (
    /(такси|taxi|uber|bolt|uklon|бензин|азс|дизель|газ|проезд|метро|автобус|маршрутк|парковк|мойка|автомойк|билет|поезд|самолет|сто|шиномонтаж)/i.test(
      trimmed
    )
  ) {
    category = "transport";
  } else if (
    /(игр|game|steam|ps5|playstation|xbox|кино|cinema|концерт|боулинг|квест|книг|хобби|подписк|netflix|spotify|youtube)/i.test(
      trimmed
    )
  ) {
    category = "entertainment";
  } else if (
    /(кроссовк|sneakers|обувь|ботинок|туфл|джинс|футболк|куртк|пальто|одежд|штаны|носки|худи|толстовк|сумк|рюкзак|плать|юбк)/i.test(
      trimmed
    )
  ) {
    category = "clothes";
  } else if (
    /(стрижк|парикмахер|барбер|барбершоп|маникюр|педикюр|косметик|духи|парфюм|крем|уход|массаж|салон)/i.test(
      trimmed
    )
  ) {
    category = "beauty";
  } else if (
    /(аптек|лекарств|таблетк|витамин|врач|доктор|больниц|анализ|стоматолог|зуб|линз|очки)/i.test(
      trimmed
    )
  ) {
    category = "health";
  } else if (
    /(бытов|порошок|мыло|чистящ|посуд|мебел|лампа|люстр|штор|подушк|одеял|ремонт|эпицентр|ikea|jysk)/i.test(
      trimmed
    )
  ) {
    category = "home";
  }

  // Pattern A: <item> (за|на)? <amount> <currency>?
  const matchA = trimmed.match(
    /^(?:хочу|хотим|взять|купить|купил|взяли)?\s*(.+?)\s*(?:за|на|=|:)?\s*(\d+(?:[.,]\d{1,2})?)\s*(?:грн|uah|usd|\$|eur|€|pln)?$/i
  );

  if (matchA && matchA[1] && matchA[2]) {
    const rawItem = matchA[1]
      .replace(/^(хочу|хотим|взять|купить|купил|взяли)\s+/i, "")
      .trim();
    const amountVal = parseFloat(matchA[2].replace(",", "."));
    if (!isNaN(amountVal) && amountVal > 0 && rawItem.length > 0) {
      return {
        isExpense: true,
        isWhatIf,
        amountCents: Math.round(amountVal * 100),
        currency,
        item: rawItem,
        category,
      };
    }
  }

  // Pattern B: <amount> <currency>? (на|за)? <item>
  const matchB = trimmed.match(
    /^(\d+(?:[.,]\d{1,2})?)\s*(?:грн|uah|usd|\$|eur|€|pln)?\s*(?:на|за)?\s*(.+)$/i
  );
  if (matchB && matchB[1] && matchB[2]) {
    const amountVal = parseFloat(matchB[1].replace(",", "."));
    const rawItem = matchB[2].trim();
    if (!isNaN(amountVal) && amountVal > 0 && rawItem.length > 0) {
      return {
        isExpense: true,
        isWhatIf,
        amountCents: Math.round(amountVal * 100),
        currency,
        item: rawItem,
        category,
      };
    }
  }

  // Pattern C: Simple numbers with short item names only (max 4 words)
  const genericMatch = trimmed.match(/(\d+(?:[.,]\d{1,2})?)/);
  if (genericMatch && trimmed.split(/\s+/).length <= 4) {
    const amountVal = parseFloat(genericMatch[1].replace(",", "."));
    const rawItem = trimmed
      .replace(genericMatch[0], "")
      .replace(/(грн|uah|usd|\$|eur|€|купил|хочу|за|на)/gi, "")
      .trim();
    if (!isNaN(amountVal) && amountVal > 0) {
      return {
        isExpense: true,
        isWhatIf,
        amountCents: Math.round(amountVal * 100),
        currency,
        item: rawItem || "Покупка",
        category,
      };
    }
  }

  // If there are question marks or long sentences, treat as advice query
  if (isQuestion || trimmed.length > 30) {
    return {
      isExpense: false,
      isAdvice: true,
      queryText: text.trim(),
      amountCents: 0,
      currency: "UAH",
      item: "",
      category: "general",
    };
  }

  return null;
}

/**
 * Phase A: Parses natural language input using Local LLM with deterministic fallback.
 */
export async function parseExpenseIntent(text: string): Promise<ParsedExpenseResult | null> {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const content = await completeChat("Intent parsing", {
    messages: [
      { role: "system", content: INTENT_PARSER_SYSTEM_PROMPT },
      { role: "user", content: trimmed },
    ],
    json: true,
    temperature: 0.1,
  });

  try {
    if (content) {
      const parsedJson = JSON.parse(content);
      const validated = parsedExpenseSchema.parse(parsedJson);

      // ADVICE QUERY INTENT
      if (validated.intent === "ADVICE_QUERY") {
        return {
          isExpense: false,
          isAdvice: true,
          queryText: trimmed,
          amountCents: validated.amount ? Math.round(validated.amount * 100) : 0,
          currency: validated.currency || "UAH",
          item: validated.item || "",
          category: validated.category || "general",
        };
      }

      // WHAT_IF QUERY WITHOUT DIRECT AMOUNT -> ROUTE TO ADVICE
      if (validated.intent === "WHAT_IF_QUERY" && (!validated.amount || validated.amount <= 0)) {
        return {
          isExpense: false,
          isAdvice: true,
          queryText: trimmed,
          amountCents: 0,
          currency: validated.currency || "UAH",
          item: validated.item || "",
          category: validated.category || "general",
        };
      }

      // REGULAR EXPENSE OR SINGLE WHAT_IF PURCHASE
      if (
        (validated.intent === "EXPENSE_REQUEST" || validated.intent === "WHAT_IF_QUERY") &&
        validated.amount &&
        validated.amount > 0 &&
        validated.item
      ) {
        return {
          isExpense: true,
          isWhatIf: validated.intent === "WHAT_IF_QUERY",
          amountCents: Math.round(validated.amount * 100),
          currency: validated.currency || "UAH",
          item: validated.item,
          category: validated.category || "general",
        };
      }
    }
  } catch (error: any) {
    console.warn("[LLM Parser] Unexpected model output, using fallback parser:", error?.message || error);
  }

  return fallbackParseExpense(trimmed);
}
