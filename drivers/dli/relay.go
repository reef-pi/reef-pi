package dli

import (
	"fmt"
	"io/ioutil"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/reef-pi/reef-pi/hal"
)

type Relay struct {
	channel int
	config  Config
	state   bool
}

func (r *Relay) Close() error             { return nil }
func (r *Relay) Number() int              { return r.channel }
func (r *Relay) LastState() (bool, error) { return r.state, hal.ErrStateNotReported }
func (r *Relay) Name() string             { return fmt.Sprintf("DLI-webpowerswitch-pro-%d", r.channel) }

func (r *Relay) Write(state bool) error {
	uri := fmt.Sprintf("http://%s/restapi/relay/outlets/%d/state/", r.config.addr, r.channel)
	// Both requests carry the wanted state: the first one is meant to fetch
	// the digest challenge, but a switch that accepts it applies its value.
	body := url.Values{"value": {strconv.FormatBool(state)}}.Encode()
	req, err := http.NewRequest("PUT", uri, strings.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("X-Requested-With", "XMLHttpRequest")
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	c := http.Client{
		Timeout: 5 * time.Second,
	}
	resp, err := c.Do(req)
	if err != nil {
		return err
	}
	resp.Body.Close()
	req, err = http.NewRequest("PUT", uri, strings.NewReader(body))
	if err != nil {
		return err
	}
	r.config.setDigestAuth(req, resp)
	req.Header.Set("X-Requested-With", "XMLHttpRequest")
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err = c.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 204 || resp.StatusCode == 200 {
		r.state = state
		return nil
	}
	msg, _ := ioutil.ReadAll(resp.Body)
	return fmt.Errorf("HTTP Code:%d. Body:%v", resp.StatusCode, string(msg))
}
