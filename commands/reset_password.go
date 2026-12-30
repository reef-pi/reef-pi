package main

import (
	"errors"
	"fmt"
	"os"

	"github.com/reef-pi/reef-pi/controller/daemon"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/utils"
)

func resetPassword(db, u, p string) {
	if u == "" {
		fmt.Println("username cannot be empty")
		os.Exit(1)
	}
	if p == "" {
		fmt.Println("password cannot be empty")
		os.Exit(1)
	}
	store, err := storage.Open(db)
	if errors.Is(err, storage.ErrSchemaTooNew) {
		fmt.Println("Failed to open database:", err)
		os.Exit(1)
	}
	if err != nil {
		fmt.Println("Failed to open database. Check if reef-pi is already running. Error:", err)
		os.Exit(1)
	}
	defer store.Close()
	credentials := utils.Credentials{
		User:     u,
		Password: p,
	}
	if err := utils.NewCredentialsManager(store, daemon.Bucket).Update(credentials); err != nil {
		fmt.Println("Failed to save new credential. Error:", err)
		os.Exit(1)
	}
	fmt.Println("Credentials successfully updated")
}
