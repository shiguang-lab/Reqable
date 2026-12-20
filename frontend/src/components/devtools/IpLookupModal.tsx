import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, History, Send, Trash2 } from 'lucide-react';
import { ICON_SM } from '../../designsystem/iconSizes';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import type { IPLookupResult } from '../../types/models';
import { AskableModal, Scrollbar } from '../ui';

const HISTORY_STORAGE_KEY = 'askable.ipLookup.history';
const MAX_HISTORY = 20;

interface IpHistoryItem {
  query: string;
  summary: string;
  at: number;
}

function loadHistory(): IpHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is IpHistoryItem =>
        Boolean(item && typeof item.query === 'string' && typeof item.at === 'number')
    );
  } catch {
    return [];
  }
}

function saveHistory(items: IpHistoryItem[]) {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_HISTORY)));
  } catch {
    /* ignore */
  }
}

function summarizeLocation(res: IPLookupResult): string {
  if (!res.found) return res.reason || '无查询结果';
  const parts = [res.country, res.region, res.city, res.isp].filter(Boolean);
  return parts.join(' · ') || res.ip;
}

export const IpLookupPanel: React.FC<{ initialQuery: string }> = ({ initialQuery }) => {
  const showToast = useAppStore((s) => s.showToast);
  const [publicIP, setPublicIP] = useState('');
  const [loadingPublicIP, setLoadingPublicIP] = useState(true);
  const [query, setQuery] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<IPLookupResult | null>(null);
  const [history, setHistory] = useState<IpHistoryItem[]>(() => loadHistory());
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    setLoadingPublicIP(true);
    void api
      .currentPublicIP()
      .then((ip) => {
        if (alive) setPublicIP(ip || '');
      })
      .catch(() => {
        if (alive) setPublicIP('');
      })
      .finally(() => {
        if (alive) setLoadingPublicIP(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!historyOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (!historyRef.current?.contains(e.target as Node)) {
        setHistoryOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocDown);
    return () => window.removeEventListener('mousedown', onDocDown);
  }, [historyOpen]);

  const runLookup = useCallback(async (rawTarget: string) => {
    const trimmed = rawTarget.trim();
    if (!trimmed) {
      setResult(null);
      return;
    }
    setLoading(true);
    try {
      const res = await api.lookupIP(trimmed);
      setResult(res);
      setHistory((prev) => {
        const next: IpHistoryItem[] = [
          { query: trimmed, summary: summarizeLocation(res), at: Date.now() },
          ...prev.filter((item) => item.query !== trimmed),
        ].slice(0, MAX_HISTORY);
        saveHistory(next);
        return next;
      });
    } catch (err: any) {
      setResult({
        query: trimmed,
        ip: '',
        found: false,
        reason: String(err?.message || err || '查询失败'),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setQuery(initialQuery);
    if (initialQuery.trim()) {
      void runLookup(initialQuery);
    } else {
      setResult(null);
    }
  }, [initialQuery, runLookup]);

  const resultRows = useMemo(() => {
    if (!result || !result.found) return [];
    const rows: Array<{ label: string; value: string }> = [];
    if (result.ip) rows.push({ label: 'IP', value: result.ip });
    if (result.domain) rows.push({ label: '域名', value: result.domain });
    if (result.country) {
      const countryVal =
        result.countryCode && result.countryCode !== result.country
          ? `${result.country} (${result.countryCode})`
          : result.country;
      rows.push({ label: '国家/地区', value: countryVal });
    }
    if (result.region) rows.push({ label: '省份/地区', value: result.region });
    if (result.city) rows.push({ label: '城市', value: result.city });
    if (result.isp) rows.push({ label: '运营商', value: result.isp });
    if (result.org) rows.push({ label: '组织', value: result.org });
    if (result.as) rows.push({ label: 'AS', value: result.as });
    if (result.lat || result.lon) {
      rows.push({ label: '经纬度', value: `${result.lat?.toFixed(4)}, ${result.lon?.toFixed(4)}` });
    }
    if (result.timezone) rows.push({ label: '时区', value: result.timezone });
    return rows;
  }, [result]);

  const copyVal = (txt: string, label = '') => {
    if (!txt) return;
    void navigator.clipboard.writeText(txt);
    showToast(label ? `已复制${label}` : '已复制到剪贴板');
  };

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        px: '16px',
        pt: '4px',
        pb: '14px',
        gap: '10px',
        color: 'var(--text-primary)',
      }}
    >
      {/* Top bar: 当前IP + copy (left), 查询历史 (right) */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 24 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
          <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
            当前IP
          </Box>
          <Box
            component="span"
            sx={{
              fontFamily: 'var(--font-mono)',
              fontVariantNumeric: 'tabular-nums',
              fontSize: 'var(--fs-base)',
              color: 'var(--text-primary)',
            }}
          >
            {loadingPublicIP ? '获取中...' : publicIP || '-'}
          </Box>
          {publicIP ? (
            <ButtonBase
              type="button"
              title="复制当前 IP"
              onClick={() => copyVal(publicIP, '当前 IP')}
              sx={{
                width: 22,
                height: 22,
                borderRadius: '4px',
                color: 'var(--text-secondary)',
                '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
              }}
            >
              <Copy size={13} />
            </ButtonBase>
          ) : null}
        </Box>

        <Box ref={historyRef} sx={{ position: 'relative' }}>
          <ButtonBase
            type="button"
            title="查询历史"
            onClick={() => setHistoryOpen((v) => !v)}
            sx={{
              width: 26,
              height: 26,
              borderRadius: '4px',
              color: historyOpen ? 'var(--accent)' : 'var(--text-secondary)',
              '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
            }}
          >
            <History size={15} />
          </ButtonBase>

          {historyOpen && (
            <Box
              sx={{
                position: 'absolute',
                top: '30px',
                right: 0,
                zIndex: 40,
                width: '280px',
                maxHeight: '280px',
                display: 'flex',
                flexDirection: 'column',
                borderRadius: '6px',
                border: '1px solid #48484a',
                backgroundColor: '#303032',
                boxShadow: '0 12px 28px rgba(0,0,0,0.45)',
                overflow: 'hidden',
              }}
            >
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  px: '10px',
                  py: '6px',
                  borderBottom: '1px solid var(--border-subtle)',
                  fontSize: 'var(--fs-sm)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Box component="span">查询历史</Box>
                {history.length > 0 && (
                  <ButtonBase
                    type="button"
                    title="清空历史"
                    onClick={() => {
                      setHistory([]);
                      saveHistory([]);
                    }}
                    sx={{
                      width: 22,
                      height: 22,
                      borderRadius: '4px',
                      color: 'var(--text-secondary)',
                      '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
                    }}
                  >
                    <Trash2 size={12} />
                  </ButtonBase>
                )}
              </Box>
              <Scrollbar scrollX={false} defer={false} sx={{ maxHeight: '236px' }}>
                {history.length === 0 ? (
                  <Box sx={{ py: '24px', textAlign: 'center', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>
                    暂无查询记录
                  </Box>
                ) : (
                  history.map((item) => (
                    <ButtonBase
                      key={item.query}
                      type="button"
                      onClick={() => {
                        setHistoryOpen(false);
                        setQuery(item.query);
                        void runLookup(item.query);
                      }}
                      sx={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        width: '100%',
                        px: '10px',
                        py: '7px',
                        textAlign: 'left',
                        borderBottom: '0.5px solid var(--border-subtle)',
                        '&:hover': { backgroundColor: 'var(--bg-hover)' },
                      }}
                    >
                      <Box
                        sx={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: 'var(--fs-base)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {item.query}
                      </Box>
                      <Box
                        sx={{
                          fontSize: 'var(--fs-xs)',
                          color: 'var(--text-muted)',
                          maxWidth: '100%',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.summary}
                      </Box>
                    </ButtonBase>
                  ))
                )}
              </Scrollbar>
            </Box>
          )}
        </Box>
      </Box>

      {/* Input + Send button (matching official screenshot) */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'stretch',
          height: 40,
          flexShrink: 0,
          borderRadius: '6px',
          border: '1px solid #424244',
          backgroundColor: '#2B2B2B',
          overflow: 'hidden',
          '&:focus-within': { borderColor: 'var(--accent)' },
        }}
      >
        <Box
          component="input"
          value={query}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
          onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void runLookup(query);
            }
          }}
          placeholder="输入 IP 地址或域名"
          spellCheck={false}
          sx={{
            flex: 1,
            minWidth: 0,
            border: 'none',
            outline: 'none',
            background: 'transparent',
            px: '12px',
            fontFamily: 'var(--font-mono)',
            fontVariantNumeric: 'tabular-nums',
            fontSize: 'var(--fs-lg)',
            color: 'var(--text-primary)',
            '&::placeholder': { color: 'var(--text-muted)', fontFamily: 'var(--font-sans)' },
          }}
        />
        <ButtonBase
          type="button"
          title="查询"
          disabled={loading}
          onClick={() => void runLookup(query)}
          sx={{
            width: 44,
            flexShrink: 0,
            borderLeft: '1px solid #3c3c3e',
            color: 'var(--text-primary)',
            backgroundColor: '#313134',
            '&:hover': { backgroundColor: '#3a3a3e', color: 'var(--accent)' },
            '&.Mui-disabled': { opacity: 0.5 },
          }}
        >
          <Send size={15} />
        </ButtonBase>
      </Box>

      {/* 查询结果 header + result box */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 20 }}>
        <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
          查询结果
        </Box>
        {resultRows.length > 0 && (
          <ButtonBase
            type="button"
            title="复制全部结果"
            onClick={() =>
              copyVal(
                resultRows.map((r) => `${r.label}: ${r.value}`).join('\n'),
                '查询结果'
              )
            }
            sx={{
              width: 22,
              height: 22,
              borderRadius: '4px',
              color: 'var(--text-secondary)',
              '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
            }}
          >
            <Copy size={ICON_SM} />
          </ButtonBase>
        )}
      </Box>

      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          borderRadius: '6px',
          border: '1px solid #424244',
          backgroundColor: '#2B2B2B',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {loading ? (
          <Box
            sx={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 'var(--fs-base)',
              color: 'var(--text-muted)',
            }}
          >
            查询中...
          </Box>
        ) : resultRows.length === 0 ? (
          <Box
            sx={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              px: '16px',
              textAlign: 'center',
            }}
          >
            <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-muted)' }}>
              无查询结果
            </Box>
            {result?.reason && result.reason !== '未查询到结果' ? (
              <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-muted)', opacity: 0.75 }}>
                {result.reason}
              </Box>
            ) : null}
          </Box>
        ) : (
          <Scrollbar scrollX={false} defer={false} sx={{ flex: 1, minHeight: 0 }}>
            <Box sx={{ py: '6px' }}>
              {resultRows.map((row) => (
                <Box
                  key={row.label}
                  onClick={() => copyVal(row.value, ` ${row.label}`)}
                  title="点击复制"
                  sx={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    px: '14px',
                    py: '7px',
                    cursor: 'pointer',
                    fontSize: 'var(--fs-base)',
                    borderBottom: '0.5px solid rgba(255,255,255,0.04)',
                    '&:hover': { backgroundColor: 'var(--bg-hover)' },
                  }}
                >
                  <Box sx={{ width: '116px', flexShrink: 0, color: 'var(--text-secondary)' }}>
                    {row.label}
                  </Box>
                  <Box
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      userSelect: 'text',
                      wordBreak: 'break-all',
                      fontFamily: row.label === 'IP' || row.label === 'AS' || row.label === '经纬度'
                        ? 'var(--font-mono)'
                        : 'var(--font-sans)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {row.value}
                  </Box>
                </Box>
              ))}
            </Box>
          </Scrollbar>
        )}
      </Box>
    </Box>
  );
};

/** Official「IP查询」in-app modal matching Reqable's IP lookup dialog. */
export const ViewIpLookupModal: React.FC = () => {
  const modal = useAppStore((s) => s.viewModal);
  const setViewModal = useAppStore((s) => s.setViewModal);
  const open = modal?.kind === 'ip-lookup';
  const query = open ? modal.query || '' : '';

  return (
    <AskableModal
      open={open}
      onOpenChange={(o) => {
        if (!o) setViewModal(null);
      }}
      title="IP查询"
      width={560}
      height={640}
      inset={false}
    >
      {open ? <IpLookupPanel key={query} initialQuery={query} /> : null}
    </AskableModal>
  );
};
