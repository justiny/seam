// The components the spike covers, written by hand. Each one names a real Carbon story, the
// element a check starts from, and a few requirements a team that adopts Carbon could sign.
//
// The numbers come from Carbon's published guidance: control heights from its size tables,
// and 24 by 24 CSS pixels from WCAG 2.2 target size (minimum). They are a consuming team's
// promises, not Carbon's. Carbon's maintainers have agreed to none of them.

import type { Requirement } from "@seam/core";

export interface Component {
  /** Contract id. */
  id: string;
  /** Storybook story id, as in the Storybook's index.json. */
  story: string;
  /** CSS selector for the element the checks start from. It must match exactly once. */
  locator: string;
  /** Parts other than the root, each with the selector that finds it. Carbon marks none. */
  parts?: Record<string, string>;
  /** Where the component's code lives in Carbon's repo. */
  code: string;
  requirements: Requirement[];
}

const axe: Requirement = { id: "axe-clean", kind: "axe" };
const height = (id: string, min: number): Requirement => ({
  id,
  kind: "min-size",
  part: "root",
  width: 24,
  height: min,
});
const src = (name: string) => `packages/react/src/components/${name}`;

export const components: Component[] = [
  {
    id: "button",
    story: "components-button--default",
    locator: "#storybook-root .cds--btn",
    // The fill is declared on the variant's class, so the variant is its own part.
    parts: { primary: ".cds--btn--primary" },
    code: src("Button/Button.tsx"),
    requirements: [
      height("default-height", 48),
      {
        id: "fill-rendered",
        kind: "style-equals-token",
        part: "root",
        property: "background-color",
        token: "cds.button-primary",
      },
      {
        id: "fill-binding",
        kind: "token-binding",
        part: "primary",
        property: "background-color",
        token: "cds.button-primary",
      },
      { id: "named", kind: "accessible-name", part: "root", pattern: "\\S" },
      axe,
    ],
  },
  {
    id: "text-input",
    story: "components-textinput--default",
    locator: "#storybook-root input.cds--text-input",
    code: src("TextInput/TextInput.tsx"),
    requirements: [
      height("default-height", 40),
      {
        id: "text-color",
        kind: "style-equals-token",
        part: "root",
        property: "color",
        token: "cds.text-primary",
      },
      { id: "named", kind: "accessible-name", part: "root", pattern: "\\S" },
      axe,
    ],
  },
  {
    id: "checkbox",
    story: "components-checkbox--default",
    locator: "#storybook-root label[for='checkbox-label-1']",
    code: src("Checkbox/Checkbox.tsx"),
    requirements: [height("target-size", 24), axe],
  },
  {
    id: "tag",
    story: "components-tag--read-only",
    locator: "#storybook-root .cds--tag:first-child",
    code: src("Tag/Tag.tsx"),
    requirements: [height("default-height", 24), axe],
  },
  {
    id: "link",
    story: "components-link--default",
    locator: "#storybook-root a.cds--link",
    code: src("Link/Link.tsx"),
    requirements: [
      {
        id: "link-color",
        kind: "style-equals-token",
        part: "root",
        property: "color",
        token: "cds.link-primary",
      },
      height("target-size", 24),
      axe,
    ],
  },
  {
    id: "toggle",
    story: "components-toggle--default",
    locator: "#storybook-root .cds--toggle",
    parts: { switch: ".cds--toggle__switch" },
    code: src("Toggle/Toggle.tsx"),
    requirements: [
      { id: "switch-size", kind: "min-size", part: "switch", width: 48, height: 24 },
      axe,
    ],
  },
  {
    id: "tile",
    story: "components-tile--default",
    locator: "#storybook-root .cds--tile",
    code: src("Tile/Tile.tsx"),
    requirements: [
      {
        id: "padding-rendered",
        kind: "style-equals-token",
        part: "root",
        property: "padding-top",
        token: "cds.spacing-05",
      },
      {
        id: "padding-binding",
        kind: "token-binding",
        part: "root",
        property: "padding",
        token: "cds.spacing-05",
      },
      axe,
    ],
  },
  {
    id: "accordion",
    story: "components-accordion--default",
    locator: "#storybook-root .cds--accordion__item:first-child .cds--accordion__heading",
    code: src("Accordion/Accordion.tsx"),
    requirements: [
      height("heading-height", 40),
      { id: "named", kind: "accessible-name", part: "root", pattern: "\\S" },
      axe,
    ],
  },
  {
    id: "search",
    story: "components-search--default",
    locator: "#storybook-root input.cds--search-input",
    code: src("Search/Search.tsx"),
    requirements: [
      height("default-height", 40),
      { id: "named", kind: "accessible-name", part: "root", pattern: "\\S" },
      axe,
    ],
  },
  {
    id: "inline-notification",
    story: "components-notifications-inline--default",
    locator: "#storybook-root .cds--inline-notification",
    code: src("Notification/Notification.tsx"),
    requirements: [height("min-height", 48), axe],
  },
];
