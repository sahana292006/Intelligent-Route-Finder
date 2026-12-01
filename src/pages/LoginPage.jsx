import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import AuthLayout from '../components/layout/AuthLayout'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import CheckboxField from '../components/ui/CheckboxField'
import FormField from '../components/ui/FormField'
import PasswordField from '../components/ui/PasswordField'
import { useAuth } from '../context/AuthContext'
import { ApiError } from '../api/client'
import { validateEmail, validateLoginPassword } from '../utils/validation'
import './auth.css'

export default function LoginPage() {
  const { signIn } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const [email, setEmail] = useState(location.state?.email ?? '')
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(false)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [resetNote, setResetNote] = useState(false)

  const registered = Boolean(location.state?.registered)

  const updateField = (field, value) => {
    if (field === 'email') setEmail(value)
    if (field === 'password') setPassword(value)
    setErrors((current) => (current[field] ? { ...current, [field]: '' } : current))
    if (formError) setFormError('')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    const nextErrors = {
      email: validateEmail(email),
      password: validateLoginPassword(password),
    }
    setErrors(nextErrors)
    if (nextErrors.email || nextErrors.password) return

    setSubmitting(true)
    setFormError('')
    try {
      await signIn({ email: email.trim(), password, rememberMe })
      navigate(location.state?.from ?? '/dashboard', { replace: true })
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors((current) => ({ ...current, ...error.fieldErrors }))
        setFormError(
          error.status === 401
            ? 'Incorrect email or password. Please check your details and try again.'
            : error.message,
        )
      } else {
        setFormError('Unable to sign in right now. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <section className="auth-card" aria-labelledby="login-title">
        <header className="auth-card__head">
          <h1 className="auth-card__title" id="login-title">
            Welcome back
          </h1>
          <p className="auth-card__subtitle">
            Sign in to manage your routes, stops and delivery schedules.
          </p>
        </header>

        {registered && (
          <div style={{ marginBottom: '18px' }}>
            <Alert tone="success">Account created. Sign in with your new credentials.</Alert>
          </div>
        )}

        {formError && (
          <div style={{ marginBottom: '18px' }}>
            <Alert tone="error">{formError}</Alert>
          </div>
        )}

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <FormField
            id="login-email"
            label="Email address"
            type="email"
            name="email"
            placeholder="you@company.com"
            autoComplete="email"
            value={email}
            onChange={(event) => updateField('email', event.target.value)}
            error={errors.email}
          />

          <PasswordField
            id="login-password"
            label="Password"
            name="password"
            placeholder="Enter your password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => updateField('password', event.target.value)}
            error={errors.password}
          />

          <div className="auth-form__options">
            <CheckboxField
              id="login-remember"
              checked={rememberMe}
              onChange={(event) => setRememberMe(event.target.checked)}
            >
              Remember me
            </CheckboxField>
            <button
              type="button"
              className="link link--button"
              aria-expanded={resetNote}
              onClick={() => setResetNote((current) => !current)}
            >
              Forgot password?
            </button>
          </div>

          {resetNote && (
            <p className="auth-form__note">
              Password recovery arrives in a later release. For now, contact your workspace
              administrator at support@routefinder.app to reset access.
            </p>
          )}

          <Button
            type="submit"
            className="auth-form__submit"
            loading={submitting}
            loadingText="Signing in…"
          >
            Sign in
          </Button>
        </form>

        <p className="auth-card__switch">
          New to Intelligent Route Finder? <Link to="/register">Create an account</Link>
        </p>
      </section>
    </AuthLayout>
  )
}
