'use client';

import { useEffect, useState } from 'react';

interface AthenaConfig {
  configured: boolean;
  display_name: string;
  enabled: boolean;
  base_url: string | null;
  auth_type: 'none' | 'bearer' | 'api_key' | 'basic' | 'custom';
  credentials_configured: boolean;
  sync_options: { contactEndpoint?: string; importEndpoint?: string; batchSize?: number; timeoutMs?: number };
  last_sync_at: string | null;
  last_error: string | null;
}

const emptyConfig: AthenaConfig = {
  configured: false,
  display_name: 'Athena',
  enabled: false,
  base_url: '',
  auth_type: 'none',
  credentials_configured: false,
  sync_options: {},
  last_sync_at: null,
  last_error: null,
};

export function AthenaSettings() {
  const [config, setConfig] = useState<AthenaConfig>(emptyConfig);
  const [secret, setSecret] = useState('');
  const [apiKeyHeader, setApiKeyHeader] = useState('X-API-Key');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/integrations/athena')
      .then((response) => response.json())
      .then((payload) => {
        if (!cancelled && payload.data) setConfig({ ...emptyConfig, ...payload.data });
      })
      .catch(() => {
        if (!cancelled) setMessage('Não foi possível carregar a configuração Athena.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    setSaving(true);
    setMessage(null);
    const credentials = secret
      ? config.auth_type === 'api_key'
        ? { apiKey: secret, apiKeyHeader }
        : config.auth_type === 'bearer'
          ? { bearerToken: secret }
          : { bearerToken: secret }
      : undefined;
    try {
      const response = await fetch('/api/integrations/athena', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          display_name: config.display_name,
          enabled: config.enabled,
          base_url: config.base_url,
          auth_type: config.auth_type,
          credentials,
          sync_options: config.sync_options,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? 'Falha ao salvar');
      setConfig({ ...config, ...payload.data });
      setSecret('');
      setMessage('Configuração Athena salva com segurança.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Falha ao salvar a configuração.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="rounded-lg border p-6 text-sm text-muted-foreground">Carregando configuração Athena…</div>;

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Integração Athena</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Configure a origem dos contatos e mantenha a conexão desacoplada do núcleo do CRM.
        </p>
      </div>

      <div className="rounded-lg border bg-card p-6 shadow-sm">
        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Nome da integração</span>
            <input className="w-full rounded-md border bg-background px-3 py-2" value={config.display_name} onChange={(event) => setConfig({ ...config, display_name: event.target.value })} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">URL base da Athena</span>
            <input className="w-full rounded-md border bg-background px-3 py-2" placeholder="https://api.exemplo.com" value={config.base_url ?? ''} onChange={(event) => setConfig({ ...config, base_url: event.target.value })} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Autenticação</span>
            <select className="w-full rounded-md border bg-background px-3 py-2" value={config.auth_type} onChange={(event) => setConfig({ ...config, auth_type: event.target.value as AthenaConfig['auth_type'] })}>
              <option value="none">Sem autenticação</option>
              <option value="bearer">Bearer token</option>
              <option value="api_key">API key</option>
              <option value="basic">Basic Auth</option>
              <option value="custom">Headers personalizados</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Novo segredo</span>
            <input type="password" className="w-full rounded-md border bg-background px-3 py-2" placeholder={config.credentials_configured ? 'Segredo configurado; deixe vazio para manter' : 'Informe quando estiver disponível'} value={secret} onChange={(event) => setSecret(event.target.value)} />
          </label>
          {config.auth_type === 'api_key' && (
            <label className="space-y-1 text-sm">
              <span className="font-medium">Nome do header da API key</span>
              <input className="w-full rounded-md border bg-background px-3 py-2" value={apiKeyHeader} onChange={(event) => setApiKeyHeader(event.target.value)} />
            </label>
          )}
          <label className="space-y-1 text-sm">
            <span className="font-medium">Endpoint de contatos</span>
            <input className="w-full rounded-md border bg-background px-3 py-2" value={config.sync_options.contactEndpoint ?? '/contacts'} onChange={(event) => setConfig({ ...config, sync_options: { ...config.sync_options, contactEndpoint: event.target.value } })} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Endpoint de importação</span>
            <input className="w-full rounded-md border bg-background px-3 py-2" value={config.sync_options.importEndpoint ?? '/contacts/import'} onChange={(event) => setConfig({ ...config, sync_options: { ...config.sync_options, importEndpoint: event.target.value } })} />
          </label>
        </div>
        <label className="mt-4 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={config.enabled} onChange={(event) => setConfig({ ...config, enabled: event.target.checked })} />
          Ativar sincronização quando a conexão estiver configurada
        </label>
        <div className="mt-6 flex items-center justify-between gap-4">
          <p className="text-xs text-muted-foreground">Credencial configurada: {config.credentials_configured ? 'sim' : 'não'}</p>
          <button className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50" disabled={saving} onClick={save}>
            {saving ? 'Salvando…' : 'Salvar configuração'}
          </button>
        </div>
        {message && <p className="mt-4 text-sm text-muted-foreground">{message}</p>}
        {config.last_error && <p className="mt-2 text-sm text-destructive">Último erro: {config.last_error}</p>}
      </div>
    </section>
  );
}
