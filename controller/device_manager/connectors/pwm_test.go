package connectors

import (
	"os"
	"testing"
)

func TestPWMExportPermissions(t *testing.T) {
	denied := &os.PathError{Op: "open", Path: "pwm0/period", Err: os.ErrPermission}
	for _, tc := range []struct {
		name, driver string
		fail         error
		recover      bool
		calls        int
	}{
		{"udev", "rpi", denied, true, 2},
		{"permanent", "rpi", denied, false, 11},
		{"other driver", "pca9685", denied, false, 1},
		{"other failure", "rpi", os.ErrInvalid, false, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			err := setPWM(tc.driver, func(v float64) error {
				calls++
				if v != 20 {
					t.Fatalf("unexpected duty %v", v)
				}
				if calls > 1 && tc.recover {
					return nil
				}
				return tc.fail
			}, 20)
			want := tc.fail
			if tc.recover {
				want = nil
			}
			if calls != tc.calls || err != want {
				t.Fatalf("calls %d, error %v", calls, err)
			}
		})
	}
}
