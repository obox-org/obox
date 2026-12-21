import { Check, Copy, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { MicroAppProps } from '@obox/api';

async function digestHex(algorithm: 'SHA-1' | 'SHA-256' | 'SHA-512', text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest(algorithm, data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export default function CryptoHashApp({ locale }: MicroAppProps) {
  const isZh = locale === 'zh-CN';
  const [tab, setTab] = useState<'hash' | 'uuid' | 'jwt'>('hash');
  const [source, setSource] = useState('obox Modular Desktop Toolbox');
  const [hashes, setHashes] = useState<{ sha1: string; sha256: string; sha512: string }>({
    sha1: '',
    sha256: '',
    sha512: '',
  });
  const [uuids, setUuids] = useState<string[]>(() =>
    Array.from({ length: 5 }, () => crypto.randomUUID()),
  );
  const [jwtInput, setJwtInput] = useState(
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJvYm94LXVzZXIiLCJyb2xlIjoiZGV2ZWxvcGVyIiwiaWF0IjoxNzk3NTUwMDAwfQ.signature-placeholder',
  );
  const [copiedKey, setCopiedKey] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      digestHex('SHA-1', source),
      digestHex('SHA-256', source),
      digestHex('SHA-512', source),
    ]).then(([sha1, sha256, sha512]) => {
      if (active) setHashes({ sha1, sha256, sha512 });
    });
    return () => {
      active = false;
    };
  }, [source]);

  const copyValue = async (key: string, val: string) => {
    await navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1400);
  };

  const decodedJwt = (() => {
    const parts = jwtInput.trim().split('.');
    if (parts.length < 2) return { error: isZh ? 'JWT 至少需要包含 Header 和 Payload 两段' : 'Invalid JWT structure' };
    try {
      const decodePart = (segment: string) => {
        const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
        const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
        return JSON.stringify(JSON.parse(atob(padded)), null, 2);
      };
      return {
        header: decodePart(parts[0]),
        payload: decodePart(parts[1]),
        error: '',
      };
    } catch {
      return { error: isZh ? '无法解析 Base64Url JSON 载荷' : 'Unable to parse JWT Base64Url payload' };
    }
  })();

  return (
    <div className="flex flex-col h-full p-4 gap-4 bg-[var(--wb-bg)] text-[var(--wb-text)] overflow-auto">
      <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--wb-surface)] border border-[var(--wb-border)] w-fit">
        {[
          { id: 'hash', label: isZh ? '摘要哈希 (SHA)' : 'Hash Digest' },
          { id: 'uuid', label: 'UUID v4' },
          { id: 'jwt', label: isZh ? 'JWT 解析' : 'JWT Inspector' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as 'hash' | 'uuid' | 'jwt')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === item.id
                ? 'bg-[var(--wb-accent)] text-[var(--wb-accent-fg)]'
                : 'text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'hash' && (
        <div className="flex flex-col gap-3">
          <textarea
            value={source}
            onChange={(e) => setSource(e.target.value)}
            rows={4}
            placeholder={isZh ? '输入待计算哈希的文本...' : 'Enter text to hash...'}
            className="w-full p-3 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-input-bg)] font-mono text-xs outline-none focus:border-[var(--wb-accent)] resize-none select-text"
          />

          <div className="divide-y divide-[var(--wb-border)] rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)]">
            {(
              [
                ['SHA-256', hashes.sha256],
                ['SHA-512', hashes.sha512],
                ['SHA-1', hashes.sha1],
              ] as const
            ).map(([label, val]) => (
              <div key={label} className="p-3 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-medium text-[var(--wb-text-muted)] mb-1">{label}</div>
                  <div className="font-mono text-xs break-all text-[var(--wb-text)] select-text">{val}</div>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue(label, val)}
                  className="p-1.5 rounded-md border border-[var(--wb-border)] hover:bg-[var(--wb-surface-hover)] shrink-0 cursor-pointer"
                  title={isZh ? '复制' : 'Copy'}
                >
                  {copiedKey === label ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[var(--wb-text-secondary)]" />
                  )}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'uuid' && (
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={() => setUuids(Array.from({ length: 5 }, () => crypto.randomUUID()))}
            className="w-fit inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] hover:bg-[var(--wb-accent-hover)] transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {isZh ? '重新生成 5 个 UUID' : 'Generate 5 UUIDs'}
          </button>
          <div className="divide-y divide-[var(--wb-border)] rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)]">
            {uuids.map((id) => (
              <div key={id} className="px-3 py-2.5 flex items-center justify-between gap-3">
                <span className="font-mono text-xs select-text">{id}</span>
                <button
                  type="button"
                  onClick={() => copyValue(id, id)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-[var(--wb-border)] hover:bg-[var(--wb-surface-hover)] cursor-pointer"
                >
                  {copiedKey === id ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  {copiedKey === id ? (isZh ? '已复制' : 'Copied') : isZh ? '复制' : 'Copy'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'jwt' && (
        <div className="flex flex-col gap-3 flex-1 min-h-0">
          <textarea
            value={jwtInput}
            onChange={(e) => setJwtInput(e.target.value)}
            rows={3}
            className="w-full p-3 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-input-bg)] font-mono text-xs outline-none focus:border-[var(--wb-accent)] resize-none select-text"
          />
          {decodedJwt.error ? (
            <div className="px-3 py-2 rounded-md border border-red-500/40 bg-red-500/10 text-red-400 text-xs">
              {decodedJwt.error}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 flex-1">
              <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] p-3 flex flex-col gap-1.5">
                <div className="text-xs font-medium text-[var(--wb-text-secondary)]">Header</div>
                <pre className="font-mono text-xs text-[var(--wb-text)] overflow-auto select-text m-0">
                  {decodedJwt.header}
                </pre>
              </div>
              <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] p-3 flex flex-col gap-1.5">
                <div className="text-xs font-medium text-[var(--wb-text-secondary)]">Payload</div>
                <pre className="font-mono text-xs text-[var(--wb-text)] overflow-auto select-text m-0">
                  {decodedJwt.payload}
                </pre>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
