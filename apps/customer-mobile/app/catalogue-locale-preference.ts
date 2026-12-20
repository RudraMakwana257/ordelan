import type { CatalogueLocale } from "@ordelan/ui-mobile/catalogue-copy";

type LocaleStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

// Do not change the independently selected Safety Help language.
const preferenceKey = "ordelan.catalogue-preview.locale";
const pendingWrites = new WeakMap<LocaleStorage, Promise<void>>();

export function createCatalogueLocalePreference(
  storage: LocaleStorage,
  warn: (operation: "read" | "write") => void,
) {
  let selected = false;

  return {
    restore(apply: (saved: string | null) => void) {
      let active = true;
      const done = (async () => {
        try {
          while (active && !selected) {
            const pending = pendingWrites.get(storage);
            await pending;
            if (!active || selected) return;

            // Another catalogue can save while this storage read is pending.
            let saved: string | null;
            try {
              saved = await storage.getItem(preferenceKey);
            } catch (error) {
              if (pending !== pendingWrites.get(storage)) continue;
              throw error;
            }
            if (pending !== pendingWrites.get(storage)) continue;
            if (active && !selected) apply(saved);
            return;
          }
        } catch {
          if (active && !selected) warn("read");
        }
      })();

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
      // A remount uses the same storage object and joins earlier saves.
      const previous = pendingWrites.get(storage) ?? Promise.resolve();
      const pending = previous.then(async () => {
        try {
          await storage.setItem(preferenceKey, locale);
        } catch {
          warn("write");
        }
      });
      pendingWrites.set(storage, pending);
      return pending;
    },
  };
}
