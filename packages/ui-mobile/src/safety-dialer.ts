export type SafetyDialerState = "idle" | "opening" | "unavailable";

export function createSafetyDialer(
  openNativeDialer: () => Promise<unknown>,
  report: (state: SafetyDialerState) => void,
) {
  let active: symbol | undefined;

  return {
    async open() {
      if (active !== undefined) return;
      const attempt = Symbol();
      active = attempt;
      report("opening");

      let result: SafetyDialerState = "idle";
      try {
        await openNativeDialer();
      } catch {
        result = "unavailable";
      }

      if (active === attempt) {
        active = undefined;
        report(result);
      }
    },
    reset() {
      active = undefined;
    },
  };
}
