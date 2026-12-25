/** The note of a reading that changed elsewhere comes into view when it appears: Save can leave its field off-screen. */
function show(note: HTMLParagraphElement | null) {
  note?.scrollIntoView({ block: 'center' })
}

/**
 * The note under an hour-meter field whose reading changed elsewhere, so that
 * the save stopped there (doc/gui/interventions.md, "A reading that changed
 * elsewhere").
 */
export function ReadingNote({ text }: { text: string }) {
  return <p ref={show} className="form-field__warning" role="alert">{text}</p>
}
