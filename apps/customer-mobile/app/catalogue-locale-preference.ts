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
const latestPersistedSaves = new WeakMap<LocaleStorage, LocaleSave>();

export function createCatalogueLocalePreference(
  storage: LocaleStorage,
  warn: (operation: "read" | "write") => void,
) {
  let selected = false;

  function reportWarning(operation: "read" | "write") {
    try {
      warn(operation);
    } catch {
      // Diagnostics must not interrupt reconciliation or poison the save queue.
    }
  }

  return {
    restore(apply: (saved: string | null) => void) {
      let active = true;
      const done = Promise.resolve().then(async () => {
        let provisional: "none" | "shown" | "cleared" = "none";
        let fallback:
          | {
              saved: string | null;
              persistedBeforeRead: LocaleSave | undefined;
            }
          | undefined;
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
            const persistedBeforeRead = latestPersistedSaves.get(storage);
            let saved: string | null;
            try {
              saved = await storage.getItem(preferenceKey);
            } catch (error) {
              if (latest !== latestSaves.get(storage)) continue;
              throw error;
            }
            if (latest !== latestSaves.get(storage)) {
              // A successful but superseded read can still be the last
              // verified stored choice if the refresh also fails.
              fallback = { saved, persistedBeforeRead };
              continue;
            }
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
            reportWarning("read");
            if (!active || selected) return;
            if (fallback) {
              const persisted = latestPersistedSaves.get(storage);
              const value =
                persisted && persisted !== fallback.persistedBeforeRead
                  ? persisted.locale
                  : fallback.saved;
              if (value !== null || provisional !== "cleared") apply(value);
            } else if (provisional === "shown") {
              apply(null);
            }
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
            latestPersistedSaves.set(storage, current);
          } catch {
            reportWarning("write");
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
