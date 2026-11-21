package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/AlbaTextus/atnexus/pkg/auth"
)

type testSessionVerifier struct {
	identity auth.Identity
	err      error
}

func (v testSessionVerifier) VerifySession(*http.Request) (auth.Identity, error) {
	return v.identity, v.err
}

func TestNovelDatabaseSizeRequiresAdminSession(t *testing.T) {
	for _, tc := range []struct {
		name   string
		role   string
		err    error
		header string
		status int
	}{
		{name: "administrator", role: "ADMIN", status: http.StatusOK},
		{name: "super administrator", role: "SUPER_ADMIN", status: http.StatusOK},
		{name: "ordinary account", role: "USER", status: http.StatusForbidden},
		{name: "no session", err: auth.ErrUnauthenticated, status: http.StatusUnauthorized},
		{name: "bearer token", role: "ADMIN", header: "Bearer storage-key", status: http.StatusForbidden},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sessions := testSessionVerifier{identity: auth.Identity{Role: tc.role}, err: tc.err}
			handler := novelDatabaseSizeHandler(sessions, func(context.Context) (int64, error) { return 123456, nil })
			r := httptest.NewRequest(http.MethodGet, "/api/v5/admin/database-size", nil)
			if tc.header != "" {
				r.Header.Set("Authorization", tc.header)
			}
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, r)
			if w.Code != tc.status {
				t.Fatalf("status=%d body=%s, want %d", w.Code, w.Body, tc.status)
			}
			if tc.status == http.StatusOK && !strings.Contains(w.Body.String(), `"sizeBytes":123456`) {
				t.Fatalf("unexpected body: %s", w.Body)
			}
		})
	}
}

func TestNovelDatabaseSizeReportsDatabaseFailure(t *testing.T) {
	handler := novelDatabaseSizeHandler(testSessionVerifier{identity: auth.Identity{Role: "ADMIN"}}, func(context.Context) (int64, error) {
		return 0, errors.New("database unavailable")
	})
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/v5/admin/database-size", nil))
	if w.Code != http.StatusServiceUnavailable || !strings.Contains(w.Body.String(), `"error":"database_unavailable"`) {
		t.Fatalf("status=%d body=%s", w.Code, w.Body)
	}
}
