# 0036 · Let visitors try a review on GitHub Pages

Status: Accepted. The demo this describes was rebuilt by [ADR 0054](0054-demo-decision-flow.md), which also removed the Research view.

## Decision

Publish a guided, fictional checkout review at [the demo URL](https://justiny.github.io/seam/demo/) through the existing Pages workflow after merge. The root still serves the checkout fixture that the deployment scanner checks. The build identity, Pages permissions and deployment triggers stay the same.

The public entry point shares Seam’s styles and navigation vocabulary. It has its own static content and script so there is no local server, authentication, API client, model call or publishing action. The build copies five named files into a fresh demo directory. Never include real decisions, responses, tokens or scan data there. The content security policy disallows network connections from scripts.

## Walkthrough

1. Start at Overview as Maya. Find the failing check and identify the existing minimum.
2. Open [the proposed layout](https://justiny.github.io/seam/demo/#components/proposed). Compare it with the signed fix and the version with less spacing. The demo measures its own illustration. The scan story is fictional.
3. Read Luis’s and Noor’s original concerns before revealing the scripted summary. Simulate a response. Check History for what still needs review and who owns follow-up.
4. Restart or reload to clear the review. Hash links share a view without sharing decisions. Research uses separate invented group comparisons. No pilot data is collected.

## Local verification

Run `npm run build:pages`, then `npm run serve --workspace seam-example-checkout`. Open [the local demo](http://127.0.0.1:4173/demo/) and check the fixture at the root. A fixture-only rebuild replaces the output directory, so rerun the Pages build after scanner tests.

Run `node --test packages/ui/src/pages.test.ts` to exercise the built files under a project prefix. The test restricts requests to the static asset list, checks keyboard operation, target sizes, accessibility and narrow screens, and walks both review paths.

The public walkthrough requires separate maintenance as the product evolves. Keep it scoped to the example. Real collaboration still requires a trusted server.
