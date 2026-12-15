# Does Seam help people make better decisions together?

Research proposal · Draft for review · No participant results yet

Start here for the questions. The [measurement framework](measurement-framework.md) defines the evidence, and the [pilot protocol](pilot-protocol.md) describes how to collect it.

## What we know

In the [checkout demo](../article-outline.md), a person asked for a larger button. A signed requirement moved the minimum from 44 to 48 CSS pixels. An agent changed the implementation and a later scan verified it. The [pilot](../pilot-report.md) had one person in every owner group.

That history answers a useful question about execution. It leaves two others open. Would a designer and an engineer have reached a better decision together? Could each explain the commitment they made to the other person, including when to revisit it?

Imagine both people leave saying “48 pixels.” One thinks the team agreed to run a limited trial and check for mistaken selections. The other thinks the new size is permanent across the product. A scan can pass while the agreement fails.

## The claim worth testing first

**After working with an agent, can two people independently explain the same decision, its rationale, its cost, who owes what to whom, and what would reopen it?**

An agent could help by connecting facts that each person holds separately. It could also make a partial account sound so settled that people stop questioning it. We need to observe both possibilities. Agreement on a poor decision is possible. So is accurate understanding between people who still disagree.

### Three ways to work

- **A — Usual collaboration.** People work in their familiar way, with no generative assistant for this exercise.
- **B — Structured collaboration.** Both people use the same short decision prompts, with no agent.
- **C — Structure plus an agent.** The pair uses B's prompts and receives one synthesis of material they chose to share.

The primary comparison is C against B. It estimates what the synthesis adds once the prompts are in place. B against A asks how much the structure alone contributes. C against A describes the combined experience. Every condition includes the same research questions before and after the task, so even A may be more reflective than everyday work.

## Predictions and reasons to change course

| ID | Prediction | Evidence that would make us reconsider |
| --- | --- | --- |
| H1 · Shared understanding, primary | Pairs reconstruct more of their commitment correctly in C than in B. | Both people repeat the same error, recall only the chosen option, or do just as well with B. |
| H2 · Use of expertise | In C, pairs use more of the consequential facts initially available to only one partner than in B. | The summary mentions facts that never affect the reasoning, or drops a concern that would change the choice. |
| H3 · Accountability | B improves clarity of ownership and reconsideration over A. C preserves or improves it relative to B. | The record names an owner who never accepted the work, or the partners disagree about who can stop or revise the decision. |
| H4 · Effort | C takes fewer active human minutes than B for decisions of comparable quality. | Correcting the synthesis consumes the saving, or faster decisions coincide with missed constraints or less willingness to speak. |

H2 through H4 are exploratory. H3 shares two items with H1. Count that overlap once when interpreting the findings. Report each contrast even if it runs against our expectations.

## What could look like success by mistake?

- **A polished record.** Reviewers may reward fluent writing. Score the participants' own explanations and check their claims against the source facts.
- **False consensus.** A person can repeat a summary they felt unable to challenge. Ask privately what they still dispute and whether they could say it.
- **One person already had the answer.** Compare each initial proposal with the final reasoning. Look for a consequential contribution that neither initial proposal contained on its own. The pair also had more information and time, so this comparison cannot establish that collaboration beat an equally informed individual.
- **A good outcome by luck.** Judge reasoning using only what was knowable at the time. Evaluate customer outcomes separately when they become available.

## What the results would change

If B helps and C adds little, invest in a clearer human decision process first. If C helps people recall the agreement but obscures who objected, revise how the agent presents disagreement before automating more work. If people surface a decisive fact yet still lose it at implementation, improve the link from the decision to its contract and verification.

The first study can tell us whether the measures work and where to investigate. It cannot establish effects on customers, predict how teams will behave over months, or justify expanding delegated authority.

Two later studies matter. Follow real decisions through release to learn whether people predicted the effects accurately. Then ask pairs to tackle a fresh case without assistance after repeated use. If the benefit survives, we have a reason to investigate whether the people themselves learned to collaborate better.
