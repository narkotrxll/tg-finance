export interface DialogueMessage {
  role: "user" | "assistant";
  content: string;
}

export interface DialogueSession {
  userId: string;
  messages: DialogueMessage[];
  lastActivity: number;
}

export class DialogueManager {
  private sessions = new Map<string, DialogueSession>();
  private readonly ttlMs: number;

  constructor(ttlMinutes = 5) {
    this.ttlMs = ttlMinutes * 60 * 1000;
  }

  public getSession(userId: string): DialogueSession | null {
    const session = this.sessions.get(userId);
    if (!session) return null;

    if (Date.now() - session.lastActivity > this.ttlMs) {
      this.sessions.delete(userId);
      return null;
    }

    return session;
  }

  public getHistory(userId: string): DialogueMessage[] {
    const session = this.getSession(userId);
    return session ? session.messages : [];
  }

  public addMessage(userId: string, role: "user" | "assistant", content: string): void {
    let session = this.getSession(userId);
    if (!session) {
      session = {
        userId,
        messages: [],
        lastActivity: Date.now(),
      };
      this.sessions.set(userId, session);
    }

    session.messages.push({ role, content });
    // Keep max 10 messages (5 user turns, 5 assistant turns) to keep context optimal
    if (session.messages.length > 10) {
      session.messages = session.messages.slice(-10);
    }
    session.lastActivity = Date.now();
  }

  public hasActiveSession(userId: string): boolean {
    return this.getSession(userId) !== null;
  }

  public clearSession(userId: string): void {
    this.sessions.delete(userId);
  }
}

export const dialogueManager = new DialogueManager(5);
