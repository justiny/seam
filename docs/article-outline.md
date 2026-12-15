# Article outline

Date: 2026-12-15
Phase: P23
Status: drafted by Claude from the pilot report and ADRs 0023 to 0028. Justin reviewed it on 2026-12-15 and keeps it as a first draft to work from. The demo's live run of 2026-12-15 is filled in.

Every claim below names where its evidence is. Nothing here is new evidence.

## Working title

"Scripts measure, a model drafts, people decide": what happened when a design contract was made checkable.

## Who it is for

People who own a design system or a product's front end, and who are being told that agents will soon write the code. The question they bring: if an agent changes the code, how does anyone know the result is still what design and engineering agreed?

## Thesis

Design and code drift apart because the agreement between them lives in people's heads and in pictures. Seam writes the agreement down as a contract of checkable requirements, signed by named people. Then three kinds of work stay apart:

- **Scripts measure.** Only a script says what the product does.
- **A model drafts.** It proposes a requirement or a code change. It holds no credentials and decides nothing.
- **People decide.** A contract changes only when named people sign.

The experiment asked whether that split holds up when an agent is in the loop. On one small component, it did. The interesting results are where it nearly did not.

## The story the article opens with

The demo, `demo/run.sh`, told as a sequence a reader can picture:

1. A person types one sentence: the choose button is at least 48 pixels wide and 48 pixels tall.
2. A model turns it into one change to the contract. A bot opens a pull request.
3. The person signs it.
4. The next scan of the deployed site opens a finding: the button is 44 pixels tall.
5. A coding agent changes one line. A bot opens a pull request.
6. The person approves it, because no signed rule covers that kind of change.
7. The next scan passes, and only then does the finding read verified.

### The live run, 2026-12-15

It ran once on the live repo, from the sentence to a verified finding, with no step repeated. The transcript is `demo/run-2026-12-15.txt`.

