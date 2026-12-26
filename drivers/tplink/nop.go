package tplink

import (
	"encoding/binary"
	"io"
	"time"
)

type nopConn struct {
	reply  []byte
	Buffer []byte
}

func (c *nopConn) Close() error { return nil }

// Read serves Buffer as one framed, encrypted plug reply, then EOF.
func (c *nopConn) Read(buf []byte) (int, error) {
	if c.reply == nil {
		c.reply = binary.BigEndian.AppendUint32(nil, uint32(len(c.Buffer)))
		c.reply = append(c.reply, autokeyEncrypt(c.Buffer)...)
	}
	if len(c.reply) == 0 {
		return 0, io.EOF
	}
	n := copy(buf, c.reply)
	c.reply = c.reply[n:]
	return n, nil
}
func (c *nopConn) SetDeadline(_ time.Time) error { return nil }
func (c *nopConn) Write(_ []byte) (int, error)   { return 0, nil }

type nop struct {
	read bool
	conn *nopConn
}

func (n *nop) Buffer(b []byte) {
	n.conn = &nopConn{
		Buffer: b,
	}
}

func (n *nop) Factory(_, _ string, _ time.Duration) (Conn, error) {
	return n.conn, nil
}

func NewNop() *nop {
	return &nop{
		conn: &nopConn{
			Buffer: []byte(`{}`),
		},
	}
}
