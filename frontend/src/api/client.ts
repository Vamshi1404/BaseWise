import axios from 'axios';
import type {
  AuthTokens, User, LinkedDatabase, SchemaData,
  Conversation, Message, QueryResultPayload
} from '../types';

const API_BASE_URL = import.meta.env.DEV ? '/api/v1' : (import.meta.env.VITE_API_BASE_URL || '/api/v1');

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Attach JWT access token to requests
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('access_token');
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let pendingRefresh: { credential: string; request: Promise<string | null> } | undefined;

async function refreshAccessToken(rejectedToken: string | null): Promise<string | null> {
  const credential = localStorage.getItem('refresh_token');
  const currentToken = localStorage.getItem('access_token');
  if (!credential) return null;
  if (currentToken && currentToken !== rejectedToken) return currentToken;
  if (pendingRefresh?.credential === credential) return pendingRefresh.request;

  const request = axios.post<AuthTokens>(`${API_BASE_URL}/auth/refresh`, { refresh_token: credential })
    .then(({ data }) => {
      if (localStorage.getItem('refresh_token') !== credential) return null;
      localStorage.setItem('access_token', data.access_token);
      localStorage.setItem('refresh_token', data.refresh_token);
      return data.access_token;
    })
    .catch((error: unknown) => {
      if (
        axios.isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0) &&
        localStorage.getItem('refresh_token') === credential
      ) {
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        window.dispatchEvent(new Event('basewise-session-expired'));
      }
      return null;
    });

  pendingRefresh = { credential, request };
  try {
    return await request;
  } finally {
    if (pendingRefresh?.request === request) pendingRefresh = undefined;
  }
}

// Auto-refresh expired sessions across normal requests and streaming queries.
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    if (error.response?.status === 401 && originalRequest && !originalRequest._retry) {
      originalRequest._retry = true;
      const rejected = originalRequest.headers?.Authorization;
      const token = typeof rejected === 'string' && rejected.startsWith('Bearer ') ? rejected.slice(7) : null;
      if (token && await refreshAccessToken(token)) {
        return api(originalRequest);
      }
    }
    return Promise.reject(error);
  }
);

// --- Auth APIs ---
export const authApi = {
  signup: (data: { email: string; password: string }) =>
    api.post<AuthTokens>('/auth/signup', data),
  login: (data: { email: string; password: string }) =>
    api.post<AuthTokens>('/auth/login', data),
  me: () => api.get<User>('/auth/me'),
};

export interface SupabaseProject { ref: string; name: string; region: string; pooler_host: string | null; pooler_status?: 'available' | 'permission_denied' | 'service_error' | 'unavailable' }
export const supabaseOAuthApi = {
  config: () => api.get<{ configured: boolean; client_id: string; redirect_uri: string }>('/integrations/supabase/config'),
  projects: (code: string, code_verifier: string) => api.post<SupabaseProject[]>('/integrations/supabase/projects', { code, code_verifier }),
};

// --- Database APIs ---
export const dbApi = {
  list: () => api.get<LinkedDatabase[]>('/databases'),
  link: (data: { display_name: string; connection_url: string; db_type?: string }) =>
    api.post<LinkedDatabase>('/databases', data),
  check: (data: { connection_url: string; db_type: string }) =>
    api.post<{ status: string; message: string }>('/databases/check', data),
  get: (id: string, signal?: AbortSignal) => api.get<LinkedDatabase>(`/databases/${id}`, { signal }),
  unlink: (id: string) => api.delete(`/databases/${id}`),
  test: (id: string) => api.post<{ status: string; message: string }>(`/databases/${id}/test`),
  getSchema: (id: string) => api.get<SchemaData>(`/databases/${id}/schema`),
  refreshSchema: (id: string) => api.post<SchemaData>(`/databases/${id}/schema/refresh`),
};

export interface DatabaseEndpoint {
  id: string;
  name: string;
  host: string;
  port: number;
  db_type: 'postgres' | 'mysql' | 'oracle';
  database: string;
}

export const databaseProviders = {
  neon: (data: { api_key: string; project?: string; organization?: string }) =>
    api.post<{ projects?: { id: string; name: string }[]; endpoints?: DatabaseEndpoint[] }>('/database-providers/neon', data),
  awsSetup: () => api.get<{ configured: boolean; external_id: string }>('/database-providers/aws'),
  aws: (data: { role_arn: string; region: string }) =>
    api.post<{ endpoints: DatabaseEndpoint[] }>('/database-providers/aws', data),
};

// --- Conversation & Messaging APIs ---
export const convApi = {
  list: (dbId: string, mode: 'query' | 'analysis' | 'all' = 'all', search?: string, signal?: AbortSignal) =>
    api.get<Conversation[]>(`/databases/${dbId}/conversations`, { params: { mode, search }, signal }),
  create: (dbId: string, mode: 'query' | 'analysis' = 'query') =>
    api.post<Conversation>(`/databases/${dbId}/conversations`, { mode }),
  getMessages: (convId: string, limit?: number, before?: string) =>
    api.get<Message[]>(`/conversations/${convId}/messages`, { params: { limit, before } }),

  // SSE Streaming message sender (tokens + statuses + final result)
  sendMessageStream: (
    convId: string,
    content: string,
    explanationStyle: 'simple' | 'detailed',
    onStatus: (statusMsg: string) => void,
    onToken: (delta: string) => void,
    onResult: (result: QueryResultPayload) => void,
    onError: (err: string) => void,
  ) => {
    const token = localStorage.getItem('access_token');
    const controller = new AbortController();

    const start = (accessToken: string | null) => fetch(`${API_BASE_URL}/conversations/${convId}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ content, explanation_style: explanationStyle }),
      signal: controller.signal,
    });
    start(token)
      .then(async response => {
        if (response.status !== 401 || controller.signal.aborted) return response;
        const renewed = await refreshAccessToken(token);
        if (!renewed) throw new Error('Could not renew your session. Sign in again if the problem persists.');
        return start(renewed);
      })
      .then(async (response) => {
        if (!response.ok) {
          const payload = await response.json().catch(() => null);
          throw new Error(typeof payload?.detail === 'string' ? payload.detail : `Request failed (HTTP ${response.status}).`);
        }
        const reader = response.body?.getReader();
        if (!reader) throw new Error('The server returned an empty stream');
        const decoder = new TextDecoder();
        let buffer = '';
        let completed = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split(/\r?\n\r?\n/);
          buffer = lines.pop() || '';

          for (const block of lines) {
            if (!block.trim()) continue;
            const eventMatch = block.match(/^event: (.*)$/m);
            const dataMatch = block.match(/^data: (.*)$/m);

            const event = eventMatch ? eventMatch[1].trim() : 'message';
            const dataStr = dataMatch ? dataMatch[1].trim() : '';

            if (!dataStr) continue;

            if (event === 'done') {
              continue; // stream complete marker
            }

            try {
              const data = JSON.parse(dataStr);
              if (event === 'status') {
                onStatus(data.message);
              } else if (event === 'token') {
                onToken(data.delta ?? '');
              } else if (event === 'result') {
                completed = true;
                onResult(data);
              } else if (event === 'error') {
                completed = true;
                onError(data.message);
              }
            } catch (e) {
              console.error('SSE parse error', e);
            }
          }
        }
        if (!completed) throw new Error('The connection ended before a result was received');
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          onError(err.message || 'Stream connection failed');
        }
      });

    return () => controller.abort();
  },
};
