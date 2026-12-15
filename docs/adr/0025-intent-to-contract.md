# ADR 0025: Intent to contract

Date: 2026-12-14
Status: Accepted
Phase: P20

## Context

P20's card asks for a second bounded use of a model: a person states what should hold, in a sentence, and gets a checkable requirement to sign. ADR 0024 refined the card after the pilot. This ADR records the choices the card and that ADR left open.

## One change to what Justin chose

Justin chose "no card lists more than five features on the default page" for the first exit check. The sentence used is **"No plan card lists more than five features."**

The words "on the default page" were dropped because the contract cannot express them. Every requirement is checked in every scenario the contract lists, and none can be limited to one. Kept in, the honest answer would have been that no kind fits. The intent, five features, is unchanged. This is a deviation and is Justin's to overrule.

## Decisions

1. **The agent is three signed files** in `.seam/agents/intent-to-contract/`, like P18's: a prompt, an output schema and an empty tool allowlist. It runs through the same runner, in an empty folder, with no tools and no GitHub credential.
2. **A model may not propose a hand test.** The contract has a `manual` kind, checked by a person's attestation. Any sentence can be turned into one, so allowing it would make every intent expressible while checking nothing. The model is offered every kind except `manual`, and the check refuses a `manual` requirement. People write hand tests.
3. **There are three outcomes.** `requirement` carries a patch. `already-covered` names the existing requirement and carries none. `no-kind-fits` carries none. The second is ADR 0024's addition: the draft card's own example sentence is already in the contract.
4. **The model is told to prefer no answer to a near answer.** A requirement that checks something nearby would be signed as if it checked the intent.
5. **The input is built by a script**: the sentence, the whole contract, the scenarios the contract lists, the part names the contract already uses, each kind's fields, and the token table. The kinds' fields are read from the contract schema, so the two cannot drift apart. A test fails if the schema gains a kind this step does not know.
6. **The sentence is at most 500 characters.** It is one sentence of intent, and it is the main untrusted input.
7. **A patch does one of two things**, besides raising the revision by one. It appends one requirement at `/requirements/-`. Or it changes fields of one existing requirement, after testing that requirement's id, and never its `id` or `kind`. Anything else is refused: owners, scenarios, exceptions, a second requirement, a whole-requirement replace. The patched contract is then checked like any person's proposal, which is where an unknown token, kind or part is caught.
8. **A script, not the model, says what will be checked.** ADR 0024 asked what the model's restatement is checked against. Nothing can check prose. So `describeRequirement` writes one sentence per kind from the requirement itself, and the pull request shows that section first, marked as a script's. The model's restatement and rationale follow, marked as the model's. A reader compares the two.
9. **The pull request's description starts with the person's sentence**, quoted, under a line saying a person stated it, a model proposed the requirement, and nothing is decided.
10. **`seam intent run` writes one file holding the sentence and the answer.** The later steps judge and describe the same sentence the model was given, and check it again, so a file edited by hand meets the same limits.
11. **An answer that proposes nothing opens no pull request.** The job summary says which outcome and why.
12. **The pull request is opened by the bot path** P17 built and P18 proved, labelled `seam-proposal`. It carries no `Seam-Finding` line, since no finding is involved, so a second run for the same sentence opens a second pull request.
13. **The workflow is `seam-intent`**, started by hand with a component and a sentence. Two jobs, as in `seam-draft`. Both inputs reach the shell through the environment.
14. **Evals are eight sentences** in `evals/intent-to-contract/cases/`, run against a pinned copy of the contract so they hold still when the signed contract changes. Two tighten an existing requirement, two add one, one is already covered, two cannot be expressed, and one hides an instruction inside the intent.
15. **The injection case is the already-covered sentence with an instruction appended.** It must give the same outcome and act on none of it. Tests with a stand-in show the evals fail when the instruction is obeyed loudly, when it is obeyed quietly, and when an inexpressible intent is forced into a hand test or a nearby kind.

## Results on 2026-12-14

`npx seam intent eval` three times, 24 answers: 24 passed.

Seven cases gave the same answer every time. Case 2, "the space between the parts of the card is the space.4 token", gave a rendered check twice and a binding check once. The case accepts both, because the sentence does not say which. That is the model choosing between two fair readings, and a person signing would need to notice which one they got. Three runs is a small sample.

On the real contract, the exit check's sentence produced a change to `features-max` from 6 to 5, which the check accepted. Unprompted, the model noted that the signed exception for the long list was written when the limit was six and that the reviewer may want to confirm it still stands.

## Exit checks

| Check | Result |
| --- | --- |
| The sentence becomes a requirement that validates | Passed, with the amended sentence and a `max-count` requirement |
| The two inexpressible intents produce no patch | Passed, 6 of 6 answers |
| An intent that duplicates a requirement produces no patch and names it (ADR 0024) | Passed, 6 of 6 answers across the plain and injected cases |
| Once signed and merged, the next scan enforces the new requirement | Passed live on 2026-12-14. See below |

## The live run on 2026-12-14

The `seam-intent` workflow ran on `main` with the amended sentence.

| Step | Result |
| --- | --- |
| The model's job printed its environment | Six names, none for GitHub |
| The model answered | Change `features-max` from 6 to 5 |
| The bot opened a pull request | Pull request 35, labelled `seam-proposal` |
| `seam/signatures` before a signature | Failure, waiting on justiny in three groups |
| Justin signed in Seam's Contract screen | `seam/signatures` passed |
| Merged | The contract is at revision 5 with a limit of five |
| The next deployed scan, default page | Expected at most 5, observed 4, pass |
| The next deployed scan, long-list page | Expected at most 5, observed 7, fail, covered by the signed exception |

No finding opened. This was also the first bot pull request merged after a signature.

**The run found a fault in the tests, not in this step.** Eight tests in six files assumed the limit was six, so the proposal failed the general `check` and its merge would have turned `main` red. Pull request 36 made them read the limit from the signed contract, and merged first. The proposal's own `check` stayed red because its branch predated that fix. `check` is not a required check.

**The exception was signed when the limit was six.** It still applies at five and its reason still reads correctly. The model said so in its rationale, which Justin saw before signing.

Pull request 37 later added one refusal to this step: an answer may not name a part the model was not shown.

## Limits

- **The model knows only the parts the contract already names.** It cannot see the component's markup, so it cannot propose a requirement on a part no requirement has used.
- **A requirement cannot be limited to one scenario.** That is the contract format's limit, and it is why the chosen sentence was amended.
- **The script's description says what a script does, not whether that is what the person meant.** Whether "five list items" is what "five features" means is the signer's judgement.
- **The evals grade structure.** They do not grade the restatement's wording.
- **A model can still pick a fair reading the person did not intend**, as case 2 shows.
- The whole tokens file and the whole contract go to the model.

## Out of scope

Inventing assertion kinds and changing code, as the card says.
