import { describe, it, expect } from "vitest";
import { LlmCircuit, isLocalLlmUrl } from "../src/llm/client.js";

describe("LlmCircuit (pause after failures)", () => {
  it("pauses calls after a failure and resumes after the pause", () => {
    let now = 0;
    const circuit = new LlmCircuit(60_000, () => now);

    expect(circuit.canCall()).toBe(true);
    expect(circuit.recordFailure()).toBe(true); // new outage -> log once
    expect(circuit.canCall()).toBe(false);

    now += 59_999;
    expect(circuit.canCall()).toBe(false);
    now += 1;
    expect(circuit.canCall()).toBe(true);

    expect(circuit.recordFailure()).toBe(false); // same outage -> no repeated log
    now += 60_000;
    expect(circuit.recordSuccess()).toBe(true); // recovered -> log once
    expect(circuit.recordSuccess()).toBe(false);
    expect(circuit.canCall()).toBe(true);
  });
});

describe("isLocalLlmUrl", () => {
  it("treats local and private-network hosts as local", () => {
    expect(isLocalLlmUrl("http://localhost:11434/v1")).toBe(true);
    expect(isLocalLlmUrl("http://127.0.0.1:1234/v1")).toBe(true);
    expect(isLocalLlmUrl("http://ollama:11434/v1")).toBe(true);
    expect(isLocalLlmUrl("http://host.docker.internal:11434/v1")).toBe(true);
    expect(isLocalLlmUrl("http://192.168.1.20:11434/v1")).toBe(true);
  });

  it("treats public providers and invalid URLs as remote", () => {
    expect(isLocalLlmUrl("https://openrouter.ai/api/v1")).toBe(false);
    expect(isLocalLlmUrl("https://api.groq.com/openai/v1")).toBe(false);
    expect(isLocalLlmUrl("not a url")).toBe(false);
  });
});
