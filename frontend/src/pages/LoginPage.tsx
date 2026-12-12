import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context'
import { AuthForm } from '../components/AuthForm'

export function LoginPage() {
  const { status, sessionExpired, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  if (status === 'authenticated') {
    return <Navigate to="/" replace />
  }

  const from =
    (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ??
    '/'

  return (
    <AuthForm
      heading="Sign in"
      submitLabel="Sign in"
      notice={
        sessionExpired ? 'Your session has expired. Please sign in again.' : undefined
      }
      alternatePrompt="New here?"
      alternateLinkLabel="Register"
      alternateTo="/register"
      onSubmit={async (email, password) => {
        await login(email, password)
        navigate(from, { replace: true })
      }}
    />
  )
}
