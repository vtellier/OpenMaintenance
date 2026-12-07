package handlers

import (
	"os"
	"strings"
	"testing"

	"gopkg.in/yaml.v3"
)

// Issue #45: the public routes the gate lets through are exactly the ones
// openapi.yaml marks `security: []`.
func TestPublicRoutes_MatchTheSpec(t *testing.T) {
	raw, err := os.ReadFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var spec struct {
		Paths map[string]map[string]struct {
			Security *[]any `yaml:"security"`
		} `yaml:"paths"`
	}
	if err := yaml.Unmarshal(raw, &spec); err != nil {
		t.Fatal(err)
	}
	want := map[string]bool{}
	for path, ops := range spec.Paths {
		for method, op := range ops {
			if op.Security != nil && len(*op.Security) == 0 {
				want[strings.ToUpper(method)+" "+path] = true
			}
		}
	}
	for route := range want {
		if !publicRoutes[route] {
			t.Errorf("%s is public in openapi.yaml but the gate does not let it through", route)
		}
	}
	for route := range publicRoutes {
		if !want[route] {
			t.Errorf("%s is let through by the gate but openapi.yaml does not mark it public", route)
		}
	}
}
