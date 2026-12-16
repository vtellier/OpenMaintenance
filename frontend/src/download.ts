// Browser helper that holds no rule: hands a text to the user as a file.

/**
 * Downloads `text` as a file named `filename` with the given content type,
 * through a temporary link to a Blob. The URL is revoked later: Safari and
 * iOS can drop the download when it goes right after the click.
 */
export function downloadTextFile(filename: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

/**
 * Downloads `text` as a Markdown file named `filename`, through a temporary
 * link to a Blob. The URL is revoked later: Safari and iOS can drop the
 * download when it goes right after the click.
 */
export function downloadMarkdownFile(filename: string, text: string): void {
  downloadTextFile(filename, text, 'text/markdown;charset=utf-8')
}
