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
// Keep the newest verified storage observation across remounts. A read is
// ordered when it starts; a write is ordered when storage confirms it.
const confirmedLocales = new WeakMap<
  LocaleStorage,
  { saved: string | null; order: number }
>();
let observationOrder = 0;

function rememberConfirmed(
  storage: LocaleStorage,
  saved: string | null,
  order: number,
) {
  const previous = confirmedLocales.get(storage);
  if (previous && order < previous.order) return previous.saved;
  confirmedLocales.set(storage, { saved, order });
  return saved;
}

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
        let displayed: string | null | undefined;
        function show(value: string | null) {
          if (displayed !== value) {
            apply(value);
            displayed = value;
          }
        }
        while (active && !selected) {
          const latest = latestSaves.get(storage);
          // Use the live choice while native storage is still writing it.
          if (latest?.pending) {
            show(latest.locale);
            await latest.done;
            if (!active || selected) return;
            // Revert a rejected provisional choice to the best verified
            // preference immediately, without waiting for reconciliation.
            if (!latest.persisted)
              show(confirmedLocales.get(storage)?.saved ?? null);
            if (latest.persisted && latest === latestSaves.get(storage)) return;
            continue;
          }

          // Another catalogue can save while this storage read is pending.
          const readOrder = ++observationOrder;
          let saved: string | null;
          try {
            saved = await storage.getItem(preferenceKey);
          } catch {
            if (latest !== latestSaves.get(storage)) continue;
            if (active && !selected) {
              reportWarning("read");
              if (!active || selected) return;
              if (latest !== latestSaves.get(storage)) continue;
              const known = confirmedLocales.get(storage)?.saved;
              if (known !== undefined) show(known);
            }
            return;
          }
          if (!active || selected) return;
          // Even a superseded successful read is a verified observation, but
          // it must not replace a more recent confirmed write or disk read.
          const confirmed = rememberConfirmed(storage, saved, readOrder);
          if (latest !== latestSaves.get(storage)) continue;
          show(confirmed);
          return;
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
            rememberConfirmed(storage, locale, ++observationOrder);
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
