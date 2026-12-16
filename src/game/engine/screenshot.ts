const two = (n: number) => String(n).padStart(2, '0')

/** `slug-zone-2026-12-16-090503.png`, in the player's own time. */
export function screenshotName(at: Date): string {
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`
  const time = `${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`
  return `slug-zone-${day}-${time}.png`
}

/**
 * Download what is on the canvas as a PNG.
 *
 * Call it in the same task as the draw. The browser clears a WebGL canvas once
 * it has shown it, and a later call would save a black picture.
 */
export function saveScreenshot(canvas: HTMLCanvasElement, done: (saved: boolean) => void): void {
  const name = screenshotName(new Date())
  canvas.toBlob((blob) => {
    if (!blob) return done(false)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = name
    link.click()
    // Later, because the download reads the URL after the click returns.
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
    done(true)
  }, 'image/png')
}
