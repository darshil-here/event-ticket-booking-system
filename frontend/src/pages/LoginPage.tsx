import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context'
import { AuthForm } from '../components/AuthForm'

export function LoginPage() {
  const { status, login } = useAuth()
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
      alternatePrompt="New here?"
      alternateLinkLabel="Create account"
      alternateTo="/register"
      onSubmit={async (email, password) => {
        await login(email, password)
        navigate(from, { replace: true })
      }}
    />
  )
}
