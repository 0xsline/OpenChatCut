import { useState, type FormEvent } from 'react';
import { setBaoStudioToken } from '../../baoStudioSession';
import { signInWithGoogle } from '../../firebase';

const GoogleIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.3h6.5c-.1 1.1-.8 2.7-2.4 3.8l3.7 2.9c2.2-2.1 3.7-5.1 3.7-8.8z"/>
    <path fill="#34A853" d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.7-2.9c-1 .7-2.4 1.2-4.2 1.2-3.2 0-5.9-2.1-6.8-5l-3.9 3C3.3 21.3 7.3 24 12 24z"/>
    <path fill="#FBBC05" d="M5.2 14.4c-.2-.7-.4-1.5-.4-2.4s.1-1.7.4-2.4l-3.9-3C.5 8.2 0 10 0 12s.5 3.8 1.3 5.4l3.9-3z"/>
    <path fill="#EA4335" d="M12 4.7c1.8 0 3 .8 3.7 1.4l3.3-3.2C17.9 1.1 15.2 0 12 0 7.3 0 3.3 2.7 1.3 6.6l3.9 3c.9-2.8 3.6-4.9 6.8-4.9z"/>
  </svg>
);

/**
 * Direct Bao Studio login on edit.baobaooo.com (standalone entry).
 * Uses the shared Bao Studio account: POST /api/bao-login (edit server proxy)
 * → Worker /api/auth/login → tv_token → stored via baoStudioSession, which
 * also establishes the tenant cookie. After login the app shell re-syncs
 * projects + API key status for this tenant automatically.
 */
