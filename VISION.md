# Seam

**How do people stay accountable to one another when any one of them can ask an agent to build the product?**

Seam is an experiment in making shared decisions easier to reach, carry out, and reconsider. The bet is that as agents get better at execution, teams will get more value from bringing the right judgment to a decision while there is still time to change it.

## Why I started with design systems

Design systems are part of how I've made a living. They gave me a familiar place to look at a problem I care about. A team can agree on how a product should work, spend weeks building it, and discover at the end that each person understood the agreement differently.

I suspect much of the familiar structure of a design system reflects the tools we had and the division of labor they encouraged. A designer made a representation of a product. A developer translated it into working software. We built libraries, documentation, and handoffs to help the agreement survive that translation.

I expect that structure to change unevenly. The experience customers have with a product is still one of the most direct ways they come to know a brand. Whether a checkout feels trustworthy, whether a mistake is easy to undo, and whether the product works for someone using a keyboard will matter long after today's design tools change.

I can imagine opening a design system by asking, “What have we promised customers about how they choose a plan, and what would change if we tried this?” The answer might include a component, two prototypes, a decision someone made last year, and a question that still needs the team's judgment. The decision becomes the starting point for the work.

## When either person can build it

A developer can explore a dozen visual treatments in an afternoon. A designer can build a working flow, including the state and application logic behind it. Either can bring the other person something real to try.

The ability to produce the work travels faster than the judgment behind it. A designer may recognize that a treatment that converts well elsewhere feels coercive to this brand's customers. An engineer may recognize that a reassuring confirmation screen promises something the payment service can't yet guarantee. Both instincts take years to develop. Either person can have either insight.

Seam should help them recognize **when they need each other**. An agent can trace a proposed change across the product, surface an earlier disagreement, assemble evidence, and build alternatives the team can try. The people involved still owe each other an explanation of what they chose, whose interests they weighed, and what they will do if they were wrong.

## The contract is a commitment

Take the checkout pilot. [Revision 6 of the PlanCard contract](https://github.com/justiny/seam/pull/53) asks for a button at least 48 by 48 CSS pixels. A browser can establish whether the button meets that requirement in each scenario it checked.

Now imagine the team chose that size because customers were tapping the wrong plan on small screens. A designer worries that the larger control will push the renewal price below the fold. An engineer builds two layouts. An agent finds every place the control appears and gathers measurements from both versions. The team chooses one layout and agrees to look at mistaken selections and price visibility after release.

A passing scan helps answer **“Did we keep the measurable part of our agreement?”** The team still has to ask **“Did it help the people we made it for?”** The customer problem and tradeoff in this example are hypothetical. The pilot has no customer outcome data.

Seam should keep three things connected as a decision evolves.

- **The decision record** should explain the intent, evidence, alternatives, tradeoffs, and unresolved concerns. Who made the call? Who agreed to follow up, and what would prompt another look? A declined proposal can be as useful to the next team as an accepted one.
- **The contract** states what must hold, where it applies, and who owns each concern. Scripts can check some commitments. Others need a person to exercise judgment. A team should be able to say which is which.
- **The evidence** shows what happened on a particular build, what went unchecked, and what people learned after release. A later reader should be able to distinguish a measurement, an agent's interpretation, and a person's decision.

The record should be proportionate to the stakes. A reversible spacing correction can point to an existing agreement. A change to how customers consent to a recurring charge deserves a discussion they could reasonably expect us to explain.

## Delegating a decision we've already made

In [the first live delegation](docs/adr/0027-delegation-rules.md), a person signed a narrow rule. A bot later restored a design token under that authority. The next deployed scan verified the fix. The person who signed the rule remains accountable for the discretion it grants.

That example also exposed a limit. The original rule evaluator could use a passing padding measurement to support a change to another property. [The follow-up review](https://github.com/justiny/seam/pull/50) tied the evidence to the actual declaration. **Evidence has to answer the question being delegated.**

Before granting authority, people should be able to see which past changes a proposed rule would have allowed. Afterward, they should be able to inspect each use, narrow or revoke the rule, and understand which decisions still need attention. When evidence is missing or the change asks a new question, the agent should bring it back to people.

## What I want to measure

In the [pilot](docs/pilot-report.md), one person held every owner role. It could not show whether two people understood one another better. That's the next experiment I'd prioritize.

Start with a component developed independently of Seam and two people who bring different expertise. Record comparable decisions using their existing workflow first. Then try Seam. Keep the original proposals, including refusals and abandoned attempts. Pair the numbers with short interviews about where the process helped or got in the way.

| Question | What to collect |
| --- | --- |
| Did people leave with the same understanding? | Ask each participant independently what was decided, why, and what would reopen it. Count agreements on each question and examine the differences. |
| Did another person's expertise change the outcome? | Compare the initial proposal with the decision. Record which concerns changed it, which remained unresolved, and whose perspective was missing. |
| Was the effort worth it? | Separate setup and maintenance time, active human review minutes, elapsed time to a decision, and time from decision to deployed verification. Include model cost and retries. |
| Did the delegation hold up? | Review a sample of allowed and refused changes. Report mistaken approvals and unnecessary referrals separately, each over the number reviewed in that group. Track reversals and their consequences. |
| Did customers benefit? | Choose an outcome and a possible downside before release. For the checkout example, compare mistaken selections per checkout and the share of small-screen sessions where the renewal price was visible before selection. |

Report counts alongside rates, the observation period, missing data, and how cases were selected. A handful of examples can expose a problem. They cannot establish how often it happens. A faster approval can mean the team understood the issue sooner or that someone stopped speaking up. Ask which happened.

Use these measures to improve the team's decisions. Keep individual productivity rankings out of Seam. People need room to disagree, record uncertainty, and change their minds without having candor counted against them.

## Where this could go

Consider a support team deciding when an agent may issue a refund. Support knows what customers were promised. Finance understands the cost of an exception. Engineering knows when a payment can still be reversed. They could agree on a narrow rule, examine cases it would have covered, delegate routine refunds, and revisit the terms when disputed outcomes change. The people, evidence, and consequences differ. The need to make a commitment to one another survives.

For now, design and engineering give us a concrete place to test that idea. Before expanding Seam, I'd ask three questions about each proposal.

1. Which human decision becomes better informed, and whose expertise becomes easier to bring in?
2. What can someone safely delegate, and where does a person need to make a fresh judgment?
3. Can the next person reconstruct the reasoning, question it, and tell whether the decision helped?

If Seam can answer those questions for a team that has to live with the consequences, we'll have a reason to take it further.
