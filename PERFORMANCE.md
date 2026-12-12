# Browser performance

The app ran locally in headless Chromium 160.0.8195.19 on Linux 7.0.0-1017-oracle. The VM exposes eight logical CPUs and identifies the processor as AMD EPYC 9J14. Chromium reported ANGLE Vulkan 1.3 SwiftShader Device (Subzero). This is CPU software rendering. No physical mobile browser or hardware-accelerated GPU was available for a benchmark. The 60 FPS desktop and 30 FPS phone targets remain unverified on the target hardware.

## Interactive measurements

The assembled view ran at 700 RPM and 0.025× playback with a stationary camera. After six warmup callbacks, Playwright counted callbacks with actual crank advance over 32 animation frames. The app lowers resolution during motion, then restores higher resolution and ambient occlusion. The 390 × 844 run emulates touch, device pixels and viewport size on the same machine.

| CSS viewport | Motion buffer | Live assembled | Completed draws per second, assembled | Crank mechanism | Single cylinder |
|---|---|---:|---:|---:|---:|
| 1280 × 800 | 922 × 420 | 18.1 FPS | 18.4 | 5.0 | 20.9 |
| 390 × 844 | 281 × 451 | 29.5 FPS | 35.0 | 11.6 | 40.9 |

The last three columns time 18 draws after three warmups with one synchronous readback per draw, excluding the animation scheduler wait and UI. They measure rendering throughput. Real interaction depends on the scheduler, device and camera changes. The processor can slow substantially when the two-million-triangle exploded assembly or a section plane moves.

The display reduced 4,496 original meshes to 1,036 display objects including 217 instanced batches in the full-scene CPU check. At rest the browser additionally omits enclosed parts on assembled views. Fixed-camera software playback reuses depth and color for stationary surfaces. The visible moving geometry still updates from the same crankshaft pose. Caches invalidate on camera, display or assembly changes.

Reproduce with `node scripts/browser.mjs bench`. [Frame samples and renderer details](reports/performance.json) · [CPU synchronization](reports/display-benchmark.json). The short run does not establish a long-term leak rate or estimate GPU performance.
