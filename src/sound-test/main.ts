/**
 * Every song in the registry with play and stop, so one can be heard without
 * playing to its level. Reached by its address; nothing links here.
 */

import { startMusic, setMusicVolume, setThreat, stopMusic } from '../game/audio/music.ts'
import { songSeconds } from '../game/audio/song.ts'
import { SONGS } from '../game/audio/songs/index.ts'
import { browserStorage } from '../game/save/scores.ts'
import { loadSettings, volumePercent } from '../game/save/settings.ts'

const store = browserStorage()
const list = document.querySelector<HTMLUListElement>('#songs')!
const readout = document.querySelector<HTMLElement>('#volume')!

/** The id now playing, if any. */
let playing: string | null = null
const buttons = new Map<string, { button: HTMLButtonElement; title: string }>()
/** Returns a jingle's button to PLAY once it has finished. */
let finished: number | undefined

// The page is for hearing a whole song, so the drums and chords are always in.
setThreat(true)

/** Read again on every press, so a change made in the game in another tab counts. */
function applySavedVolume(): void {
  const { musicVolume } = loadSettings(store)
  setMusicVolume(musicVolume)
  readout.textContent = `VOLUME ${volumePercent(musicVolume)}% -- SET IN THE GAME WITH\u00a0[\u00a0]`
}

function show(): void {
  for (const [id, { button, title }] of buttons) {
    const on = id === playing
    button.textContent = on ? 'STOP' : 'PLAY'
    button.setAttribute('aria-label', `${on ? 'Stop' : 'Play'} ${title}`)
    button.closest('li')!.classList.toggle('playing', on)
  }
}

function press(id: string): void {
  applySavedVolume()
  // Stopped first so that pressing a song always starts it from the top.
  stopMusic()
  playing = playing === id ? null : id
  window.clearTimeout(finished)
  if (playing) {
    startMusic(playing)
    const song = SONGS[playing]()
    if (!song.loop) {
      finished = window.setTimeout(
        () => {
          stopMusic()
          playing = null
          show()
        },
        songSeconds(song) * 1000,
      )
    }
  }
  show()
}

const clock = (seconds: number): string => {
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

for (const [id, make] of Object.entries(SONGS)) {
  const song = make()

  const name = document.createElement('span')
  name.className = 'name'
  name.textContent = song.title
  const about = document.createElement('span')
  about.className = 'about'
  const length = clock(songSeconds(song))
  about.textContent = `${song.bpm} BPM, ${length} ${song.loop ? 'LOOP' : 'ONCE'}`

  const button = document.createElement('button')
  button.type = 'button'
  button.addEventListener('click', () => press(id))
  buttons.set(id, { button, title: song.title })

  const row = document.createElement('li')
  const text = document.createElement('div')
  text.append(name, about)
  row.append(text, button)
  list.append(row)
}

applySavedVolume()
show()
