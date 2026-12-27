package tplink

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"time"
)

const (
	_timeOut  = 2 * time.Second
	_maxReply = 64 << 10
)

type Conn interface {
	Close() error
	SetDeadline(time.Time) error
	Write([]byte) (int, error)
	Read([]byte) (int, error)
}

type ConnectionFactory func(string, string, time.Duration) (Conn, error)

var TCPConnFactory = func(proto, addr string, t time.Duration) (Conn, error) {
	return net.DialTimeout(proto, addr, t)
}

type cmd struct {
	cf   ConnectionFactory
	addr string
}

func (c *cmd) Execute(command interface{}, pResult bool) ([]byte, error) {
	payload, err := json.Marshal(command)
	if err != nil {
		return nil, err
	}
	conn, err := c.cf("tcp", c.addr, _timeOut)
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	if err := conn.SetDeadline(time.Now().Add(_timeOut)); err != nil {
		return nil, err
	}
	header := make([]byte, 4)
	binary.BigEndian.PutUint32(header, uint32(len(payload)))
	bs := append(header, autokeyEncrypt(payload)...)
	_, err = conn.Write(bs)
	if err != nil {
		return nil, err
	}
	if !pResult {
		return []byte{}, nil
	}
	// Replies are framed by a 4-byte length; the plug may keep the
	// connection open, so read exactly that many bytes.
	if _, err := io.ReadFull(conn, header); err != nil {
		return nil, err
	}
	n := binary.BigEndian.Uint32(header)
	if n > _maxReply {
		return nil, fmt.Errorf("tplink: reply of %d bytes is too large", n)
	}
	resp := make([]byte, n)
	if _, err := io.ReadFull(conn, resp); err != nil {
		return nil, err
	}
	return autokeyDecrypt(resp), nil
}

// setRelay switches a relay and returns an error unless the plug's reply
// confirms the change with err_code 0.
func (c *cmd) setRelay(r *CmdRelayState) error {
	buf, err := c.Execute(r, true)
	if err != nil {
		return err
	}
	var reply struct {
		System struct {
			RelayState struct {
				Code *int `json:"err_code"`
			} `json:"set_relay_state"`
		} `json:"system"`
	}
	if err := json.Unmarshal(buf, &reply); err != nil {
		return err
	}
	if code := reply.System.RelayState.Code; code == nil || *code != 0 {
		return errors.New("tplink: plug did not confirm relay change")
	}
	return nil
}
