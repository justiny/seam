# Northline Finance · Payment reconciliation

A practice batch with four invoices and twelve incoming payments, built with IBM Carbon React. All records are fictional. The app has no bank connection, sign-in, analytics or shared history. Reloading clears your session.

From the repository root with Node 26 and npm 11.19 or newer, run `npm ci` and then `npm run pilot`. Open [the local workspace](http://127.0.0.1:4174/). The offline bundle also works directly from its extracted `index.html`.

## Try the hosted Carbon pilot

Open [the review](https://seam-demo.pages.dev/pilot/) to see the request, inspect the scan and try the two practice layouts. Open [Compare responses](https://seam-demo.pages.dev/pilot/compare/) and choose **Try a fictional pair** to explore a disagreement. In [Follow-through](https://seam-demo.pages.dev/pilot/follow-through/), choose **Try the fictional follow-up** to see what happened after the trial.

Two people can also download independent responses to the same hosted scan, then select both files on one device. The browser reads these files locally. The site saves no shared history. Download your work before leaving the page. The [Seam demo](https://seam-demo.pages.dev/) is the site's main page.

## Try it before reading the implementation

1. Find the payment for Atlas Supply North. Check what distinguishes it from the others for the same amount. Click a row or tab to the payer and press Enter.
2. Switch between Standard and Compact. Does the same evidence remain visible? Try a narrow window. Decide whether to match or hold the transfer.
3. For Keystone Freight, compare the two payments. If you hold one, leave a note that would help a colleague resolve the question.
4. Finish the batch, inspect the history and undo the last action. Reset to try the other layout first.

The invoice queue advances in order. A match requires agreement on payer, reference and amount. Even when all three agree, you can hold the transfer. Both actions reserve it for that invoice. Undo works back through the batch in reverse order. Eight other payments can remain when all four invoices have been reviewed.

## Bring the decision back to the team

Operations wants more transfers visible. Finance controls wants reviewers to catch similar names and incomplete references. An agent can deliver a denser table exactly as requested while missing the second priority.

Ask each reviewer which details they used, which ones they nearly missed and where they would allow Compact. Keep their reasons separate. Switching density here only changes this view. Revision 1 keeps Standard as the starting layout. Adopting Compact requires a separate decision.

[Selection and measurements](../../docs/adr/0047-reference-system.md) · [Scope and screenshots](../../docs/adr/0048-reconciliation.md)

## Review the agreement

Read the [pilot terms and decision checklist](../../.seam/pilots/reconciliation/README.md) after trying the batch. Open the same starting state in [Standard](http://127.0.0.1:4174/?fixture=payments-standard) or [Compact](http://127.0.0.1:4174/?fixture=payments-compact). Reset returns to that link’s starting density. The ordinary URL starts in Standard.

## Compare the evidence

From a clean commit, run `npx playwright install --only-shell chromium` once, then `npm run pilot:scan`. The command builds and serves its own temporary copy on loopback. Open the printed Markdown path in `reconciliation-evidence/`. Keep the matching JSON bundle and any failure screenshots beside it. These files stay local and separate from checkout history.

Start with the full rows at each width. Then check the actual target sizes, accessible name and initial axe results. A zero exit code means the automated checks passed and the comparison ran. It leaves five requirements for people. Missing coverage, failed automated checks or an unavailable row count produce a nonzero exit. A setup error can prevent a report from being written.

Ask one colleague to compare the Atlas payments by keyboard and another to try holding the missing reference. Switch roles. Would either person limit Compact to desktop, keep Standard everywhere or defer the choice? Record the reasons separately in the proposal, including what might change each person's mind. No response is submitted by this command.

[How the evidence is collected](../../docs/adr/0050-reconciliation-evidence.md)

## Review the decision together

Run `npm run pilot:review` from a clean commit after the Chromium setup above. Open the printed `index.html` directly. To give a colleague the same evidence, share the entire generated review folder. The two GitHub source links need a connection. Everything else runs offline.

1. Read the request from Operations and the concern from Finance Controls. Check how many complete rows fit on desktop and phone. Expand the scan to see the actual results and manual requirements.
2. Open **Try Standard** and **Try Compact** in turn. Both start a fresh batch from the scanned build in another tab. Try matching INV-1048 by keyboard. Compare the distinguishing details with a colleague.
3. Choose **Try a response**. Explain your recommendation and any disagreement in your own words. Follow-up stays unassigned unless you volunteer. Preview and edit, then download the JSON before reloading. Keep each person's file separate and compare the run IDs before discussing the responses.

A response contains the name or alias and notes you enter. Share it deliberately. This exercise records no GitHub review, owner approval, manual attestation or production change. The app does not collect participants’ answers. See [the scope and screenshots](../../docs/adr/0051-decision-experience.md).

## Compare two responses

**Trying this alone?** In the extracted review folder, open `index.html`, choose **Compare responses** and then **Try a fictional pair**. Sam wants to reduce scrolling. Rae worries about similar transfers. Try drafting a third option, then dispute one detail. The exported example is labeled fictional.

For a two-person walkthrough, run `npm run pilot:review` **once**. Give both people copies of that folder. Two builds from the same commit have different run IDs.

1. Review separately. Each person can expand **What shaped your recommendation?** to record a priority, evidence and uncertainty. Download your individual response before seeing the other person's. Use distinct aliases.
2. On one device, open **Compare responses**. Select both response JSON files together in the file picker. Use only files the participants agree to share. The comparison opens after both files match the local review. Reload to start over.
3. Read both accounts. Discuss where your priorities overlap or conflict. Write a joint proposal or a reasoned deferral. Identify the scope, tradeoff, people affected and trigger for reconsideration.
4. Pass the device to each named participant. Each can confirm the account while retaining a personal objection or dispute its accuracy. Accept follow-up only for yourself. Revising the discussion requires fresh responses from both people.
5. Download the discussion record before closing the tab. It includes the initial responses, superseded drafts, recorded objections and any accepted tasks. Keep it with the review folder. The file is readable JSON. It cannot be reimported as an individual recommendation.

Names, times and accounts are self-reported. Anyone with the device could act as either person. This walkthrough depends on participants taking turns. No identity check, upload, automatic synthesis or agreement change occurs. [Design notes and screenshots](../../docs/adr/0052-shared-deliberation.md)

## Follow through after a decision

Run `npm run pilot:review` from a clean checkout, then open the printed `index.html` and choose **Follow-through**. You can start with **Try the fictional follow-up**. Sam reports enabling a desktop trial. Rae reports a wrong selection that someone corrected before confirming. Should they stop the trial, change it or collect more evidence first?

1. Open a downloaded V4.6 discussion record or an existing history JSON file. A single person's recommendation belongs in **Compare responses**. The history accepts an earlier scan and displays the measurements recorded then. Keep the old folder for the raw scan and practice app.
2. Expand **Original request, evidence and both accounts**. Check what each person disputed and which tasks they actually accepted. A passed scan leaves payment accuracy unknown.
3. Choose **Add an update**. Record an implementation report, an outcome or a reason to revisit the decision. To take on a task, choose your own name and **Accept follow-up**. Only that name can report completion, add task evidence or reopen the task.
4. Record a later human decision with **Reaffirm**, **Revise**, **Reverse** or **Defer**. Include scope, reason, tradeoff and a fresh trigger. This records one participant’s account. It cannot sign for a colleague or change the agreement.
5. **Download history** after adding entries. Reopen that file to continue. Reloading loses unsaved entries. Keep one shared copy in sequence because the pilot cannot merge parallel edits.

The downloaded file includes both people's words, earlier drafts, names and evidence references. Keep it private unless everyone agrees to share it. The client checks consistency, but an exported file can be altered outside the app. [Design and screenshots](../../docs/adr/0053-follow-through.md)
