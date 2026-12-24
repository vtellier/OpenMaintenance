import { describe, expect, it } from 'vitest'
import { progressFetch } from '@/api/progressFetch'

// The fetch a document upload goes through, to report how much is sent
// (doc/gui/photos.md, "Documents": "with its progress").

/** A request that records what it is given; the test then plays the server. */
function fakeRequest() {
  const fake = {
    method: '',
    url: '',
    headers: {} as Record<string, string>,
    body: null as unknown,
    status: 0,
    responseText: '',
    withCredentials: false,
    upload: {} as { onprogress?: (e: { lengthComputable: boolean, loaded: number, total: number }) => void },
    onload: undefined as (() => void) | undefined,
    onerror: undefined as (() => void) | undefined,
    onabort: undefined as (() => void) | undefined,
    open(method: string, url: string) { fake.method = method; fake.url = url },
    setRequestHeader(name: string, value: string) { fake.headers[name] = value },
    getResponseHeader: () => 'application/json',
    send(body: unknown) { fake.body = body },
  }
  return fake
}

function start(onProgress: (sent: number, total: number) => void = () => {}) {
  const fake = fakeRequest()
  const send = progressFetch(onProgress, () => fake as unknown as XMLHttpRequest)
  const answer = send('/api/equipments/1/files', { method: 'POST', headers: { 'X-Test': '1' }, body: 'the file' })
  return { fake, answer }
}

describe('progressFetch', () => {
  it('sends the request as given, and resolves to the server\'s answer', async () => {
    const { fake, answer } = start()
    expect(fake).toMatchObject({ method: 'POST', url: '/api/equipments/1/files', headers: { 'x-test': '1' }, body: 'the file' })

    fake.status = 413
    fake.responseText = '{"error":"file exceeds the 50 MB limit"}'
    fake.onload!()
    const res = await answer
    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'file exceeds the 50 MB limit' })
  })

  it('reports how much of the request is sent, when its size is known', () => {
    const seen: [number, number][] = []
    const { fake } = start((sent, total) => seen.push([sent, total]))
    fake.upload.onprogress!({ lengthComputable: true, loaded: 25, total: 100 })
    fake.upload.onprogress!({ lengthComputable: false, loaded: 50, total: 0 })
    expect(seen).toEqual([[25, 100]])
  })

  it('takes an answer with no body', async () => {
    const { fake, answer } = start()
    fake.status = 204
    fake.onload!()
    expect((await answer).status).toBe(204)
  })

  it('rejects, as fetch does, when the server does not answer', async () => {
    const { fake, answer } = start()
    fake.onerror!()
    await expect(answer).rejects.toThrow(TypeError)
  })
})
