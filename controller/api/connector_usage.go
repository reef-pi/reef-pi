package api

import (
	"fmt"
	"strings"

	"github.com/reef-pi/reef-pi/controller/storage"
)

// connectorUser is a module that can tell which of its entities use a connector.
type connectorUser interface {
	InUse(depType, id string) ([]string, error)
}

// connectorUsers names the entities that use a connector: equipment on an
// outlet, ATO controllers on an inlet, lights and dosers on a jack, pH probes and
// temperature controllers on an analog input. Only the modules that are loaded are asked.
func (s *ReefPiServer) connectorUsers(bucket, id string) ([]string, error) {
	var users []connectorUser
	switch bucket {
	case storage.OutletBucket:
		if s.equipment != nil {
			users = append(users, s.equipment)
		}
	case storage.InletBucket:
		if s.ato != nil {
			users = append(users, s.ato)
		}
	case storage.JackBucket:
		if s.lighting != nil {
			users = append(users, s.lighting)
		}
		if s.doser != nil {
			users = append(users, s.doser)
		}
	case storage.AnalogInputBucket:
		if s.ph != nil {
			users = append(users, s.ph)
		}
		if s.temperature != nil {
			users = append(users, s.temperature)
		}
	default:
		return nil, fmt.Errorf("unknown connector type: %s", bucket)
	}
	names := []string{}
	for _, u := range users {
		deps, err := u.InUse(bucket, id)
		if err != nil {
			return nil, err
		}
		names = append(names, deps...)
	}
	return names, nil
}

// connectorInUse explains why a connector cannot be deleted, or returns "" when
// nothing uses it.
func connectorInUse(kind, name string, users []string) string {
	if len(users) == 0 {
		return ""
	}
	return fmt.Sprintf("%s %s is used by %s. Remove it there first.", kind, name, strings.Join(users, ", "))
}
