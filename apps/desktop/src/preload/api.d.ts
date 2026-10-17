import type { BublikApi } from "../shared/ipc-contract";

declare global {
  interface Window {
    bublik: BublikApi;
  }
}

export {};
