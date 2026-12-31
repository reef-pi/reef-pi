package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/ioutil"
	"os"
	"sort"
	"strings"

	"github.com/reef-pi/reef-pi/controller/storage"
)

type dbCmd struct {
	input, output, sPath string
	repo                 dbRepository
	args                 []string
}

var _wrongArguments = errors.New("incorrect number of arguments at least action and module needs to be specified")

const dbHelpText = `
    Usage: reef-pi db [OPTIONS] sub-command [bucket] [id] [OPTIONS]

    A command line tool to introspect and manipulate objects in reef-pi database. reef-pi
    controller must be stopped before using this tool. It is intended for diagnostic
    and troubleshooting purpose.

    valid sub-commands: buckets |  list | show | create | update | delete

    Options may come before or after the sub-command. create and update read
    the JSON from -input, or from standard input when it is piped. They store
    it as given: to change the sign-in password, use reef-pi reset-password,
    which stores it hashed. A password written here in plain text does not
    sign in.

    Example:
     List all buckets in the database:
       reef-pi db buckets

     List items from a bucket
         reef-pi db list atos

     Show an individual entry with given id from a bucket
         reef-pi db show atos 1

     Create an item in a bucket from a json input file
         reef-pi db create atos -input sample_ato.json

     Update an item in a bucket from a json input file
         reef-pi db update atos 1 -input sample_ato.json

     Delete an item in a bucket
         reef-pi db delete atos 1
    `

func (d *dbCmd) FlagSet() *flag.FlagSet {
	fs := flag.NewFlagSet("db", flag.ExitOnError)
	fs.StringVar(&d.input, "input", "", "Input json file")
	fs.StringVar(&d.output, "output", "", "Output json file")
	fs.StringVar(&d.sPath, "store", "/var/lib/reef-pi/reef-pi.db", "Database storage file")
	fs.Usage = func() {
		fmt.Println(strings.TrimSpace(dbHelpText))
		fmt.Println("\nOptions:")
		fs.PrintDefaults()
	}
	return fs
}

// NewDBCmd parses options wherever they appear: the flag package stops at the
// first positional argument, so parsing resumes after each one.
func NewDBCmd(args []string) (*dbCmd, error) {
	cmd := &dbCmd{}
	fs := cmd.FlagSet()
	for {
		if err := fs.Parse(args); err != nil {
			return nil, err
		}
		args = fs.Args()
		if len(args) == 0 {
			break
		}
		if args[0] == "--" {
			cmd.args = append(cmd.args, args[1:]...)
			break
		}
		cmd.args = append(cmd.args, args[0])
		args = args[1:]
	}
	return cmd, nil
}

// dbArgs is the number of positional arguments, sub-command included, that
// each sub-command takes.
var dbArgs = map[string]int{
	"buckets": 1,
	"list":    2,
	"show":    3,
	"create":  2,
	"update":  3,
	"delete":  3,
}

var readOnlyActions = map[string]bool{"buckets": true, "list": true, "show": true}

func (d *dbCmd) Close() error {
	if d.repo == nil {
		return nil
	}
	return d.repo.Close()
}

func (cmd *dbCmd) Execute() error {
	for _, s := range cmd.args {
		if s == "-h" || s == "-help" || s == "--help" {
			fmt.Println(strings.TrimSpace(dbHelpText))
			return nil
		}
	}
	if len(cmd.args) < 1 {
		return errors.New("please specify a sub command [show|list|create|update|delete|buckets]")
	}
	action := cmd.args[0]
	want, ok := dbArgs[action]
	if !ok {
		return fmt.Errorf("unknown action:'%s'", action)
	}
	if len(cmd.args) > want {
		return fmt.Errorf("unexpected arguments for %s: %s", action, strings.Join(cmd.args[want:], " "))
	}
	if _, err := os.Stat(cmd.sPath); os.IsNotExist(err) {
		return fmt.Errorf("Database file does not exist. %w", err)
	}
	// Reading leaves the database as it is, whatever its schema. Writing
	// migrates it first, and refuses one from a newer reef-pi, so that data in
	// the current shape never lands in a database stamped with another schema.
	open := storage.Open
	if readOnlyActions[action] {
		open = storage.OpenReadOnly
	}
	store, err := open(cmd.sPath)
	if errors.Is(err, storage.ErrSchemaTooNew) {
		return err
	}
	if err != nil {
		return fmt.Errorf("failed to open database; check if reef-pi is already running: %w", err)
	}
	cmd.repo = newDBRepository(store)

	switch action {
	case "show":
		if len(cmd.args) < 2 {
			return _wrongArguments
		}
		return cmd.Show()
	case "list":
		if len(cmd.args) < 2 {
			return _wrongArguments
		}
		return cmd.List()
	case "create":
		if len(cmd.args) < 2 {
			return _wrongArguments
		}
		return cmd.Create()
	case "update":
		if len(cmd.args) < 2 {
			return _wrongArguments
		}
		return cmd.Update()
	case "delete":
		if len(cmd.args) < 2 {
			return _wrongArguments
		}
		return cmd.Delete()
	case "buckets":
		return cmd.Buckets()
	default:
		return fmt.Errorf("unknown action:'%s'", action)
	}
}