| Step | Evidence | Clock |
| --- | --- | --- |
| Intent stated | `seam-intent` workflow | 0:06 |
| The bot proposes the requirement: 44 by 44 becomes 48 by 48 | [pull request 53](https://github.com/justiny/seam/pull/53) | 1:04 |
| The scan check passes, listing the requirement as ahead of the code | pull request 53's checks | 1:40 |
| Justin signs; the script merges | "Every group is signed for contract plan-card." | about 7:00 |
| The deployed scan opens two findings, 286x44 and 308x44 | `npx seam findings` | 8:07 |
| The agent's fix: `min-width` and `min-height` to 48px | [pull request 54](https://github.com/justiny/seam/pull/54) | about 9:10 |
| No rule covers it, so the check asks for a person | "Waiting for an approval from justiny." | 10:35 |
| Justin approves; the script merges | "seam-bot is a machine account, and justiny approved its code change." | about 31:45 |
| The deployed scan passes; both findings read verified | `npx seam findings` | 33:06 |

**It did not meet the five-minute goal.** The whole run took 33 minutes 9 seconds. About 25 minutes of that was waiting for the two signatures. The machine's share was just under 8 minutes, most of it two deploys and four sets of checks. A recording has to be cut down, as planned.

What the run showed that the trial did not:

- **Most of the signature wait was a misunderstanding about who signs.** Twice Justin replied "go with your recommendation" to "sign this", and Claude declined to sign for him. The rule held. It also cost twenty minutes, and it is review friction of a kind the pilot never measured.
- **The agent's fix varied.** The local trial changed one line, the height. The live run changed two, the height and a width that was already passing.
- **The general check was red on `main` for about 25 minutes**, between the two merges, as ADR 0028 said it would be.
- **This was the first contract-only pull request through the new gate on GitHub**, and the first time a person's approval was required on an agent's code and given.

## What worked

1. **Two checks told two stories about the same padding.** A changed value was caught by the rendered check. A token swapped for an equal literal was caught by the binding check only. A screenshot comparison would miss the second and a lint rule would miss the first. *Pilot report, cases 2 and 3.*
2. **A finding closed only when a later scan of the deployed build passed.** A merge alone closed nothing. *Pilot report, case 7.*
3. **A scenario that could not run was reported as not checked, never as a pass.** The gate blocked with zero failures. *Pilot report, case 5.*
4. **The history survived deleting the app's database.** Decisions live in signed files and evidence in kept scans. *Pilot report, case 8.*
5. **No false alarms in the hosted scans.** 160 observations over ten scans, none without a cause. *Pilot report, "False alarms". The limits of that claim are in the next section.*
6. **The model steps were contained by construction, not by instruction.** Each ran in a job with the model's sign-in and no GitHub credential, and a second job with no model checked its output as untrusted data. The coding agent could not read or write outside a copy of one commit. *ADRs 0023 and 0026.*
7. **A sentence became a signed, enforced requirement.** "No card lists more than five features" was drafted, signed in Seam's screen, merged, and enforced by the next deployed scan. *ADR 0025.*
8. **An agent fixed a real finding and the scan judged it.** About twenty minutes from the fault's merge to a verified finding. *ADR 0026.*
9. **A person signed a rule once, and the bot acted under it.** The bot merged its own one-line fix with nobody signing that pull request. The ledger names the rule and who signed it, read from the signed file and not from the bot's own message. *ADR 0027.*

## What did not work, or only just

These are the part of the article worth the reader's time.

0. **The demo took 33 minutes, not five.** See the live run above. The people were the slow part, and one of the two waits was an agent correctly refusing to sign.
1. **The loop could not run in the order it is described in.** A signed requirement the code did not yet meet was blocked by Seam's own scan check. The gate could not tell "the code broke the contract" from "the contract moved ahead of the code". It took a change to the gate to make intent-first possible, found only when the demo was planned. *ADR 0028.*
   The fix had a cost of its own, seen the same day. While the contract is ahead, `main` fails its own scan. An unrelated pull request cut in that window failed two checks until its branch was updated. *ADR 0028, limits.*
2. **Nothing required a signature on an agent's code.** The delegation phase was designed to waive a gate that did not exist. The agent's first live fix merged with no one signing. *ADR 0027, context.*
3. **The first delegation rule had a hole, found in review an hour after it went live.** It would have let the bot merge a change to a property no check measured. One pull request merged under the rule in that hour, and it was a measured one. *ADR 0027, follow-up review.*
4. **"Bot" meant two things.** The machine account was an ordinary user to GitHub, so the rule that a bot signs for nothing never applied to it. *Pilot report, item 15. ADR 0027.*
5. **Tests kept pinning the signed files.** Three separate times a real contract change broke tests that assumed the contract's current values. Once it was a test written to guard against exactly that. *Pilot report, item 13. ADRs 0027 and 0028.*
6. **A model reads its surroundings.** A pull request titled "live check" changed the model's answer. Anyone who can write a commit message can lean on a draft. *Pilot report, item 12.*
7. **The agent once wrote a fix that looked right and failed the check.** It added a fallback value beside the token. The check caught it, and one sentence in the prompt removed it. *ADR 0026.*
8. **One finding, one requirement was too narrow.** The right contract change in one run touched two requirements, and a draft may change only one. *Pilot report, item 8.*
9. **Anyone with push access can still forge a green signature status and merge by hand.** The bot's merge ignores the posted status. A person's merge does not. Closing that is a GitHub setting. *ADR 0027, "Forged statuses".*

## What the experiment did not test

Said plainly, near the top of this section in the article.

1. **A component Seam did not grow up with.** Justin decided no outside pilot runs before the article. The fixture is small, static and built for the purpose. It cannot produce a false alarm it was not designed to produce.
2. **More than one person.** One person is the author, every owner group and the reviewer. Review friction was never measured. The signing rules have never met a second side.
3. **Repeat counts.** Most live results are one run, the demo included. The intent step passed 24 of 24 over three runs of eight cases. The coding agent's four cases passed 3 of 4, then 4 of 4 after a prompt change, one run each.
4. **Revoking a rule, live.** It passes in tests only.
5. **Anything that moves.** No animation, no network data, no late fonts.

## What it cost to set up

Not hours, because an agent built both Seam and the fixture. What a repo needs before its first useful finding: a contract, a scenario list, markers in the component's markup, a tokens file, the workflows and branch protection. **The markers are the real cost**: a change to product code, made for Seam's benefit, in every component under contract. *Pilot report, "Setup effort".*

## What I would change next

1. Run it on a component from a real product, with a second owner.
2. Let a draft change more than one requirement when they move together.
3. Keep a record of a declined draft and its reason.
4. Give the standing "needs a person" line an owner and a due date.

## The closing argument

The split held, and the reason is not that the model behaved. Every time something nearly went wrong, the fix was to move a decision out of prose and into a script or a signature. The gate that blocked the wrong thing, the rule with a hole, the bot that was not a bot: each was a place where the system's own words and its checks disagreed. That is the same problem Seam exists to find in a product. The honest claim is small: on one component, with one person, an agent carried an intent through to verified code while every decision stayed with a named person.

## Evidence index

| Claim | Where |
| --- | --- |
| The eight acceptance cases | `docs/pilot-report.md` |
| The model step and its isolation | `docs/adr/0023-model-step.md` |
| Intent to contract, and its live run | `docs/adr/0025-intent-to-contract.md` |
| Contract to code, and its live run | `docs/adr/0026-contract-to-code.md` |
| Delegation rules, the live run and the follow-up review | `docs/adr/0027-delegation-rules.md` |
| A contract ahead of the code | `docs/adr/0028-contract-ahead-of-code.md` |
| Every scan | the `seam-bundles` branch |
