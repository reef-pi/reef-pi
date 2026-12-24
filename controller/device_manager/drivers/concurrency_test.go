package drivers

import (
	"fmt"
	"sync"
	"testing"
)

// Run with -race: reads of the driver map used to run without the lock while
// Create and Delete wrote it, which Go can turn into a fatal map error.
func TestDriverReadsDuringCreateAndDelete(t *testing.T) {
	d, store := newDrivers(t)
	defer store.Close()

	var wg sync.WaitGroup
	stop := make(chan struct{})
	wg.Add(1)
	go func() {
		defer wg.Done()
		for {
			select {
			case <-stop:
				return
			default:
				d.PWMDriver("1")
				d.DigitalInputDriver("1")
				d.Size()
				d.List()
			}
		}
	}()

	for i := 0; i < 5; i++ {
		d1 := Driver{
			Name: fmt.Sprintf("pca-%d", i),
			Type: "pca9685",
			Parameters: map[string]interface{}{
				"Address":   0x40,
				"Frequency": 1100,
			},
		}
		if err := d.Create(d1); err != nil {
			t.Fatal(err)
		}
	}
	list, err := d.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, d1 := range list {
		if d1.ID != "1" {
			if err := d.Delete(d1.ID); err != nil {
				t.Fatal(err)
			}
		}
	}
	close(stop)
	wg.Wait()
}
