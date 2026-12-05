import { useState } from 'react'
import { Link } from 'react-router-dom'
import AppHeader from '../components/layout/AppHeader'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import FormField from '../components/ui/FormField'
import { ApiError } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { validateName, validatePhone } from '../utils/validation'
import './ProfilePage.css'

export default function ProfilePage() {
  const { user, updateProfile } = useAuth()

  const [fullName, setFullName] = useState(user?.fullName ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

  const initial = (fullName.trim()[0] || user?.email?.[0] || 'T').toUpperCase()

  const change = (setter, field) => (event) => {
    setter(event.target.value)
    setSaved(false)
    setFormError('')
    setErrors((current) => (current[field] ? { ...current, [field]: '' } : current))
  }

  const reset = () => {
    setFullName(user?.fullName ?? '')
    setPhone(user?.phone ?? '')
    setErrors({})
    setFormError('')
    setSaved(false)
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    const nextErrors = {
      fullName: validateName(fullName),
      phone: validatePhone(phone),
    }
    setErrors(nextErrors)
    setSaved(false)
    if (Object.values(nextErrors).some(Boolean)) return

    setSaving(true)
    setFormError('')
    try {
      await updateProfile({ fullName: fullName.trim(), phone: phone.trim() })
      setSaved(true)
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors((current) => ({ ...current, ...error.fieldErrors }))
        setFormError(error.message)
      } else {
        setFormError('Unable to save your profile right now. Please try again.')
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="profile">
      <AppHeader />

      <main className="profile__main">
        <div className="profile__intro">
          <div>
            <p className="profile__eyebrow">Account settings</p>
            <h1 className="profile__title">Your profile</h1>
            <p className="profile__subtitle">
              These details prefill the delivery person whenever you plan a journey.
            </p>
          </div>
          <Link className="profile__back" to="/dashboard">
            Back to dashboard
          </Link>
        </div>

        <section className="profile__card" aria-label="Profile details">
          <aside className="profile__summary">
            <span className="profile__avatar" aria-hidden="true">
              {initial}
            </span>
            <p className="profile__name">{fullName.trim() || 'Your name'}</p>
            <p className="profile__email">{user?.email}</p>
            <p className="profile__note">
              Your email is the address you sign in with, so it stays read-only here.
            </p>
            <Link className="profile__cta" to="/planner">
              Plan a journey
            </Link>
          </aside>

          <div className="profile__form-wrap">
            {formError && (
              <div className="profile__alert">
                <Alert tone="error">{formError}</Alert>
              </div>
            )}
            {saved && (
              <div className="profile__alert">
                <Alert tone="success">
                  Profile saved. The route planner now uses these details.
                </Alert>
              </div>
            )}

            <form className="profile__form" onSubmit={handleSubmit} noValidate>
              <FormField
                id="profile-name"
                label="Full name"
                name="fullName"
                type="text"
                placeholder="Alex Morgan"
                autoComplete="name"
                value={fullName}
                onChange={change(setFullName, 'fullName')}
                error={errors.fullName}
                hint="Shown on the dashboard and used as the delivery person's name."
              />

              <FormField
                id="profile-phone"
                label={
                  <span>
                    Phone number <span className="profile__opt">(Optional)</span>
                  </span>
                }
                name="phone"
                type="tel"
                placeholder="e.g. +1 555 018 2244"
                autoComplete="tel"
                value={phone}
                onChange={change(setPhone, 'phone')}
                error={errors.phone}
                hint="Prefills the contact number on the route planner. You can still change it per trip."
              />

              <FormField
                id="profile-email"
                label="Email address"
                name="email"
                type="email"
                value={user?.email ?? ''}
                readOnly
                disabled
                hint="Sign-in email — this cannot be changed here."
              />

              <div className="profile__actions">
                <Button type="submit" loading={saving} loadingText="Saving…">
                  Save changes
                </Button>
                <button type="button" className="profile__reset" onClick={reset}>
                  Reset
                </button>
              </div>
            </form>
          </div>
        </section>
      </main>
    </div>
  )
}
