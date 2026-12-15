# Experience principles

[Seam’s vision](../../VISION.md) asks how people stay accountable to one another when either can ask an agent to build the product. The interface has a practical job. Help someone recognize when a colleague’s judgment matters, give both people a shared view of the evidence, and leave enough context for someone else to question the choice later.

Use these principles to assess a design. The [product experience](product-experience.md) illustrates one way to apply them. The [roadmap](implementation-roadmap.md) proposes a sequence for testing it.

## Start with the person who needs to act

A person opening Seam should be able to tell what needs their attention, why they were asked, and what happens if they act. Name the concern they own, such as appearance, behavior or accessibility. A job title alone tells us little about whose judgment a particular change needs.

Show the difference between “Your review is needed”, “Waiting for another owner” and “Waiting for verification”. If Seam cannot identify the viewer or read current reviews, say so before making any claim about their queue.

## Give different disciplines a shared reference

Imagine someone increasing the minimum button size. One person wants to inspect the resulting layout. Another wants to trace the token to a stylesheet. Both should be able to share a link to the same requirement, scenario and evidence. Switching views should keep the question they were investigating in sight.

Lead with a description someone can read aloud to a colleague. Keep the precise assertion, source location and revision close enough to check that description. Preserve disagreements between sources. A hardcoded value can look correct today and fail to follow a future token change.

## Show what the evidence establishes

Distinguish the signed requirement, the observation from a particular build, the live product and the effect on customers. A passing size check establishes the dimensions in the checked scenario. Whether people made fewer mistakes requires separate evidence.

Label missing coverage, missing context and unavailable services where they affect a conclusion. An exception can explain an accepted failure. Keep the observed failure visible alongside the scope and reason for the exception.

## Make authority and authorship visible

Attribute measurements to scripts, suggestions to their authors and approvals to the people who gave them. For delegated work, show which signed rule applied, who authorized it and what the agent did. A rule signer may never have seen the individual change.

Before a consequential action, state the account, affected commit and external effect. Give people room to request changes, explain a reservation or return later. Preserve a human’s words separately from any agent summary. Leave a missing rationale visible rather than inferring one from a merge.

## Design for the next person to challenge the choice

A future teammate should be able to find the alternatives, tradeoff, unresolved concerns, follow-up owner and condition for reconsideration when recorded. Keep declined proposals discoverable. A good reason to reject an option can expire when the product changes.

Avoid rewarding fast approvals, agreement or volume. The [research hypotheses](../research/hypotheses.md) and [measurement framework](../research/measurement-framework.md) describe how to investigate shared understanding. Keep individual scores and private study responses out of the product.

## Let the visual hierarchy carry the meaning

- Give the question, consequence and responsible person the strongest type. Use quieter metadata for build IDs and paths. Keep evidence available through clearly named controls.
- Reserve orange for a person’s required intervention. Pair every color with words or a symbol and accessible text. Keep the existing blue, violet and teal concern colors.
- Preserve the [build plan](../plan/build-plan.md) minimums of 44 × 44 CSS pixels for interactive targets and 4.5:1 text contrast. Make focus visible and use a reading order that works by keyboard.
- On narrow screens, bring the selected detail into view. Let a wide technical table or fixed-size preview scroll inside its own region. Keep the surrounding page readable at the viewport width.
