import type { CatalogueLocale } from "@ordelan/ui-mobile/catalogue-copy";

type LocaleStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

type LocaleSave = {
  readonly locale: CatalogueLocale;
  readonly done: Promise<void>;
  pending: boolean;
  persisted: boolean;
};

// Do not change the independently selected Safety Help language.
const preferenceKey = "ordelan.catalogue-preview.locale";
const latestSaves = new WeakMap<LocaleStorage, LocaleSave>();

export function createCatalogueLocalePreference(
  storage: LocaleStorage,
  warn: (operation: "read" | "write") => void,
) {
  let selected = false;

  return {
    restore(apply: (saved: string | null) => void) {
      let active = true;
      const done = Promise.resolve().then(async () => {
        let provisional: "none" | "shown" | "cleared" = "none";
        try {
          while (active && !selected) {
            const latest = latestSaves.get(storage);
            // Use the live choice while native storage is still writing it.
            if (latest?.pending) {
              apply(latest.locale);
              provisional = "shown";
              await latest.done;
              if (!active || selected) return;
              // Once this write has failed, do not keep presenting its
              // unpersisted locale while a reconciliation read is pending.
              if (!latest.persisted) {
                apply(null);
                provisional = "cleared";
              }
              if (latest.persisted && latest === latestSaves.get(storage))
                return;
              continue;
            }

            // Another catalogue can save while this storage read is pending.
            let saved: string | null;
            try {
              saved = await storage.getItem(preferenceKey);
            } catch (error) {
              if (latest !== latestSaves.get(storage)) continue;
              throw error;
            }
            if (latest !== latestSaves.get(storage)) continue;
            if (
              active &&
              !selected &&
              (saved !== null || provisional !== "cleared")
            )
              apply(saved);
            return;
          }
        } catch {
          if (active && !selected) {
            warn("read");
            if (provisional === "shown") apply(null);
          }
        }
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
      // A remount uses the same storage object and joins earlier saves.
      const previous = latestSaves.get(storage)?.done ?? Promise.resolve();
      const current: LocaleSave = {
        locale,
        pending: true,
        persisted: false,
        done: previous.then(async () => {
          try {
            await storage.setItem(preferenceKey, locale);
            current.persisted = true;
          } catch {
            warn("write");
          } finally {
            current.pending = false;
          }
        }),
      };
      latestSaves.set(storage, current);
      return current.done;
    },
  };
}
