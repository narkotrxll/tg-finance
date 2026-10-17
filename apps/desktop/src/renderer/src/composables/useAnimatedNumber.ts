import { onBeforeUnmount, ref, watch, type Ref } from "vue";

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Follows `source` with a short ease-out count, so amounts glide to their new value
 * instead of jumping. With reduced motion the value changes at once.
 */
export function useAnimatedNumber(source: Ref<number>, duration = 700): Ref<number> {
  const value = ref(0);
  let frame = 0;

  function animate(to: number): void {
    cancelAnimationFrame(frame);
    const from = value.value;
    if (reducedMotion() || from === to) {
      value.value = to;
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      value.value = Math.round(from + (to - from) * eased);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  watch(source, animate, { immediate: true });
  onBeforeUnmount(() => cancelAnimationFrame(frame));
  return value;
}