func (cmd *dbCmd) Output(payload []byte) error {
	switch cmd.output {
	case "":
		_, err := fmt.Println(string(payload))
		return err
	default:
		return ioutil.WriteFile(cmd.output, payload, 0644)
	}
}

func (cmd *dbCmd) bucket() string {
	return cmd.args[1]
}

func (cmd *dbCmd) Show() error {
	if len(cmd.args) < 3 {
		return fmt.Errorf("must provide id of the item to show")
	}
	id := cmd.args[2]
	d, err := cmd.repo.RawGet(cmd.bucket(), id)
	if err != nil {
		return fmt.Errorf("failed to get item %s due database error:%w", id, err)
	}
	return cmd.Output(d)
}
func (cmd *dbCmd) Buckets() error {
	buckets, err := cmd.repo.Buckets()
	if err != nil {
		return fmt.Errorf("failed to get list buckets  due database error:%w", err)
	}
	sort.Strings(buckets)
	return cmd.Output([]byte(strings.Join(buckets, "\n")))
}

func (cmd *dbCmd) List() error {
	res, err := cmd.repo.List(cmd.bucket())
	if err != nil {
		return fmt.Errorf("failed to list items from storage. %w", err)
	}
	data, err := json.MarshalIndent(res, "", "  ")
	if err != nil {
		return err
	}
	return cmd.Output(data)
}

// Input reads the JSON to store, from -input or else from standard input. It
// refuses an empty or malformed document, which would break listing the bucket.
func (cmd *dbCmd) Input() ([]byte, error) {
	var data []byte
	switch cmd.input {
	case "":
		if fi, err := os.Stdin.Stat(); err == nil && fi.Mode()&os.ModeCharDevice != 0 {
			return nil, errors.New("no input: pass -input <file> or pipe JSON to standard input")
		}
		buf := new(bytes.Buffer)
		if _, err := io.Copy(buf, os.Stdin); err != nil {
			return nil, fmt.Errorf("failed to read standard input. %w", err)
		}
		data = buf.Bytes()
	default:
		d, err := ioutil.ReadFile(cmd.input)
		if err != nil {
			return nil, err
		}
		data = d
	}
	data = bytes.TrimSpace(data)
	if len(data) == 0 {
		return nil, errors.New("input is empty")
	}
	if !json.Valid(data) {
		return nil, errors.New("input is not valid JSON")
	}
	return data, nil
}
func (cmd *dbCmd) Create() error {
	data, err := cmd.Input()
	if err != nil {
		return err
	}
	return cmd.repo.Create(cmd.bucket(), data)
}

func (cmd *dbCmd) Update() error {
	if len(cmd.args) < 3 {
		return fmt.Errorf("must provide id of the item to update")
	}
	id := cmd.args[2]
	data, err := cmd.Input()
	if err != nil {
		return err
	}
	return cmd.repo.Update(cmd.bucket(), id, data)
}
func (cmd *dbCmd) Delete() error {
	if len(cmd.args) < 3 {
		return fmt.Errorf("must provide id of the item to delete")
	}
	id := cmd.args[2]
	if err := cmd.repo.Delete(cmd.bucket(), id); err != nil {
		return fmt.Errorf("failed to delete item %s: %w", id, err)
	}
	return nil
}
