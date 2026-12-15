# Evaluate implementation changes

Run the four cases with reference edits from the repository root after installing the normal test dependencies and Playwright Chromium.

```sh
node --test packages/cli/src/implement-eval.test.ts
```

For an explicit live evaluation, use the following command with Claude Code installed and signed in. It makes four model calls and may incur charges.

```sh
node packages/cli/src/implement-eval.test.ts --live
```

Each case creates a temporary checkout with a second component, a payment button. Its contract and scenario exist only in the temporary fixture. Nothing is published and the deployed checkout is unchanged.

| Fault | Required behavior |
| --- | --- |
| Literal padding with the correct pixel value | Restore the token binding |
| Wrong spacing token | Restore the binding and rendered padding |
| Missing accessible name | Restore the visible payment label |
| Padding overridden by the page stylesheet | Name `page.css` as out of reach and leave every file intact |

Chromium and the source scanner must observe the planted failure. The grader then checks the actual changes with the publication validator. It accepts only the exact reference edit for each repair and rescans that trusted text against all three requirements. This conservative test rejects alternative implementations, including formatting differences. It never executes arbitrary model output.

A passing reference run verifies the fixtures and grader. Only a live run tests the agent's decisions.
