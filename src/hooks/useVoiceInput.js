import { useCallback, useEffect, useRef, useState } from 'react'

const MIC_BLOCKED =
  'Microphone permission is blocked. Allow microphone access for this site in your browser settings, then try again — or type the location.'
const MIC_TIMEOUT =
  'The microphone did not respond. Check the browser permission prompt and your microphone, then try again — or type the location.'
const START_FAILED =
  'Voice input could not start. Check that a microphone is connected and microphone access is allowed, then try again — or type the location.'

const ERROR_TEXT = {
  'not-allowed': MIC_BLOCKED,
  'service-not-allowed': 'Voice recognition is blocked by this browser. Use Chrome or Edge, or type the location.',
  'no-speech': 'No speech was heard. Press the microphone and speak again, or type the location.',
  'audio-capture': 'No microphone was found. Check your microphone and try again, or type the location.',
  network: 'Voice recognition needs an internet connection. Check your connection, or type the location.',
  'language-not-supported':
    'This voice language is not supported by your browser. Choose another voice language or type the location.',
}

function microphoneErrorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return MIC_BLOCKED
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No microphone was found. Check your microphone and try again, or type the location.'
    case 'NotReadableError':
    case 'AbortError':
      return 'Your microphone could not be used. Close other apps that use it, check it is connected, and try again — or type the location.'
    default:
      return 'The microphone could not be opened. Check your microphone and browser settings, then try again — or type the location.'
  }
}

/**
 * Browser Web Speech API voice input. It fills one field at a time and never
 * submits a form. The user can edit the text after it appears. Manual typing
 * and GPS location stay separate from this hook.
 */
