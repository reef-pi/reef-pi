package pwm_profile

import (
	"testing"
	"time"
)

func TestLunar(t *testing.T) {
	conf := `
{
	"start":"10:00:00",
	"end": "19:30:00",
	"full_moon": "2013-02-03"
}
`
	l, err := Lunar([]byte(conf), 13, 100)
	if err != nil {
		t.Fatal(err)
	}
	format := "Jan 2 2006 15:04"
	t1, err := time.Parse(format, "Feb 10 2013 9:30")
	if err != nil {
		t.Error(err)
	}
	v1 := int(l.Get(t1))
	if v1 != 0 {
		t.Error("Expected 0, found:", v1)
	}
}

func TestLunarInvalidTimes(t *testing.T) {
	for name, conf := range map[string]string{
		"start": `{"start":"25:00:00", "end":"19:30:00", "full_moon":"2013-02-03"}`,
		"end":   `{"start":"10:00:00", "end":"7pm", "full_moon":"2013-02-03"}`,
	} {
		if _, err := Lunar([]byte(conf), 0, 100); err == nil {
			t.Errorf("Expected an error for an invalid %s time", name)
		}
	}
}
