package main

import (
	crand "crypto/rand"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	mrand "math/rand"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Version int     `json:"version"`
	Routes  []Route `json:"routes"`
}

type Route struct {
	ID          string            `json:"id"`
	Name        string            `json:"name"`
	Enabled     *bool             `json:"enabled"`
	Method      string            `json:"method"`
	Path        string            `json:"path"`
	Status      int               `json:"status"`
	DelayMs     int               `json:"delayMs"`
	ErrorRate   float64           `json:"errorRate"`
	ErrorStatus int               `json:"errorStatus"`
	Headers     map[string]string `json:"headers"`
	Body        any               `json:"body"`
}

var (
	tokenRegex     = regexp.MustCompile(`\{\{([^}]+)\}\}`)
	randomIntRegex = regexp.MustCompile(`^\$randomInt\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$`)
)

func main() {
	port := flag.Int("port", 4010, "Port to listen on")
	host := flag.String("host", "127.0.0.1", "Host interface to bind")
	routesFile := flag.String("routes", ".mockpulse/routes.json", "Path to routes.json")
	chaosDelay := flag.Int("chaos-delay", 0, "Extra global chaos latency in ms")
	chaosError := flag.Float64("chaos-error", 0, "Global chaos error rate (0.0 to 1.0)")
	flag.Parse()

	resolvedRoutes := *routesFile
	if _, statErr := os.Stat(resolvedRoutes); os.IsNotExist(statErr) && resolvedRoutes == ".mockpulse/routes.json" {
		if _, parentErr := os.Stat("../.mockpulse/routes.json"); parentErr == nil {
			resolvedRoutes = "../.mockpulse/routes.json"
		}
	}

	cfg, err := loadConfig(resolvedRoutes)
	if err != nil {
		log.Fatalf("failed to load %s: %v", resolvedRoutes, err)
	}

	addr := fmt.Sprintf("%s:%d", *host, *port)
	log.Printf("MockPulse Go CLI listening on http://%s (%d routes loaded)", addr, len(cfg.Routes))

	handler := newRouterHandler(cfg, *chaosDelay, *chaosError)

	if err := http.ListenAndServe(addr, handler); err != nil {
		log.Fatalf("server stopped: %v", err)
	}
}

func newRouterHandler(cfg *Config, chaosDelay int, chaosError float64) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		started := time.Now()
		setCORS(w, r)
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}

		rawBody, _ := io.ReadAll(io.LimitReader(r.Body, 1<<20))
		var parsedBody any
		if len(rawBody) > 0 {
			_ = json.Unmarshal(rawBody, &parsedBody)
		}

		reqPath := normalizePath(r.URL.Path)
		route, params := findBestRoute(cfg.Routes, r.Method, reqPath)

		status := http.StatusNotFound
		if route == nil {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(status)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"error":  "No mock route matched",
				"method": r.Method,
				"path":   reqPath,
			})
			logRequest(r.Method, reqPath, status, time.Since(started), false)
			return
		}

		totalDelay := route.DelayMs + chaosDelay
		if totalDelay > 0 {
			time.Sleep(time.Duration(totalDelay) * time.Millisecond)
		}

		effErrorRate := route.ErrorRate
		if chaosError > effErrorRate {
			effErrorRate = chaosError
		}
		if effErrorRate > 0 && mrand.Float64() < effErrorRate {
			status = route.ErrorStatus
			if status == 0 {
				status = http.StatusServiceUnavailable
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(status)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"error":   "Chaos fault injected by MockPulse CLI",
				"routeId": route.ID,
				"status":  status,
			})
			logRequest(r.Method, reqPath, status, time.Since(started), true)
			return
		}

		status = route.Status
		if status == 0 {
			status = http.StatusOK
		}
		for k, v := range route.Headers {
			w.Header().Set(k, v)
		}
		if w.Header().Get("Content-Type") == "" {
			w.Header().Set("Content-Type", "application/json")
		}

		query := make(map[string]string)
		for k, vals := range r.URL.Query() {
			if len(vals) > 0 {
				query[k] = vals[0]
			}
		}

		rendered := renderValue(route.Body, params, query, parsedBody)
		w.WriteHeader(status)
		if s, ok := rendered.(string); ok {
			_, _ = w.Write([]byte(s))
		} else {
			enc := json.NewEncoder(w)
			enc.SetIndent("", "  ")
			_ = enc.Encode(rendered)
		}
		logRequest(r.Method, reqPath, status, time.Since(started), false)
	})
}

func loadConfig(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var cfg Config
	if err := json.Unmarshal(data, &cfg); err != nil {
		return nil, err
	}
	return &cfg, nil
}

