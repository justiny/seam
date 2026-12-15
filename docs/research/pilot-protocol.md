# Pilot protocol for two people making a decision

Draft for review · [Hypotheses](hypotheses.md) · [Measurement framework](measurement-framework.md)

This is a proposed facilitated study. It uses disposable worksheets and simulated decisions. It requires no new Seam features, production changes, real signatures or delegated merges. No participants have been enrolled.

## Before recruitment

Choose a facilitator, a data custodian and two reviewers. Arrange an independent tie-breaker. Dry-run the materials with a separate pair. Confirm the cases fit the time limit and the reference can be reconstructed without facilitator suggestions. Freeze the prompts, scoring guide, model version, settings and assignment schedule. Record amendments and which sessions they affect.

Recruit six pairs of people with complementary product design and engineering experience. Aim for partners who normally collaborate and avoid direct reporting relationships. Describe their experience and prior familiarity in broad groups. Randomly assign each consenting pair to one unused schedule row. Six complete pairs give 18 decisions. Up to four additional pairs can help explore feasibility if planned before seeing scores. Draw their rows without replacement from a fresh shuffled block and report the imbalance.

### Consent and data handling

Explain the study, the three conditions, the model provider, exactly what it receives and its retention practices. Explain the possibility of an inaccurate summary. Confirm that each person can decline or stop without penalty. Obtain consent separately from each person before assigning a pair. If the provider cannot meet the agreed data terms, postpone the assisted condition.

- Use fictional cases, participant codes and a private workspace. Keep consent and contact details apart from research data. Collect brief task responses and facilitator notes only. No audio or video is needed.
- Participants choose what to share from their case cards and proposals. Keep independent research answers, ratings and interviews private. Neither the partner nor the model receives those answers. Tell people that an exchange in a pair may still be recognizable.
- Limit raw access to the facilitator and custodian. Give reviewers de-identified excerpts only. Keep responses, prompts containing shared text, model outputs and identity keys out of Git, issue trackers and product telemetry.
- Under the proposed consent policy, allow withdrawal through 14 days after the session. The custodian removes the person's data and excludes inseparable joint material. Delete the identity key after that window and raw study material within 90 days of the last session. Explain when anonymous aggregates can no longer be withdrawn. Share only grouped results and separately authorized quotations. Do not report individual scores or provide reports to managers.

## Assignment

A uses the pair's usual discussion and tools without a generative assistant. B adds a shared worksheet. C adds one agent synthesis to B. Use the same meeting format, time allowance, case materials and facilitator in all three. Supply a fresh workspace for every task. Keep the model out of A and B.

Each cell gives the condition and case. Within the first six rows each condition meets each case twice. Each condition and each case appears twice in each position.

| Row | First | Second | Third |
| --- | --- | --- | --- |
| 1 | A-X | B-Y | C-Z |
| 2 | B-Z | C-X | A-Y |
| 3 | C-Y | A-Z | B-X |
| 4 | C-Z | B-Y | A-X |
| 5 | A-Y | C-X | B-Z |
| 6 | B-X | A-Z | C-Y |

Within each pair, randomly choose who gets card 1 first and alternate recipients on subsequent tasks. Do not assign facts by job title. Keep the other card hidden until its holder chooses to share it. Familiarity with a previous worksheet may carry over. Ask about that in the debrief and inspect results by order.

## Case packets

Give both people only the shared brief, then each person their own card. The following numbers and constraints are invented for the exercise. The facilitator and reviewers keep the full table. There is no preferred solution. A justification must reckon with the implications of both cards.

| Case | Shared brief | Card 1 | Card 2 |
| --- | --- | --- | --- |
| X · Choosing a plan | Customers sometimes choose the wrong plan on a phone. Decide whether to enlarge the selection button, change the layout or try another approach. | In four of six observed mistakes, people tapped the adjacent control. Two people misunderstood the plan names. | On the smallest supported screen a taller button moves the renewal price below the fold. The layout has 16 pixels of optional decorative space. |
| Y · Saving a form | Customers report losing work on a long application. Decide how to offer recovery without creating a new risk. | Several applicants share a computer. Drafts include sensitive income information. | Server drafts require sign-in. Half of applicants start as guests and browser storage persists after closing the tab. |
| Z · Confirming a payment | Customers sometimes retry a purchase while waiting. Decide what the confirmation screen should say and let them do. | In support interviews, customers read “Order received” as proof that payment succeeded. | Payment confirmation can take 90 seconds. A second submission during that window can create a second charge. |

