package main

import (
	"context"
	"errors"
	"math"
	"net"
	"sort"
	"sync"
	"time"
)

type Profile struct {
	Rates             []int
	Seconds, Inflight int
	LimitMS           int `json:"limit_ms"`
	LossPct           int `json:"loss_pct"`
}

func (p Profile) valid() bool {
	if len(p.Rates) == 0 || len(p.Rates) > 10 || p.Seconds < 1 || p.Seconds > 30 || p.Inflight < 1 || p.Inflight > 32 || p.LimitMS < 1 || p.LimitMS > 5000 || p.LossPct < 0 || p.LossPct > 10 {
		return false
	}
	prev := 0
	for _, r := range p.Rates {
		if r <= prev || r > 5000 {
			return false
		}
		prev = r
	}
	return true
}

type Result struct {
	Late, Busy, Cancelled, Expired                                     int
	Rate, Scheduled, Sent, Completed, Dropped, Timeouts, Errors, Wrong int
	DelayMS, OfferedMS                                                 []float64
	Elapsed, RPS                                                       float64
}

func percentiles(x []float64) []float64 {
	if len(x) == 0 {
		return nil
	}
	sort.Float64s(x)
	var values []float64
	for _, p := range []float64{.5, .95, .99} {
		values = append(values, math.Round(x[int(math.Ceil(float64(len(x))*p))-1]*1000)/1000)
	}
	return values
}

var wrong = errors.New("unexpected response")

// Advance independently of completions. Never queue more work than the
// in-flight budget. Skip expired slots instead of replaying a long backlog.
func stage(ctx context.Context, rate, limit int, window time.Duration, request func(int) error, afterWindow func()) Result {
	r := Result{Rate: rate, Scheduled: rate * int(window/time.Second)}
	var delays, latencies []float64
	var mu sync.Mutex
	var wg sync.WaitGroup
	slots := make(chan struct{}, limit)
	start := time.Now()
	end := start.Add(window)
	for i := 0; i < r.Scheduled && ctx.Err() == nil; i++ {
		due := start.Add(time.Duration(i) * time.Second / time.Duration(rate))
		if wait := time.Until(due); wait > 0 {
			select {
			case <-time.After(wait):
			case <-ctx.Done():
				continue
			}
		}
		if time.Since(due) > 5*time.Millisecond {
			r.Late++
			continue
		}
		select {
		case slots <- struct{}{}:
		default:
			r.Busy++
			continue
		}
		wg.Go(func() {
			defer func() { <-slots }()
			sent := time.Now()
			if ctx.Err() != nil {
				return
			}
			if !sent.Before(end) {
				mu.Lock()
				r.Expired++
				mu.Unlock()
				return
			}
			err := request(i)
			done := time.Now()
			mu.Lock()
			defer mu.Unlock()
			r.Sent++
			delays = append(delays, float64(sent.Sub(due))/1e6)
			var e net.Error
			switch {
			case err == nil:
				r.Completed++
				latencies = append(latencies, float64(done.Sub(due))/1e6)
			case errors.Is(err, wrong):
				r.Wrong++
			case errors.As(err, &e) && e.Timeout():
				r.Timeouts++
			default:
				r.Errors++
			}
		})
	}
	select {
	case <-time.After(time.Until(end)):
	case <-ctx.Done():
	}
	if afterWindow != nil {
		afterWindow()
	}
	wg.Wait()
	r.Elapsed = time.Since(start).Seconds()
	r.Dropped = r.Scheduled - r.Sent
	r.Cancelled = r.Dropped - r.Late - r.Busy - r.Expired
	r.RPS = float64(r.Completed) / r.Elapsed
	r.DelayMS = percentiles(delays)
	r.OfferedMS = percentiles(latencies)
	return r
}
func (r Result) pass(p Profile) bool {
	return r.Cancelled == 0 && r.Completed > 0 && r.Sent == r.Completed && 100*r.Dropped <= p.LossPct*r.Scheduled && r.OfferedMS[1] <= float64(p.LimitMS)
}
