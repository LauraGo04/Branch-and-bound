# Branch-and-Bound Explorer

An interactive, step-by-step Branch-and-Bound solver for the integer program

```
maximize   z = 8x₁ + 11x₂
subject to 5x₁ + 7x₂ ≤ 40
           4x₁ + 2x₂ ≤ 24
           x₁, x₂ ≥ 0, integer
```

## Features
- Problem formulation and LP relaxation (bound 63.556 at (4.889, 2.222))
- Branch-and-Bound implemented from scratch in `bb.js` (branching, bounding, pruning)
- LP subproblems solved by vertex enumeration (exact for two variables, no libraries)
- Step / auto-play / run-to-end controls
- Choice of node selection (best-bound, depth-first, breadth-first) and branching rule
- Dynamically generated SVG search tree; click any node to inspect it
- Feasible-region plot showing each node's subregion, LP optimum and incumbent
- Final results: optimal solution, objective value, nodes explored/pruned
- Optimal answer is cross-checked against exhaustive enumeration

**Expected result:** x₁* = 1, x₂* = 5, z* = 63 (11 nodes explored with the default settings).

## Files
- `index.html`, `style.css`: page and styling
- `bb.js`: LP solver and Branch-and-Bound algorithm
- `app.js`: visualization and controls

No build step and no dependencies. To run locally, open `index.html` in a browser.

## Deploy with GitHub Pages
1. Create a new **public** repository on GitHub.
2. Upload all five files to the repository root (`index.html` must be at the top level).
3. Go to **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**, select branch `main` and folder `/ (root)`, then **Save**.
4. After a minute, your site is live at `https://<your-username>.github.io/<repo-name>/`.
5. Submit that link.
