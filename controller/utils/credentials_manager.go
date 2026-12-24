package utils

import (
	"crypto/subtle"

	"golang.org/x/crypto/bcrypt"

	"github.com/reef-pi/reef-pi/controller/storage"
)

//swagger:model credentials
type Credentials struct {
	User     string `json:"user"`
	Password string `json:"password"`
}

type CredentialsManager struct {
	repo credentialsRepository
}

func NewCredentialsManager(store storage.Store, bucket string) *CredentialsManager {
	return &CredentialsManager{
		repo: newCredentialsRepository(store, bucket),
	}
}

func (cs *CredentialsManager) Get() (Credentials, error) {
	return cs.repo.Get()
}

func (cs *CredentialsManager) Update(credentials Credentials) error {
	hash, err := bcrypt.GenerateFromPassword([]byte(credentials.Password), 14)
	if err != nil {
		return err
	}
	return cs.repo.Update(Credentials{
		User:     credentials.User,
		Password: string(hash),
	})
}

func (cs *CredentialsManager) Validate(credentials Credentials) (bool, error) {
	bucketCredentials, err := cs.Get()
	if err != nil {
		return false, err
	}
	// Always run bcrypt, even for a wrong user name, so the response time
	// does not tell whether the user name was right.
	passwordOK := bcrypt.CompareHashAndPassword([]byte(bucketCredentials.Password), []byte(credentials.Password)) == nil
	userOK := subtle.ConstantTimeCompare([]byte(credentials.User), []byte(bucketCredentials.User)) == 1
	return userOK && passwordOK, nil
}
