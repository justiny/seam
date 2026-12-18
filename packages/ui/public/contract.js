// The Reviews screen: review a pull request that changes signed files, and sign or decline
// it, without opening GitHub. With no pull request chosen it lists the ones waiting, and the
// proposals saved on this machine that can be published.

import { agreementLink } from "./agreement-links.js";
import { getData, plural, postData, READ_ONLY, readOnly, shortBuild } from "./api.js";
import { el, retryRead } from "./elements.js";

/** @typedef {import("../../core/src/review.ts").PullReview} PullReview */
/** @typedef {import("../../core/src/contract-diff.ts").RequirementDiff} RequirementDiff */
/** @typedef {import("../../core/src/proposal.ts").SavedProposal} SavedProposal */
/** @typedef {import("../../core/src/state.ts").GitHubStatus} GitHubStatus */
/** @typedef {{ number: number, title: string, url: string, author: string, signedFiles: string[] }} WaitingPull */

const CHECK_STATES = { success: "pass", failure: "fail", pending: "pending", neutral: "skipped" };

/** @param {string} text */
const notice = (text) => el("p", { class: "seam-notice" }, [text]);

/**
 * The fields of a requirement, as `field: value` lines.
 * @param {Record<string, unknown> | undefined} requirement
 * @param {string[] | undefined} only
 */
function fieldLines(requirement, only) {
  if (requirement === undefined) return "";
  return Object.entries(requirement)
    .filter(([field]) => (only === undefined ? field !== "id" : only.includes(field)))
    .map(
      ([field, value]) => `${field}: ${typeof value === "string" ? value : JSON.stringify(value)}`,
    )
    .join("\n");
}

/** @param {string | null | undefined} address */
function evidenceUrl(address) {
  if (!address || !URL.canParse(address)) return null;
  const url = new URL(address);
  return url.protocol === "https:" ? url.href : null;
}

/** Summarize a single change without guessing its motivation or customer impact.
 * @param {PullReview} review */
function effect(review) {
  /** @param {string} heading @param {string} before @param {string} after */
  function compare(heading, before, after) {
    return el("div", { class: "seam-comparison" }, [
      el("h3", {}, [heading]),
      el("dl", {}, [
        el("div", { class: "seam-stat" }, [el("dt", {}, ["Before"]), el("dd", {}, [before])]),
        el("div", { class: "seam-stat" }, [el("dt", {}, ["After"]), el("dd", {}, [after])]),
      ]),
    ]);
  }
  const changes = review.contracts.flatMap((file) => file.diff.requirements);
  const [change] = changes;
  if (!change || changes.length !== 1)
    return changes.length ? `${plural(changes.length, "requirement")} affected` : "Proposed change";
  const { before, after } = change;
  if (
    before &&
    after &&
    before.kind === after.kind &&
    before.part === after.part &&
    typeof after.part === "string"
  ) {
    if (
      after.kind === "max-count" &&
      typeof before.max === "number" &&
      typeof after.max === "number" &&
      before.max !== after.max
    )
      return compare(`Maximum ${after.part}`, String(before.max), String(after.max));
    if (
      after.kind === "min-size" &&
      [before.width, before.height, after.width, after.height].every(
        (value) => typeof value === "number",
      ) &&
      (before.width !== after.width || before.height !== after.height)
    )
      return compare(
        `Minimum ${after.part} size`,
        `${before.width} × ${before.height} px`,
        `${after.width} × ${after.height} px`,
      );
  }
  return `${change.id} · ${change.change}`;
}

/** @param {PullReview} review */
function proposal(review) {
  const source = evidenceUrl(review.url);
  const agent =
    review.author.bot ||
    review.signatures.gate === "machine-code" ||
    /^(Drafted|Written) by an agent through Seam\.$/m.test(review.description);
  const context = el("section", { class: "seam-card seam-rationale" }, [
    el("h2", {}, [`Why ${review.author.login} proposed it`]),
    el("span", { class: "seam-label" }, [
      agent
        ? `Agent proposal · ${review.author.login}`
        : `Pull request description · ${review.author.login}`,
    ]),
  ]);
  if (review.description) {
    const lead = review.description.split(/\r?\n\s*\r?\n/, 1)[0] ?? "";
    context.append(
      el("p", { class: "seam-pre" }, [lead.length > 360 ? `${lead.slice(0, 360)}…` : lead]),
    );
    if (lead.length > 360 || lead !== review.description)
      context.append(
        el("details", { class: "seam-explanation" }, [
          el("summary", {}, ["Full description"]),
          el("p", { class: "seam-pre" }, [review.description]),
        ]),
      );
  } else
    context.append(
      notice("No description was supplied. Ask the author why this change is needed."),
    );
  if (source)
    context.append(el("a", { class: "seam-link", href: source }, ["View proposal on GitHub"]));
  else
    context.append(
      el("p", { class: "seam-muted" }, ["The original pull request link is unavailable."]),
    );
  return context;
}

