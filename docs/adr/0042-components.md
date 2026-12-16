# 0042 · Inspect a component across scenarios

This applies [the v3 visual direction](0037-v3-visual-direction.md) to Components. The question for a designer and developer is whether a difference comes from the signed requirement, a measured result or the product running today.

## Count each check once

The denominator is the number of signed requirements times the number of scenarios in the contract. Structure and the headline share the same results. A checked scenario needs one matching observation for the component, requirement and check kind. Its scan must match the revision and follow the latest recorded change to that requirement. The screen distinguishes unverified measurements, unchecked scenarios and pending rollout. A signed exception explains a failure and leaves it in the failure count. A manual check awaiting someone stays separate from passes.

## Inspect the evidence

Canvas shows the live target at the declared viewport. It scrolls inside its frame when the available space is smaller. Selecting a scenario in Structure also updates Canvas, the underlined scenario labels and the URL. The inspector follows the matrix on phones. Expand **Measurements and history** for the exact values and recorded changes. Current agreement opens the signed terms. The contract names owners at the component level, so the matrix assigns no concern to individual requirements.

Code highlights only recorded source lines. The draft form remains mounted when changing views. Saving a patch still writes a proposal on this machine.

## Browser examples

These examples use a simulated scan and the local checkout fixture. The long list exceeds the signed limit. Two manual checks still need a person.

| View | Desktop | Phone |
| --- | --- | --- |
| Canvas | [1360 px](0042/Canvas-1360.png) | [390 px](0042/Canvas-390.png) |
| Structure | [1360 px](0042/Structure-1360.png) | [390 px](0042/Structure-390.png) |
| Code | [1360 px](0042/Code-1360.png) | [390 px](0042/Code-390.png) |
