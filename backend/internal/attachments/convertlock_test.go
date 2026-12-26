package attachments

import (
	"bytes"
	"io"
	"os"
	"testing"
	"time"
)

// reportingReader closes past once more than limit bytes have been read.
type reportingReader struct {
	r     io.Reader
	limit int
	read  int
	past  chan struct{}
}

func (r *reportingReader) Read(p []byte) (int, error) {
	n, err := r.r.Read(p)
	if r.read <= r.limit && r.read+n > r.limit {
		close(r.past)
	}
	r.read += n
	return n, err
}

// Issue #363: a photo to convert is read whole only once its turn has come,
// so the uploads waiting for one add nothing to the memory of the one being
// converted.
func TestAdd_ConvertedUploadWaitsBeforeReading(t *testing.T) {
	heic, err := os.ReadFile("../../tests/testdata/x265-quad.heic")
	if err != nil {
		t.Fatalf("read the HEIC: %v", err)
	}
	// Padding the decoder ignores, to tell the sniffing from the read.
	data := append(heic, testBox("free", make([]byte, 1<<16))...)
	src := &reportingReader{r: bytes.NewReader(data), limit: maxFTYPBox, past: make(chan struct{})}
	s := newTestStore(t)

	copyMu.Lock()
	done := make(chan struct{})
	go func() {
		defer close(done)
		// No equipment_photos table here: only the reading matters.
		s.stage(EquipmentPhotoOwner(1), "photo.heic", int64(len(data)), src)
	}()
	select {
	case <-src.past:
		t.Error("the upload was read while another photo held the lock")
	case <-time.After(200 * time.Millisecond):
	}
	copyMu.Unlock()
	<-done
	select {
	case <-src.past:
	default:
		t.Error("the upload was never read")
	}
}