/** @param {PullReview} review */
function responsibility(review) {
  if (!review.open) return "This pull request is closed.";
  if (readOnly) return READ_ONLY;
  if (!review.canSign.allowed) return review.canSign.reason;
  if (review.signatures.rule) return "No personal approval is required under this rule.";
  if (review.signatures.gate === "machine-code")
    return `You are ${review.viewer?.login}. You can review this code as an owner.`;
  return `You are ${review.viewer?.login}. You sign for ${review.canSign.groups.join(", ")}.`;
}

/** @param {PullReview["signatures"]} policy */
function verdict(policy) {
  const { gate, rule, needsPerson, missingGroups } = policy;
  if (rule)
    return `${rule.signedBy.join(" and ")} signed the rule ${rule.name}. This change is covered without an individual approval.`;
  if (gate === "none") return "No signature is needed.";
  if (gate === "machine-code") {
    if (policy.satisfied) return "An owner approved this code change.";
    return needsPerson?.length
      ? `Waiting for an approval from ${needsPerson.join(" or ")}.`
      : "Waiting for a person's approval.";
  }
  if (policy.satisfied) return "Every owner group has signed.";
  return missingGroups.length
    ? `Waiting for ${plural(missingGroups.length, "owner group")}.`
    : "Additional signatures are required.";
}

/** `<seam-contract>`: the pull request named by `?pull=<number>`, or the list of what waits. */
export class SeamContract extends HTMLElement {
  connectedCallback() {
    this.replaceChildren(el("p", { class: "seam-muted" }, ["Loading…"]));
    const pull = new URLSearchParams(location.search).get("pull");
    void (pull !== null && /^[1-9]\d*$/.test(pull) ? this.#loadReview(pull) : this.#loadList());
  }

  /** @param {unknown} error */
  #failed(error) {
    this.replaceChildren(
      notice(
        error instanceof Error && /^fetch failed$/i.test(error.message)
          ? "Seam could not reach GitHub to check the review. Check your connection and retry."
          : `This could not be read: ${error instanceof Error ? error.message : error}`,
      ),
      retryRead(),
      el("div", {}, [el("seam-button", { href: "/contract.html" }, ["Back to the list"])]),
    );
    this.setAttribute("ready", "");
  }

