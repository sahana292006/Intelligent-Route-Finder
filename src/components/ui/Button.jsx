import './ui.css'

/** Primary form action with a busy state. */
export default function Button({
  children,
  type = 'button',
  variant = 'primary',
  loading = false,
  loadingText = 'Please wait…',
  className = '',
  ...props
}) {
  return (
    <button
      type={type}
      className={`btn btn--${variant}${className ? ` ${className}` : ''}`}
      disabled={loading || props.disabled}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <span className="btn__spinner" aria-hidden="true" />}
      <span>{loading ? loadingText : children}</span>
    </button>
  )
}
