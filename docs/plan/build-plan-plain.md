# Build plan, plain language

This tab explains the same plan as the technical tab, for a reader who does not write code.

## What Seam is

Seam helps designers and developers keep a product matching what they agreed to build.

Today a design gets approved and the code gets written. Then the two slowly move apart. A spacing changes here, a button shrinks there, and nobody notices until much later. When someone does notice, nobody remembers who decided what.

Seam does three things about that. It writes the agreement down. It checks the real product against the agreement. It keeps a record of every decision and who made it.

Seam is an experiment. The aim is to learn whether this helps, on one small piece of one product.

Design tools keep getting better at turning a design into code. Seam looks at what is left once they succeed. People still have to agree on what is right, and someone has to know the product still matches. AI now does much of the making, so the valuable skill is judgment. Seam gives that judgment a place to be written down and checked.

The hoped-for result is a working demo and an article about what was learned.

## How it works

1. **The agreement.** For one piece of the screen, such as a pricing card, the team writes a short list of rules. The spacing is this much. The button is at least this big. The list never shows more than six lines. People approve the list by name.
2. **The check.** A program opens the real product and measures it against each rule. It measures and compares. It does not guess.
3. **The record.** Every check leaves a dated record of what passed, what failed and what could not be checked. Records are kept and never rewritten.
4. **The decision.** When a rule fails, a person chooses what happens. Fix the product, change the agreement, or allow an exception with a reason. The problem counts as solved only after a new check confirms it.
5. **The assistant.** An AI can read a failure and draft a suggestion for a person to consider. It cannot approve anything.

In short: programs measure, the AI drafts, and people decide.

## The 20 steps

The first version is 20 small steps in six stages. Four more steps follow it. Each step has one purpose and a clear test for when it is done. The numbers match the technical tab.

### Stage 1: Lay the groundwork

| Step | What happens | Done when |
| --- | --- | --- |
| 0. Practice app | Build a tiny sample product with one pricing card. Plant one deliberate mistake in its spacing. | The sample runs and can say which version it is. |
| 1. Workshop | Set up the project folders and the automatic quality checks. | The checks run and pass on an empty project. |
| 2. The agreement | Define what an agreement looks like, and write the first one by hand. | A good agreement is accepted and five broken ones are refused. |
| 3. Where to look | List the exact screens and situations to check, and the design values to compare against. | A rule that points at a missing screen is refused. |
| 4. The record | Define the dated record every check will leave behind. | An empty check writes a record saying nothing was checked yet. |

### Stage 2: Teach it to check

| Step | What happens | Done when |
| --- | --- | --- |
| 5. Measure the screen | Open the sample in a browser and measure sizes, spacing and counts. | It finds the planted mistake, and gets the same answer three times running. |
| 6. Read the source | Check that the code uses the shared design value and not a look-alike number. | A look-alike number is caught even when the screen looks right. |
| 7. Accessibility | Check labels and button sizes. Record what a person tested by hand, and when. | A missing label is caught, and an out-of-date hand test is flagged. |
| 8. List the problems | Turn the records into a list of open problems. | The list can be rebuilt from the records and comes out the same. |

### Stage 3: Make it automatic

| Step | What happens | Done when |
| --- | --- | --- |
| 9. Check every change | Run the checks whenever someone proposes a change to the code. | A change that breaks a rule is stopped, with the evidence shown. |
| 10. Named approval | Require a named person for each concern before an agreement changes: how it looks, how it behaves and who can use it. | A missing, outdated or automated approval does not count. |
| 11. Check the live product | Check the published product after each release and every night. Keep every record. | A fix shows as solved only after it is live and checked again. |

### Stage 4: Build the screens

| Step | What happens | Done when |
| --- | --- | --- |
| 12. Data service | A small program on your own computer gathers the agreements, records and decisions. | Every answer says how fresh it is and what it covered. |
| 13. Building blocks | Make the shared buttons, tabs and colours for Seam's own screens. | They pass Seam's own accessibility rules. |
| 14. Problems and history | Two screens: what disagrees, and why things are the way they are. | The planted mistake shows up, and unchecked items are never shown as fine. |
| 15. One component, three views | See a component as it looks, as a list of rules and as code. | Every rule shows its latest result and its history. |
| 16. Review and sign | A screen where a person reviews a proposed change and signs it. | A designer can sign without ever opening a developer tool. |

### Stage 5: Add the AI

| Step | What happens | Done when |
| --- | --- | --- |
| 17. A door for coding assistants | Let AI coding tools read agreements and problems, and draft proposals. | The tools get the same facts a person sees, and none can approve. |
| 18. The drafting assistant | An AI reads one problem and drafts a suggestion with its evidence. | Its drafts hold up in six test cases, and it has no power to approve or publish. |

### Stage 6: Prove it

| Step | What happens | Done when |
| --- | --- | --- |
| 19. Trial run | Run eight real-world tests from start to finish and write up what happened. | Each test passes or has a written explanation. |

### After the first version: let the AI carry more

The first version finds problems and drafts suggestions. These four steps let AI do the translating in both directions, while people say what they want and approve the result.

| Step | What happens | Done when |
| --- | --- | --- |
| 20. Words to rules | A person says what should be true in a plain sentence. An AI turns it into a rule that can be checked. | A sentence becomes an approved rule, and the AI says so when it cannot express one. |
| 21. Rules to code | An AI changes the code to meet an approved rule. The checks decide whether it worked. | The AI fixes the planted mistake, and the fix is confirmed on the live product. |
| 22. Standing permissions | A person approves a narrow rule once, such as a safe swap. The AI then acts under it without asking each time. | Each action shows which rule allowed it and who approved that rule. |
| 23. Demo and article | A short scripted demo of the whole loop, and a write-up. | The demo runs start to finish from one command. |

A demo does not need all 24 steps. Steps 0 to 11 and step 18 show the core idea without any screens. The screens can come afterward.

## What the first version leaves out

- Connections to Figma, Claude Design and Slack
- Team features such as ownership pages, queues and rollout tracking
- Sign-in and hosting. The first version runs on one computer. A public demo with fictional data was hosted later (ADRs 0036, 0046 and 0057).
- Automatic drafting of agreements from an existing product
- Any AI that changes code. That arrives in step 21.

The design canvas shows these as future ideas. None of them is needed to answer the first question.

## What success looks like

The trial run answers one question. Does a written, approved agreement make a disagreement between design and code easier to understand, decide and confirm?

Three things would count as a yes:

- The problems Seam reports are real and worth acting on.
- A reviewer understands each decision without reading code.
- The record is still useful when someone returns to it later.

## Decisions still needed

- [x] Which product and component to test on. The plan starts with the practice app, and a real one can replace it. Decided: the practice app (ADR 0001).
- [x] Who reviews. One person can run the whole trial, but that tests the machinery and not the teamwork. Decided: one person, Justin (ADR 0005).
- [x] Whether the project is public or private. Public costs nothing to run. Private needs a paid GitHub plan. Decided: public (ADR 0004).
