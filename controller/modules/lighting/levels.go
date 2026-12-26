package lighting

import (
	"bytes"
	"encoding/json"
	"slices"
	"sync"
)

// levels holds the channel values of one usage sample. A light keeps up to
// 2,160 samples, so samples with the same channels share one sorted list of
// names instead of each holding a map. It reads and writes the same JSON as
// map[string]float64. Neither the names nor the values change once stored.
type levels struct {
	names  *nameList // nil for a nil map
	values []float64
}

type nameList struct {
	names []string
	keys  [][]byte // each name as a JSON key with its colon
}

// maxNameLists bounds the lists kept for sharing when channels are renamed
// often. Samples keep the list they already use, so dropping them is safe.
const maxNameLists = 64

var (
	nameListsMu sync.Mutex
	nameLists   []*nameList
)

func newLevels(m map[string]float64) levels {
	if m == nil {
		return levels{}
	}
	names := make([]string, 0, len(m))
	for name := range m {
		names = append(names, name)
	}
	slices.Sort(names)
	values := make([]float64, len(names))
	for i, name := range names {
		values[i] = m[name]
	}
	return levels{names: sharedNames(names), values: values}
}

func sharedNames(names []string) *nameList {
	nameListsMu.Lock()
	defer nameListsMu.Unlock()
	for _, known := range nameLists {
		if slices.Equal(known.names, names) {
			return known
		}
	}
	if len(nameLists) >= maxNameLists {
		nameLists = nil
	}
	list := &nameList{names: names}
	for _, name := range names {
		key, _ := json.Marshal(name) // a string always encodes
		list.keys = append(list.keys, append(key, ':'))
	}
	nameLists = append(nameLists, list)
	return list
}

// MarshalJSON writes the names, which are in the order encoding/json uses for
// map keys, next to the values without building a map for every sample.
func (l levels) MarshalJSON() ([]byte, error) {
	if l.names == nil {
		return []byte("null"), nil
	}
	list, err := json.Marshal(l.values)
	if err != nil {
		return nil, err
	}
	numbers := bytes.Trim(list, "[]")
	b := make([]byte, 0, len(numbers)+len(l.names.keys)*16+2)
	b = append(b, '{')
	for i, key := range l.names.keys {
		if i > 0 {
			b = append(b, ',')
		}
		var number []byte
		number, numbers, _ = bytes.Cut(numbers, []byte{','})
		b = append(b, key...)
		b = append(b, number...)
	}
	return append(b, '}'), nil
}

func (l *levels) UnmarshalJSON(data []byte) error {
	var m map[string]float64
	if err := json.Unmarshal(data, &m); err != nil {
		return err
	}
	*l = newLevels(m)
	return nil
}
