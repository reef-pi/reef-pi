# Ramp implementation plan

1. Add Python safety, distribution and timing tests under scripts/performance/ramp. Verify failure before implementing the helpers.
2. Implement the profile, tagged graph reconciliation, guarded CLI and native monitoring. Validate against a disposable development controller before using an authorized installed controller.
3. Record stage samples, stop behavior, final timer and output state. Check persistence in Chrome, publish only sanitized evidence and leave hardware limits explicit.
