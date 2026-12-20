import { useEffect, useRef, useState } from 'react'
import { CheckIcon, MicIcon, PinIcon, StopIcon } from '../icons'

/** True when every meaningful word the user typed appears in the result. */
function matchesTypedText(place, typed) {
  const tokens = typed
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3)
  if (!tokens.length) return true
  const haystack = `${place.name ?? ''} ${place.label ?? ''}`.toLowerCase()
  return tokens.every((token) => haystack.includes(token))
}

/**
 * A location input for the planner.
 *
 * Typing asks our API for real Nominatim matches (debounced, never per
 * keystroke) and lists them with their full address, so the person picks the
 * place they meant instead of the app guessing. Selecting a result uses that
 * result's own latitude and longitude — no second lookup, no substitution.
 */
export default function LocationField({
  id,
  label,
  value,
  onChange,
  onSearch,
  onSelect,
  onSubmit,
  place,
  busy = false,
  error,
  placeholder,
  icon,
  action,
  hint,
  tone = 'stop',
  matchOptions = null,
  onChooseOption,
  voiceListening = false,
  onVoiceToggle = null,
  voiceInterim = '',
  voiceError = '',
  voiceName = 'location',
}) {
  const [open, setOpen] = useState(false)
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [highlighted, setHighlighted] = useState(-1)
  const wrapperRef = useRef(null)
  const requestRef = useRef(0)
  // Pointer-down selects immediately; the guard keeps a following click (or a
  // screen-reader activation) from looking the same place up twice.
  const chosenRef = useRef(false)

  const resolving = matchOptions ?? null
  const showMatches = resolving !== null && resolving.length > 0
  const searchingWrongSpot = showMatches && !resolving.some((option) => matchesTypedText(option, value))

  // Confirmed or externally supplied matches win over live suggestions.
  const searchingVisible = !place && !showMatches && open && results.length > 0
  // A search that ends in a "pick one" list or a confirmed place must not leave
  // the field saying it is still searching.
  const searchingStatus = searching && !place && !showMatches
  const options = showMatches ? resolving : searchingVisible ? results : []

  // Ask for suggestions once the typing pauses. One letter is enough: the API
  // answers those from the OpenStreetMap name index, because the geocoder only
  // matches whole words.
  useEffect(() => {
    const text = value.trim()
    const requestId = requestRef.current + 1
    requestRef.current = requestId

    if (place || showMatches || text.length < 1) return undefined

    const timer = window.setTimeout(async () => {
      if (requestRef.current !== requestId) return
      setSearching(true)
      try {
        const found = (await onSearch?.(text)) ?? []
        if (requestRef.current !== requestId) return
        setResults(found)
        setOpen(true)
        setHighlighted(-1)
      } catch {
        // Typing quietly ignores lookup failures; Enter and Continue report them.
        if (requestRef.current === requestId) setResults([])
      } finally {
        if (requestRef.current === requestId) setSearching(false)
      }
    }, 500)

    return () => window.clearTimeout(timer)
  }, [value, place, showMatches, onSearch])

  // Close the list when the user clicks anywhere else.
  useEffect(() => {
    if (!open) return undefined
    const handlePointerDown = (event) => {
      if (!wrapperRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [open])

  const choose = (option) => {
    if (chosenRef.current) return
    chosenRef.current = true
    setOpen(false)
    setHighlighted(-1)
    setResults([])
    if (showMatches) onChooseOption?.(option)
    else onSelect?.(option)
    window.setTimeout(() => {
      chosenRef.current = false
    }, 400)
  }

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') {
      setOpen(false)
      return
    }

    if (event.key === 'Enter') {
      if (options.length && highlighted >= 0) {
        event.preventDefault()
        choose(options[highlighted])
        return
      }
      if (onSubmit) {
        event.preventDefault()
        setOpen(false)
        onSubmit()
      }
      return
    }

    if (!options.length) return

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setOpen(true)
      setHighlighted((current) => (current + 1) % options.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlighted((current) => (current <= 0 ? options.length - 1 : current - 1))
    }
  }

  const listOpen = open && options.length > 0

  return (
    <div className={`loc loc--${tone}${error ? ' loc--error' : ''}`} ref={wrapperRef}>
      <div className="loc__head">
        <label className="loc__label" htmlFor={id}>
          {label}
        </label>
      </div>

      <div className="loc__row">
        <div className="loc__control">
          <span className="loc__icon" aria-hidden="true">
            {icon}
          </span>

          <input
            id={id}
            className="loc__input"
            type="text"
            value={value}
            placeholder={placeholder}
            autoComplete="off"
            role="combobox"
            aria-expanded={listOpen}
            aria-autocomplete="list"
            aria-controls={listOpen ? `${id}-options` : undefined}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={error ? `${id}-error` : `${id}-status`}
            onChange={(event) => {
              onChange(event.target.value)
              // Old matches belong to the previous text, so they go at once.
              setResults([])
              setSearching(false)
              setOpen(true)
              setHighlighted(-1)
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={handleKeyDown}
          />

          {busy || searchingStatus ? (
            <span className="loc__spinner" aria-hidden="true" />
          ) : (
            place && (
              <span className="loc__confirmed" title="Coordinates found">
                <CheckIcon />
              </span>
            )
          )}

          {listOpen && (
            <ul className="loc__options" id={`${id}-options`} role="listbox">
              {options.map((option, index) => (
                <li key={`${option.lat},${option.lon},${index}`}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={index === highlighted}
                    className={`loc__option${index === highlighted ? ' loc__option--active' : ''}`}
                    onPointerDown={(event) => {
                      event.preventDefault()
                      choose(option)
                    }}
                    onClick={() => choose(option)}
                    onMouseEnter={() => setHighlighted(index)}
                  >
                    <span className="loc__option-icon" aria-hidden="true">
                      <PinIcon />
                    </span>
                    <span className="loc__option-copy">
                      <span className="loc__option-name">{option.name}</span>
                      <span className="loc__option-area">{option.label}</span>
                    </span>
                    {option.needsResolve && (
                      <span className="loc__option-badge">Pick to load</span>
                    )}
                    {option.inArea === false && (
                      <span className="loc__option-badge">Outside Davanagere</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {onVoiceToggle && (
          <button
            type="button"
            className={`loc__mic${voiceListening ? ' loc__mic--listening' : ''}`}
            onClick={onVoiceToggle}
            aria-pressed={voiceListening}
            aria-label={voiceListening ? `Stop listening for ${voiceName}` : `Speak ${voiceName}`}
            title={voiceListening ? 'Stop listening' : `Speak ${voiceName}`}
          >
            {voiceListening ? <StopIcon /> : <MicIcon />}
          </button>
        )}

        {action && <div className="loc__actions">{action}</div>}
      </div>

      {voiceListening && (
        <p className="loc__voice loc__voice--listening" role="status">
          <span className="loc__voice-dot" aria-hidden="true" />
          <span className="loc__voice-copy">
            <strong>Listening…</strong>{' '}
            {voiceInterim ? <em>“{voiceInterim}”</em> : <span>Speak the {voiceName} now.</span>}
          </span>
          <button type="button" className="loc__voice-stop" onClick={onVoiceToggle}>
            Stop Listening
          </button>
        </p>
      )}
      {voiceError && (
        <p className="loc__voice loc__voice--error" role="alert">
          {voiceError}
        </p>
      )}

      {error ? (
        <p className="loc__error" id={`${id}-error`} role="alert">
          {error}
        </p>
      ) : (
        <p className="loc__status" id={`${id}-status`}>
          {place ? (
            <>
              <span className="loc__status-tag">Found</span>
              <span className="loc__status-text">{place.label}</span>
            </>
          ) : (
            busy
              ? 'Looking this up…'
              : searchingStatus
                ? 'Searching real places…'
                : hint ?? 'Type a locality or address to search real places.'
          )}
        </p>
      )}

      {showMatches && (
        <div className="loc__matches" role="group" aria-label="Matching places">
          <p className="loc__matches-title">
            {searchingWrongSpot
              ? `No exact match for “${value.trim()}” — these are the closest real places:`
              : resolving.length > 1
                ? 'Several places match — pick the one you meant:'
                : 'One close match — check this is the right place:'}
          </p>
          <ul className="loc__matches-list">
            {resolving.map((option, index) => (
              <li key={`${option.lat},${option.lon},${index}`}>
                <button type="button" className="loc__match" onClick={() => onChooseOption?.(option)}>
                  <span className="loc__match-pin" aria-hidden="true">
                    <PinIcon />
                  </span>
                  <span className="loc__match-copy">
                    <span className="loc__match-name">{option.name}</span>
                    <span className="loc__match-label">{option.label}</span>
                  </span>
                  {option.inArea === false && (
                    <span className="loc__option-badge">Outside Davanagere</span>
                  )}
                  <span className="loc__match-pick">Use</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
