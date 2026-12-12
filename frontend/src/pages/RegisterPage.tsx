import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context'
import { AuthForm } from '../components/AuthForm'

export function RegisterPage() {
  const { status, register } = useAuth()
  const navigate = useNavigate()

  if (status === 'authenticated') {
    return <Navigate to="/" replace />
  }

  return (
    <AuthForm
      heading="Register"
      submitLabel="Register"
      alternatePrompt="Already registered?"
      alternateLinkLabel="Sign in"
      alternateTo="/login"
      onSubmit={async (email, password) => {
        // Registration returns a token too: the new user is signed in at once.
        await register(email, password)
        navigate('/', { replace: true })
      }}
    />
  )
}
