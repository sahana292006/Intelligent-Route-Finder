import './ui.css'

/** Custom checkbox used for Remember Me and Terms acceptance. */
export default function CheckboxField({ id, checked, onChange, error, children }) {
  return (
    <div className={`check${error ? ' check--error' : ''}`}>
      <label className="check__label" htmlFor={id}>
        <input
          id={id}
          className="check__input"
          type="checkbox"
          checked={checked}
          onChange={onChange}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        <span className="check__box" aria-hidden="true">
          <svg viewBox="0 0 12 12" fill="none">
            <path d="M2 6.4 4.6 9 10 3.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <span className="check__text">{children}</span>
      </label>
      {error && (
        <p className="field__error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
