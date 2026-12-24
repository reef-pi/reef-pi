package sht3x

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"sync"
	"time"

	"github.com/reef-pi/reef-pi/rpi/i2c"
)

const (
	_delay = 15500 * time.Microsecond
)

var (
	CMD_SINGLE_MEASURE_HIGH = []byte{0x24, 0x00} // Single Measure of Temp. and Hum.; High precise
	CMD_ART                 = []byte{0x2B, 0x32} // Activate "accelerated response time"
	CMD_BREAK               = []byte{0x30, 0x93} // Interrupt "periodic acqusition mode" and return to "single shot mode"
	CMD_RESET               = []byte{0x30, 0xA2} // Soft reset command

)

type payload struct {
	Data [2]byte
	CRC  byte
}

// cacheTTL is how long one measurement serves both the temperature and the
// humidity channel before the sensor is measured again.
const cacheTTL = time.Second

type SHT31D struct {
	// mu serializes the write, wait, read sequence and the cached values,
	// because the temperature and humidity channels share one sensor.
	mu               sync.Mutex
	addr             byte
	bus              i2c.Bus
	pTemp, pHumidity float64
	pTime            time.Time
}

func (d *SHT31D) read(blockCount int) ([]uint16, error) {
	const blockSize = 2 + 1
	data, err := d.bus.ReadBytes(d.addr, blockCount*blockSize)
	if err != nil {
		return nil, err
	}
	resp := make([]payload, blockCount)
	if err := binary.Read(bytes.NewBuffer(data), binary.BigEndian, resp); err != nil {
		return nil, err
	}

	var result []uint16
	for i := 0; i < blockCount; i++ {
		checksum := crc(0xFF, resp[i].Data[:2])
		if checksum != resp[i].CRC {
			return nil, fmt.Errorf("CRCs doesn't match: CRC from sensor (0x%0X) != calculated CRC (0x%0X)", resp[i].CRC, checksum)
		}
		buf := resp[i].Data[:2]
		v := uint16(buf[0])<<8 + uint16(buf[1])
		result = append(result, v)
	}
	return result, nil
}

func (d *SHT31D) initiateMeasure(cmd []byte) error {
	if err := d.bus.WriteBytes(d.addr, cmd); err != nil {
		return err
	}
	time.Sleep(_delay)
	return nil
}

func (d *SHT31D) ReadSensor() (float64, float64, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.readSensor()
}

func (d *SHT31D) readSensor() (float64, float64, error) {
	if err := d.initiateMeasure(CMD_SINGLE_MEASURE_HIGH); err != nil {
		return 0, 0, err
	}
	data, err := d.read(2)
	if err != nil {
		return 0, 0, err
	}
	temp := float64(data[0])*175/(0x10000-1) - 45
	rh := float64(data[1]) * 100 / (0x10000 - 1)
	d.pTemp = temp
	d.pHumidity = rh
	d.pTime = time.Now()
	return temp, rh, nil
}

func crc(seed byte, buf []byte) byte {
	for i := 0; i < len(buf); i++ {
		seed ^= buf[i]
		for j := 0; j < 8; j++ {
			if seed&0x80 != 0 {
				seed <<= 1
				seed ^= 0x31
			} else {
				seed <<= 1
			}
		}
	}
	return seed
}

func (s *SHT31D) Temperature() (float64, error) {
	temp, _, err := s.cached()
	return temp, err
}

func (s *SHT31D) Humidity() (float64, error) {
	_, rh, err := s.cached()
	return rh, err
}

// cached returns the last measurement if it is newer than cacheTTL, and
// measures again otherwise.
func (s *SHT31D) cached() (float64, float64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.pTime.IsZero() && time.Since(s.pTime) < cacheTTL {
		return s.pTemp, s.pHumidity, nil
	}
	return s.readSensor()
}
