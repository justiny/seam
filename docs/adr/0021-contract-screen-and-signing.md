# ADR 0021: The Contract screen, signing and publishing

Date: 2026-12-14
Status: Accepted
Phase: P16

## Context

P16's card asks for `seam-contract`: a pull request that changes a contract, shown as a diff by requirement with the base revision, linked checks and each owner group's status, plus Sign, Decline and Publish. It leaves open where the policy's inputs come from when the page is not running in CI, who "the person" is, what the server checks before it writes to GitHub, and how a patch becomes a commit.

Every action here reaches outside this machine. Publishing opens a real pull request and signing posts a real review.

## Decisions

1. **One page, one module.** `contract.html` loads `contract.js`. With `?pull=<n>` it shows that pull request. Without, it lists open pull requests that change a file under `.seam/`, and the proposals saved on this machine.
2. **The person is whoever the token belongs to.** The server asks GitHub (`GET /user`) and never takes a name from the page. The token is the one the CLI already uses: `GITHUB_TOKEN`, or `gh auth token`. It stays inside the GitHub port and is never sent in a response.
3. **The policy's inputs are read from the default branch through GitHub**, not from the local checkout and never from the pull request (INV-9). The local checkout may be behind, or on another branch.
4. **Group status comes from the function CI runs (INV-8).** `groupStatus` lists each group's owners and who signed. Which groups are missing is `evaluate`'s answer, not a second calculation. A test runs every case in the signatures table through both and compares.
5. **The server decides who may sign, and the UI shows the reason.** `signingRight` refuses a bot, the pull request's author, a pull request that changes nothing under `.seam/`, and anyone who owns no group. The UI disables Sign and Decline and shows the reason, tied to each button for a screen reader. The server checks again on every write, so a page that is out of date cannot sign.
6. **A signature is for the commit the person looked at.** The page sends the head commit it showed. If the pull request has a newer commit, the server answers 409 and posts nothing. A closed pull request is refused the same way.
7. **Decline needs a reason.** It is a review requesting changes. GitHub requires the text, and so does Seam before it asks.
8. **Publish goes through GitHub's contents API**: a branch `seam/proposal-<id>` from the default branch, one commit that replaces the contract file, and a pull request whose description is the reason. All three are in the person's name. Nothing under `.seam/` changes on this machine (INV-2).
9. **A proposal is checked again at publish time**, against the default branch as it is then: the base revision still matches, the patch applies, the result is a valid contract with the same id and the next revision, and what it names exists. Nothing is written when any check fails.
10. **The committed file keeps the repo's layout.** `formatSigned` writes JSON the way Biome formats the signed files. A test proves every file under `.seam/` round-trips byte for byte, so a published change shows only the lines that changed.
11. **A published proposal remembers its pull request.** The saved file gains `pullRequest`. Publishing it again returns that pull request and opens nothing.
12. **Every write must name the Seam page as its origin.** P15 refused a foreign `Origin`. Now a missing one is refused too (`403 server/no-origin`), for saving a proposal as well. This amends ADR 0020. The JSON content type and 64 KiB cap stay.
13. **The write paths are a fixed list**: `POST /api/proposals`, `POST /api/proposals/<id>/publish`, `POST /api/pulls/<n>/sign`, `POST /api/pulls/<n>/decline`. Any other non-GET is still 405. There is no merge, no close and no status write from the server.
14. **GitHub's own refusal is shown as it came.** A write GitHub rejects answers 502 with GitHub's message.
15. **New fields on a pull request detail are optional** (`title`, `url`, `baseRef`, `open`), so existing callers and tests did not change.
16. **The screen links nowhere outside Seam.** The pull request's GitHub address is in the data but the page does not link it. A test asserts the browser asked only the local server through publish, review and three signatures.

## Limits

- **The live check is deferred.** "Signing in the UI turns `seam/signatures` green" needs a second account, since GitHub does not let an author approve their own pull request. The tests prove the policy is satisfied after the UI's reviews against a fake GitHub. They do not prove the real status turns green.
- No write here has run against the real GitHub. The endpoints, bodies and status codes were read from GitHub's REST documentation, and the client is tested against a fake `fetch`.
- The pilot's owners file allows one person to hold every group, so on this repo one signature satisfies the policy.
- A file over 1 MB cannot be read through the contents API. Contracts are far smaller.
- `/api/pulls` reads each open pull request's files in turn. That is fine for a few and slow for many.
- A branch left behind by a publish that failed half way is not cleaned up. Publishing again then fails with GitHub's "reference already exists" message.

## Out of scope

Slack or Figma signing, and delegation, as the card says.

## Amendment 2026-12-14: the live check

Justin signed pull request 29, opened by the machine account `seam-bot`, from the Contract screen.

- Signing in the UI turned `seam/signatures` green once every group had signed: passed.
- The whole review needed no visit to GitHub: passed. The app was opened, Sign was pressed, and the status changed.
- A login outside the owners is refused in the UI: still covered by tests only.
