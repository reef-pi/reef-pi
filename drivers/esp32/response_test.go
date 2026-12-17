package esp32

import (
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/reef-pi/reef-pi/hal"
)

type responseBody struct {
	io.Reader
	closed bool
}

func (b *responseBody) Close() error { b.closed = true; return nil }

func TestOutputClosesResponse(t *testing.T) {
	for _, capability := range []hal.Capability{hal.DigitalOutput, hal.PWM} {
		for _, status := range []int{http.StatusOK, http.StatusServiceUnavailable} {
			body := &responseBody{Reader: strings.NewReader("ack")}
			p := pin{address: "localhost", cap: capability, client: func(*http.Request) (*http.Response, error) {
				return &http.Response{StatusCode: status, Body: body}, nil
			}}
			var err error
			if capability == hal.PWM {
				err = p.Set(20)
			} else {
				err = p.Write(false)
			}
			if (err == nil) != (status == http.StatusOK) || !body.closed {
				t.Errorf("%s HTTP %d: closed=%v error=%v", capability.String(), status, body.closed, err)
			}
		}
	}
}