export function BaoLoginGate({ onSuccess }: { onSuccess: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/bao-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = (await response.json().catch(() => ({}))) as { token?: string; error?: string };
      if (!response.ok || !data.token) {
        throw new Error(data.error && data.error !== 'bao_studio_unavailable' ? data.error : `Đăng nhập thất bại (HTTP ${response.status})`);
      }
      setBaoStudioToken(data.token);
      // Push the tenant OpenRouter key into the OpenMontage Backlot vault so
      // Montage pipelines work without opening settings first. Best effort.
      void fetch('/api/openmontage/provider-key-sync', { method: 'POST' }).catch(() => {});
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    if (busy || googleBusy) return;
    setGoogleBusy(true);
    setError(null);
    try {
      const googleResult = await signInWithGoogle();
      const response = await fetch('/api/bao-login-google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: googleResult.idToken }),
      });
      const data = (await response.json().catch(() => ({}))) as { token?: string; error?: string };
      if (!response.ok || !data.token) {
        throw new Error(data.error && data.error !== 'bao_studio_unavailable' ? data.error : `Đăng nhập Google thất bại (HTTP ${response.status})`);
      }
      setBaoStudioToken(data.token);
      void fetch('/api/openmontage/provider-key-sync', { method: 'POST' }).catch(() => {});
      onSuccess();
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      let msg = err instanceof Error ? err.message : String(err);
      if (code === 'auth/popup-closed-by-user') msg = 'Bạn đã đóng cửa sổ đăng nhập Google.';
      else if (code === 'auth/popup-blocked') msg = 'Trình duyệt đã chặn popup. Hãy cho phép popup hoặc bấm "Dùng chuyển hướng" bên dưới.';
      else if (code === 'auth/unauthorized-domain') msg = 'Tên miền này chưa được thêm vào Firebase Authorized domains.';
      else if (code === 'auth/network-request-failed') msg = 'Lỗi kết nối. Vui lòng bấm thử lại.';
      else if (code === 'auth/cancelled-popup-request') msg = 'Popup đã bị hủy. Thử lại hoặc dùng chuyển hướng.';
      setError(msg);
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleGoogleRedirect = async () => {
    if (busy || googleBusy) return;
    setGoogleBusy(true);
    setError(null);
    try {
      const { signInWithRedirect, getRedirectResult, auth, googleProvider } = await import('../../firebase');
      await signInWithRedirect(auth, googleProvider);
      // Page will redirect to Google, then back here
      // On return, getRedirectResult will be called in App.tsx or appShell
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      let msg = err instanceof Error ? err.message : String(err);
      if (code === 'auth/unauthorized-domain') msg = 'Tên miền này chưa được thêm vào Firebase Authorized domains.';
      setError(msg);
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <div id="bao-edit-login" style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: '#0f1115', color: '#e8eaed', padding: 20, boxSizing: 'border-box',
    }}>
      <form onSubmit={submit} style={{
        width: '100%', maxWidth: 380, background: '#171a21', border: '1px solid #262b36',
        borderRadius: 12, padding: 28, boxSizing: 'border-box', boxShadow: '0 20px 60px rgba(0,0,0,0.45)',
      }}>
        <h1 style={{ margin: '0 0 6px', fontSize: 20, fontWeight: 700 }}>🎬 Bao Studio Editor</h1>
        <p style={{ margin: '0 0 20px', fontSize: 13, color: '#9aa3b2', lineHeight: 1.5 }}>
          Đăng nhập trực tiếp bằng tài khoản Bao Studio để dùng editor độc lập trên edit.baobaooo.com.
        </p>
        <button
          id="bao-edit-google-btn"
          type="button"
          onClick={handleGoogle}
          disabled={busy || googleBusy}
          style={{
            width: '100%', padding: '12px 16px', borderRadius: 8, marginBottom: 14,
            border: '1px solid #3a4152', cursor: busy || googleBusy ? 'wait' : 'pointer',
            background: '#ffffff', color: '#1f2430', fontSize: 15, fontWeight: 600,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
          }}
        >
          <GoogleIcon />
          {googleBusy ? 'Đang chuyển hướng…' : 'Tiếp tục với Google'}
        </button>
        <button
          id="bao-edit-google-redirect-btn"
          type="button"
          onClick={handleGoogleRedirect}
          disabled={busy || googleBusy}
          style={{
            width: '100%', padding: '10px 16px', borderRadius: 8, marginBottom: 14,
            border: '1px solid #3a4152', cursor: busy || googleBusy ? 'wait' : 'pointer',
            background: '#171a21', color: '#9aa3b2', fontSize: 13, fontWeight: 500,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M9 18l6-6-6-6"/>
          </svg>
          Dùng chuyển hướng (redirect) nếu popup bị chặn
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '2px 0 16px', color: '#7b8494', fontSize: 12 }}>
          <span style={{ flex: 1, height: 1, background: '#262b36' }} />
          <span>hoặc đăng nhập bằng email</span>
          <span style={{ flex: 1, height: 1, background: '#262b36' }} />
        </div>
        <label style={{ display: 'block', fontSize: 12, color: '#9aa3b2', marginBottom: 12 }}>
          Email
          <input
            id="bao-edit-email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{ display: 'block', width: '100%', marginTop: 6, padding: '10px 12px', borderRadius: 8, border: '1px solid #2b313d', background: '#0f1115', color: '#e8eaed', fontSize: 14, boxSizing: 'border-box' }}
          />
        </label>
        <label style={{ display: 'block', fontSize: 12, color: '#9aa3b2', marginBottom: 16 }}>
          Mật khẩu
          <input
            id="bao-edit-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{ display: 'block', width: '100%', marginTop: 6, padding: '10px 12px', borderRadius: 8, border: '1px solid #2b313d', background: '#0f1115', color: '#e8eaed', fontSize: 14, boxSizing: 'border-box' }}
          />
        </label>
        {error && <p role="alert" style={{ margin: '0 0 14px', fontSize: 13, color: '#ff7a72' }}>{error}</p>}
        <button
          id="bao-edit-login-btn"
          type="submit"
          disabled={busy || googleBusy || !email.trim() || !password}
          style={{
            width: '100%', padding: '12px 16px', borderRadius: 8, border: 'none', cursor: busy ? 'wait' : 'pointer',
            background: busy || !email.trim() || !password ? '#2b313d' : '#0a7cff', color: '#fff', fontSize: 15, fontWeight: 600,
          }}
        >
          {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
        </button>
        <p style={{ margin: '14px 0 0', fontSize: 12, color: '#7b8494', lineHeight: 1.5 }}>
          Dùng chung tài khoản Bao Studio (ai.baobaooo.com). Sau khi đăng nhập, API keys của bạn được nạp tự động.
        </p>
      </form>
    </div>
  );
}

export default BaoLoginGate;
