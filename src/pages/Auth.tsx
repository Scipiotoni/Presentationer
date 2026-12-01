import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Auth } from '../api';
import { useApp } from '../store/app';
import { Spinner } from '../ui/ui';

export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next') || '/';
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { user } = mode === 'login' ? await Auth.login(email, password) : await Auth.signup(name, email, password);
      useApp.getState().setUser(user);
      nav(next.startsWith('/') ? next : '/');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="auth-wrap">
      <div className="auth-art">
        <Link to="/" className="row" style={{ color: '#fff', textDecoration: 'none', fontWeight: 800, fontSize: 18 }}><span className="logo-mark">P</span> Presentationer</Link>
        <div>
          <h1 style={{ fontSize: 44, lineHeight: 1.1, margin: '0 0 16px', letterSpacing: '-.02em' }}>Design anything.<br />Animate everything.</h1>
          <p style={{ color: '#c7c3e8', fontSize: 17, lineHeight: 1.6, maxWidth: 440 }}>Presentations, social posts, videos and prints — with keyframes, motion paths, morph transitions and 50,000+ free assets. Free forever.</p>
        </div>
        <div style={{ color: '#a5a1cf', fontSize: 13 }}>No paywalls. No watermarks. Your designs are yours.</div>
      </div>
      <div className="auth-form">
        <form className="auth-card" onSubmit={submit}>
          <h2>{mode === 'login' ? 'Welcome back' : 'Create your free account'}</h2>
          <div className="muted" style={{ marginBottom: 8 }}>{mode === 'login' ? 'Log in to continue designing.' : 'Everything is free — no card required.'}</div>
          {error && <div className="error-box">{error}</div>}
          {mode === 'signup' && <input className="input" style={{ height: 42 }} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />}
          <input className="input" style={{ height: 42 }} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          <input className="input" style={{ height: 42 }} type="password" placeholder={mode === 'signup' ? 'Password (8+ characters)' : 'Password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'signup' ? 8 : undefined} />
          <button className="btn grad lg" type="submit" disabled={busy}>{busy ? <Spinner size={16} /> : mode === 'login' ? 'Log in' : 'Create account'}</button>
          <div className="muted" style={{ textAlign: 'center' }}>
            {mode === 'login' ? <>New here? <Link to={`/signup${params.toString() ? '?' + params : ''}`}>Create an account</Link></> : <>Already have an account? <Link to={`/login${params.toString() ? '?' + params : ''}`}>Log in</Link></>}
          </div>
        </form>
      </div>
    </div>
  );
}
