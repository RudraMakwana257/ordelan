# Disposable founder request queue

This preview is for the signed synthetic dispatch fixture only. It is not part
of the stock admin application. It lists pending requests for the single
fixture customer and slot. The request must still have admission capacity, be
before its stored confirmation cutoff, and have no existing offer.

With the disposable dispatch host running and its private session file and CA
in the fixture directory, start the loopback-only web preview:

```sh
NODE_EXTRA_CA_CERTS="$FIXTURE_DIR/ca.pem" node infrastructure/mobile/booking-preview/run-founder-queue-preview.mjs "$FIXTURE_DIR/dispatch-operator-session.json"
```

Open the printed loopback address on the same machine. The signed founder token
stays in the preview server, not in browser HTML. Select a pending request and
press **Send test offer** to use the existing intended-Partner dispatch route.
The browser never supplies the Partner ID, version, or retry key. If the result
is uncertain, retry the same request; a verified cutoff or availability conflict
instead prompts a refresh. Sending an offer does not confirm the booking. The
Customer confirmation still requires an accepted offer and committed reservation.

For focused code checks:

```sh
node --test infrastructure/mobile/booking-preview/{founder-queue-client,founder-queue-preview}.test.mjs
```

No stock app, deployed service, or production data is involved.
