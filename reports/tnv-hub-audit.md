# TNV Hub audit and changes

**What this repo does**

TNV Hub registers volunteers, runs interviews and events, and manages payments, donations, tasks, certificates and support. I assumed volunteers across 38 districts use the site at the same time, including bursts at event check-in. Vercel is configured for one region (bom1) and may serve requests on different instances. No production traffic figures were available.

## Must fix

1. **Membership proof and payment disagreed** ? Fixed in code, migration required ? server/supabase_bridge.js L633?657 and server/supabase/migrations/20261218000001_review_membership_payment.sql L1?67
   - **What this handles** A member submits a transaction reference or a screenshot. An admin reviews it.
   - **Problem** Submission attempted a paid insert before review. The insert included a column absent from the supplied schema and ignored failed responses. The offline registration path also issued receipts immediately.
   - **Fix** Registration stays unpaid. Hosted submission and review now use one database function. Approval updates the member, proof and payment together. It takes receipt numbers from the shared sequence, preserves numbers on reapproval and filters voided receipts from paid lookups.
   - **Impact** Without the migration, the new hosted payment calls will fail. Existing inconsistent records still need reconciliation against bank records.

2. **Concurrent edits could erase each other** ? Fixed for the main snapshot routes ? server/server.js L1647?1755, server/routes/donations.js L238?245, projects.js L221?230, phase1.js L54?75 and support.js L243?267
   - **What this handles** A snapshot is a saved copy of a whole list. Two people can read the same copy and edit different entries.
   - **Problem** The second save could overwrite the first. Mutable arrays also crossed requests.
   - **Fix** Each request works on its own copy. The database compares the version under a lock before saving. A stale write fails and the caller must reload and retry.
   - **Impact** Deploy all writers together. An older instance running the previous code can still overwrite a newer version. A request that saves several documents can still partially complete.

3. **Failed saves could appear successful** ? Fixed on the main snapshot routes ? server/supabase_bridge.js L1119?1205
   - **What this handles** The server keeps recent data in memory to avoid downloading it repeatedly.
   - **Problem** A rejected write was cached before the database confirmed it. A subsequent read could display values that vanished on restart.
   - **Fix** Cache successful saves only, keep cached data separate from callers and fail strict reads on storage errors. Local files use a temporary file and rename.
   - **Impact** Otherwise a user could leave the page believing a failed edit was saved.

4. **Supporting-member checkout still depends on one process** ? Open ? server/server.js L8305?8528 and L8550?8616
   - **What this handles** The separate TNV 365 order and gateway webhook flow.
   - **Problem** The order list, local member state and receipt counter live in memory. A callback handled on a different instance can miss the order or member.
   - **Fix needed** Store orders and gateway event identifiers in the shared database and settle them in one transaction. Verify the actual gateway contract and existing orders before switching this path.
   - **Impact** Keep this flow out of multi-instance production until it passes a cross-instance payment and refund test. The membership review migration does not cover gateway callbacks.

5. **Mail workers can deliver the same message twice** ? Open ? server/mail/mailer.js L188?214 and L230?253
   - **What this handles** Scheduled mail and daily delivery limits.
   - **Problem** Two workers can both read an unsent job, send it and then save separate copies of the log.
   - **Fix needed** Claim each delivery in shared storage before sending and use provider idempotency where available. The new lookup set removes repeated scans inside a batch only.
   - **Impact** Overlapping jobs may send duplicates or exceed the configured daily limit.

6. **Dashboard report downloads did not save a PDF** ? Fixed ? client/src/pages/Dashboard.jsx L624?649
   - **What this handles** An organiser downloads an event report.
   - **Problem** The caller passed three arguments to a function expecting one object and discarded its return value.
   - **Fix** Supply the event and report together, include participants, report retrieval errors and save the returned PDF.
   - **Impact** The old handler could finish with no file or an incomplete report.

7. **Session refresh could undo logout** ? Fixed ? client/src/lib/api.js L5?76 and server/server.js L6090
   - **What this handles** A request retries after a session expires.
   - **Problem** An old refresh response could restore a signed-out session. Network failures could also discard valid credentials.
   - **Fix** Check session identity, bound the refresh wait, distinguish temporary failure from expiry, and clean up cancellation listeners.
   - **Impact** A late response could change which account the browser uses.

8. **Certificate links could duplicate after restart** ? Fixed ? server/server.js L1713?1725
   - **What this handles** An admin imports the same attendee twice with different phone formatting.
   - **Problem** Reloading stored rows through the upload parser discarded normalized phone data.
   - **Fix** Restore saved records directly and reserve the importer for incoming uploads.
   - **Impact** Duplicate uploads could appear as new certificates.

