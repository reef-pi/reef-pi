package api

import (
	"fmt"
	"log"
	"strings"

	"github.com/reef-pi/reef-pi/controller/storage"
)

// connectorUser is a module that can tell which of its entities use a connector.
type connectorUser interface {
	InUse(depType, id string) ([]string, error)
}

// connectorUsers names the entities that use a connector: equipment and stepper
// dosers on an outlet, ATO controllers on an inlet, lights, dosers and macro pwm
// steps on a jack, pH probes and temperature controllers on an analog input.
// attached is the equipment an outlet or inlet stores itself ("" for none):
// the connector refuses to be deleted while it is set, so it counts as a user.
// Only the modules that are loaded are asked.
func (s *ReefPiServer) connectorUsers(bucket, id, attached string) ([]string, error) {
	var users []connectorUser
	switch bucket {
	case storage.OutletBucket:
		if s.equipment != nil {
			users = append(users, s.equipment)
		}
		if s.doser != nil {
			users = append(users, s.doser)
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
		if s.macro != nil {
			users = append(users, s.macro)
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
	if attached != "" {
		names = append(names, "equipment "+attached)
	}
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

// usedBy is the used_by of a listed or fetched connector. When the modules
// cannot tell what uses it, it logs why and returns nil: the connector is
// still listed, and the UI shows its use as unknown.
func (s *ReefPiServer) usedBy(bucket, id, attached string) *[]string {
	users, err := s.connectorUsers(bucket, id, attached)
	if err != nil {
		log.Printf("ERROR: connector usage of %s %s: %v", bucket, id, err)
		return nil
	}
	return &users
}
