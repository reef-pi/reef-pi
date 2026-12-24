package main

import (
	"bufio"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"strconv"
)

type reading struct {
	UnixMS int64
	Amps   *float64
}

func peak(data []reading, begin, end int64) (string, error) {
	max := -1.0
	for _, v := range data {
		if v.UnixMS <= 0 || v.Amps == nil || *v.Amps < 0 || math.IsNaN(*v.Amps) || math.IsInf(*v.Amps, 0) {
			return "", errors.New("invalid meter reading")
		}
		if v.UnixMS >= begin && v.UnixMS <= end && *v.Amps > max {
			max = *v.Amps
		}
	}
	if max < 0 {
		return "", nil
	}
	return fmt.Sprint(max), nil
}
func report(in io.Reader, out io.Writer, meter string) error {
	var readings []reading
	if meter != "" {
		f, e := os.Open(meter)
		if e != nil {
			return e
		}
		defer f.Close()
		dec := json.NewDecoder(f)
		for {
			var value reading
			e := dec.Decode(&value)
			if e == io.EOF {
				break
			}
			if e != nil {
				return e
			}
			readings = append(readings, value)
		}
	}
	writer := csv.NewWriter(out)
	if e := writer.Write([]string{"board", "rate", "scheduled", "sent", "completed", "dropped", "timeouts", "errors", "wrong", "rps", "delay_p95_ms", "offered_p50_ms", "offered_p95_ms", "offered_p99_ms", "cpu_pct", "peak_rss_kib", "peak_c", "peak_amps", "passed", "late", "busy", "cancelled", "expired", "trial"}); e != nil {
		return e
	}
	board := 0
	stages := 0
	scan := bufio.NewScanner(in)
	for scan.Scan() {
		var row struct {
			receipt
			Board *int
		}
		if e := json.Unmarshal(scan.Bytes(), &row); e != nil {
			return e
		}
		if row.Board != nil {
			board = *row.Board
			if board != 0 && meter != "" {
				return errors.New("one board per meter")
			}
		}
		if row.Rate == 0 {
			continue
		}
		if len(row.Samples) == 0 {
			return errors.New("no samples")
		}
		amps, e := peak(readings, row.Samples[0].UnixMS, row.Samples[len(row.Samples)-1].UnixMS)
		if e != nil {
			return e
		}
		var rss int64
		var temp float64
		for _, s := range row.Samples {
			rss = max(rss, s.RSSKiB)
			temp = max(temp, s.Celsius)
		}
		fields := []string{}
		for _, v := range []int{board, row.Rate, row.Scheduled, row.Sent, row.Completed, row.Dropped, row.Timeouts, row.Errors, row.Wrong} {
			fields = append(fields, strconv.Itoa(v))
		}
		q := func(data []float64, i int) string {
			if len(data) <= i {
				return ""
			}
			return fmt.Sprint(data[i])
		}
		fields = append(fields, fmt.Sprintf("%.2f", row.RPS), q(row.DelayMS, 1), q(row.OfferedMS, 0), q(row.OfferedMS, 1), q(row.OfferedMS, 2), fmt.Sprintf("%.2f", row.CPUPercent), fmt.Sprint(rss), fmt.Sprint(temp), amps, fmt.Sprint(row.Passed), strconv.Itoa(row.Late), strconv.Itoa(row.Busy), strconv.Itoa(row.Cancelled), strconv.Itoa(row.Expired), row.Trial)
		if e := writer.Write(fields); e != nil {
			return e
		}
		stages++
	}
	if e := scan.Err(); e != nil {
		return e
	}
	if stages == 0 {
		return errors.New("no stage receipts")
	}
	writer.Flush()
	return writer.Error()
}
