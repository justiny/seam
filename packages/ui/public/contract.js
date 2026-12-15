// The Reviews screen: review a pull request that changes signed files, and sign or decline
// it, without opening GitHub. With no pull request chosen it lists the ones waiting, and the
// proposals saved on this machine that can be published.

import { agreementLink } from "./agreement-links.js";
import { getData, plural, postData, shortBuild } from "./api.js";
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

    const pulls = el("section", { class: "seam-stack-2", "aria-labelledby": "waiting" }, [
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

    const saved = el("section", { class: "seam-stack-2", "aria-labelledby": "saved" }, [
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
        el("div", { class: "seam-stack-2" }, [
          el("h1", {}, ["Reviews"]),
          el("p", { class: "seam-muted" }, [
            "A contract changes only through a pull request that each owner group signs. Review one here, and sign or decline it.",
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
    const waiting = review.signatures.missingGroups;
    const { gate, rule, needsPerson } = review.signatures;
    // A machine account's code change: one owner approves it, or a signed rule covers it.
    const machine = gate === "machine-code";
    const verdict = machine
      ? review.signatures.satisfied
        ? rule === undefined
          ? "An owner approved this code change."
          : `Covered by rule ${rule.name}, signed by ${rule.signedBy.join(" and ")}. Nobody signed this pull request.`
        : needsPerson === undefined || needsPerson.length === 0
          ? "Waiting for a person's approval."
          : `Waiting for an approval from ${needsPerson.join(" or ")}.`
      : review.signedFiles.length === 0
        ? "No signature is needed."
        : review.signatures.satisfied
          ? "Every owner group has signed."
          : `Waiting for ${waiting.join(", ")}.`;
    const header = el("div", { class: "seam-stack-2" }, [
      el("span", { class: "seam-label" }, [`Pull request #${review.number}`]),
      el("h1", {}, [review.title]),
      el("p", { class: "seam-muted" }, [
        `Opened by ${review.author.login} · into ${review.base} · at commit ${shortBuild(review.headSha)}`,
      ]),
      el("p", { class: "seam-verdict" }, [
        el("seam-status", { state: review.signatures.satisfied ? "signed" : "needs-person" }),
        verdict,
      ]),
    ]);
    if (!review.open) header.append(notice("This pull request is no longer open."));

    const page = el("div", { class: "seam-stack-6" }, [header]);

    for (const file of review.contracts) {
      const { diff } = file;
      const section = el("section", { class: "seam-stack-2", "data-contract": file.path }, [
        el("h2", { class: "seam-mono" }, [file.path]),
        el("p", {}, [
          diff.baseRevision === undefined
            ? `A new contract, at revision ${diff.headRevision ?? "unknown"}.`
            : diff.headRevision === undefined
              ? `Removes the contract. The base is at revision ${diff.baseRevision}.`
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
        section.append(
          el(
            "div",
            {
              class: "seam-scroll",
              role: "region",
              tabindex: "0",
              "aria-label": `Changes to ${file.path}`,
            },
            [
              el("table", { class: "seam-table" }, [
                el("caption", { class: "seam-label" }, ["Changes by requirement"]),
                el("thead", {}, [
                  el(
                    "tr",
                    {},
                    ["Requirement", "Change", "Before", "After"].map((heading) =>
                      el("th", { scope: "col" }, [heading]),
                    ),
                  ),
                ]),
                el(
                  "tbody",
                  {},
                  diff.requirements.map((change) =>
                    el("tr", { "data-change": change.change }, [
                      el("th", { scope: "row" }, [change.id]),
                      el("td", {}, [change.change[0]?.toUpperCase() + change.change.slice(1)]),
                      el("td", { class: "seam-mono seam-pre" }, [
                        fieldLines(change.before, change.fields),
                      ]),
                      el("td", { class: "seam-mono seam-pre" }, [
                        fieldLines(change.after, change.fields),
                      ]),
                    ]),
                  ),
                ),
              ]),
            ],
          ),
        );
      }
      section.append(
        el("p", { class: "seam-muted" }, [
          `${plural(diff.unchanged, "requirement is", "requirements are")} unchanged.`,
        ]),
      );
      page.append(section);
    }

    const others = review.signedFiles.filter(
      (path) => !review.contracts.some((file) => file.path === path),
    );
    if (others.length > 0) {
      page.append(
        el("section", { class: "seam-stack-2" }, [
          el("h2", { class: "seam-label" }, ["Other signed files changed"]),
          el("p", { class: "seam-mono" }, [others.join(", ")]),
        ]),
      );
    }
    if (machine) {
      page.append(
        el("section", { class: "seam-stack-2", "aria-labelledby": "machine" }, [
          el("h2", { id: "machine", class: "seam-label" }, ["Code change by a machine account"]),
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
      page.append(
        notice("This pull request changes nothing under .seam/, so it needs no signature."),
      );
    }

    const groups = review.signedFiles.length === 0 ? el("div", { hidden: "" }) : page;
    groups.append(
      el("section", { class: "seam-stack-2", "aria-labelledby": "groups" }, [
        el("h2", { id: "groups", class: "seam-label" }, ["Owner groups"]),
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
        el(
          "ul",
          { class: "seam-reasons" },
          review.signatures.reasons.map((reason) => el("li", {}, [reason])),
        ),
      ]),
    );

    const checks = el("section", { class: "seam-stack-2", "aria-labelledby": "checks" }, [
      el("h2", { id: "checks", class: "seam-label" }, ["Checks on this commit"]),
    ]);
    if (review.checks === null) checks.append(notice("The checks could not be read."));
    else if (review.checks.length === 0) {
      checks.append(el("p", { class: "seam-muted" }, ["No check has reported yet."]));
    } else {
      checks.append(
        el(
          "ul",
          { class: "seam-list" },
          review.checks.map((check) =>
            el("li", { class: "seam-group", "data-check": check.name }, [
              el("span", { class: "seam-mono" }, [check.name]),
              el("span", {}),
              el("seam-status", { state: CHECK_STATES[check.state] }),
            ]),
          ),
        ),
      );
    }
    page.append(checks);
    page.append(this.#actions(review, said));
    page.append(
      el("div", {}, [el("seam-button", { href: "/contract.html" }, ["Back to the list"])]),
    );
    this.replaceChildren(page);
    if (!review.canSign.allowed) {
      // The reason is read out with each button, not only shown beside it. The buttons exist
      // only once they are on the page.
      for (const button of this.querySelectorAll("[data-signs] button")) {
        button.setAttribute("aria-describedby", "why-not");
      }
    }
    this.setAttribute("ready", "");
  }

  /**
   * Sign and decline. Someone who may not sign sees why, and the buttons do nothing.
   * @param {PullReview} review
   * @param {string} said
   */
  #actions(review, said) {
    const status = el("p", { role: "status" }, [said]);
    const errors = el("ul", { class: "seam-errors" });
    const { canSign } = review;
    const allowed = canSign.allowed && review.open;
    const section = el("section", { class: "seam-form", "aria-labelledby": "signature" }, [
      el("h2", { id: "signature", class: "seam-section" }, ["Your signature"]),
      el("p", {}, [
        review.viewer === null
          ? "GitHub did not say who you are."
          : canSign.allowed
            ? `You are ${review.viewer.login}. You sign for ${canSign.groups.join(", ")}.`
            : `You are ${review.viewer.login}.`,
      ]),
    ]);
    if (!canSign.allowed)
      section.append(el("p", { class: "seam-notice", id: "why-not" }, [canSign.reason]));
    else if (!review.open) section.append(notice("A closed pull request cannot be signed."));

    /**
     * @param {string} path
     * @param {Record<string, string>} body
     * @param {(after: PullReview) => string} done
     */
    const act = async (path, body, done) => {
      status.textContent = "";
      errors.replaceChildren();
      try {
        /** @type {Awaited<ReturnType<typeof postData<PullReview>>>} */
        const result = await postData(`/api/pulls/${review.number}/${path}`, {
          headSha: review.headSha,
          ...body,
        });
        if (result.ok) {
          this.#review(result.body.data, done(result.body.data));
          return;
        }
        errors.replaceChildren(
          el("li", {}, [result.body.error?.message ?? "GitHub refused the review."]),
        );
      } catch (error) {
        errors.replaceChildren(
          el("li", {}, [
            `The review could not be sent: ${error instanceof Error ? error.message : error}`,
          ]),
        );
      }
    };

    const sign = el("seam-button", { variant: "primary", "data-signs": "" }, ["Sign"]);
    const reasonId = "decline-reason";
    const reason = /** @type {HTMLTextAreaElement} */ (
      el("textarea", { id: reasonId, class: "seam-input", rows: "3" })
    );
    const decline = el("seam-button", { "data-signs": "" }, ["Decline"]);
    if (!allowed) {
      sign.setAttribute("disabled", "");
      decline.setAttribute("disabled", "");
      reason.setAttribute("readonly", "");
    }
    sign.addEventListener("click", () =>
      act("sign", {}, (after) =>
        after.signatures.satisfied
          ? `Signed as ${review.viewer?.login} at commit ${shortBuild(review.headSha)}. Every owner group has now signed.`
          : `Signed as ${review.viewer?.login} at commit ${shortBuild(review.headSha)}. Still waiting for ${after.signatures.missingGroups.join(", ")}.`,
      ),
    );
    decline.addEventListener("click", () => {
      if (reason.value.trim() === "") {
        status.textContent = "";
        errors.replaceChildren(el("li", {}, ["Say why you are declining."]));
        return;
      }
      void act(
        "decline",
        { reason: reason.value },
        () => `Declined as ${review.viewer?.login}, with your reason.`,
      );
    });

    section.append(
      el("p", { class: "seam-muted" }, [
        "Signing posts an approving review on GitHub in your name, for this exact commit. Declining posts a review requesting changes, with your reason.",
      ]),
      el("div", {}, [sign]),
      el("div", { class: "seam-field" }, [
        el("label", { for: reasonId }, ["Reason for declining"]),
        reason,
      ]),
      el("div", {}, [decline]),
      status,
      el("div", { role: "alert" }, [errors]),
    );
    return section;
  }
}

customElements.define("seam-contract", SeamContract);
