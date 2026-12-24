//go:build !windows

package i2c

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"testing"
	"unsafe"
)

// fakeKernel decodes I2C_RDWR requests the way the kernel would, so tests can
// check what reaches the bus and fill read buffers.
type fakeKernel struct {
	cmds  []uintptr
	msgs  [][]message
	data  [][]byte
	reply []byte
}

func (k *fakeKernel) syscall(trap, fd, cmd, arg uintptr) (uintptr, uintptr, syscall.Errno) {
	k.cmds = append(k.cmds, cmd)
	return 0, 0, 0
}

func (k *fakeKernel) rdwr(fd uintptr, d *ioctlData) syscall.Errno {
	k.cmds = append(k.cmds, rdrwCmd)
	msgs := unsafe.Slice(d.msgs, d.nmsg)
	k.msgs = append(k.msgs, append([]message(nil), msgs...))
	for _, m := range msgs {
		buf := unsafe.Slice(m.buf, m.len)
		if m.flags&rd != 0 {
			copy(buf, k.reply)
			continue
		}
		k.data = append(k.data, append([]byte(nil), buf...))
	}
	return 0
}

func newFakeBus(k *fakeKernel) *bus {
	return &bus{f: &mockFs{}, mu: &sync.Mutex{}, syscallFn: k.syscall, rdwrFn: k.rdwr}
}

func TestReadFromRegUsesOneCombinedTransfer(t *testing.T) {
	k := &fakeKernel{reply: []byte{0xAB, 0xCD}}
	b := newFakeBus(k)
	value := make([]byte, 2)
	if err := b.ReadFromReg(0x48, 0x01, value); err != nil {
		t.Fatal(err)
	}
	if len(k.cmds) != 1 || k.cmds[0] != rdrwCmd {
		t.Fatalf("expected a single I2C_RDWR ioctl, got %#v", k.cmds)
	}
	msgs := k.msgs[0]
	if len(msgs) != 2 || msgs[0].addr != 0x48 || msgs[1].addr != 0x48 {
		t.Fatalf("unexpected messages %#v", msgs)
	}
	if msgs[0].flags != 0 || msgs[1].flags != rd || msgs[1].len != 2 {
		t.Fatalf("unexpected flags or length %#v", msgs)
	}
	if len(k.data) != 1 || len(k.data[0]) != 1 || k.data[0][0] != 0x01 {
		t.Fatalf("register byte not written: %#v", k.data)
	}
	if value[0] != 0xAB || value[1] != 0xCD {
		t.Fatalf("read buffer not filled: %#v", value)
	}
}

func TestWriteToRegSendsRegisterThenValue(t *testing.T) {
	k := &fakeKernel{}
	b := newFakeBus(k)
	if err := b.WriteToReg(0x40, 0xFE, []byte{0x79}); err != nil {
		t.Fatal(err)
	}
	if len(k.msgs) != 1 || len(k.msgs[0]) != 1 || k.msgs[0][0].addr != 0x40 {
		t.Fatalf("unexpected messages %#v", k.msgs)
	}
	if got := k.data[0]; len(got) != 2 || got[0] != 0xFE || got[1] != 0x79 {
		t.Fatalf("unexpected payload %#v", got)
	}
}

func TestTransferSurvivesStackGrowthAndGC(t *testing.T) {
	k := &fakeKernel{reply: []byte{1, 2, 3, 4}}
	b := newFakeBus(k)
	for i := 0; i < 200; i++ {
		value := make([]byte, 4)
		grow(64)
		runtime.GC()
		if err := b.ReadFromReg(0x10, byte(i), value); err != nil {
			t.Fatal(err)
		}
		if value[3] != 4 || k.data[i][0] != byte(i) {
			t.Fatalf("iteration %d: corrupted transfer %v %v", i, value, k.data[i])
		}
	}
}

func grow(n int) int {
	var pad [256]byte
	if n == 0 {
		return int(pad[0])
	}
	return grow(n-1) + int(pad[n%256])
}

func TestBusesListsNumericDevices(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"i2c-10", "i2c-1", "i2c-3", "i2c-x", "spidev0.0"} {
		if err := os.WriteFile(filepath.Join(dir, name), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	got, err := busesIn(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 3 || got[0] != 1 || got[1] != 3 || got[2] != 10 {
		t.Fatalf("unexpected buses %v", got)
	}
}

func TestOpenDefaultsToHeaderBus(t *testing.T) {
	if DevicePath(DefaultBus) != "/dev/i2c-1" {
		t.Fatalf("default bus path is %s", DevicePath(DefaultBus))
	}
	if _, err := Open(0); err == nil {
		// /dev/i2c-1 exists only on a Pi; on CI the open is expected to fail
		// with the default path in the error.
		return
	} else if !strings.Contains(err.Error(), "/dev/i2c-1") {
		t.Fatalf("bus 0 should fall back to /dev/i2c-1, got %v", err)
	}
}
