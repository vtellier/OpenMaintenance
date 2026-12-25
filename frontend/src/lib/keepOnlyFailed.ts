/**
 * The values of a form kept to what a refused save left (the forms that save
 * each field on its own — Give the missing dates, Read the hour meters): what
 * saved is cleared, so a second Save does not save it again. Each field of the
 * form is a record of values by id; `failed` names, per field, the ids a
 * refused save left. A field it does not name keeps all its values.
 */
export function keepOnlyFailed<Form, Field extends keyof Form>(
  form: Form,
  failed: Record<Field, ReadonlySet<number>>,
): Form {
  const kept = { ...form }
  for (const field of Object.keys(failed) as Field[]) {
    const ids = failed[field]
    const record = form[field] as Record<number, string>
    kept[field] = Object.fromEntries(Object.entries(record).filter(([id]) => ids.has(Number(id)))) as Form[Field]
  }
  return kept
}
