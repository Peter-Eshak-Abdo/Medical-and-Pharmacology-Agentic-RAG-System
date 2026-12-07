// Thin fetch wrapper for the Express API. Errors carry the server's { error: { code, message } } envelope.
async function request(path, { method = 'GET', body, form } = {}) {
  const init = { method, headers: {} };
  if (form) init.body = form;
  else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await fetch(`/api${path}`, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message ?? `HTTP ${res.status}`);
    err.code = data?.error?.code ?? 'HTTP_ERROR';
    err.status = res.status;
    err.details = data?.error?.details;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/health'),
  sources: () => request('/sources'),
  deleteSource: (id) => request(`/sources/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  ingestFiles: (files, fields = {}) => {
    const form = new FormData();
    for (const f of files) form.append('files', f);
    for (const [k, v] of Object.entries(fields)) if (v) form.append(k, v);
    return request('/ingest', { method: 'POST', form });
  },
  ingestOpenFda: (drugName, category) => request('/ingest/openfda', { method: 'POST', body: { drugName, ...(category ? { category } : {}) } }),
  chat: (message, sessionId) => request('/chat', { method: 'POST', body: { message, ...(sessionId ? { sessionId } : {}) } }),
  sessions: () => request('/sessions'),
  session: (id) => request(`/sessions/${id}`),
  deleteSession: (id) => request(`/sessions/${id}`, { method: 'DELETE' }),
};
