# 0039 · Shared components and navigation

This implements step two of [ADR 0037](0037-v3-visual-direction.md). A person reviewing a change can see what is waiting across the team while keeping the question of who must sign with the proposal.

## What the counts mean

Findings counts open findings from the latest scan. Reviews counts open pull requests that change signed files. Both are team totals. A confirmed empty queue shows zero. When GitHub cannot confirm the queue, the link remains available without a number. Findings also needs a scan. Overview keeps its separate personal queue.

The shell reads the existing endpoints asynchronously. Screens already reading a list supply its count. Late responses update the links in place so keyboard focus stays where the reader put it. On small screens all five links wrap into rows and keep their 44 px targets.

## How to review

Open `/dev/components.html` with `seam serve`. The [wide gallery](0039/gallery-1360.png) and [phone gallery](0039/gallery-390.png) use example data. The segmented control keeps the tab keyboard model. Cards and stats use native articles and definition lists. The check distribution prints the counts beside the graphic and distinguishes zero checks from unavailable evidence.

In the simulated [desktop review](0039/review.png) and [phone review](0039/phone.png), one group has signed, two still need people and a scan failed. Each state has a word and a mark. The square calls for a person, the dashed square means pending and the circle marks other states. The review layout itself belongs to a later step.
