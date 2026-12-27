package tplink

import (
	"encoding/binary"
	"io"
	"net"
	"strings"
	"testing"
	"time"
)

func TestMeterReadOnly(t *testing.T) {
	info := `{"system":{"get_sysinfo":{"err_code":0,"children":[{"id":"02","alias":"lab"}]}}}`
	sample := `{"emeter":{"get_realtime":{"err_code":0,"current_ma":0,"power_mw":3000,"voltage_mv":120000,"total_wh":2}}}`
	for _, tc := range []struct {
		info, sample string
		valid        bool
	}{
		{info, sample, true},
		{info, strings.Replace(sample, "3000", "null", 1), false},
		{info, strings.Replace(sample, "3000", "1e999", 1), false},
		{info, strings.Replace(sample, "err_code\":0", "err_code\":1", 1), false},
		{strings.Replace(info, "lab", "wrong", 1), sample, false},
		{strings.Replace(info, "02", "01", 1), sample, false},
		{strings.Replace(info, `"err_code":0,`, "", 1), sample, false},
	} {
		r := NewHS300Meter("unused")
		calls := 0
		r.command.cf = func(_, _ string, _ time.Duration) (Conn, error) {
			a, b := net.Pipe()
			response, want := tc.info, `{"system":{"get_sysinfo":{}}}`
			if calls > 0 {
				response, want = tc.sample, `{"emeter":{"get_realtime":{}},"context":{"child_ids":["02"]}}`
			}
			calls++
			go func() {
				defer b.Close()
				p := make([]byte, 4+len(want))
				if _, err := io.ReadFull(b, p); err != nil || string(autokeyDecrypt(p[4:])) != want {
					t.Error("unexpected command")
					return
				}
				b.Write(append(binary.BigEndian.AppendUint32(nil, uint32(len(response))), autokeyEncrypt([]byte(response))...))
			}()
			return a, nil
		}
		values, err := r.Read(map[string]string{"02": "lab"})
		if (err == nil) != tc.valid {
			t.Fatalf("unexpected result %v", err)
		}
		if tc.valid && (calls != 2 || values["02"].Power != 3000 || values["02"].Current != 0) {
			t.Fatal(values)
		}
	}
}
