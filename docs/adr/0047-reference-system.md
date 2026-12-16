# 0047 · Use IBM Carbon for the first external design system pilot

**V4.1 selection.** Use Carbon React’s Data Table in a product that consumes the published library. The [pilot question](../pilot/transaction-density.md) is whether to allow denser rows when reconciling payments. That decision stays open. Carbon maintainers own the library. The consuming team owns its promises to users.

## What would make this a useful test?

We need two defensible choices from the same library, guidance a designer and developer can inspect together, and an observable consequence that still leaves something for people to decide. The comparison below uses public documentation. Only Carbon was rendered.

| Candidate | Can we vary density without inventing a new component? | What could both people inspect? | Fit for this case |
| --- | --- | --- | --- |
| [Carbon React](https://carbondesignsystem.com/components/data-table/style/) | Five named sizes with published heights | Row, header and toolbar pairings, [selection](https://carbondesignsystem.com/components/data-table/usage/) and [keyboard guidance](https://carbondesignsystem.com/components/data-table/accessibility/) | First choice. We can compare a published dimension to an actual rendering, then ask whether the product should permit it. |
| [GitHub Primer](https://primer.style/product/components/data-table/) | Yes, including condensed and normal | Density examples and selectable rows | Closest alternative. Carbon gives us an explicit size table and related toolbar changes for the first comparison. |
| [Adobe React Spectrum v3](https://react-spectrum.adobe.com/v3/TableView.html) | Yes, compact, regular and spacious | Density, selection and overflow options | Strong alternative if the decision shifts to truncation versus wrapping. |
| [Shopify Polaris](https://shopify.dev/docs/api/app-home/latest/web-components/layout-and-structure/table) | The documented responsive pattern can turn a table into a list | How content reorganizes on narrow screens | A change in representation would complicate this particular comparison. |
| [shadcn/ui](https://ui.shadcn.com/docs/components/data-table) | The team composes its own table with TanStack Table | The application’s source and chosen controls | Better for a later question about ownership of copied and modified components. |

## What we measured

Two selectable rows from the published packages, with invented data. Heights below are CSS pixels, in short then long payee order.

| Viewport | Large (`lg`, nominal 48) | Small (`sm`, nominal 32) |
| --- | --- | --- |
| 1280 × 800 | 48, 48 | 32, 32 |
| 390 × 800 | 48, 48 | 32, 50 |

**Large at 390px**

![Large rows with a two-line second payee](0047/large.png)

**Small at 390px**

![The first row shrinks while the second grows to fit the payee](0047/small.png)

The same setting saved 32px across the two desktop rows and 14px across the two narrow rows. The long name wrapped in both narrow layouts. A sample of the first row alone would have overstated the savings. These measurements say nothing about mistaken selections or the clickable area of the checkbox.

### Repeating the comparison

In an isolated directory use [@carbon/react 1.122.1](https://www.npmjs.com/package/@carbon/react/v/1.122.1) (Apache-2.0), @carbon/styles 1.121.0, React and React DOM 19.3.1, and Playwright 1.66.0 Chromium. Render the following with React DOM’s `renderToStaticMarkup` in a standards-mode document at each width, once per size.

```jsx
<Table size={size}>
  <TableBody>
    {["ACME", "ACME International Settlement Services Limited"].map((name, i) => (
      <TableRow key={i} data-seam-part={"payment" + i}>
        <TableSelectRow id={"ref" + i} name={"ref" + i}
          aria-label={"Select payment " + i} onSelect={() => {}} />
        <TableCell>{name}</TableCell>
        <TableCell>$128.00</TableCell>
      </TableRow>
    ))}
  </TableBody>
</Table>
```

Load only `@carbon/styles/css/styles.min.css`, block external requests and measure each `tbody tr` with `getBoundingClientRect().height`. Both part attributes survived rendering. This was a geometry check with fallback fonts, no headers, no toolbar and no interaction testing. Repeat with product fonts, full columns and selectable data before relying on these values. Reconsider Primer if the complete table requires a fork or private selectors to collect evidence reliably.

This selection adds no application dependencies, signed requirements, authority or production data. Preserve upstream license and notice obligations when distributing the library.
