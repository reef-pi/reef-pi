package main

import (
	"log"
	"os"
	"time"
)

/*
reef-pi restore-db command is used to import existing reef-pi database.
api/admin/reef-pi.db POST handler receives the database as form payload,
saves it as new database (nPath), and invokes reef-pi restore-db command
asynchronously via systemd.
 - Stop reef-pi service
 - Backup current db file(cPath) as user provided old db file (oPath)
 - Move/Rename user provided new db file (nPath) as current db file (cPath)
 - Start reef-pi service
*/

func restoreDb(cPath, oPath, nPath string) { // current, old and new db file path
	log.Println("Executing reef-pi db restore command")
	sleepFn(time.Second)
	if _, err := commandFn("/bin/systemctl", "stop", "reef-pi.service").CombinedOutput(); err != nil {
		log.Println("Failed to stop reef-pi:", err)
		return
	}
	log.Println("Stopped reef-pi service")
	// Whatever happens below, start reef-pi again: a stopped controller
	// leaves every output in its last state.
	defer func() {
		if _, err := commandFn("/bin/systemctl", "start", "reef-pi.service").CombinedOutput(); err != nil {
			log.Println("Failed to start reef-pi:", err)
			return
		}
		log.Println("Started reef-pi service")
	}()
	sleepFn(time.Second)
	backedUp := false
	if err := os.Rename(cPath, oPath); err != nil {
		log.Println("Failed to rename existing reef-pi database:", err)
	} else {
		backedUp = true
		log.Println("Existing database:", cPath, " is backed up at:", oPath)
	}
	if err := os.Rename(nPath, cPath); err != nil {
		log.Println("Failed to rename new reef-pi database:", err)
		if backedUp {
			if rErr := os.Rename(oPath, cPath); rErr != nil {
				log.Println("Failed to put the previous database back:", rErr)
			} else {
				log.Println("Previous database restored at:", cPath)
			}
		}
		return
	}
	log.Println("New database:", nPath, "  moved as:", cPath)
	log.Println("reef-pi db restore is done")
}
