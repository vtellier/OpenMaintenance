// `fetch` cannot say how much of a request is sent, so an upload that shows a
// percentage goes through XMLHttpRequest, behind the signature the generated
// client calls (its `fetchApi`). The client still builds the request and reads
// the answer, so refusals and the 401 redirect work as on any call.

/**
 * A `fetch` that calls `onProgress` with the bytes sent and the bytes to send.
 * It reads the method, headers and body of `init`, and ignores its signal: no
 * caller cancels an upload.
 */
export function progressFetch(
  onProgress: (sent: number, total: number) => void,
  createRequest: () => XMLHttpRequest = () => new XMLHttpRequest(),
): typeof fetch {
  return (input, init = {}) => new Promise<Response>((resolve, reject) => {
    const request = createRequest()
    request.open(init.method ?? 'GET', String(input))
    request.withCredentials = init.credentials === 'include'
    new Headers(init.headers).forEach((value, name) => request.setRequestHeader(name, value))
    request.upload.onprogress = e => {
      if (e.lengthComputable) onProgress(e.loaded, e.total)
    }
    request.onload = () => {
      const type = request.getResponseHeader('Content-Type')
      // A Response of one of these statuses refuses a body.
      const empty = [204, 205, 304].includes(request.status)
      resolve(new Response(empty ? null : request.responseText, {
        status: request.status,
        headers: type ? { 'Content-Type': type } : {},
      }))
    }
    request.onerror = request.onabort = () => reject(new TypeError('Failed to fetch'))
    request.send(init.body as XMLHttpRequestBodyInit | null | undefined)
  })
}
