package utils

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"

	"github.com/go-chi/chi/v5"
)

type TestRouter struct {
	Router chi.Router
	// cookies set by earlier responses, such as a sign-in session, are sent
	// with every later request.
	cookies map[string]*http.Cookie
}

func NewTestRouter() *TestRouter {
	return &TestRouter{
		Router: chi.NewRouter(),
	}
}

func (t *TestRouter) Do(method, path string, body io.Reader, container interface{}) error {
	req, err := http.NewRequest(method, path, body)
	if err != nil {
		return err
	}
	for _, c := range t.cookies {
		req.AddCookie(c)
	}
	rr := httptest.NewRecorder()
	t.Router.ServeHTTP(rr, req)
	for _, c := range rr.Result().Cookies() {
		if t.cookies == nil {
			t.cookies = make(map[string]*http.Cookie)
		}
		t.cookies[c.Name] = c
	}
	if rr.Code != http.StatusOK {
		return fmt.Errorf("HTTP Code %d. Response:%s", rr.Code, rr.Body.String())
	}
	if container == nil {
		return nil
	}
	fmt.Println(rr.Body.String())
	return json.Unmarshal([]byte(rr.Body.String()), container)

}
