# GPIO and profiles implementation plan
**Goal:** Exercise production digital writes and profile an isolated controller.
**Architecture:** Separate Linux driver probe and authenticated development workload. No implicit physical fallback.
**Tech Stack:** Go, go-gpiocdev, chi, pprof.
**Spec:** docs/superpowers/specs/2026-12-23-native-gpio.md

1. Audit five pinned identities and chip providers read-only. Test unknown, claimed and reserved line rejection and cancellation before enabling a bounded probe.
2. Prove missing profiler endpoints with chi tests. Restrict new routes to loopback development with profiling enabled. Test remote rejection.
3. Build the daemon and exercise a fresh loopback fixture with mock lighting and dosing. Verify OFF, collect private profiles and publish only aggregate observations.
4. Run race tests, vet and ARM cross-builds. Record blocked physical checks separately from controller results.
