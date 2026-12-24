package spaces

import "testing"

// Issue #315: a drawing is one of the four (doc/spaces.md, "Drawing"); any
// other is refused with the reason.
func TestValidateDrawing(t *testing.T) {
	tests := []struct {
		drawing string
		wantErr string
	}{
		{drawing: DrawingBoat},
		{drawing: DrawingCar},
		{drawing: DrawingHouse},
		{drawing: DrawingNone},
		{drawing: "plane", wantErr: "drawing must be boat, car, house or none"},
		{drawing: "", wantErr: "drawing must be boat, car, house or none"},
		{drawing: "Boat", wantErr: "drawing must be boat, car, house or none"},
		{drawing: " boat", wantErr: "drawing must be boat, car, house or none"},
	}
	for _, tt := range tests {
		t.Run(tt.drawing, func(t *testing.T) {
			err := ValidateDrawing(tt.drawing)
			if tt.wantErr == "" {
				if err != nil {
					t.Errorf("ValidateDrawing(%q) = %v, want nil", tt.drawing, err)
				}
				return
			}
			if err == nil || err.Error() != tt.wantErr {
				t.Errorf("ValidateDrawing(%q) = %v, want %q", tt.drawing, err, tt.wantErr)
			}
		})
	}
}
