# Repeatable dashboard performance on Pi 3 A+ (#3319)

Extend the [original design](2026-11-29-pi-performance-3319-design.md) and preserve the previous Buster run. Use the Linux browser protocol with an isolated ARM64 Trixie daemon serving both locked UI builds over the same SSH tunnel on Wi-Fi. Direct LAN exposure would expose a disposable default account. A tunnel adds cost, so compare only within this run. A desktop viewport cannot establish physical phone performance.

An API-only seed must leave the first application navigation to the cache-disabled timer. Validate the actual origin after that navigation. The last route is Configuration. Return to the ready dashboard before collecting CPU and RSS and capture the sampled route. Keep transition and sampler timings separate. Reject a missing dashboard or a failed required poll. Preserve raw timings, URLs with anonymized host, and per-second process counters for five alternating pairs. Compare JS, CSS, fonts, first load, ten warm transitions, their aggregate and 60 seconds of polling. Use the existing materiality rules. Investigate flagged costs and require evidence before changing the shipped app.

## Compact navigation follow-up

Profiling at 390 CSS pixels showed the drawer moves every link 24 pixels horizontally while opening. A shorter slide still moves tap targets. Preserve the fade and reduced-motion override, with no slide. Freeze the animation in Playwright and compare the initial link position with its final position. Compare both builds and the fix at 1280 and 390 CSS pixels on the seeded Pi. Report actionability wait separately from click-to-frame work. Avoid a timing assertion in CI.
