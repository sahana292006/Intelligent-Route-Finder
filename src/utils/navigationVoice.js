/**
 * English voice guidance on the browser's own speech engine.
 *
 * No audio service is called and no key is needed. Voices load asynchronously in
 * Chrome and Android, so the list is refreshed on `voiceschanged` and a voice is
 * picked only when it exists. If speech is missing, every caller keeps working
 * with the on-screen instruction; nothing is pretended.
 */
const MUTE_KEY = 'irf.voiceMuted'
const VOICE_KEY = 'irf.voiceName'

export function isVoiceSupported() {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  )
}

/** The best English voice: en-IN first, then any English voice. */
export function pickEnglishVoice(voices) {
  if (!Array.isArray(voices) || voices.length === 0) return null
  return (
    voices.find((voice) => /^en[-_]in$/i.test(voice.lang)) ||
    voices.find((voice) => /^en[-_]gb$/i.test(voice.lang)) ||
    voices.find((voice) => /^en[-_]/i.test(voice.lang)) ||
    null
  )
}

function readStored(key, fallback) {
  try {
    const value = window.localStorage.getItem(key)
    return value === null ? fallback : value
  } catch {
    return fallback
  }
}

function writeStored(key, value) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Private mode: the choice lasts until the page closes.
  }
}

export class NavigationVoice {
  constructor({ lang = 'en-IN', rate = 0.95, volume = 1 } = {}) {
    this.lang = lang
    this.rate = rate
    this.volume = volume
    this.muted = readStored(MUTE_KEY, 'false') === 'true'
    this.lastInstruction = ''
    this.voices = []
    this.voice = null
    this.boundVoices = () => this.refreshVoices()
    this.listening = false
  }

  isSupported() {
    return isVoiceSupported()
  }

  /** Refreshes the voice list. Safe to call before voices have loaded. */
  refreshVoices() {
    if (!this.isSupported()) return []
    try {
      this.voices = window.speechSynthesis.getVoices?.() ?? []
    } catch {
      this.voices = []
    }
    const stored = readStored(VOICE_KEY, '')
    this.voice =
      this.voices.find((voice) => voice.name === stored) || pickEnglishVoice(this.voices)
    return this.voices
  }

  /**
   * Must be called from a real user action (the Start button), because Android
   * Chrome only allows speech after a tap. It also releases a stuck engine.
   */
  initialize() {
    if (!this.isSupported()) return false
    try {
      if (!this.listening) {
        window.speechSynthesis.addEventListener?.('voiceschanged', this.boundVoices)
        this.listening = true
      }
      this.refreshVoices()
      window.speechSynthesis.cancel()
      window.speechSynthesis.resume?.()
      // Unlock speech on Android Chrome: a speak() call must happen inside the
      // user gesture, otherwise later async instructions are blocked.
      try {
        const unlock = new window.SpeechSynthesisUtterance(' ')
        unlock.volume = 0.01
        unlock.rate = 1
        window.speechSynthesis.speak(unlock)
      } catch {
        // Unlocking is best effort.
      }
      return true
    } catch {
      return false
    }
  }

  speak(text, { force = false } = {}) {
    if (!text || !this.isSupported()) return false
    if (this.muted && !force) return false
    try {
      const synth = window.speechSynthesis
      if (!this.voice) this.refreshVoices()
      if (synth.paused) {
        try {
          synth.resume()
        } catch {
          // Ignore.
        }
      }
      const utterance = new window.SpeechSynthesisUtterance(text)
      utterance.lang = this.lang
      utterance.rate = this.rate
      utterance.pitch = 1
      utterance.volume = this.volume
      if (this.voice) utterance.voice = this.voice
      utterance.onerror = (event) => {
        console.warn('Speech synthesis error:', event?.error || event)
      }
      // An old instruction must never play after a newer one.
      synth.cancel()
      synth.speak(utterance)
      this.lastInstruction = text
      return true
    } catch {
      return false
    }
  }

  /** A short test phrase, so the user can check the voice before driving. */
  test() {
    return this.speak('Voice guidance is ready. Turn left in two hundred metres.', {
      force: true,
    })
  }

  stop() {
    if (!this.isSupported()) return
    try {
      window.speechSynthesis.cancel()
    } catch {
      // Nothing to cancel.
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted)
    writeStored(MUTE_KEY, String(this.muted))
    if (this.muted) this.stop()
    return this.muted
  }

  repeatLastInstruction() {
    if (!this.lastInstruction) return false
    // Repeating is a direct request from the user, so a muted app still speaks.
    return this.speak(this.lastInstruction, { force: true })
  }

  destroy() {
    this.stop()
    if (this.listening && this.isSupported()) {
      try {
        window.speechSynthesis.removeEventListener?.('voiceschanged', this.boundVoices)
      } catch {
        // Engine already gone.
      }
      this.listening = false
    }
  }
}
