import { browserEnvironment, unsupported } from './support.ts'

/**
 * The page's entry. It decides whether the game can run here before loading
 * it, so a browser without WebGL or a phone reads why in the page instead of
 * meeting an uncaught error, and the words in index.html stand while the
 * game's code downloads.
 */
const status = document.querySelector<HTMLElement>('#status')
const say = (text: string) => {
  if (status) status.textContent = text
}

const reason = unsupported(browserEnvironment())
if (reason) {
  say(reason)
  document.querySelector('#viewport')?.remove()
} else {
  import('./main.ts').then(
    () => status?.remove(),
    (error: unknown) => {
      console.error(error)
      say('SALT SHAKER COULD NOT START. RELOAD THE PAGE TO TRY AGAIN.')
    },
  )
}
