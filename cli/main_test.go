package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
)

func boolPtr(v bool) *bool {
	return &v
}

func TestMatchPathSpecificityAndWildcards(t *testing.T) {
	ok, params, staticScore := matchPath("/api/users/me", "/api/users/me")
	if !ok || len(params) != 0 {
		t.Fatalf("expected static match, got ok=%v params=%v", ok, params)
	}

	ok2, params2, paramScore := matchPath("/api/users/:id", "/api/users/42/")
	if !ok2 || params2["id"] != "42" {
		t.Fatalf("expected :id param=42, got ok=%v params=%v", ok2, params2)
	}
	if staticScore <= paramScore {
		t.Fatalf("expected static score (%d) > param score (%d)", staticScore, paramScore)
	}

	ok3, params3, _ := matchPath("/webhooks/*", "/webhooks/stripe/v2/charge")
	if !ok3 || params3["*"] != "stripe/v2/charge" {
		t.Fatalf("expected wildcard capture, got ok=%v params=%v", ok3, params3)
	}

	if ok4, _, _ := matchPath("/api/users/:id", "/api/users"); ok4 {
		t.Fatal("did not expect /api/users/:id to match /api/users")
	}
}

func TestFindBestRouteRespectsEnabledAndAnyMethod(t *testing.T) {
	routes := []Route{
		{ID: "disabled", Enabled: boolPtr(false), Method: "GET", Path: "/api/items"},
		{ID: "any", Enabled: boolPtr(true), Method: "ANY", Path: "/api/items"},
		{ID: "exact", Enabled: boolPtr(true), Method: "POST", Path: "/api/items"},
	}

	rt, _ := findBestRoute(routes, "GET", "/api/items")
	if rt == nil || rt.ID != "any" {
		t.Fatalf("expected ANY route for GET, got %+v", rt)
	}

	rtPost, _ := findBestRoute(routes, "POST", "/api/items")
	if rtPost == nil || rtPost.ID != "exact" {
		t.Fatalf("expected exact POST route, got %+v", rtPost)
	}
}

func TestRouterHandlerServeTemplatesCORSAnd404(t *testing.T) {
	cfg := &Config{
		Version: 1,
		Routes: []Route{
			{
				ID:     "create-user",
				Method: "POST",
				Path:   "/api/users/:org",
				Status: http.StatusCreated,
				Body: map[string]any{
					"id":    "{{$uuid}}",
					"org":   "{{params.org}}",
					"role":  "{{query.role}}",
					"email": "{{body.user.email}}",
				},
			},
		},
	}

	h := newRouterHandler(cfg, 0, 0)

	// 1. CORS preflight
	optReq := httptest.NewRequest(http.MethodOptions, "/api/users/acme", nil)
	optRec := httptest.NewRecorder()
	h.ServeHTTP(optRec, optReq)
	if optRec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 for OPTIONS, got %d", optRec.Code)
	}
	if optRec.Header().Get("Access-Control-Allow-Origin") != "*" {
		t.Fatal("missing CORS allow-origin header")
	}

	// 2. POST with param, query, and nested JSON body interpolation
	body := bytes.NewBufferString(`{"user":{"email":"ada@mockpulse.dev"}}`)
	req := httptest.NewRequest(http.MethodPost, "/api/users/acme?role=admin", body)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d", rec.Code)
	}

	var payload map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
		t.Fatalf("invalid json response: %v", err)
	}
	if payload["org"] != "acme" || payload["role"] != "admin" || payload["email"] != "ada@mockpulse.dev" {
		t.Fatalf("unexpected template output: %+v", payload)
	}
	if idStr, _ := payload["id"].(string); len(idStr) < 30 {
		t.Fatalf("expected UUID, got %q", idStr)
	}

	// 3. Unmatched path returns 404 JSON
	notFoundReq := httptest.NewRequest(http.MethodGet, "/api/missing", nil)
	notFoundRec := httptest.NewRecorder()
	h.ServeHTTP(notFoundRec, notFoundReq)
	if notFoundRec.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", notFoundRec.Code)
	}
}

func TestRouterHandlerConcurrentChaosRequests(t *testing.T) {
	cfg := &Config{
		Version: 1,
		Routes: []Route{
			{
				ID:     "chaos-target",
				Method: "GET",
				Path:   "/api/flaky",
				Status: http.StatusOK,
				Body:   map[string]any{"rand": "{{$randomInt(1,10)}}"},
			},
		},
	}

	// 50% chaos error rate with 10ms delay across 24 concurrent goroutines
	h := newRouterHandler(cfg, 10, 0.5)

	const workers = 24
	var wg sync.WaitGroup
	wg.Add(workers)
	statuses := make([]int, workers)

	for i := 0; i < workers; i++ {
		idx := i
		go func() {
			defer wg.Done()
			req := httptest.NewRequest(http.MethodGet, "/api/flaky", nil)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			statuses[idx] = rec.Code
		}()
	}
	wg.Wait()

	for i, code := range statuses {
		if code != http.StatusOK && code != http.StatusServiceUnavailable {
			t.Fatalf("worker %d got unexpected status %d", i, code)
		}
	}
}