## Should fix

9. **Admin and volunteer pages downloaded export libraries on entry** ? Fixed ? client/src/pages/Admin.jsx L48?58 and client/src/lib/eventReportPdf.js L7?10
   - **What this handles** Users open a dashboard without exporting a file.
   - **Problem** PDF, spreadsheet and ZIP code loaded up front.
   - **Fix** Load export libraries on use and large admin panels on selection. The admin JavaScript file fell from 1,156,564 to 341,039 bytes, about 71% smaller.
   - **Impact** This saves initial transfer and parsing. The first export still downloads the relevant library. These are file sizes, not page timings.

10. **Background refresh multiplied database reads** ? Fixed ? client/src/lib/usePolling.js L10?32 and server/supabase_bridge.js L1139?1166
    - **What this handles** Users refocus a tab during a refresh.
    - **Problem** Focus, visibility and timer callbacks could overlap. Concurrent server requests repeated the same database fetch.
    - **Fix** Skip overlapping polls, return the actual work from callbacks and share an in-flight snapshot fetch within each instance. Load support attachments only when needed.
    - **Impact** In a mocked test, 50 concurrent reads required one version lookup and one data download. This is not a live throughput measurement.

11. **The default test command missed most workflows** ? Fixed ? scripts/test.js L1?55 and server/test
    - **What this handles** A developer runs npm test from a clean checkout.
    - **Problem** One suite ran and expected a server already listening. Several other suites assumed retired forms or payment rules.
    - **Fix** Run 53 distinct suites with isolated data. Merge overlapping donation checks, update old fixtures, and test the actual client request code and PDF output.
    - **Impact** The old command missed regressions and could target a running development server.

12. **The homepage redrew every 50 milliseconds** ? Fixed ? client/src/components/HeroSlideshow.jsx L29?119
    - **What this handles** The homepage cycles through five photos.
    - **Problem** The progress bar updated React state 20 times a second and all five image elements were mounted immediately.
    - **Fix** Animate the bar in CSS, schedule one slide change, defer adjacent images until the first loads, and provide pause and play controls.
    - **Impact** This reduces rendering work and early image competition on mobile.

13. **Request limits are local to an instance** ? Open ? server/routes/support.js L35 and L86?104, server/server.js L113?130
    - **What this handles** Short bursts of requests from one account.
    - **Problem** Separate workers count independently. Old map keys also remain in long-lived processes.
    - **Fix needed** Use a shared expiring counter or enforce limits at the hosting layer. Confirm production routing and thresholds before enabling it.
    - **Impact** The total accepted rate can vary with the number of workers.

## Rollout and evidence

1. Test the migration on a staging copy of Supabase. Check for existing duplicate transaction references, inconsistent paid flags and receipt numbers ahead of the sequence. The migration does not rewrite historical records.
2. Apply server/supabase/migrations/20261218000001_review_membership_payment.sql before deploying the new API. Fresh installations also include the functions in setup-all.sql. Avoid overlapping old and new writers.
3. Verify two simultaneous edits, receipt creation and reversal, and retry behaviour on staging. Run the gateway and mail flows with real test-provider accounts before enabling them across workers.
4. Measure median and 95th-percentile API latency, database traffic, conflicts and error rates under a representative event check-in burst. No load balancer or region change was made.

**Verified locally**

The production client build and 53 offline suites passed. PostgreSQL checks ran using PGlite, the repository payments migration and minimal profile and audit tables. They covered duplicate references, approval, rejection, reapproval and stale writes. The SQL check is in server/test/payment_storage.sql. It needs disposable fixtures and is separate from npm test.

Agent-browser with Edge checked 390 px homepage, registration entry and event page widths, slideshow navigation, empty login validation, local admin login, event and task panels, active certificates, and sign-out back to login. No page errors were reported. Browser tests used local demo data.

**Verdict**

The tested local paths pass. Hosted rollout needs the migration and staging validation. Supporting-member gateway settlement and mail delivery remain the highest multi-instance risks.

**Lean**

The changes reuse existing libraries and add no runtime dependency. The legacy donation test entry forwards to the consolidated suite.

**Not checked**

No live Supabase, deployment, real mail or payment provider, production load test, full accessibility review, penetration testing or external dependency advisory scan. Review concentrated on the active React and Node paths. Historical migrations, alternate Edge Functions, every admin form and every generated document were not reviewed line by line.
