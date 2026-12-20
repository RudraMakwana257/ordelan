import type { SafetyLocale } from "./safety-text";

const localeStorageKey = "ordelan.safety.locale";

export type LocaleStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

export function createSafetyLocaleStorage({
  restoreLocale,
  selectLocale,
  reportSaveUnavailable,
  warn,
}: {
  restoreLocale(value: string | null): void;
  selectLocale(value: SafetyLocale): void;
  reportSaveUnavailable(unavailable: boolean): void;
  warn(operation: "restore" | "save"): void;
}) {
  let latestSelection = 0;
  let pendingWrite = Promise.resolve();

  return {
    restore(storage: LocaleStorage) {
      let active = true;
      const done = Promise.resolve()
        .then(() => storage.getItem(localeStorageKey))
        .then((saved) => {
          if (active && latestSelection === 0) restoreLocale(saved);
        })
        .catch(() => {
          if (active) warn("restore");
        });
      return {
        done,
        cancel() {
          active = false;
        },
      };
    },
    select(storage: LocaleStorage, next: SafetyLocale) {
      const request = ++latestSelection;
      selectLocale(next);
      reportSaveUnavailable(false);
      pendingWrite = pendingWrite.then(async () => {
        // Keep the active write serialized, but skip choices superseded while waiting.
        if (request !== latestSelection) return;
        try {
          await storage.setItem(localeStorageKey, next);
        } catch {
          warn("save");
          if (request === latestSelection) reportSaveUnavailable(true);
        }
      });
      return pendingWrite;
    },
  };
}