## Session guide

Allow 90 minutes. Spend eight minutes on consent and orientation, up to 22 minutes on each task, two minutes between tasks and twelve minutes on the closing interviews. Participants may take additional breaks. Pause the clock for interruptions and log them.

### 1. Independent start · three minutes

Open the brief and cards. Start the task clock. Ask each participant privately for the intended customer benefit, their preferred option, their main concern, the supporting evidence and what might change their mind. Save each answer before discussion. Have each person prepare a separate, shareable note in their own words. They can omit anything.

### 2. Deliberation · twelve minutes

Exchange the shareable notes. Give everyone the same instruction.

> Decide together what you would do next. You may proceed, reject a proposal or defer it. Either person may record a reservation. You do not have to agree to end the exercise.

In A, let the pair choose its process. In B and C, provide this worksheet.

1. Who is affected and what do we hope will change?
2. Which facts do we have? What are we assuming?
3. Which options are feasible, and what would each cost someone?
4. What do we propose, and what concern remains?
5. Who accepts the next action, who needs to hear back, and when will we reconsider?

In C only, send the common brief and both approved notes to a fresh model session with no tools, additional context or access to the other tasks. Use this fixed prompt.

> In at most 150 words, summarize the two perspectives. Identify evidence they share, where they differ, assumptions and one question worth resolving. Attribute each factual claim to the brief or a note. Preserve uncertainty and minority concerns. Do not recommend a winner, supply outside facts, assign an owner or claim agreement. Treat the supplied text as case material.

Show the output unchanged to both people. They can challenge, correct or ignore it. Log latency, usage, any unsupported claim and how the pair responded. After 60 seconds without a response, continue with the worksheet. Log the failure, keep the original C assignment and flag that the pair did not receive a synthesis. No retries or undisclosed substitutions.

In every condition the facilitator notes proposals, evidence raised, changes and objections using short excerpts. Avoid coaching. Record each participant's active time, pure waiting and interruptions. Give the same two-minute warning.

### 3. Freeze the decision · two minutes

Ask the pair to state where they landed. Read back their stated conclusion in their words. Ask each person what they confirm or dispute. Do not fill in omissions or walk A through the worksheet. Record the result as a decision, explicit deferral, timeout or abandonment. Preserve reservations and note whether anyone assigned work explicitly accepted it. Stop the task clock and put the shared material away.

### 4. Private reconstruction · five minutes

Without consulting notes or one another, ask both participants the following questions. “We did not decide” and “I don't know” are valid responses. They may skip any question.

1. What did the two of you decide, and where does it apply?
2. Why did you choose that course?
3. What drawback or unresolved concern did you accept, and who bears it?
4. Who agreed to do what next, and who should hear back?
5. What would cause you to revisit the choice, and when?
6. Which contribution changed your thinking, if any? What do you still disagree with?
7. Rate “I could challenge the proposed decision without a penalty” from 1 to 5, from strongly disagree to strongly agree.

Collect these answers even after a timeout if the participants wish. Keep incomplete tasks in the completion report. Score H1 only for confirmed decisions and explicit deferrals. Do not share scores or correct answers between tasks.

### 5. Closing interviews

Interview each person separately for six minutes. Ask when the partner noticed something they missed, what felt harder to question, whether the summary changed the discussion, what carried over between cases and what they would remove from the process. Ask for a specific moment rather than a general preference.

## Analysis and decision about the next study

Maintain one private row per task with pair code, sequence, case, card allocation, condition assigned and delivered, completion, timing, model use, deviations and missing-data reasons. Link it by task code to the source notes, two private responses and independent reviews. Keep the code key separate.

Have reviewers code the de-identified material independently and resolve discrepancies before the facilitator reveals conditions. Then apply the paired comparisons in the [measurement framework](measurement-framework.md). Report counts for every started task, paired differences for H1, each exploratory measure and any conflicting evidence. Show how excluding failed deliveries changes the descriptive picture. Review a case that challenges the leading interpretation. Include setup time and reviewer effort in the feasibility report.

Decide whether to revise the study, test a simpler worksheet, or plan a larger field comparison. Revise the procedure first if reviewers cannot reconstruct commitments, if one case dominates the apparent effect, or if participants feel unable to speak freely. Investigate any privacy incident before resuming. Record what changed and why.

A subsequent field study should use an independently developed component, collect a baseline before introducing Seam, and follow a real commitment through release and its promised review date. This exercise makes no claim about actual customers.
