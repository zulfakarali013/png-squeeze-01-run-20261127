#!/usr/bin/env python3
# Dev yardstick only (not part of the entry): zopfli's zlib size for a raw filtered stream.
import sys, time, zopfli.zlib as z
d = open(sys.argv[1], 'rb').read()
for it in [int(x) for x in sys.argv[2:]] or [15]:
    t = time.time()
    out = z.compress(d, numiterations=it, blocksplitting=True)
    print('zopfli iters', it, 'bytes', len(out), 'sec', round(time.time() - t, 1))
