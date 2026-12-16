package telemetry

import "testing"

// Exercise the same config swap as the API while the health worker publishes.
// All outputs are disabled so this never contacts a provider.
func TestConcurrentTelemetryReload(t *testing.T) {
	tele := TestTelemetry(nil)
	tele.applyConfig(TelemetryConfig{CurrentLimit: 1, HistoricalLimit: 2})
	done := make(chan struct{})
	go func() {
		defer close(done)
		for i := 1; i <= 200; i++ {
			tele.applyConfig(TelemetryConfig{CurrentLimit: i, HistoricalLimit: i * 2})
		}
	}()
	for i := 0; i < 200; i++ {
		tele.EmitMetric("system", "load", 1)
		tele.Mail("status", "body")
		stats := tele.NewStatsManager("health").(*mgr)
		if stats.HistoricalLimit != 2*stats.CurrentLimit {
			t.Error("mixed retention limits from separate updates")
		}
		tele.DeleteFeedIfExist("load")
	}
	<-done
}