export function useVoiceInput({ lang = 'en-IN', onText }) {
  const [supported] = useState(
    () =>
      typeof window !== 'undefined' &&
      Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
  )
  const [listeningTarget, setListeningTarget] = useState(null)
  const [interim, setInterim] = useState('')
  const [error, setError] = useState(null)

  const recognitionRef = useRef(null)
  const transcriptRef = useRef('')
  const targetRef = useRef(null)
  const onTextRef = useRef(onText)
  const langRef = useRef(lang)
  // Each press starts a new session. Late callbacks from an old session
  // (permission answers, recognition events) are ignored.
  const sessionRef = useRef(0)
  const startTimerRef = useRef(null)

  useEffect(() => {
    onTextRef.current = onText
  }, [onText])

  useEffect(() => {
    langRef.current = lang
  }, [lang])

  const clearStartTimer = useCallback(() => {
    if (startTimerRef.current !== null) {
      window.clearTimeout(startTimerRef.current)
      startTimerRef.current = null
    }
  }, [])

  const abortRecognition = useCallback(() => {
    const recognition = recognitionRef.current
    recognitionRef.current = null
    if (!recognition) return
    recognition.onstart = null
    recognition.onresult = null
    recognition.onerror = null
    recognition.onend = null
    try {
      recognition.abort()
    } catch {
      // The recognition session already ended.
    }
  }, [])

  /** Ends the current session and discards wait state and any heard text. */
  const cancel = useCallback(() => {
    sessionRef.current += 1
    clearStartTimer()
    abortRecognition()
    transcriptRef.current = ''
    targetRef.current = null
    setListeningTarget(null)
    setInterim('')
  }, [abortRecognition, clearStartTimer])

  /** Stops listening but keeps the words already heard, as the old stop did. */
  const stop = useCallback(() => {
    const target = targetRef.current
    const spoken = transcriptRef.current.trim()
    cancel()
    if (target && spoken) onTextRef.current?.(target, spoken)
  }, [cancel])

  const start = useCallback(
    async (targetId) => {
      if (!supported) {
        setError({
          target: targetId,
          message:
            'Voice input is not supported in this browser. Please type the location, or use Chrome or Edge.',
        })
        return
      }

      // Only one field can listen at a time. A new press replaces the old one.
      const session = sessionRef.current + 1
      sessionRef.current = session
      clearStartTimer()
      abortRecognition()
      transcriptRef.current = ''
      targetRef.current = targetId
      setError(null)
      setInterim('')
      setListeningTarget(targetId)

      const fail = (message) => {
        if (sessionRef.current !== session) return
        clearStartTimer()
        abortRecognition()
        transcriptRef.current = ''
        targetRef.current = null
        setListeningTarget(null)
        setInterim('')
        setError({ target: targetId, message })
      }

      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        fail(
          'Voice input needs a secure connection. Open the app on localhost or HTTPS, or type the location.',
        )
        return
      }

      // A blocked microphone must be reported at once. Some browsers let the
      // speech session hang silently when permission is denied.
      let permission = 'unknown'
      try {
        if (navigator.permissions?.query) {
          permission = (await navigator.permissions.query({ name: 'microphone' })).state
        }
      } catch {
        permission = 'unknown'
      }
      if (sessionRef.current !== session) return
      if (permission === 'denied') {
        fail(MIC_BLOCKED)
        return
      }

      // When permission has not been given yet, ask for the microphone first.
      // Speech recognition opens its own capture, so the test stream is closed
      // before recognition starts.
      if (permission !== 'granted' && navigator.mediaDevices?.getUserMedia) {
        const outcome = await new Promise((resolve) => {
          const timer = window.setTimeout(() => resolve({ timeout: true }), 20000)
          navigator.mediaDevices.getUserMedia({ audio: true }).then(
            (stream) => {
              window.clearTimeout(timer)
              resolve({ stream })
            },
            (err) => {
              window.clearTimeout(timer)
              resolve({ error: err })
            },
          )
        })
        if (sessionRef.current !== session) {
          outcome.stream?.getTracks?.().forEach((track) => {
            try {
              track.stop()
            } catch {
              // Track already closed.
            }
          })
          return
        }
        if (outcome.timeout) {
          fail(MIC_TIMEOUT)
          return
        }
        if (outcome.error) {
          fail(microphoneErrorMessage(outcome.error))
          return
        }
        outcome.stream?.getTracks?.().forEach((track) => {
          try {
            track.stop()
          } catch {
            // Track already closed.
          }
        })
      }

      if (sessionRef.current !== session) return

      let recognition
      try {
        const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
        recognition = new Recognition()
      } catch {
        fail(START_FAILED)
        return
      }

      recognition.lang = langRef.current
      recognition.interimResults = true
      recognition.continuous = false
      recognition.maxAlternatives = 1
      recognitionRef.current = recognition

      recognition.onstart = () => {
        if (recognitionRef.current !== recognition) return
        clearStartTimer()
      }

      recognition.onresult = (event) => {
        if (recognitionRef.current !== recognition) return
        let finalText = ''
        let interimText = ''
        for (let index = 0; index < event.results.length; index += 1) {
          const result = event.results[index]
          const text = result[0]?.transcript ?? ''
          if (result.isFinal) finalText += text
          else interimText += text
        }
        const spoken = `${finalText}${interimText}`.trim()
        transcriptRef.current = spoken
        setInterim(interimText.trim())
        // Put confirmed words in the field at once so the user sees progress.
        if (finalText.trim()) onTextRef.current?.(targetId, finalText.trim())
      }

      recognition.onerror = (event) => {
        if (recognitionRef.current !== recognition) return
        recognitionRef.current = null
        clearStartTimer()
        setListeningTarget(null)
        setInterim('')
        if (event.error === 'aborted') return
        setError({
          target: targetId,
          message:
            ERROR_TEXT[event.error] ??
            'Voice input stopped unexpectedly. Please try again or type the location.',
        })
      }

      recognition.onend = () => {
        if (recognitionRef.current !== recognition) return
        recognitionRef.current = null
        clearStartTimer()
        setListeningTarget(null)
        setInterim('')
        const text = transcriptRef.current.trim()
        if (text) {
          onTextRef.current?.(targetId, text)
        } else {
          setError({
            target: targetId,
            message: 'No speech was recognized. Press the microphone and try again, or type the location.',
          })
        }
      }

      try {
        recognition.start()
      } catch {
        fail(START_FAILED)
        return
      }

      // Some browsers never start the speech session and never send an error
      // (for example, when they have no speech service). Do not stay on
      // "Listening…" forever.
      startTimerRef.current = window.setTimeout(() => {
        if (sessionRef.current !== session || recognitionRef.current !== recognition) return
        startTimerRef.current = null
        recognitionRef.current = null
        recognition.onstart = null
        recognition.onresult = null
        recognition.onerror = null
        recognition.onend = null
        try {
          recognition.abort()
        } catch {
          // The session already ended.
        }
        transcriptRef.current = ''
        targetRef.current = null
        setListeningTarget(null)
        setInterim('')
        setError({ target: targetId, message: START_FAILED })
      }, 8000)
    },
    [supported, abortRecognition, clearStartTimer],
  )

  const toggle = useCallback(
    (targetId) => {
      if (listeningTarget === targetId) stop()
      else start(targetId)
    },
    [listeningTarget, start, stop],
  )

  const clearError = useCallback((targetId) => {
    setError((current) => (current && (!targetId || current.target === targetId) ? null : current))
  }, [])

  useEffect(
    () => () => {
      sessionRef.current += 1
      if (startTimerRef.current !== null) {
        window.clearTimeout(startTimerRef.current)
        startTimerRef.current = null
      }
      const recognition = recognitionRef.current
      recognitionRef.current = null
      if (recognition) {
        recognition.onstart = null
        recognition.onresult = null
        recognition.onerror = null
        recognition.onend = null
        try {
          recognition.abort()
        } catch {
          // Ignore cleanup errors.
        }
      }
    },
    [],
  )

  return {
    supported,
    listeningTarget,
    interim,
    error,
    start,
    stop,
    cancel,
    toggle,
    clearError,
  }
}
