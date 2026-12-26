package daemon

import (
	"runtime"
	"testing"

	"github.com/reef-pi/reef-pi/controller/settings"
)

const (
	profiledChunk  = 64 << 10
	profiledChunks = 1024
)

var profiled [][]byte

// profiledAllocations makes new allocations and reports how many of them the
// memory profiler sampled. At the default rate that is about one in eight.
func profiledAllocations(t *testing.T) int64 {
	t.Helper()
	total := func() (n int64) {
		// Allocations reach the profile up to two collections after they are
		// made, or one more if a collection was already running.
		for range 4 {
			runtime.GC()
		}
		records := make([]runtime.MemProfileRecord, 10000)
		count, ok := runtime.MemProfile(records, true)
		if !ok {
			t.Fatal("too many profile records:", count)
		}
		for _, r := range records[:count] {
			if r.AllocBytes == r.AllocObjects*profiledChunk {
				n += r.AllocObjects
			}
		}
		return n
	}
	before := total()
	for range profiledChunks {
		profiled = append(profiled, make([]byte, profiledChunk))
	}
	profiled = nil
	return total() - before
}

func TestMemoryProfilerFollowsPprofSetting(t *testing.T) {
	const defaultRate = 512 * 1024
	rate := runtime.MemProfileRate
	t.Cleanup(func() { runtime.MemProfileRate = rate })

	for _, pprof := range []bool{false, true} {
		runtime.MemProfileRate = defaultRate // as when the process starts
		store := testSettingsStore(t)
		s := settings.DefaultSettings
		s.Pprof = pprof
		if err := newSettingsRepository(store).Setup(s); err != nil {
			t.Fatal(err)
		}
		if _, err := newReefPi("0.1", store); err != nil {
			t.Fatal(err)
		}

		got := profiledAllocations(t)
		if pprof && (got < profiledChunks/20 || runtime.MemProfileRate != defaultRate) {
			t.Errorf("pprof on: sampled %d of %d allocations at rate %d, want about one in eight", got, profiledChunks, runtime.MemProfileRate)
		}
		// Go applies a new rate after each CPU's next allocation, which it still records.
		if !pprof && got > int64(runtime.GOMAXPROCS(0)) {
			t.Errorf("pprof off: sampled %d of %d allocations, want at most one per CPU", got, profiledChunks)
		}
	}
}