func setCORS(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD")
	reqHdrs := r.Header.Get("Access-Control-Request-Headers")
	if reqHdrs == "" {
		reqHdrs = "*"
	}
	w.Header().Set("Access-Control-Allow-Headers", reqHdrs)
}

func normalizePath(p string) string {
	p = strings.TrimSpace(strings.Split(p, "?")[0])
	if p == "" || p == "/" {
		return "/"
	}
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	return strings.TrimRight(p, "/")
}

func matchPath(pattern, actual string) (bool, map[string]string, int) {
	np := normalizePath(pattern)
	na := normalizePath(actual)
	params := make(map[string]string)

	if np == na {
		segs := 1
		if np != "/" {
			segs = len(strings.Split(np[1:], "/"))
		}
		return true, params, segs * 10
	}

	var pSegs, aSegs []string
	if np != "/" {
		pSegs = strings.Split(np[1:], "/")
	}
	if na != "/" {
		aSegs = strings.Split(na[1:], "/")
	}

	score := 0
	for i, ps := range pSegs {
		if ps == "*" {
			params["*"] = strings.Join(aSegs[i:], "/")
			return true, params, score
		}
		if i >= len(aSegs) {
			return false, nil, 0
		}
		as := aSegs[i]
		if strings.HasPrefix(ps, ":") && len(ps) > 1 {
			params[ps[1:]] = as
			score += 5
		} else if ps == as {
			score += 10
		} else {
			return false, nil, 0
		}
	}

	if len(pSegs) != len(aSegs) {
		return false, nil, 0
	}
	return true, params, score
}

func findBestRoute(routes []Route, method, reqPath string) (*Route, map[string]string) {
	upperMethod := strings.ToUpper(method)
	var bestRoute *Route
	var bestParams map[string]string
	bestScore := -1

	for i := range routes {
		rt := &routes[i]
		if rt.Enabled != nil && !*rt.Enabled {
			continue
		}
		rm := strings.ToUpper(rt.Method)
		if rm == "" {
			rm = "GET"
		}
		if rm != upperMethod && rm != "*" && rm != "ANY" {
			continue
		}
		ok, params, score := matchPath(rt.Path, reqPath)
		if !ok {
			continue
		}
		if rm == upperMethod {
			score++
		}
		if score > bestScore {
			bestScore = score
			bestRoute = rt
			bestParams = params
		}
	}
	return bestRoute, bestParams
}

func renderValue(v any, params, query map[string]string, body any) any {
	switch val := v.(type) {
	case string:
		return tokenRegex.ReplaceAllStringFunc(val, func(m string) string {
			tok := strings.TrimSpace(m[2 : len(m)-2])
			switch tok {
			case "$uuid":
				return newUUID()
			case "$timestamp":
				return strconv.FormatInt(time.Now().UnixMilli(), 10)
			case "$isoDate":
				return time.Now().UTC().Format(time.RFC3339Nano)
			}
			if sub := randomIntRegex.FindStringSubmatch(tok); len(sub) == 3 {
				a, _ := strconv.Atoi(sub[1])
				b, _ := strconv.Atoi(sub[2])
				if a > b {
					a, b = b, a
				}
				return strconv.Itoa(a + mrand.Intn(b-a+1))
			}
			if strings.HasPrefix(tok, "params.") {
				return params[strings.TrimPrefix(tok, "params.")]
			}
			if strings.HasPrefix(tok, "query.") {
				return query[strings.TrimPrefix(tok, "query.")]
			}
			if strings.HasPrefix(tok, "body.") {
				return lookupPath(body, strings.TrimPrefix(tok, "body."))
			}
			return ""
		})
	case []any:
		out := make([]any, len(val))
		for i, item := range val {
			out[i] = renderValue(item, params, query, body)
		}
		return out
	case map[string]any:
		out := make(map[string]any, len(val))
		for k, item := range val {
			out[k] = renderValue(item, params, query, body)
		}
		return out
	default:
		return v
	}
}

func lookupPath(obj any, dotPath string) string {
	cur := obj
	for _, part := range strings.Split(dotPath, ".") {
		m, ok := cur.(map[string]any)
		if !ok {
			return ""
		}
		cur, ok = m[part]
		if !ok {
			return ""
		}
	}
	if cur == nil {
		return ""
	}
	return fmt.Sprintf("%v", cur)
}

func newUUID() string {
	b := make([]byte, 16)
	_, _ = crand.Read(b)
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:])
}

func logRequest(method, path string, status int, dur time.Duration, chaos bool) {
	tag := ""
	if chaos {
		tag = " [CHAOS]"
	}
	log.Printf("%-6s %-28s -> %d (%d ms)%s", method, path, status, dur.Milliseconds(), tag)
}
