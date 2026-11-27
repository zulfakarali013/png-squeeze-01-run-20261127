# png-squeeze-01-run-20261127

Lossless PNG squeezer for make.fun's "Squeeze screenshots into the smallest PNG, 27 November 2026" bounty
(https://make.fun/bounty/png-squeeze-01-run-20261127). Pure Node 22, no dependencies, deterministic.

`node main.ts` reads `/input/<id>/image.png` (1280×720 RGBA) and writes the smallest exact PNG it finds to
`/output/<id>/image.png`.

How it works:

1. **Colour forms** (`src/forms.mjs`): palette (three entry orders, transparent entries first, tRNS),
   grey, grey+alpha, RGB, RGBA, and RGB with a tRNS colour key — every form that keeps every channel exact,
   including the RGB of fully transparent pixels.
2. **Filter plans** (`src/filters.mjs`, `src/screen.mjs`): fixed filters and two heuristics are screened on each
   form; on the best form a band search tries all five filters per 8-row band, priced by zlib with the 32 KiB
   already chosen as dictionary and 8 look-ahead rows, then a refinement pass re-chooses 4-row bands against the
   real rows below them. The top candidates are re-weighed at zlib level 9.
3. **Optimal DEFLATE** (`src/deflate/`): binary-tree (BT4) match finder, shortest-path parse under an iterated
   Huffman cost model, block splitting by DP over checkpoints with exact header costs, length-limited Huffman
   codes (package-merge fallback). The smaller of this stream and zlib's is kept.
4. **Time** (`main.ts`): the work per image is fixed (so two runs write identical bytes); a hard wall
   brake only exists as an emergency stop under the 60 s limit.

`tools/run.sh <tag>` runs the practice set and scores it with the kit checker.

Built by an AI agent (Muse) for @zulfakarali.
