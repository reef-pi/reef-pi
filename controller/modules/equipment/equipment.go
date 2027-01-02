package equipment

import (
	"fmt"
	"log"

	"github.com/reef-pi/reef-pi/controller/storage"
)

const Bucket = storage.EquipmentBucket

//swagger:model equipment
type Equipment struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Outlet        string `json:"outlet"`
	On            bool   `json:"on"`
	StayOffOnBoot bool   `json:"stay_off_on_boot"`
	BootDelay     int    `json:"boot_delay"` // seconds to wait after powering on during boot
}

func (c *Controller) Get(id string) (Equipment, error) {
	return c.repo.Get(id)
}

func (c *Controller) List() ([]Equipment, error) {
	return c.repo.List()
}

// validateOutlet rejects an outlet that other equipment or a doser already
// uses. An update that keeps the outlet passes: reef-pi 6 let equipment share
// one, and such equipment must stay editable until it is moved.
func (c *Controller) validateOutlet(eq Equipment, previous *Equipment) error {
	if previous != nil && previous.Outlet == eq.Outlet {
		return nil
	}
	existing, err := c.List()
	if err != nil {
		return err
	}
	for _, e := range existing {
		if e.ID != eq.ID && e.Outlet == eq.Outlet {
			return fmt.Errorf("outlet '%s' is already in use by equipment '%s'", eq.Outlet, e.Name)
		}
	}
	// A doser switches its outlet off at the end of each dose, which would
	// switch this equipment off too.
	if c.subsystem == nil {
		return nil
	}
	doser, err := c.subsystem(storage.DoserBucket)
	if err != nil {
		// The doser is not loaded, so it drives no outlet.
		return nil
	}
	users, err := doser.InUse(storage.OutletBucket, eq.Outlet)
	if err != nil {
		return err
	}
	if len(users) > 0 {
		return fmt.Errorf("outlet '%s' is already in use by doser '%s'", eq.Outlet, users[0])
	}
	return nil
}

func (c *Controller) Create(eq Equipment) error {
	if err := c.validateOutlet(eq, nil); err != nil {
		return err
	}
	created, err := c.repo.Create(eq)
	if err != nil {
		return err
	}
	if err := c.updateOutlet(created); err != nil {
		log.Println("Failed to configure outlet")
		return err
	}
	return nil
}

func (c *Controller) Update(id string, eq Equipment) error {
	c.commandMu.Lock()
	defer c.commandMu.Unlock()
	previous, err := c.Get(id)
	if err != nil {
		return err
	}
	eq.ID = id
	if err := c.validateOutlet(eq, &previous); err != nil {
		return err
	}
	return c.applyUpdate(previous, eq)
}

// The caller holds commandMu across the outlet write and the database update.
func (c *Controller) applyUpdate(previous, eq Equipment) error {
	if err := c.updateOutlet(eq); err != nil {
		return err
	}
	if err := c.repo.Update(eq.ID, eq); err != nil {
		if previous.Outlet == eq.Outlet {
			if rollbackErr := c.updateOutlet(previous); rollbackErr != nil {
				return fmt.Errorf("saving equipment: %w (restoring outlet: %v)", err, rollbackErr)
			}
		}
		return err
	}
	if previous.Outlet != eq.Outlet {
		c.releaseOutlet(previous.Outlet)
	}
	return nil
}

func (c *Controller) Delete(id string) error {
	c.commandMu.Lock()
	defer c.commandMu.Unlock()
	eq, err := c.Get(id)
	if err != nil {
		return err
	}
	if err := c.repo.Delete(id); err != nil {
		return err
	}
	c.forgetEquipment(id)
	c.releaseOutlet(eq.Outlet)
	return nil
}

// releaseOutlet is called once an equipment no longer uses outlet. If other
// equipment still uses it (allowed in reef-pi 6), the outlet takes that
// equipment's state. Otherwise nothing owns it, so it must not stay powered.
func (c *Controller) releaseOutlet(outlet string) {
	eqs, err := c.List()
	if err != nil {
		log.Println("ERROR: equipment: failed to list equipment for released outlet", outlet, "Error:", err)
		c.switchOff(outlet)
		return
	}
	for _, e := range eqs {
		if e.Outlet == outlet {
			if err := c.updateOutlet(e); err != nil {
				log.Println("ERROR: equipment: failed to restore outlet", outlet, "for", e.Name, "Error:", err)
			}
			return
		}
	}
	c.switchOff(outlet)
}

// switchOff turns off an outlet that no equipment controls any more. A failure
// is only logged: the equipment change is already saved.
func (c *Controller) switchOff(outlet string) {
	if err := c.writeOutlet(outlet, false); err != nil {
		log.Println("ERROR: equipment: failed to switch off released outlet", outlet, "Error:", err)
	}
}

func (c *Controller) synEquipment() {
	eqs, err := c.List()
	if err != nil {
		log.Println("ERROR: Failed to list equipment.", err)
		return
	}
	for _, eq := range eqs {
		if err := c.updateOutlet(eq); err != nil {
			log.Printf("ERROR: Failed to sync equipment:%s . Error:%s\n", eq.Name, err.Error())
		}
	}
}
