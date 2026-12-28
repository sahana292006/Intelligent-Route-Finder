import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildNavigationState, voicePrompt } from '../utils/navigation'

const FAR_METRES = 300
const NEAR_METRES = 60
const ARRIVE_FAR_METRES = 250
const ARRIVE_NEAR_METRES = 35

/**
 * Google-Maps-like voice assistant for an active journey.
 *
 * The browser's own speech synthesis reads each real routing step ("In 200
 * metres, turn left onto ...") at a distance warning and again at the turn.
 * A weak GPS fix never triggers a prompt. When speech is not available the
 * instructions remain on screen; no fake voice is used.
 */
export function useNavigationGuidance({ active, route, position, usable }) {
  const [voiceEnabled, setVoiceEnabled] = useState(true)
  const [lastSpoken, setLastSpoken] = useState('')
  const [voiceSupported] = useState(
    () =>
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance !== 'undefined',
  )

  const spokenRef = useRef(new Set())
  const steps = route?.steps ?? null
  const geometry = route?.geometry ?? null

  // A recalculated route is new guidance: every step may be announced again.
  const routeVersion = useMemo(() => {
    if (!Array.isArray(steps) || steps.length === 0) return ''
    const first = steps[0]?.location
    const last = steps[steps.length - 1]?.location
    return [
      steps.length,
      Math.round((Number(first?.lat) || 0) * 1e4),
      Math.round((Number(first?.lon) || 0) * 1e4),
      Math.round((Number(last?.lat) || 0) * 1e4),
      Math.round((Number(last?.lon) || 0) * 1e4),
      Math.round((Number(route?.distanceMeters) || 0) * 10),
    ].join(':')
  }, [steps, route?.distanceMeters])

  useEffect(() => {
    spokenRef.current.clear()
  }, [routeVersion])

  const nav = useMemo(
    () =>
      buildNavigationState({
        steps,
        geometry,
        totalDistanceMeters: route?.distanceMeters,
        totalDurationSeconds: route?.durationSeconds,
        position,
      }),
    [steps, geometry, route?.distanceMeters, route?.durationSeconds, position],
  )

  const speak = useCallback((text) => {
    if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) return
    try {
      const synth = window.speechSynthesis
      const utterance = new window.SpeechSynthesisUtterance(text)
      utterance.lang = 'en-IN'
      utterance.rate = 0.95
      utterance.pitch = 1
      const voices = synth.getVoices?.() ?? []
      const voice =
        voices.find((item) => item.lang === 'en-IN') ||
        voices.find((item) => /^en[-_]in/i.test(item.lang)) ||
        voices.find((item) => /^en[-_]/i.test(item.lang))
      if (voice) utterance.voice = voice
      // Only the newest instruction matters; an old one must not play late.
      synth.cancel()
      synth.speak(utterance)
      setLastSpoken(text)
    } catch {
      // Speech is optional. The instruction stays visible on screen.
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined
    if (!active || !voiceEnabled) {
      window.speechSynthesis.cancel()
      return undefined
    }
    return undefined
  }, [active, voiceEnabled])

  useEffect(() => {
    if (!active || !voiceEnabled || !voiceSupported || !usable || !nav?.available) return
    const next = nav.nextStep
    if (!next) return

    const step = next.step
    const isArrive = step.type === 'arrive'
    const farLimit = isArrive ? ARRIVE_FAR_METRES : FAR_METRES
    const nearLimit = isArrive ? ARRIVE_NEAR_METRES : NEAR_METRES
    const distance = next.distanceMeters
    const key = `${routeVersion}:${next.index}`
    const spoken = spokenRef.current

    if (distance > farLimit) return

    if (distance > nearLimit) {
      const farKey = `${key}:far`
      if (spoken.has(farKey)) return
      spoken.add(farKey)
      speak(voicePrompt(step, distance, 'far'))
      return
    }

    const nearKey = `${key}:near`
    if (spoken.has(nearKey)) return
    spoken.add(nearKey)
    spoken.add(`${key}:far`)
    speak(voicePrompt(step, distance, 'near'))
  }, [active, voiceEnabled, voiceSupported, usable, nav, routeVersion, speak])

  // Stop any announcement when the screen closes.
  useEffect(
    () => () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
      }
    },
    [],
  )

  const toggleVoice = useCallback(() => setVoiceEnabled((value) => !value), [])

  return {
    nav,
    voiceEnabled,
    voiceSupported,
    lastSpoken,
    toggleVoice,
  }
}
