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

Run this command in a private terminal on the same trusted machine; the runner
refuses a redirected terminal or a shared fixture directory. Open the printed
loopback address and enter the separately printed username and one-run access
code when prompted. The signed founder token stays in the preview server, not
in browser HTML. Select a pending request and
press **Send test offer** to use the existing intended-Partner dispatch route.
Only one live founder preview can own a fixture journal. Stop the old preview
before opening another for that fixture. A loopback port reserves ownership
until the preview and its in-flight work stop. The operating system releases
the port if the preview process exits. If another listener occupies the port,
free that port before reopening the same fixture. The saved offer record remains
available for recovery once the port is free.

The server selects the Partner and preserves the retry key. If the result
is uncertain, retry the same request. The preview remembers the selected booking
and version in a private file inside the same disposable fixture, so restarting
it does not turn an uncertain result into a blank list. No offer is sent on
restart: the authenticated founder must press retry. A verified cutoff or
availability conflict instead prompts a refresh. If the browser loses the
confirmed Send response, repeat the same form in the running preview or reopen
the preview in the same fixture. Both show the saved result without sending
again. Sending an offer does not confirm the
booking. Customer confirmation still requires an accepted offer and committed
reservation.

For focused code checks:

```sh
node --test infrastructure/mobile/booking-preview/{founder-queue-client,founder-queue-preview}.test.mjs
```

No stock app, deployed service, or production data is involved.
