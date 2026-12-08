import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { databaseProviders } from '../api/client';
import type { DatabaseEndpoint } from '../api/client';
import { connectionError, engines } from '../api/databaseConnection';

export function DatabaseProviderPicker({ provider, onPick, onBusy }: {
  provider: 'neon' | 'aws';
  onPick: (endpoint: DatabaseEndpoint) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [apiKey, setApiKey] = useState('');
  const [organization, setOrganization] = useState('');
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [project, setProject] = useState('');
  const [role, setRole] = useState('');
  const [region, setRegion] = useState('us-east-1');
  const [aws, setAws] = useState<{ configured: boolean; external_id: string }>();
  const [endpoints, setEndpoints] = useState<DatabaseEndpoint[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (provider !== 'aws') return;
    let active = true;
    databaseProviders.awsSetup().then(({ data }) => { if (active) setAws(data); })
      .catch(err => { if (active) setError(connectionError(err)); });
    return () => { active = false; };
  }, [provider]);

  async function discover() {
    setBusy(true);
    onBusy(true);
    setError('');
    setEndpoints(undefined);
    try {
      if (provider === 'neon') {
        const { data } = await databaseProviders.neon({
          api_key: apiKey.trim(), project: project || undefined, organization: organization.trim() || undefined,
        });
        if (project) setEndpoints(data.endpoints ?? []);
        else if (data.projects?.length) setProjects(data.projects);
        else setError('No Neon projects found. Check the organization and API key.');
      } else {
        const { data } = await databaseProviders.aws({ role_arn: role.trim(), region: region.trim() });
        setEndpoints(data.endpoints);
      }
    } catch (err) {
      setError(connectionError(err));
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }

  return (
    <form className="connection-form" onSubmit={event => { event.preventDefault(); void discover(); }}>
      {provider === 'neon' ? (
        projects.length ? (
          <div className="connection-field-pair">
            <label>Project<select required value={project} onChange={e => { setProject(e.target.value); setEndpoints(undefined); }} disabled={busy}>
              <option value="">Choose a project</option>
              {projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select></label>
            <button type="button" className="secondary-button connection-reset-provider" disabled={busy} onClick={() => {
              setProjects([]); setProject(''); setApiKey(''); setEndpoints(undefined);
            }}>Change API key</button>
          </div>
        ) : (
          <>
            <label>Neon API key<input autoComplete="off" type="password" value={apiKey} required onChange={e => setApiKey(e.target.value)} /></label>
            <label>Organization ID (optional)<input value={organization} onChange={e => setOrganization(e.target.value)} /></label>
          </>
        )
      ) : (
        <>
          {aws?.configured ? (
            <div className="connection-help">
              <label>External ID<input value={aws.external_id} readOnly onFocus={e => e.target.select()} /></label>
              <p>Use this ID in the AWS role’s trust policy. The role needs permission to list RDS instances.</p>
            </div>
          ) : aws && <p className="connection-warning">AWS discovery is disabled. Choose a database engine to enter the RDS endpoint directly.</p>}
          <label>IAM role ARN<input value={role} onChange={e => setRole(e.target.value)} required placeholder="arn:aws:iam::123456789012:role/BaseWiseDiscovery" /></label>
          <label>AWS region<input value={region} onChange={e => setRegion(e.target.value)} required /></label>
        </>
      )}
      {error && <p role="alert" className="connection-error">{error}</p>}
      <button className="secondary-button connection-discover" type="submit" disabled={busy || (provider === 'aws' && !aws?.configured)}>
        {busy ? 'Discovering…' : provider === 'neon' && !projects.length ? 'Find projects' : 'Find database endpoints'}
      </button>
      {endpoints && (
        <div className="connection-endpoint-list" aria-label="Database endpoints">
          {endpoints.length === 0 && <p role="status">No supported endpoints were found.</p>}
          {endpoints.map(endpoint => (
            <button key={endpoint.id} type="button" className="provider-option" onClick={() => onPick(endpoint)}>
              <span><strong>{endpoint.name}</strong><small>{engines[endpoint.db_type].name} · {endpoint.host}</small></span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </form>
  );
}
