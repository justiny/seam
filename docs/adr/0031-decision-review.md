# ADR 0031 — Show the decision before asking for a signature

The third [UI change](../design/implementation-roadmap.md) keeps a review on the existing Reviews route. A reviewer can read the proposal, check evidence and respond from Seam. See the [desktop](0031/review.png) and [phone](0031/phone.png) examples using simulated GitHub data.

## Evidence and attribution

Lead with the viewer’s role and failed checks. The review reads eligibility and group status from the existing base-branch policy. A check failure may affect merging. It does not determine who can give a review. A delegated change names the rule and its signers separately from individual approvals.

Show the first paragraph of the pull request description, up to 360 characters, with the full text available on demand. Keep it as plain text. An agent label reflects a bot account, the machine-code gate or Seam’s agent disclosure in the description. The text is a claim by the proposal’s author. Check results and the requirement diff have separate sources. Missing descriptions and unavailable checks stay visible.

For a single count or minimum size change, summarize the values from the diff. Retain the exact changed fields and revision numbers. There is no pair of rendered previews in the review response. Avoid inferring customer outcomes from a proposed limit or size.

This supersedes decision 16 in [ADR 0021](0021-contract-screen-and-signing.md). Reviewers may follow HTTPS links to the original proposal and individual checks. The browser loads no external evidence automatically. The end-to-end test still verifies that publication and all three approvals require requests only to the local server.

## Recording a review

The same blank comment field serves both actions. Sign includes a nonempty comment in the approving GitHub review. Decline requires a reason. The form displays the GitHub account, full commit and consequences of each action.

The UI sends the displayed account with the head SHA. The server compares it with the authenticated viewer before posting, even if both accounts are eligible. This extra check is optional for older API clients. The server always rechecks the current head, open state and eligibility.

Both buttons lock together during submission. A confirmed review replaces the form with a receipt. A changed head or account requires reloading the review. If the result is uncertain, check GitHub before trying again. This prevents duplicate submissions from the current form. It cannot deduplicate requests across tabs or independent clients.
