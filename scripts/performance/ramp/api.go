package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"sort"
	"time"
)

type api struct {
	base, cookie string
	http         *http.Client
}

func client(base, cookie string) *api {
	return &api{base, cookie, &http.Client{Timeout: 4 * time.Second, Transport: &http.Transport{MaxIdleConnsPerHost: 32}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}
func (a *api) call(method, path string, data, out any) error {
	var b bytes.Buffer
	if data != nil {
		if err := json.NewEncoder(&b).Encode(data); err != nil {
			return err
		}
	}
	req, err := http.NewRequest(method, a.base+"/api/"+path, &b)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Cookie", a.cookie)
	resp, err := a.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("%s %s status %d", method, path, resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return err
	}
	if out != nil && json.Unmarshal(raw, out) != nil {
		return wrong
	}
	return nil
}

func (a *api) login(user, password string) error {
	payload, err := json.Marshal(map[string]string{"user": user, "password": password})
	if err != nil {
		return err
	}
	c := *a.http
	c.Timeout = time.Minute
	resp, err := c.Post(a.base+"/auth/signin", "application/json", bytes.NewReader(payload))
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 || len(resp.Cookies()) == 0 {
		return errors.New("controller login rejected")
	}
	req := &http.Request{Header: http.Header{}}
	for _, cookie := range resp.Cookies() {
		req.AddCookie(cookie)
	}
	a.cookie = req.Header.Get("Cookie")
	return nil
}

var routes = []string{"equipment", "timers", "macros", "dashboard"}

func (a *api) signature(route string) ([]string, error) {
	if route == "dashboard" {
		var grid map[string]any
		if err := a.call("GET", route, nil, &grid); err != nil {
			return nil, err
		}
		if _, ok := grid["grid_details"]; !ok {
			return nil, wrong
		}
		b, err := json.Marshal(grid)
		return []string{string(b)}, err
	}
	var rows []struct{ ID string }
	if err := a.call("GET", route, nil, &rows); err != nil {
		return nil, err
	}
	if rows == nil {
		return nil, wrong
	}
	ids := make([]string, len(rows))
	for i, x := range rows {
		if x.ID == "" {
			return nil, wrong
		}
		ids[i] = x.ID
	}
	sort.Strings(ids)
	return ids, nil
}

func (a *api) workload() (func(int) error, error) {
	baseline := map[string][]string{}
	for _, route := range routes {
		v, e := a.signature(route)
		if e != nil {
			return nil, e
		}
		baseline[route] = v
	}
	return func(i int) error {
		route := routes[i%len(routes)]
		got, e := a.signature(route)
		if e != nil {
			return e
		}
		if !slices.Equal(got, baseline[route]) {
			return wrong
		}
		return nil
	}, nil
}
