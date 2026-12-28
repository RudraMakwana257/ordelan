import { OfferNoLongerOpen, OfferReadDenied } from "./offer-client.ts";
import type { Offer, OfferClient, OfferReceipt } from "./offer-client.ts";

export type OfferState =
  | { kind: "loading" | "empty" | "unavailable" | "denied" | "closed" }
  | { kind: "open" | "sending" | "uncertain"; offer: Offer }
  | { kind: "accepted"; offer: Offer; receipt: OfferReceipt };

export function createOfferFlow(
  client: OfferClient,
  keyPrefix: string,
  notify: (state: OfferState) => void,
) {
  if (!/^[A-Za-z0-9_-]{16,48}$/.test(keyPrefix))
    throw new Error("Invalid disposable acceptance key");
  let state: OfferState = { kind: "loading" };
  let busy = false;
  let disposed = false;
  let intent: { offer: Offer; key: string } | undefined;
  function set(next: OfferState) {
    if (disposed) return;
    state = next;
    notify(next);
  }

  async function refresh() {
    if (disposed || busy || intent || state.kind === "accepted") return;
    busy = true;
    set({ kind: "loading" });
    try {
      const offer = await client.list();
      set(offer ? { kind: "open", offer } : { kind: "empty" });
    } catch (error) {
      set({
        kind: error instanceof OfferReadDenied ? "denied" : "unavailable",
      });
    } finally {
      busy = false;
    }
  }

  async function submit(displayed: OfferState) {
    if (
      disposed ||
      busy ||
      // A delayed tap must not act on an inbox or retry state the user did not see.
      state !== displayed ||
      (state.kind !== "open" && state.kind !== "uncertain")
    )
      return;
    const { offer } = state;
    intent ??= { offer, key: keyPrefix + "-" + offer.id + "-" + offer.version };
    const command = intent;
    busy = true;
    set({ kind: "sending", offer: command.offer });
    try {
      const receipt = await client.accept(command.offer, command.key);
      intent = undefined;
      set({ kind: "accepted", offer: command.offer, receipt });
    } catch (error) {
      if (error instanceof OfferNoLongerOpen) {
        intent = undefined;
        set({ kind: "closed" });
      } else {
        // A timeout, wrong session, or malformed result cannot cancel a write.
        // Do not refresh over this state or invent a different acceptance key.
        set({ kind: "uncertain", offer: command.offer });
      }
    } finally {
      busy = false;
    }
  }

  return {
    refresh,
    submit,
    dispose() {
      disposed = true;
      intent = undefined;
    },
  };
}
