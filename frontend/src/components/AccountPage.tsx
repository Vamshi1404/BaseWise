import { useState } from 'react';
import type { FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { authApi } from '../api/client';

interface AccountPageProps {
  mode: 'login' | 'register';
  onSuccess: () => void;
  onSwitch: () => void;
}

export function AccountPage({ mode, onSuccess, onSwitch }: AccountPageProps) {
  const registering = mode === 'register';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const authenticate = registering ? authApi.signup : authApi.login;
      const { data } = await authenticate({ email, password });
      localStorage.setItem('access_token', data.access_token);
      localStorage.setItem('refresh_token', data.refresh_token);
      onSuccess();
    } catch (err) {
      const detail = isAxiosError(err) ? err.response?.data?.detail : undefined;
      if (typeof detail === 'string') setError(detail);
      else if (isAxiosError(err) && !err.response) setError('Cannot reach the server. Check your connection and try again.');
      else setError(registering ? 'Could not create your account. Check your details and try again.' : 'Could not sign in. Check your details and try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="app-canvas">
      <div className="app-frame auth-layout">
        <section className="auth-story" aria-label="About BaseWise">
          <span className="brand"><span className="brand-mark" aria-hidden="true" />BaseWise</span>
          <div className="auth-story-content">
            <p className="auth-story-title">{registering ? 'Create your workspace account.' : 'Explore your relational databases in plain English.'}</p>
            <p>Connect a PostgreSQL or Supabase database, browse its schema, and ask questions that return SQL, tables, and charts.</p>
          </div>
          <p className="auth-story-footer">Database connection strings are encrypted at rest.</p>
        </section>
        <main className="auth-main">
          <span className="brand mobile-brand"><span className="brand-mark" aria-hidden="true" />BaseWise</span>
          <div className="auth-form-wrap">
            <h1>{registering ? 'Create account' : 'Sign in'}</h1>
            <p className="auth-subtitle">{registering ? 'Use your work or personal email to get started.' : 'Enter your email and password to open your connected databases.'}</p>
            {error && <p className="form-error" role="alert">{error}</p>}
            <form onSubmit={submit} className="auth-form">
              <div className="field">
                <label htmlFor="account-email">Email</label>
                <input id="account-email" type="email" autoComplete="email" placeholder="you@company.com" value={email} onChange={e => setEmail(e.target.value)} required />
              </div>
              <div className="field">
                <div className="password-label">
                  <label htmlFor="account-password">Password</label>
                  <button type="button" className="text-action" aria-controls="account-password" onClick={() => setShowPassword(value => !value)}>{showPassword ? 'Hide password' : 'Show password'}</button>
                </div>
                <input id="account-password" type={showPassword ? 'text' : 'password'} autoComplete={registering ? 'new-password' : 'current-password'} placeholder="Enter your password" value={password} onChange={e => setPassword(e.target.value)} minLength={registering ? 6 : undefined} aria-describedby={registering ? 'password-hint' : undefined} required />
                {registering && <small id="password-hint">Minimum 6 characters.</small>}
              </div>
              <button type="submit" className="primary-button" disabled={loading}>
                {loading ? (registering ? 'Creating account…' : 'Signing in…') : (registering ? 'Create account' : 'Sign in')}
              </button>
            </form>
            <div className="auth-switch">
              <span>{registering ? 'Already have an account?' : 'Need an account?'}</span>
              <button type="button" className="text-action" onClick={onSwitch}>{registering ? 'Sign in' : 'Create an account'}</button>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
