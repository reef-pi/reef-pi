//go:build !windows
// +build !windows

package i2c

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"unsafe"
)

const (
	delay    = 20
	slaveCmd = 0x0703 // I2C_SLAVE: set the address used by read(2) and write(2)
	rdrwCmd  = 0x0707 // I2C_RDWR: combined transfer of one or more messages
	rd       = 0x0001 // I2C_M_RD

	// DefaultBus is the I2C bus on the Raspberry Pi 40-pin header (GPIO2/3).
	DefaultBus = 1
)

type Fd interface {
	io.ReadWriteCloser
	Fd() uintptr
}

// message mirrors the kernel's struct i2c_msg. buf is a real Go pointer, not
// a uintptr, so the garbage collector always knows the buffer is in use. The
// layout (three u16 fields, then a pointer) matches C alignment on 32 and 64
// bit platforms.
type message struct {
	addr  uint16
	flags uint16
	len   uint16
	buf   *byte
}

// ioctlData mirrors struct i2c_rdwr_ioctl_data.
type ioctlData struct {
	msgs *message
	nmsg uint32
}

type Bus interface {
	SetAddress(addr byte) error
	ReadBytes(addr byte, num int) ([]byte, error)
	WriteBytes(addr byte, value []byte) error
	ReadFromReg(addr, reg byte, value []byte) error
	WriteToReg(addr, reg byte, value []byte) error
	Close() error
}

type bus struct {
	f         Fd
	syscallFn func(trap, a1, a2, a3 uintptr) (r1, r2 uintptr, err syscall.Errno)
	// rdwrFn issues I2C_RDWR. Tests replace it to inspect the request.
	rdwrFn func(fd uintptr, data *ioctlData) syscall.Errno
	mu     *sync.Mutex
}

// New opens the default header bus, /dev/i2c-1.
func New() (*bus, error) {
	return Open(DefaultBus)
}

// Open opens /dev/i2c-<n>. A value of 0 or below selects DefaultBus, so
// settings saved before the bus was configurable keep using bus 1. On the
// Raspberry Pi, bus 0 is reserved for HAT identification EEPROMs.
func Open(n int) (*bus, error) {
	if n <= 0 {
		n = DefaultBus
	}
	return openPath(DevicePath(n))
}

// DevicePath returns the character device path for bus n.
func DevicePath(n int) string {
	return fmt.Sprintf("/dev/i2c-%d", n)
}

func openPath(path string) (*bus, error) {
	f, err := os.OpenFile(path, os.O_RDWR, 0)
	if err != nil {
		return nil, err
	}
	return &bus{f: f, mu: new(sync.Mutex), syscallFn: syscall.Syscall, rdwrFn: rdwr}, nil
}

// Buses lists the bus numbers that have a /dev/i2c-* device, in order.
func Buses() ([]int, error) {
	return busesIn("/dev")
}

func busesIn(dir string) ([]int, error) {
	matches, err := filepath.Glob(filepath.Join(dir, "i2c-*"))
	if err != nil {
		return nil, err
	}
	var buses []int
	for _, m := range matches {
		n, err := strconv.Atoi(strings.TrimPrefix(filepath.Base(m), "i2c-"))
		if err != nil {
			continue
		}
		buses = append(buses, n)
	}
	sort.Ints(buses)
	return buses, nil
}

func (b *bus) send(cmd, arg uintptr) error {
	if _, _, errno := b.syscallFn(syscall.SYS_IOCTL, b.f.Fd(), cmd, arg); errno != 0 {
		return syscall.Errno(errno)
	}
	return nil
}

func (b *bus) Close() error {
	return b.f.Close()
}

func (b *bus) SetAddress(addr byte) error {
	return b.send(slaveCmd, uintptr(addr))
}

func (b *bus) ReadBytes(addr byte, num int) ([]byte, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if err := b.SetAddress(addr); err != nil {
		return []byte{0}, err
	}
	bytes := make([]byte, num)
	n, err := b.f.Read(bytes)
	if err != nil {
		return nil, err
	}
	if n != num {
		return []byte{0}, fmt.Errorf("i2c: Unexpected number (%v) of bytes read", n)
	}
	return bytes, nil
}

func (b *bus) WriteBytes(addr byte, value []byte) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	if err := b.SetAddress(addr); err != nil {
		return err
	}
	_, err := b.f.Write(value)
	return err
}

// ReadFromReg writes the register address and reads len(value) bytes back in
// one combined transfer with a repeated start. I2C_RDWR carries the address
// in each message, so no I2C_SLAVE call is needed first.
func (b *bus) ReadFromReg(addr, reg byte, value []byte) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.transfer(
		newMessage(addr, 0, []byte{reg}),
		newMessage(addr, rd, value),
	)
}

// WriteToReg writes the register address followed by value in one message.
func (b *bus) WriteToReg(addr, reg byte, value []byte) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	outbuf := append([]byte{reg}, value...)
	return b.transfer(newMessage(addr, 0, outbuf))
}

func newMessage(addr byte, flags uint16, buf []byte) message {
	m := message{addr: uint16(addr), flags: flags, len: uint16(len(buf))}
	if len(buf) > 0 {
		m.buf = unsafe.SliceData(buf)
	}
	return m
}

// transfer issues one I2C_RDWR ioctl. The kernel reaches the message array
// and the data buffers through an address passed as a plain integer, so each
// of those objects is pinned until the call returns: the runtime can then
// neither move nor free them while the kernel uses them.
func (b *bus) transfer(msgs ...message) error {
	if len(msgs) == 0 {
		return nil
	}
	var pinner runtime.Pinner
	defer pinner.Unpin()
	for i := range msgs {
		if msgs[i].buf != nil {
			pinner.Pin(msgs[i].buf)
		}
	}
	data := &ioctlData{msgs: &msgs[0], nmsg: uint32(len(msgs))}
	pinner.Pin(data.msgs)
	pinner.Pin(data)
	fn := b.rdwrFn
	if fn == nil {
		fn = rdwr
	}
	if errno := fn(b.f.Fd(), data); errno != 0 {
		return errno
	}
	return nil
}

// rdwr converts the request pointer inside the Syscall argument list, the one
// place the unsafe rules guarantee it stays valid for the whole call.
func rdwr(fd uintptr, data *ioctlData) syscall.Errno {
	_, _, errno := syscall.Syscall(syscall.SYS_IOCTL, fd, rdrwCmd, uintptr(unsafe.Pointer(data)))
	return errno
}
