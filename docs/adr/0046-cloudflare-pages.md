# 0046 · Serve the public demo at the root of Cloudflare Pages

See [0054](0054-cloudflare-carbon.md) for the current Carbon routes and build requirements.

Use [Pages Git integration](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/) for production from `main` and preview deployments from branches. Cloudflare assigns the default `pages.dev` hostname. The [GitHub Pages demo](https://justiny.github.io/seam/demo/) and the checkout fixture used by the deployment scanner stay where they are.

Both builds use the [same list of public files](../../packages/ui/src/build-demo.ts). The Cloudflare build recreates its own output directory on each run. The site needs no runtime secrets, API, Functions, checkout fixture or access to real reviews. The URL fragment selects a view. Simulated decisions stay in the current tab.

## One-time setup

In Cloudflare Workers & Pages, create a **Pages** project using **Connect to Git**. Grant the GitHub integration access to `justiny/seam` only. Use Git integration from the start because a Direct Upload project cannot switch to Git integration.

| Setting | Value |
| --- | --- |
| Project | `seam-demo` |
| Production branch | `main` |
| Root | Repository root |
| Framework preset | None |
| Build command | `npm run build:cloudflare` |
| Output directory | `dist-cloudflare` |
| Environment variables for both production and previews | `SKIP_DEPENDENCY_INSTALL=1`, `NODE_VERSION=26.15.0` |
| Preview branches | All non-production branches |

The build only uses Node built-ins. Keep [automatic deployments](https://developers.cloudflare.com/pages/configuration/branch-build-controls/) enabled for production and previews. Treat previews as public. No Cloudflare token needs to be stored in GitHub.

## Verify and recover

Run `npm run build:cloudflare` and `npx wrangler pages dev` for local verification. Run `node --test packages/ui/src/pages.test.ts` for both URL layouts and the public asset checks.

On the assigned Pages URL, open `/#components/proposed` and confirm the renewal price crosses the boundary. Request a layout change, check History, then reload to confirm the simulated response clears. Check the next branch deployment for a separate preview URL. If production fails, roll back to the previous successful deployment in Pages or use the GitHub Pages demo.
