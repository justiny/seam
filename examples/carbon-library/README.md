# Carbon library spike

Points Seam's scanner at IBM Carbon's own Storybook. The commands and the results are in [the research note](../../docs/research/carbon-library.md).

- `components.ts`: ten contracts written by hand.
- `stage.ts`: writes a Seam workspace to `.targets/carbon-workspace`. With `--all` it adds one generated contract for every other story title.
- `serve.ts`: serves the built Storybook as a scan target.

Carbon is Apache-2.0. Its checkout lives under `.targets/`, which git ignores. Nothing of Carbon's is committed here.
