import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, CheckCircle2, LockKeyhole } from 'lucide-react';
import { connectionError, engines } from '../api/databaseConnection';
import type { Engine } from '../api/databaseConnection';
import { dbApi } from '../api/client';
import type { DatabaseEndpoint } from '../api/client';
import type { LinkedDatabase } from '../types';

export function DatabaseConnectionForm({ engine, endpoint, onSuccess, onBusy }: {
  engine: Engine;
  endpoint?: DatabaseEndpoint;
  onSuccess: (database: LinkedDatabase) => void;
  onBusy: (busy: boolean) => void;
}) {
  const config = engines[engine];
  const [method, setMethod] = useState<'fields' | 'url'>('fields');
  const [name, setName] = useState(endpoint?.name ?? '');
  const [host, setHost] = useState(endpoint?.host ?? '');
  const [port, setPort] = useState(String(endpoint?.port ?? config.port));
  const [database, setDatabase] = useState(endpoint?.database ?? '');
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [url, setUrl] = useState('');
  const [tls, setTls] = useState(true);
  const [busy, setBusy] = useState<'check' | 'save' | null>(null);
  const [error, setError] = useState('');
  const [verified, setVerified] = useState(false);

  function connectionUrl() {
    if (method === 'url') return url.trim();
    const hostname = host.trim();
    if (!/^(?:[a-z\d][a-z\d.-]*|\[[0-9a-f:]+\])$/i.test(hostname)) {
      throw new Error('Enter a hostname or a bracketed IPv6 address.');
    }
    const auth = `${encodeURIComponent(user.trim())}:${encodeURIComponent(password)}`;
    const query = new URLSearchParams();
    if (engine === 'oracle') {
      query.set('service_name', database.trim());
      if (tls) query.set('protocol', 'tcps');
    } else if (tls) {
      query.set(engine === 'postgres' ? 'sslmode' : 'ssl_check_hostname', engine === 'postgres' ? 'require' : 'true');
    }
    const path = engine === 'oracle' ? '' : encodeURIComponent(database.trim());
    return `${config.protocol}://${auth}@${hostname}:${port}/${path}${query.size ? `?${query}` : ''}`;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const operation = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'check' ? 'check' : 'save';
    setBusy(operation);
    onBusy(true);
    setError('');
    setVerified(false);
    try {
      const request = { connection_url: connectionUrl(), db_type: engine };
      if (operation === 'check') {
        await dbApi.check(request);
        setVerified(true);
      } else {
        const { data } = await dbApi.link({ ...request, display_name: name.trim() });
        onSuccess(data);
      }
    } catch (err) {
      setError(connectionError(err));
    } finally {
      setBusy(null);
      onBusy(false);
    }
  }

  return (
    <form className="connection-form" onSubmit={submit} onChange={() => { setVerified(false); setError(''); }}>
      <fieldset disabled={busy !== null} className="connection-fields">
        <div className="connection-methods" role="group" aria-label="Connection method">
          <button type="button" aria-pressed={method === 'fields'} onClick={() => { setMethod('fields'); setVerified(false); }}>Connection details</button>
          <button type="button" aria-pressed={method === 'url'} onClick={() => { setMethod('url'); setVerified(false); }}>Connection URL</button>
        </div>
        <label>Display name<input value={name} onChange={e => setName(e.target.value)} required maxLength={200} /></label>
        {method === 'url' ? (
          <label>Connection URL<input type="password" value={url} onChange={e => setUrl(e.target.value)}
            placeholder={`${config.protocol}://...`} autoComplete="off" required maxLength={4096} /></label>
        ) : (
          <>
            <div className="connection-endpoint-fields">
              <label>Hostname<input value={host} onChange={e => setHost(e.target.value)} autoCapitalize="off" spellCheck={false} required /></label>
              <label>Port<input type="number" min={1} max={65535} value={port} onChange={e => setPort(e.target.value)} required /></label>
            </div>
            <label>{engine === 'oracle' ? 'Service name' : 'Database name'}<input value={database} onChange={e => setDatabase(e.target.value)} required /></label>
            <div className="connection-field-pair">
              <label>Username<input value={user} onChange={e => setUser(e.target.value)} autoComplete="off" required /></label>
              <label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="off" required /></label>
            </div>
            <label className="connection-checkbox"><input type="checkbox" checked={tls} onChange={e => setTls(e.target.checked)} /> Require TLS</label>
          </>
        )}
      </fieldset>
      {verified && <p className="connection-check" role="status"><CheckCircle2 size={16} /> Schema inspection and SQL connection passed.</p>}
      {error && <p role="alert" className="connection-error">{error}</p>}
      <div className="connection-form-footer">
        <p className="connection-hint"><LockKeyhole size={14} /> Credentials are encrypted when saved.</p>
        <div>
          <button className="secondary-button" type="submit" value="check" disabled={busy !== null}>{busy === 'check' ? 'Testing…' : 'Test connection'}</button>
          <button className="primary-button" type="submit" value="save" disabled={busy !== null}>{busy === 'save' ? 'Connecting…' : 'Save database'}<ArrowRight size={16} /></button>
        </div>
      </div>
    </form>
  );
}
