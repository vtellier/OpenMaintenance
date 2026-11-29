// Browser helper that holds no rule: hands a text to the user as a file.

/**
 * Downloads `text` as a Markdown file named `filename`, through a temporary
 * link to a Blob. The URL is revoked later: Safari and iOS can drop the
 * download when it goes right after the click.
 */
export function downloadMarkdownFile(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
