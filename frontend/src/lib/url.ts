/**
 * Adds one query parameter to an address, with `?` or `&` as the address
 * already carries a query or not. Shared by the photo thumbnail's `size`
 * (lib/photos.ts) and the document's `view` (lib/equipmentDocuments.ts).
 */
export function withQuery(url: string, key: string, value: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}${key}=${value}`
}