  async #loadList() {
    try {
      /** @type {[import("./api.js").Envelope<{ github: GitHubStatus, pulls: WaitingPull[] }>, import("./api.js").Envelope<SavedProposal[]>]} */
      const [waiting, proposals] = await Promise.all([
        getData("/api/pulls"),
        getData("/api/proposals"),
      ]);
      if (waiting.data.github.status === "ok")
        this.closest("seam-shell")?.setAttribute("review-count", String(waiting.data.pulls.length));
      this.#list(waiting.data, proposals.data);
    } catch (error) {
      this.#failed(error);
    }
  }

  /**
   * @param {{ github: GitHubStatus, pulls: WaitingPull[] }} waiting
   * @param {SavedProposal[]} proposals
   */
  #list(waiting, proposals) {
    const status = el("p", { role: "status" });
    const errors = el("ul", { class: "seam-errors" });

    const pulls = el("section", { class: "seam-card", "aria-labelledby": "waiting" }, [
      el("h2", { id: "waiting", class: "seam-label" }, ["Pull requests that change a signed file"]),
    ]);
    if (waiting.github.status !== "ok") {
      pulls.append(
        notice("GitHub pull requests are unavailable. You can still inspect saved proposals."),
        retryRead(),
      );
    } else if (waiting.pulls.length === 0) {
      pulls.append(
        el("p", { class: "seam-muted" }, ["No open pull request changes a signed file."]),
      );
    } else {
      pulls.append(
        el(
          "ul",
          { class: "seam-list" },
          waiting.pulls.map((pull) =>
            el("li", {}, [
              el("seam-row", {
                heading: pull.title,
                detail: `#${pull.number} by ${pull.author} · ${pull.signedFiles.join(", ")}`,
                href: `?pull=${pull.number}`,
              }),
            ]),
          ),
        ),
      );
    }

    const saved = el("section", { class: "seam-card", "aria-labelledby": "saved" }, [
      el("h2", { id: "saved", class: "seam-label" }, ["Proposals saved on this machine"]),
    ]);
    if (proposals.length === 0) {
      saved.append(el("p", { class: "seam-muted" }, ["None yet. Draft one in Components."]));
    } else {
      saved.append(
        el("p", { class: "seam-muted" }, [
          "Publishing opens a pull request on GitHub in your name. Nothing changes until it is signed and merged.",
        ]),
        el(
          "ul",
          { class: "seam-list" },
          proposals.map((proposal) => {
            const item = el("li", { class: "seam-proposal", "data-proposal": proposal.id }, [
              el("seam-row", {
                heading: proposal.reason.split("\n")[0] ?? "",
                detail: `${proposal.contract}, against revision ${proposal.baseRevision} · ${proposal.patch
                  .filter((operation) => operation.op !== "test")
                  .map((operation) => `${operation.path} = ${JSON.stringify(operation.value)}`)
                  .join(", ")}`,
              }),
            ]);
            if (proposal.pullRequest !== undefined) {
              item.append(
                el("seam-button", { href: `?pull=${proposal.pullRequest.number}` }, [
                  `Review pull request #${proposal.pullRequest.number}`,
                ]),
              );
              return item;
            }
            const publish = el("seam-button", {}, ["Publish as a pull request"]);
            publish.addEventListener("click", async () => {
              status.textContent = "";
              errors.replaceChildren();
              publish.setAttribute("disabled", "");
              try {
                /** @type {Awaited<ReturnType<typeof postData<SavedProposal>>>} */
                const result = await postData(
                  `/api/proposals/${encodeURIComponent(proposal.id)}/publish`,
                  {},
                );
                const pull = result.ok ? result.body.data.pullRequest : undefined;
                if (pull !== undefined) {
                  location.assign(`?pull=${pull.number}`);
                  return;
                }
                const refused = result.body.error;
                errors.replaceChildren(
                  ...[
                    refused?.message ?? "The proposal was not published.",
                    ...(refused?.errors ?? []).map((e) => `${e.message} (${e.code})`),
                  ].map((message) => el("li", {}, [message])),
                );
              } catch (error) {
                errors.replaceChildren(
                  el("li", {}, [
                    `The proposal could not be sent: ${error instanceof Error ? error.message : error}`,
                  ]),
                );
              }
              publish.removeAttribute("disabled");
            });
            item.append(publish);
            return item;
          }),
        ),
      );
    }

    this.replaceChildren(
      el("div", { class: "seam-stack-6" }, [
        el("header", { class: "seam-hero" }, [
          el("h1", {}, ["Reviews"]),
          el("p", { class: "seam-muted" }, [
            "An agreement changes only through a pull request that each owner group signs. Review one here, and sign or decline it.",
          ]),
        ]),
        pulls,
        saved,
        status,
        el("div", { role: "alert" }, [errors]),
      ]),
    );
    this.setAttribute("ready", "");
  }

  /** @param {string} number */
  async #loadReview(number) {
    try {
      /** @type {import("./api.js").Envelope<PullReview>} */
      const envelope = await getData(`/api/pulls/${number}`);
      this.#review(envelope.data, "");
    } catch (error) {
      this.#failed(error);
    }
  }

  /**
   * @param {PullReview} review
   * @param {string} said What the last action did, announced once.
   */
  #review(review, said) {
    const { gate, rule } = review.signatures;
    const machine = gate === "machine-code";
    const header = el("header", { class: "seam-stack-2 seam-hero seam-review-header" }, [
      el("p", { class: "seam-label seam-muted" }, [
        `Pull request #${review.number} · Opened by ${review.author.login} · into ${review.base} · at commit ${shortBuild(review.headSha)}`,
      ]),
      el("h1", {}, [review.title]),
      el("p", { class: "seam-review-role" }, [responsibility(review)]),
      el("p", { class: "seam-verdict" }, [
        el("seam-status", {
          state: rule
            ? "Delegated"
            : gate === "none"
              ? "Not required"
              : review.signatures.satisfied
                ? "signed"
                : "needs-person",
        }),
        verdict(review.signatures),
      ]),
    ]);
    if (!review.canSign.allowed || !review.open)
      header.querySelector(".seam-review-role")?.setAttribute("id", "why-not");
    const changes = el("section", { class: "seam-card seam-changes" }, [
      el("h2", {}, ["What changes"]),
    ]);
    if (review.contracts.length) changes.append(effect(review));
    const evidence = el("div", { class: "seam-stack-6" });
    const grid = el("div", { class: "seam-review-grid" }, [
      el("div", { class: "seam-stack-6" }, [changes, proposal(review)]),
      evidence,
    ]);
    const page = el("div", { class: "seam-stack-6" }, [header, grid]);

    for (const file of review.contracts) {
      const { diff } = file;
      const section = el("section", { class: "seam-stack-2", "data-contract": file.path }, [
        el("h3", { class: "seam-mono" }, [file.path]),
        el("p", {}, [
          diff.baseRevision === undefined
            ? `A new contract, at revision ${diff.headRevision ?? "unknown"}.`
            : diff.headRevision === undefined
              ? `Removes the agreement. The base is at revision ${diff.baseRevision}.`
              : `Base revision ${diff.baseRevision}, proposed revision ${diff.headRevision}.`,
        ]),
      ]);
      const component = /^\.seam\/contracts\/([^/]+)\.json$/.exec(file.path)?.[1];
      if (component && diff.baseRevision !== undefined) {
        const changed = diff.requirements.filter((item) => item.before !== undefined);
        if (!changed.length) section.append(agreementLink(component));
        for (const item of changed) section.append(agreementLink(component, item.id));
      }
      if (diff.unreadable) section.append(notice("The proposed file is not readable JSON."));
      if (file.errors.length > 0) {
        section.append(
          notice(
            `The proposed file is not a valid contract: ${file.errors.map((e) => `${e.message} (${e.code})`).join("; ")}`,
          ),
        );
      }
      if (diff.otherFields.length > 0) {
        section.append(
          notice(`Outside the requirements, this also changes: ${diff.otherFields.join(", ")}.`),
        );
      }
      if (diff.requirements.length === 0) {
        section.append(el("p", { class: "seam-muted" }, ["No requirement changes."]));
      } else {
        const table = el(
          "div",
          {
            class: "seam-scroll",
            role: "region",
            tabindex: "0",
            "aria-label": `Changes to ${file.path}`,
          },
          [
            el("table", { class: "seam-table seam-table-stack", role: "table" }, [
              el("caption", { class: "seam-label" }, ["Changes by requirement"]),
              el("thead", { role: "rowgroup" }, [
                el(
                  "tr",
                  { role: "row" },
                  ["Requirement", "Change", "Before", "After"].map((heading) =>
                    el("th", { scope: "col", role: "columnheader" }, [heading]),
                  ),
                ),
              ]),
              el(
                "tbody",
                { role: "rowgroup" },
                diff.requirements.map((change) =>
                  el("tr", { "data-change": change.change, role: "row" }, [
                    el("th", { scope: "row", role: "rowheader" }, [change.id]),
                    el("td", { role: "cell", "data-label": "Change" }, [
                      change.change[0]?.toUpperCase() + change.change.slice(1),
                    ]),
                    el(
                      "td",
                      { class: "seam-mono seam-pre", role: "cell", "data-label": "Before" },
                      [fieldLines(change.before, change.fields)],
                    ),
                    el("td", { class: "seam-mono seam-pre", role: "cell", "data-label": "After" }, [
                      fieldLines(change.after, change.fields),
                    ]),
                  ]),
                ),
              ),
            ]),
          ],
        );
        // The comparison above already states a single change. Its fields stay one click away.
        section.append(
          changes.querySelector(".seam-comparison")
            ? el("details", { class: "seam-fields" }, [
                el("summary", {}, ["Field by field"]),
                table,
              ])
            : table,
        );
      }
      section.append(
        el("p", { class: "seam-muted" }, [
          `${plural(diff.unchanged, "requirement is", "requirements are")} unchanged.`,
        ]),
      );
      changes.append(section);
    }

    const others = review.signedFiles.filter(
      (path) => !review.contracts.some((file) => file.path === path),
    );
    if (others.length > 0) {
      changes.append(
        el("section", { class: "seam-stack-2" }, [
          el("h3", { class: "seam-label" }, ["Other signed files changed"]),
          el("p", { class: "seam-mono" }, [others.join(", ")]),
        ]),
      );
    }
    if (machine) {
      changes.append(
        el("section", { class: "seam-stack-2", "aria-labelledby": "machine" }, [
          el("h3", { id: "machine", class: "seam-label" }, ["Code change by a machine account"]),
          el("p", {}, [
            `${review.author.login} wrote this change. It changes no signed file. One owner approves it, or a signed rule on ${review.base} covers it.`,
          ]),
          el(
            "ul",
            { class: "seam-reasons" },
            review.signatures.reasons.map((reason) => el("li", {}, [reason])),
          ),
        ]),
      );
    } else if (review.signedFiles.length === 0) {
      changes.append(
        notice("This pull request changes nothing under .seam/, so it needs no signature."),
      );
    }

    const signed = review.groups.filter((group) => !group.missing).length;
    if (review.signedFiles.length)
      evidence.append(
        el("section", { class: "seam-card", "aria-labelledby": "groups" }, [
          el("div", { class: "seam-review-heading" }, [
            el("h2", { id: "groups" }, ["Owner groups"]),
            el("span", { class: "seam-mono" }, [`${signed} of ${review.groups.length} signed`]),
          ]),
          el(
            "div",
            { class: "seam-owner-progress", "aria-hidden": "true" },
            review.groups.map((group) =>
              el("span", { "data-state": group.missing ? "needs-person" : "signed" }),
            ),
          ),
          el(
            "ul",
            { class: "seam-list" },
            review.groups.map((group) =>
              el("li", { class: "seam-group", "data-group": group.group }, [
                el("span", { class: "seam-concern", "data-concern": group.group }, [
                  group.group[0]?.toUpperCase() + group.group.slice(1),
                ]),
                el("span", { class: "seam-row-detail" }, [
                  group.missing
                    ? group.owners.length === 0
                      ? "No owner is named for this group."
                      : `Waiting for ${group.owners.join(" or ")}`
                    : `Signed by ${group.signedBy.join(", ")}`,
                ]),
                el("seam-status", { state: group.missing ? "needs-person" : "signed" }),
              ]),
            ),
          ),
          el("details", { class: "seam-explanation" }, [
            el("summary", {}, ["How signatures are counted"]),
            el(
              "ul",
              { class: "seam-reasons" },
              review.signatures.reasons.map((reason) => el("li", {}, [reason])),
            ),
          ]),
        ]),
      );

    const checks = el("section", { class: "seam-card", "aria-labelledby": "checks" }, [
      el("div", { class: "seam-review-heading" }, [
        el("h2", { id: "checks" }, [`Checks on ${shortBuild(review.headSha)}`]),
        ...(review.checks?.length
          ? [
              el("span", { class: "seam-mono" }, [
                `${review.checks.filter((c) => c.state === "success").length} of ${review.checks.length} passed`,
              ]),
            ]
          : []),
      ]),
    ]);
    const failures = review.checks?.filter((check) => check.state === "failure") ?? [];
    if (failures.length)
      header.append(
        notice(
          `${failures.map((check) => check.name).join(", ")} failed. Approval does not clear a failed check. GitHub may block the merge.`,
        ),
      );
    if (review.checks === null) checks.append(notice("The checks could not be read."));
    else if (review.checks.length === 0) {
      checks.append(el("p", { class: "seam-muted" }, ["No check has reported yet."]));
    } else {
      checks.append(
        el(
          "ul",
          { class: "seam-list" },
          review.checks.map((check) => {
            const url = evidenceUrl(check.url);
            return el("li", { class: "seam-check", "data-check": check.name }, [
              url
                ? el("a", { class: "seam-mono seam-link", href: url }, [check.name])
                : el("span", { class: "seam-mono" }, [check.name]),
              el("seam-status", { state: CHECK_STATES[check.state] }),
            ]);
          }),
        ),
      );
    }
    if (failures.some((check) => !evidenceUrl(check.url)))
      checks.append(el("p", { class: "seam-muted" }, ["Some failed checks have no details link."]));
    evidence.append(checks);
    if (said)
      grid.append(el("p", { class: "seam-notice", role: "status", tabindex: "-1" }, [said]));
    else grid.append(this.#actions(review));
    grid.append(
      el("div", {}, [el("seam-button", { href: "/contract.html" }, ["Back to the list"])]),
    );
    this.replaceChildren(page);
    if (said) {
      const status = this.querySelector("[role=status]");
      if (status instanceof HTMLElement) status.focus();
    }
    for (const button of this.querySelectorAll("[data-signs] button")) {
      button.setAttribute(
        "aria-describedby",
        review.canSign.allowed && review.open ? "review-effects" : "why-not",
      );
    }
    this.setAttribute("ready", "");
  }

  /**
   * Sign and decline. Someone who may not sign sees why, and the buttons do nothing.
   * @param {PullReview} review
   */
  #actions(review) {
    const status = el("p", { role: "status" });
    const errors = el("ul", { class: "seam-errors" });
    const account = review.viewer?.login ?? "";
    const section = el(
      "section",
      { class: "seam-card seam-decision", "aria-labelledby": "signature" },
      [
        el("h2", { id: "signature", class: "seam-section" }, ["Your decision"]),
        el("div", { class: "seam-decision-meta" }, [
          el("p", {}, [`GitHub account · ${account || "Unknown"}`]),
          el("p", { title: review.headSha }, [`Commit ${review.headSha}`]),
        ]),
      ],
    );
    if (review.open && account && review.canSign.allowed && !review.signatures.satisfied)
      section.setAttribute("data-state", "needs-person");
    const scope =
      review.open &&
      review.canSign.allowed &&
      review.signatures.gate === "signed-files" &&
      review.canSign.groups.length === 1
        ? review.canSign.groups[0]
        : null;
    const sign = el("seam-button", { variant: "primary", "data-signs": "" }, [
      scope ? `Sign for ${scope}` : "Sign",
    ]);
    const decline = el("seam-button", { "data-signs": "" }, ["Decline"]);
    const comment = /** @type {HTMLTextAreaElement} */ (
      el("textarea", {
        id: "review-comment",
        class: "seam-input",
        rows: "3",
        placeholder: "Optional for Sign. Required for Decline.",
        "aria-describedby": "review-effects",
      })
    );
    let locked = false;
    /** @param {boolean} value */
    function lock(value) {
      locked = value;
      for (const control of [sign, decline]) control.toggleAttribute("disabled", value);
      comment.readOnly = value;
    }
    lock(!review.canSign.allowed || !review.open || !account);

    /** @param {"sign"|"decline"} path */
    const act = async (path) => {
      if (locked) return;
      const text = comment.value.trim();
      if (path === "decline" && !text) {
        errors.replaceChildren(el("li", {}, ["Say why you are declining."]));
        comment.focus();
        return;
      }
      lock(true);
      errors.replaceChildren();
      section.setAttribute("aria-busy", "true");
      try {
        /** @type {Awaited<ReturnType<typeof postData<PullReview>>>} */
        const result = await postData(`/api/pulls/${review.number}/${path}`, {
          headSha: review.headSha,
          viewer: account,
          ...(path === "sign" ? { comment: text } : { reason: text }),
        });
        if (!result.ok) {
          const error = result.body.error;
          errors.append(el("li", {}, [error?.message ?? "GitHub refused the review."]));
          if (
            error?.code === "review/moved" ||
            error?.code === "review/account-changed" ||
            error?.code === "review/closed"
          ) {
            section.append(el("seam-button", { href: location.href }, ["Reload review"]));
          } else if (error?.code === "server/github-failed") {
            errors.append(
              el("li", {}, [
                "Check GitHub before reloading. The review may already have been posted.",
              ]),
            );
          } else lock(false);
          return;
        }
        const after = result.body.data;
        const remaining = after.signatures.missingGroups;
        const outcome =
          after.headSha !== review.headSha
            ? "The head changed. Review the new commit separately."
            : after.signatures.gate === "machine-code"
              ? "Owner approval recorded."
              : after.signatures.satisfied
                ? "Every owner group has now signed."
                : remaining.length
                  ? `Still waiting for ${remaining.join(", ")}.`
                  : "Additional signatures are required.";
        this.#review(
          after,
          path === "sign"
            ? `Signed as ${account} at commit ${shortBuild(review.headSha)}. ${outcome}`
            : `Declined as ${account}, with your reason.`,
        );
      } catch {
        errors.append(
          el("li", {}, ["The review could not be confirmed. Check GitHub before reloading."]),
        );
      } finally {
        section.removeAttribute("aria-busy");
      }
    };
    sign.addEventListener("click", () => void act("sign"));
    decline.addEventListener("click", () => void act("decline"));
    section.append(
      el("div", { class: "seam-field" }, [
        el("label", { for: "review-comment" }, ["Review comment"]),
        comment,
      ]),
      el("p", { class: "seam-muted", id: "review-effects" }, [
        "Sign posts an approval on this commit with your optional comment. Decline requests changes and requires a reason. Both post to GitHub in your name.",
      ]),
      el("div", { class: "seam-inline" }, [sign, decline]),
      status,
      el("div", { role: "alert" }, [errors]),
    );
    return section;
  }
}

customElements.define("seam-contract", SeamContract);
