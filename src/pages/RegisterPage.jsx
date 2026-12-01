import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AuthLayout from '../components/layout/AuthLayout'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import CheckboxField from '../components/ui/CheckboxField'
import FormField from '../components/ui/FormField'
import PasswordField from '../components/ui/PasswordField'
import { useAuth } from '../context/AuthContext'
import { ApiError } from '../api/client'
import {
  validateConfirmPassword,
  validateEmail,
  validateName,
  validatePassword,
} from '../utils/validation'
import './auth.css'

export default function RegisterPage() {
  const { signUp } = useAuth()
  const navigate = useNavigate()

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const updateField = (field, value) => {
    if (field === 'fullName') setFullName(value)
    if (field === 'email') setEmail(value)
    if (field === 'password') setPassword(value)
    if (field === 'confirmPassword') setConfirmPassword(value)
    if (field === 'terms') setAcceptedTerms(value)
    setErrors((current) => (current[field] ? { ...current, [field]: '' } : current))
    if (formError) setFormError('')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    const nextErrors = {
      fullName: validateName(fullName),
      email: validateEmail(email),
      password: validatePassword(password),
      confirmPassword: validateConfirmPassword(password, confirmPassword),
      terms: acceptedTerms ? '' : 'Please accept the terms to create your account.',
    }
    setErrors(nextErrors)
    if (Object.values(nextErrors).some(Boolean)) return

    setSubmitting(true)
    setFormError('')
    try {
      await signUp({ fullName: fullName.trim(), email: email.trim(), password })
      navigate('/login', { replace: true, state: { registered: true, email: email.trim() } })
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors((current) => ({ ...current, ...error.fieldErrors }))
        setFormError(error.message)
      } else {
        setFormError('Unable to create your account right now. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <section className="auth-card" aria-labelledby="register-title">
        <header className="auth-card__head">
          <h1 className="auth-card__title" id="register-title">
            Create your account
          </h1>
          <p className="auth-card__subtitle">
            Start planning smarter multi-stop journeys in a few seconds.
          </p>
        </header>

        {formError && (
          <div style={{ marginBottom: '18px' }}>
            <Alert tone="error">{formError}</Alert>
          </div>
        )}

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <FormField
            id="register-name"
            label="Full name"
            type="text"
            name="fullName"
            placeholder="Alex Morgan"
            autoComplete="name"
            value={fullName}
            onChange={(event) => updateField('fullName', event.target.value)}
            error={errors.fullName}
          />

          <FormField
            id="register-email"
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
            id="register-password"
            label="Password"
            name="new-password"
            placeholder="Create a password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => updateField('password', event.target.value)}
            error={errors.password}
            hint="At least 8 characters, including a letter and a number."
          />

          <PasswordField
            id="register-confirm"
            label="Confirm password"
            name="confirm-password"
            placeholder="Repeat your password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => updateField('confirmPassword', event.target.value)}
            error={errors.confirmPassword}
          />

          <CheckboxField
            id="register-terms"
            checked={acceptedTerms}
            onChange={(event) => updateField('terms', event.target.checked)}
            error={errors.terms}
          >
            I agree to the <a href="#terms">Terms and Conditions</a> and privacy policy.
          </CheckboxField>

          <Button
            type="submit"
            className="auth-form__submit"
            loading={submitting}
            loadingText="Creating account…"
          >
            Create account
          </Button>
        </form>

        <p className="auth-card__switch">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </section>
    </AuthLayout>
  )
}
