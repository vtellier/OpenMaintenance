package tests

import (
	"net/http"
	"testing"
)

// Issue #237: deleting an equipment, a task or an intervention that does not
// exist answered 204. It answers 404, as openapi.yaml documents, and deletes
// nothing.
func TestDelete_MissingRowIs404AndDeletesNothing(t *testing.T) {
	for _, collection := range []string{"equipments", "tasks", "interventions"} {
		t.Run(collection, func(t *testing.T) {
			f := setupOwnedFixture(t)

			rec := request(f.e, http.MethodDelete, "/api/"+collection+"/"+itoa(missingID))
			if rec.Code != http.StatusNotFound {
				t.Fatalf("expected 404, got %d (%s)", rec.Code, rec.Body.String())
			}

			assertNothingDeleted(t, f)
		})
	}
}
