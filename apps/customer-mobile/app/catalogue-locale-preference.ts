import type { CatalogueLocale } from "@ordelan/ui-mobile/catalogue-copy";

type LocaleStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

// Do not change the independently selected Safety Help language.
const preferenceKey = "ordelan.catalogue-preview.locale";

export function createCatalogueLocalePreference(
  storage: LocaleStorage,
  warn: (operation: "read" | "write") => void,
) {
  let selected = false;
  let pendingWrite = Promise.resolve();

  return {
    restore(apply: (saved: string | null) => void) {
      let active = true;
      const done = Promise.resolve()
        .then(() => storage.getItem(preferenceKey))
        .then((saved) => {
          if (active && !selected) apply(saved);
        })
        .catch(() => {
          if (active) warn("read");
        });

      return {
        done,
        cancel() {
          active = false;
        },
      };
    },
    save(locale: CatalogueLocale) {
      // A slow launch read cannot override a deliberate selection.
      selected = true;
      pendingWrite = pendingWrite.then(async () => {
        try {
          await storage.setItem(preferenceKey, locale);
        } catch {
          warn("write");
        }
      });
      return pendingWrite;
    },
  };
}
