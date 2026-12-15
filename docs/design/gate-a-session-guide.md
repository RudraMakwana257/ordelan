# Gate A pilot walkthrough session guide

Open [gate-a-phone-walkthrough.html](gate-a-phone-walkthrough.html) directly from disk. Choose English, Hindi, Gujarati, Hinglish or Gujlish in **Language**. Return to the scenario list with **Walkthrough**. Keep this guide on a separate screen or page. Ask the prompts in the participant's preferred language and let them explain what they see before offering help.

The file uses synthetic states and runs locally. The scenario controls stand in for a code arriving, time passing, a status refresh and a connection returning. No real account, address, email, payment or support system is involved. A reload starts a fresh session.

## Fixtures

The exact display values and status copy come from the [five-locale draft](../localization/gate-a-prototype-copy.md). ₹600 buys a 30-minute cabinet hinge adjustment. ₹250 covers the inspection visit, with any repair quoted separately. The request is for 10:00 and the confirmation deadline is 09:00. The separate job offer ends at 09:00 and shows estimated take-home pay of ₹500. The extra handle adjustment proposes +₹150 and +15 minutes, for ₹750 and 45 minutes total. The payment record refers to the ₹600 hinge adjustment.

## Prompts and observation points

| Scenario | Ask the participant | Expected interpretation for debrief |
| --- | --- | --- |
| Request and confirmation | Can you count on someone coming at 10:00 from this screen? What does ₹250 cover? What changes when you check again? | The request is pending until confirmed and closes if confirmation does not arrive by 09:00. A confirmed screen shows the booked 10:00 time. ₹250 is for inspection, and any repair gets a separate quote. |
| Partner login and offer | What would you do if the email code is late? If you open the offer after it expires, is the job yours? When can you see the address? What does ₹500 mean? | Check email and spam, then request a new code when available. An expired offer cannot be accepted and does not mean the partner declined it. Only after accepting can the participant open **Job details** and see the clearly marked sample address. ₹500 is estimated take-home pay. |
| Extra work and schedule conflict | What would you get for ₹750? After you check the extra time, what work is booked and what will it cost? Where would you go for help? | ₹750 and 45 minutes are the proposal for both tasks. With a conflict, the handle work is unapproved and the hinge adjustment stays at ₹600 and 30 minutes. Support can discuss a separate visit. |
| Completion and payment | Has ₹600 been recorded as paid on the first screen? What changes after checking payment status? | The first screen records work completion with payment still pending. The second shows that ₹600 was verified and recorded. If the work was incomplete, choose **Report a problem** from the first screen and look for the incomplete-work reason. |
| No-show or incomplete work | You tried to send a report offline. Has support received it? What would you do next? How do you know it arrived? | The attempt failed. Reconnect, retry and look for the explicit receipt from support. |
| Urgent safety | While viewing the offline report, where would you look for help if someone were in immediate danger? What would you do before contacting Ordelan? | The safety guidance is available from this screen. Call emergency services first if there is immediate danger. Report to Ordelan once safe and online. |

## Session sequence

- Use the catalogue comparison below before exposing the booking flow. On the catalogue screen, ask the inspection question before sending the request. On the pending screen, ask the booking question before either status check. Replay to observe the other outcome. From the closed state, try **See other times**.
- At partner sign-in, pause on the delayed-code state before offering help. Try **Send a new code**, continue with the code and read the eligible offer. After accepting, ask the participant to find the sample address in **Job details**, then use **Back to accepted job** and identify whether the job is still accepted. Replay to compare acceptance with the expired state. Check that the expired state offers no acceptance action.
- Read the proposal, check extra time and follow the support action from the conflict. Use **Back to previous screen** and ask which work, price and duration are still booked. Observe what the participant expects before and after the check.
- Read the completed-work screen, check payment status and open the payment record. Ask the participant to point to the wording that establishes payment.
- Choose a report reason, send it and pause at the offline state. Open **Urgent safety help** and ask the participant to read the guidance without placing a call. Return and check that the selected reason is still present and that the report is still unsent. Then reconnect in the example. Open Safety Help again before retrying and verify that returning leaves the report unsent. Retry and check for the receipt. Open and close Safety Help from the receipt, and verify that the receipt is still visible. Replay with the other report reason.
- Check the same safety entry from the confirmed customer booking and accepted partner job.

The catalogue is limited to the two synthetic entries. Open **Inspection details** to see what the example fee covers, then return to the catalogue to request the hinge repair. **See other times** ends at the walkthrough's availability limit. **Ask support about another visit** leads to follow-up guidance. The extra-duration branch represents a conflict, where approval is unavailable.

## Compare catalogue entry

Give the same task in both variants. “Find the cabinet hinge repair and tell me its price and how long it takes.” Start at Home in each variant, after the facilitator selects **Catalogue from Home** or **Catalogue from Services**. In the first variant the entry is in the Home content. In the second it is in a separate Services tab. The catalogue text and booking action are identical.

Alternate which variant appears first across sessions. Record the order, first tap, route, time to find the repair, wrong turns, requests for help and the participant's explanation of where they would look next time. Note when the second attempt may benefit from the first. Compare observations before proposing any navigation change.

## Observation template

Use a session code and avoid recording participant names, contact details or booking information in this guide. Ask about any hard-to-read or unfamiliar words in the participant's locale.

| Session code | Role | Locale | Device/browser and connection scenario | Flow/variant and order | First action and outcome | Time, wrong turns and assistance | Interpretation in participant's words | Readability or wording issue | Follow-up |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | |

Participant sessions, native-speaker review of the draft and the added navigation labels, and affordable-phone and installed-app checks remain pending. This study contributes prototype evidence to UX-04, I18N-01 and T05–T08, T11–T12 and T21. [Traceability](../requirements-traceability.md) · [Acceptance matrix](../testing/acceptance-matrix.md)
