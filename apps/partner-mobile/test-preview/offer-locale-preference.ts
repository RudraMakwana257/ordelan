import { languages } from "@ordelan/ui-mobile/catalogue-copy";
import type { OfferLocale } from "./offer-copy";

type LocaleStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

const preferenceKey = "ordelan.partner-offer-preview.locale";

export function createOfferLocalePreference(
  storage: LocaleStorage,
  warn: (operation: "read" | "write") => void,
) {
  let selected: OfferLocale | undefined;
  let latestSelection = 0;
  let pendingWrite = Promise.resolve();

  function reportWarning(operation: "read" | "write") {
    try {
      warn(operation);
    } catch {
      // A diagnostic failure must not interrupt restore or poison the save queue.
    }
  }

  return {
    restore(apply: (locale: OfferLocale) => void) {
      let active = true;
      async function load() {
        if (selected !== undefined) {
          apply(selected);
          return;
        }
        try {
          const value = await storage.getItem(preferenceKey);
          const saved = languages.find(({ id }) => id === value);
          if (active && selected === undefined && saved) apply(saved.id);
        } catch {
          if (active && selected === undefined) reportWarning("read");
        }
      }
      return {
        done: load(),
        cancel() {
          active = false;
        },
      };
    },
    save(locale: OfferLocale) {
      // A tap takes precedence over a late read, even across preview mounts.
      selected = locale;
      const selection = ++latestSelection;
      pendingWrite = pendingWrite.then(async () => {
        if (selection !== latestSelection) return;
        try {
          await storage.setItem(preferenceKey, locale);
        } catch {
          if (selection === latestSelection) reportWarning("write");
        }
      });
      return pendingWrite;
    },
  };
}
