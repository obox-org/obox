import { useMemo, useState } from 'react';
import type { MicroAppProps } from '@obox/api';

const HTTP_CODES = [
  { code: 200, name: 'OK', desc: 'Request succeeded', descZh: '请求成功' },
  { code: 201, name: 'Created', desc: 'Resource created', descZh: '已创建新资源' },
  { code: 204, name: 'No Content', desc: 'Success with empty response body', descZh: '成功但无响应体' },
  { code: 301, name: 'Moved Permanently', desc: 'Permanent URL redirection', descZh: '永久重定向' },
  { code: 304, name: 'Not Modified', desc: 'Cached representation is still valid', descZh: '资源未修改，使用缓存' },
  { code: 400, name: 'Bad Request', desc: 'Malformed syntax or invalid parameters', descZh: '请求参数或语法错误' },
  { code: 401, name: 'Unauthorized', desc: 'Authentication credentials required', descZh: '需要身份认证' },
  { code: 403, name: 'Forbidden', desc: 'Authenticated but lacking permission', descZh: '已认证但无权限访问' },
  { code: 404, name: 'Not Found', desc: 'Requested resource does not exist', descZh: '目标资源不存在' },
  { code: 409, name: 'Conflict', desc: 'State conflict with target resource', descZh: '资源状态冲突' },
  { code: 429, name: 'Too Many Requests', desc: 'Rate limit exceeded', descZh: '触发速率限制' },
  { code: 500, name: 'Internal Server Error', desc: 'Unexpected server failure', descZh: '服务器内部错误' },
  { code: 502, name: 'Bad Gateway', desc: 'Invalid response from upstream', descZh: '上游网关响应无效' },
  { code: 503, name: 'Service Unavailable', desc: 'Server overloaded or under maintenance', descZh: '服务暂不可用或维护中' },
  { code: 504, name: 'Gateway Timeout', desc: 'Upstream did not respond in time', descZh: '网关请求超时' },
];

export default function HttpReferenceApp({ locale }: MicroAppProps) {
  const isZh = locale === 'zh-CN';
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return HTTP_CODES;
    return HTTP_CODES.filter(
      (item) =>
        String(item.code).includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.desc.toLowerCase().includes(q) ||
        item.descZh.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <div className="flex flex-col h-full p-4 gap-3 bg-[var(--wb-bg)] text-[var(--wb-text)]">
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={isZh ? '搜索状态码或描述（如 404、Gateway）...' : 'Filter HTTP status code or name...'}
        className="w-full px-3 py-2 rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-xs outline-none focus:border-[var(--wb-accent)]"
      />

      <div className="flex-1 overflow-auto rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
        {filtered.map((item) => (
          <div key={item.code} className="px-3.5 py-2.5 flex items-center gap-4 text-xs">
            <span className="font-mono font-semibold tabular-nums w-10 text-[var(--wb-accent)] shrink-0">
              {item.code}
            </span>
            <span className="font-medium w-40 shrink-0">{item.name}</span>
            <span className="text-[var(--wb-text-secondary)] truncate">
              {isZh ? item.descZh : item.desc}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
