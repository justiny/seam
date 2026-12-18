# 0064 · `seam init` writes the first agreements from a Storybook

Date: 2026-12-18
Status: Proposed

## Context

Seam had no way in. A project needed a scenario list, an owners file and one agreement per component before the first scan, all written by hand. The Carbon spike ([0062](0062-scan-unmarked-code.md)) got past this with a script that only worked for Carbon. Justin asked what a person with a design system does first, and there was no answer.

A Storybook already holds the list Seam needs: every component, and every state somebody thought worth showing.

## Decision

`seam init --storybook <folder | url> --owner <github login> [--tokens <file>]` writes a `.seam/` folder into a project that has none.

1. **One agreement per component, one scenario per story.** A component is a story title in the Storybook's `index.json`. A scenario opens the story's own frame at 1280 by 800 and locates `#storybook-root`.
2. **One requirement to start: an automated accessibility check finds nothing.** It needs no marks in the code, no tokens and no opinion. Everything else in an agreement is a choice, and a person makes it.
3. **A person names the owner.** `--owner` is required and signs for all three groups, with `allowOverlap` on. Seam does not read a login from git or `gh` and write it down as the answerable person.
4. **It never writes over a `.seam/` folder.** Once the folder exists, only a merged pull request changes it (INV-2). `init` is for the moment before that.
5. **It validates what it wrote and prints the next three commands**: scan, index, serve.
6. **Tokens.** An agreement must name a tokens file. `--tokens` names the project's own. Without it, `init` writes an empty `.seam/tokens.json`.

Only the `index.json` that Storybook 7 and later write is read.

## Consequences

A library the size of Carbon gets 135 agreements and 530 scenarios in under a second, and a scan of all of them takes about four minutes.

The starting agreements are thin on purpose. A first scan shows accessibility failures and nothing about spacing, color or size until somebody writes those requirements.

`source.code` is the story file, because that is the only path the index gives. The Code view shows the story, not the component.

## Not done

- A project with no Storybook.
- Phone-width scenarios, dark themes, or more than one viewport per story.
- Guessing parts, tokens or style requirements from the code.
- Setting up the GitHub workflows, branch protection and the bundles branch. Those are still done by hand.
