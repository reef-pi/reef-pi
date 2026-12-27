package camera

import (
	"github.com/go-chi/chi/v5"
)

// LoadAPI is a no-op: camera routes are owned by the generated OA3 handler in controller/api.
func (c *Controller) LoadAPI(_ chi.Router) {}

func (c *Controller) GetConfig() Config { return c.config }

func (c *Controller) SaveConfig(conf Config) error {
	if err := c.repo.SaveConfig(conf); err != nil {
		return err
	}
	c.Stop()
	c.mu.Lock()
	c.config = conf
	c.mu.Unlock()
	c.Start()
	return nil
}

func (c *Controller) GetLatest() (map[string]string, error) { return c.repo.Latest() }
func (c *Controller) ListImages() ([]ImageItem, error)      { return c.repo.ListItems() }
