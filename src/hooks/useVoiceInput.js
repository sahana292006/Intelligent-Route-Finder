import { useCallback, useEffect, useRef, useState } from 'react'

const ERROR_TEXT = {
  'not-allowed':
    'Microphone permission was blocked. Allow microphone access for this site in your browser settings, then try again — or type the location.',
  'service-not-allowed':
    'Microphone permission was blocked. Allow microphone access for this site in your browser settings, then try again — or type the location.',
  'no-speech': 'No speech was heard. Press the microphone and speak again, or type the location.',
  'audio-capture': 'No microphone was found. Check your microphone and try again, or type the location.',
  network: 'Voice recognition needs an internet connection. Check your connection or type the location.',
  'language-not-supported':
    'This voice language is not supported by your browser. Choose another voice language or type the location.',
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
  const onTextRef = useRef(onText)
  const langRef = useRef(lang)

  useEffect(() => {
    onTextRef.current = onText
  }, [onText])

  useEffect(() => {
    langRef.current = lang
  }, [lang])

  const stop = useCallback(() => {
    const recognition = recognitionRef.current
    if (!recognition) return
    try {
      recognition.stop()
    } catch {
      // The recognition session already ended.
    }
  }, [])

  const start = useCallback(
    (targetId) => {
      if (!supported) {
        setError({
          target: targetId,
          message:
            'Voice input is not supported in this browser. Please type the location, or use Chrome or Edge.',
        })
        return
      }

      // Only one field can listen at a time. A new press replaces the old one.
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort()
        } catch {
          // Ignore an already finished session.
        }
        recognitionRef.current = null
      }

      const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
      const recognition = new Recognition()
      recognition.lang = langRef.current
      recognition.interimResults = true
      recognition.continuous = false
      recognition.maxAlternatives = 1

      recognitionRef.current = recognition
      transcriptRef.current = ''
      setError(null)
      setInterim('')
      setListeningTarget(targetId)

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
        setListeningTarget(null)
        setInterim('')
        if (event.error === 'aborted') return
        setError({
          target: targetId,
          message: ERROR_TEXT[event.error] ?? 'Voice input stopped unexpectedly. Please try again or type the location.',
        })
      }

      recognition.onend = () => {
        if (recognitionRef.current !== recognition) return
        recognitionRef.current = null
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
        recognitionRef.current = null
        setListeningTarget(null)
        setError({
          target: targetId,
          message: 'Voice input could not start. Please try again or type the location.',
        })
      }
    },
    [supported],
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
      const recognition = recognitionRef.current
      if (recognition) {
        try {
          recognition.abort()
        } catch {
          // Ignore cleanup errors.
        }
      }
      recognitionRef.current = null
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
    toggle,
    clearError,
  }
}
