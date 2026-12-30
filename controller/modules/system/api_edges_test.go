package system

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/storage"
)

func TestDBExportServesControllerStore(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()

	c := &Controller{c: con}
	rr := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/admin/reef-pi.db", nil)

	c.dbExport(rr, req)

	if rr.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d", rr.Code)
	}
	if rr.Body.Len() == 0 {
		t.Fatal("expected exported database response body")
	}
}

func TestDBImportRejectsMissingFile(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()

	c := &Controller{c: con, restoreDB: func() error {
		t.Fatal("restore must not start without an upload")
		return nil
	}}
	rr := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/admin/reef-pi.db", strings.NewReader("not multipart"))

	c.dbImport(rr, req)

	if rr.Code != http.StatusBadRequest {
		t.Fatalf("expected a missing upload to return 400, got %d", rr.Code)
	}
}

func dbImportRequest(t *testing.T, content []byte) *http.Request {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	fileWriter, err := writer.CreateFormFile("dbImport", "reef-pi.db")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := fileWriter.Write(content); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/admin/reef-pi.db", &body)
	req.Header.Set("Content-Type", writer.FormDataContentType())
	return req
}

func TestDBImportRejectsFileThatIsNotADatabase(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	temporaryDB := con.Store().Path() + ".new"
	defer os.Remove(temporaryDB)

	c := &Controller{c: con, restoreDB: func() error {
		t.Fatal("restore must not start for an invalid database")
		return nil
	}}
	rr := httptest.NewRecorder()
	c.dbImport(rr, dbImportRequest(t, []byte("replacement db")))

	if rr.Code != http.StatusBadRequest {
		t.Fatalf("expected an invalid database to return 400, got %d", rr.Code)
	}
	if _, err := os.Stat(temporaryDB); !os.IsNotExist(err) {
		t.Fatal("expected the rejected upload to be removed")
	}
}

func TestDBImportWritesUploadedDatabaseBeforeRestore(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	temporaryDB := con.Store().Path() + ".new"
	defer func() {
		if err := os.Remove(temporaryDB); err != nil && !os.IsNotExist(err) {
			t.Errorf("failed to remove temporary imported database: %v", err)
		}
	}()

	if err := con.Store().CreateBucket(storage.ReefPiBucket); err != nil {
		t.Fatal(err)
	}
	// A valid export of the running store is a valid import.
	export := httptest.NewRecorder()
	(&Controller{c: con}).dbExport(export, httptest.NewRequest(http.MethodGet, "/api/admin/reef-pi.db", nil))
	if export.Code != http.StatusOK || export.Body.Len() == 0 {
		t.Fatalf("export failed: %d", export.Code)
	}
	exported := export.Body.Bytes()

	restored := false
	c := &Controller{c: con, restoreDB: func() error {
		restored = true
		return nil
	}}
	rr := httptest.NewRecorder()
	c.dbImport(rr, dbImportRequest(t, exported))

	if rr.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d: %s", rr.Code, rr.Body.String())
	}
	if !restored {
		t.Fatal("expected the restore to start")
	}
	data, err := os.ReadFile(temporaryDB)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(data, exported) {
		t.Fatal("expected the uploaded database to be saved unchanged")
	}
}

func TestDBImportRejectsDatabaseFromNewerReefPi(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	temporaryDB := con.Store().Path() + ".new"
	defer os.Remove(temporaryDB)

	newer, err := storage.NewStore(filepath.Join(t.TempDir(), "newer.db"))
	if err != nil {
		t.Fatal(err)
	}
	if err := newer.CreateBucket(storage.ReefPiBucket); err != nil {
		t.Fatal(err)
	}
	if err := newer.CreateBucket(storage.MetaBucket); err != nil {
		t.Fatal(err)
	}
	if err := newer.RawUpdate(storage.MetaBucket, "version", []byte(strconv.Itoa(storage.LatestSchema()+1))); err != nil {
		t.Fatal(err)
	}
	var upload bytes.Buffer
	if _, err := newer.Backup(&upload); err != nil {
		t.Fatal(err)
	}
	newer.Close()

	c := &Controller{c: con, restoreDB: func() error {
		t.Fatal("restore must not start for a database from a newer reef-pi")
		return nil
	}}
	rr := httptest.NewRecorder()
	c.dbImport(rr, dbImportRequest(t, upload.Bytes()))

	if rr.Code != http.StatusBadRequest {
		t.Fatalf("expected a newer database to return 400, got %d: %s", rr.Code, rr.Body.String())
	}
	if !strings.Contains(rr.Body.String(), "newer") {
		t.Fatalf("expected the response to say the database is newer, got %s", rr.Body.String())
	}
}
