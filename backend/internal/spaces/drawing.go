package spaces

import "errors"

// The drawings of a space (doc/spaces.md, "Drawing").
const (
	DrawingBoat  = "boat"
	DrawingCar   = "car"
	DrawingHouse = "house"
	DrawingNone  = "none"
)

// ValidateDrawing returns the reason a drawing is not one of the four, or
// nil.
func ValidateDrawing(drawing string) error {
	switch drawing {
	case DrawingBoat, DrawingCar, DrawingHouse, DrawingNone:
		return nil
	}
	return errors.New("drawing must be boat, car, house or none")
}
