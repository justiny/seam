// Read-only snapshots. Keep these out of the live ledger and every signing control.
import { shortBuild } from "./api.js";
import { el } from "./elements.js";

/** @typedef {import("../../core/src/decisions.ts").DecisionRecord} Record */
/** @typedef {Extract<Record["evidence"],{kind:"pull"}>} Pull */
/** @typedef {Extract<Record["evidence"],{kind:"association"}>} Association */

/** @param {Pull["author"]} actor */
function identity(actor) {
  const kind =
    actor.kind === "unknown"
      ? "identity unavailable"
      : actor.kind === "automation"
        ? "automation"
        : "GitHub account";
  return `${actor.login} · ${kind}${actor.id === null ? "" : ` · GitHub ID ${actor.id}`}`;
}

/** @param {string} text */
const note = (text) => el("p", { class: "seam-muted" }, [text]);

/** @param {Pull} pull @param {Association[]} links */
function snapshot(pull, links) {
  const body = el("div", { class: "seam-stack-2" }, [
    el("p", {}, [`Proposed by ${identity(pull.author)}`]),
    note(`Head ${pull.head} · ${pull.files.join(", ")}`),
  ]);
  for (const link of links)
    body.append(note(`GitHub linked commit ${link.commit} to this pull request.`));
  if (pull.proposal) {
    body.append(
      el("p", { class: "seam-pre seam-record-text" }, [pull.proposal.reason]),
      note(`${pull.proposal.contract} · From revision ${pull.proposal.baseRevision}`),
      el("pre", { class: "seam-pre seam-record-text" }, [
        JSON.stringify(pull.proposal.patch, null, 2),
      ]),
    );
  }
  if (pull.description)
    body.append(el("p", { class: "seam-pre seam-record-text" }, [pull.description]));
  else if (!pull.proposal) body.append(note("No proposal description captured."));
  if (!pull.reviews.length)
    body.append(
      note(
        pull.source === "publication"
          ? "Captured at publication. Reviews had not been checked."
          : "GitHub returned no reviews at capture.",
      ),
    );
  for (const review of pull.reviews) {
    const state =
      review.state === "APPROVED"
        ? "Approved"
        : review.state === "CHANGES_REQUESTED"
          ? "Requested changes"
          : review.state;
    body.append(
      el("p", {}, [el("strong", {}, [state]), ` · ${identity(review.actor)}`]),
      note(
        `${review.time ?? "Time unavailable"} · ${review.commit ? `Commit ${review.commit}` : "Reviewed commit unavailable"}`,
      ),
      review.body
        ? el("p", { class: "seam-pre seam-record-text" }, [review.body])
        : note("No review rationale captured."),
    );
  }
  return body;
}

/**
 * @param {Record[]} records
 * @param {string} commit
 * @param {string} scope
 * @param {string} who
 * @param {(files:string[])=>Set<string>} scopes
 */
export function savedRecords(records, commit, scope, who, scopes) {
  const links = records.flatMap(({ evidence: e }) => (e.kind === "association" ? [e] : []));
  const rows = [];
  for (const { evidence: e, capturedAt } of records) {
    const stamp = new Date(capturedAt).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
    if (e.kind === "association") continue;
    if (e.kind === "delegation") {
      if ((commit && commit !== e.commit) || who === "people" || !["all", "shared"].includes(scope))
        continue;
      rows.push(
        el("section", { class: "seam-snapshot" }, [
          el("h2", {}, [`Rule ${e.rule} · ${shortBuild(e.commit)}`]),
          note(`Saved ${stamp} · Merge by ${e.author} at ${e.time}`),
          el("p", {}, [
            e.signedBy
              ? `${e.signedBy.join(", ")} signed the rule. No individual approval is implied.`
              : "Rule signers unavailable at capture.",
          ]),
        ]),
      );
      continue;
    }
    const related = links.filter((link) => link.number === e.number && link.url === e.url);
    if (commit && !related.some((link) => link.commit === commit)) continue;
    if (scope !== "all" && !scopes(e.files).has(scope)) continue;
    if (
      who !== "all" &&
      ![e.author, ...e.reviews.map((r) => r.actor)].some(
        (actor) => actor.kind === (who === "people" ? "account" : "automation"),
      )
    )
      continue;
    rows.push(
      el("details", { class: "seam-snapshot", ...(rows.length ? {} : { open: "" }) }, [
        el("summary", {}, [
          el("strong", {}, [`#${e.number} · ${e.title ?? "Title unavailable"}`]),
          el("span", { class: "seam-muted" }, [` · ${e.status} at capture · Saved ${stamp}`]),
        ]),
        snapshot(e, related),
      ]),
    );
  }
  if (who === "all" && scope === "all")
    for (const link of links) {
      if (commit && link.commit !== commit) continue;
      if (
        !records.some(
          ({ evidence: e }) => e.kind === "pull" && e.number === link.number && e.url === link.url,
        )
      )
        rows.push(
          note(`GitHub linked ${link.commit} to #${link.number}. Review evidence unavailable.`),
        );
    }
  return rows;
}
