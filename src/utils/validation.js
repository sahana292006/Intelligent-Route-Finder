export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/

export function validateName(value) {
  const name = value.trim()
  if (!name) return 'Full name is required.'
  if (name.length < 2) return 'Enter your full name.'
  if (name.length > 80) return 'Full name must be 80 characters or fewer.'
  return ''
}

export function validateEmail(value) {
  const email = value.trim()
  if (!email) return 'Email address is required.'
  if (!EMAIL_PATTERN.test(email)) return 'Enter a valid email address, e.g. name@company.com.'
  return ''
}

export function validatePhone(value) {
  const phone = value.trim()
  if (!phone) return ''
  if (!/^[+()\-\s0-9]{6,32}$/.test(phone)) {
    return 'Enter a valid phone number, e.g. +1 555 018 2244.'
  }
  return ''
}

export function validatePassword(value) {
  if (!value) return 'Password is required.'
  if (value.length < 8) return 'Password must be at least 8 characters.'
  if (value.length > 72) return 'Password must be 72 characters or fewer.'
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    return 'Password must include at least one letter and one number.'
  }
  return ''
}

export function validateLoginPassword(value) {
  return value ? '' : 'Password is required.'
}

export function validateConfirmPassword(password, confirmation) {
  if (!confirmation) return 'Please confirm your password.'
  if (password !== confirmation) return 'Passwords do not match.'
  return ''
}
