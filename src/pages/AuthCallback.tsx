import { AlertCircle, CheckCircle2, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export function AuthCallback() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [status, setStatus] = useState<'loading' | 'ok' | 'error'>('loading')
  const [message, setMessage] = useState('')
  const handled = useRef(false)

  useEffect(() => {
    if (handled.current) return
    handled.current = true

    const tokenHash = params.get('token_hash')
    if (!supabase || !tokenHash) {
      setStatus('error')
      setMessage('This verification link is invalid or incomplete.')
      return
    }

    const type = (params.get('type') ?? 'signup') as 'signup'

    void supabase.auth.verifyOtp({ token_hash: tokenHash, type }).then(({ error }) => {
      if (error) {
        setStatus('error')
        setMessage(error.message)
        return
      }
      setStatus('ok')
      window.setTimeout(() => navigate('/', { replace: true }), 1500)
    })
  }, [params, navigate])

  return (
    <div className="grid min-h-screen place-items-center bg-bg px-5">
      <div className="card w-full max-w-md p-8 text-center">
        {status === 'loading' && (
          <>
            <LoaderCircle size={30} className="mx-auto animate-spin text-brand-600" />
            <h1 className="heading mt-4 text-xl">Verifying your email…</h1>
            <p className="mt-2 text-sm text-muted">This will only take a moment.</p>
          </>
        )}
        {status === 'ok' && (
          <>
            <CheckCircle2 size={34} className="mx-auto text-emerald-600" />
            <h1 className="heading mt-4 text-xl">Email verified</h1>
            <p className="mt-2 text-sm text-muted">Taking you to your dashboard…</p>
          </>
        )}
        {status === 'error' && (
          <>
            <AlertCircle size={34} className="mx-auto text-rose-600" />
            <h1 className="heading mt-4 text-xl">Verification failed</h1>
            <p className="mt-2 text-sm text-muted">{message}</p>
            <Link to="/auth" className="btn btn-primary mt-6">
              Back to sign in
            </Link>
          </>
        )}
      </div>
    </div>
  )
}
