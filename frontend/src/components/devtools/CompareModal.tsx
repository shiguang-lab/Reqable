import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useState } from 'react';
import { ICON_SM } from '../../designsystem/iconSizes';
import {
  type ComparePart,
  type CompareSide,
  diffHttpRecords,
} from '../../lib/compareDiff';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import type { TrafficRecord, TrafficSummary } from '../../types/models';
import { SleepingClipboardIcon } from '../atoms/AskableIcons';
import { AppRealIcon, MethodText } from '../atoms/Badges';
import { AskableModal, Checkbox } from '../ui';

const COMPARE_ROW_H = 28;
const COMPARE_HEADER_H = 28;
/** Header + 4 data rows; overflow scrolls inside. */
const COMPARE_TABLE_H = COMPARE_HEADER_H + COMPARE_ROW_H * 4;

const RadioDot: React.FC<{ checked: boolean; label: string; onClick: () => void }> = ({
  checked,
  label,
  onClick,
}) => (
  <ButtonBase
    type="button"
    onClick={onClick}
    sx={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: '6px',
      height: 28,
      px: '4px',
      borderRadius: '4px',
      color: 'var(--text-primary)',
      fontSize: 'var(--fs-base)',
      '&:hover': { backgroundColor: 'var(--bg-hover)' },
    }}
  >
    <Box
      sx={{
        width: 14,
        height: 14,
        borderRadius: '9999px',
        border: `1.5px solid ${checked ? 'var(--accent)' : 'var(--text-muted)'}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {checked ? (
        <Box sx={{ width: 8, height: 8, borderRadius: '9999px', backgroundColor: 'var(--accent)' }} />
      ) : null}
    </Box>
    {label}
  </ButtonBase>
);

const CheckOpt: React.FC<{ checked: boolean; label: string; onChange: (v: boolean) => void }> = ({
  checked,
  label,
  onChange,
}) => (
  <Box
    component="label"
    sx={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: '2px',
      height: 28,
      color: 'var(--text-primary)',
      fontSize: 'var(--fs-base)',
      cursor: 'pointer',
      userSelect: 'none',
    }}
  >
    <Checkbox checked={checked} onCheckedChange={onChange} aria-label={label} />
    <Box component="span" sx={{ ml: '2px' }}>{label}</Box>
  </Box>
);

/** Vertical 丨 divider between footer control groups. */
const ToolbarDivider: React.FC = () => (
  <Box
    component="span"
    aria-hidden
    sx={{
      color: '#6e6e73',
      fontSize: 'var(--fs-lg)',
      lineHeight: 1,
      px: '6px',
      userSelect: 'none',
      flexShrink: 0,
    }}
  >
    丨
  </Box>
);

/** Official empty-state: reuse SleepingClipboardIcon + two instruction lines. */
const CompareEmptyHint: React.FC = () => (
  <Box
    sx={{
      height: '100%',
      minHeight: 180,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '12px',
      color: 'var(--text-muted)',
      userSelect: 'none',
      // Diff panel uses mono; override so spaces stay half-width (not cell-wide).
      fontFamily: 'var(--font-sans)',
    }}
  >
    <SleepingClipboardIcon size={72} />
    <Box sx={{ textAlign: 'center', fontSize: 'var(--fs-sm)', lineHeight: 1.7, fontFamily: 'var(--font-sans)' }}>
      <Box>1. 从调试列表中选择请求</Box>
      <Box>2. 右键 或者 ⌘Y -&gt; 对比 -&gt; 添加到对比池</Box>
    </Box>
  </Box>
);

function stateDotColor(state: TrafficSummary['state']): string {
  if (state === 'completed') return '#5ec269';
  if (state === 'failed') return '#f87171';
  return '#eab242';
}

export const CompareModal: React.FC = () => {
  const open = useAppStore((s) => s.compareOpen);
  const pool = useAppStore((s) => s.comparePool);
  const leftId = useAppStore((s) => s.compareLeftId);
  const rightId = useAppStore((s) => s.compareRightId);
  const appIcons = useAppStore((s) => s.appIcons);
  const setCompareOpen = useAppStore((s) => s.setCompareOpen);
  const setCompareSide = useAppStore((s) => s.setCompareSide);

  const [side, setSide] = useState<CompareSide>('request');
  const [part, setPart] = useState<ComparePart>('all');
  const [sortHeaders, setSortHeaders] = useState(true);
  const [lowercaseHeaders, setLowercaseHeaders] = useState(true);
  const [leftDetail, setLeftDetail] = useState<TrafficRecord | null>(null);
  const [rightDetail, setRightDetail] = useState<TrafficRecord | null>(null);

  useEffect(() => {
    if (!open) {
      setLeftDetail(null);
      setRightDetail(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const [l, r] = await Promise.all([
        leftId ? api.getRecordDetail(leftId).catch(() => null) : Promise.resolve(null),
        rightId ? api.getRecordDetail(rightId).catch(() => null) : Promise.resolve(null),
      ]);
      if (cancelled) return;
      setLeftDetail(l);
      setRightDetail(r);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, leftId, rightId]);

  const partLabels = useMemo(() => {
    if (side === 'request') {
      return [
        { id: 'all' as const, label: '全部' },
        { id: 'headers' as const, label: '请求头' },
        { id: 'body' as const, label: '请求体' },
      ];
    }
    return [
      { id: 'all' as const, label: '全部' },
      { id: 'headers' as const, label: '响应头' },
      { id: 'body' as const, label: '响应体' },
    ];
  }, [side]);

  const lines = useMemo(
    () =>
      diffHttpRecords(leftDetail, rightDetail, side, part, {
        sortHeaders,
        lowercaseHeaders,
      }),
    [leftDetail, rightDetail, side, part, sortHeaders, lowercaseHeaders]
  );

  return (
    <AskableModal
      open={open}
      onOpenChange={(o) => {
        if (!o) setCompareOpen(false);
      }}
      title="对比"
      width={920}
      height={640}
      inset={false}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, px: '12px', pb: '8px' }}>
        <Box
          sx={{
            flexShrink: 0,
            height: COMPARE_TABLE_H,
            overflow: 'auto',
            borderRadius: '6px',
            border: '1px solid #424244',
            backgroundColor: '#2B2B2B',
            // Zebra for empty slots under header (4-row viewport)
            backgroundImage: `repeating-linear-gradient(
              to bottom,
              #2B2B2B 0px,
              #2B2B2B ${COMPARE_ROW_H}px,
              #323232 ${COMPARE_ROW_H}px,
              #323232 ${COMPARE_ROW_H * 2}px
            )`,
            backgroundPosition: `0 ${COMPARE_HEADER_H}px`,
            backgroundAttachment: 'local',
          }}
        >
          <Box
            component="table"
            sx={{
              width: '100%',
              borderCollapse: 'collapse',
              tableLayout: 'fixed',
              fontSize: 'var(--fs-base)',
              '& th, & td': {
                height: COMPARE_ROW_H,
                px: '8px',
                borderBottom: '1px solid #3a3a3c',
                textAlign: 'left',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                verticalAlign: 'middle',
              },
              '& th': {
                height: COMPARE_HEADER_H,
                color: 'var(--text-secondary)',
                fontWeight: 500,
                backgroundColor: '#323232',
                position: 'sticky',
                top: 0,
                zIndex: 1,
              },
              '& tbody tr:nth-of-type(odd) td': {
                backgroundColor: '#2B2B2B',
              },
              '& tbody tr:nth-of-type(even) td': {
                backgroundColor: '#323232',
              },
            }}
          >
            <Box component="thead">
              <Box component="tr">
                <Box component="th" sx={{ width: 52 }}>左侧</Box>
                <Box component="th" sx={{ width: 52 }}>右侧</Box>
                <Box component="th" sx={{ width: 44 }}>状态</Box>
                <Box component="th" sx={{ width: 48 }}>ID</Box>
                <Box component="th" sx={{ width: 72 }}>方法</Box>
                <Box component="th" sx={{ width: 128 }}>应用程序</Box>
                <Box component="th">匹配条件</Box>
                <Box component="th" sx={{ width: 64 }}>状态码</Box>
              </Box>
            </Box>
            <Box component="tbody">
              {pool.map((row) => {
                const icon = appIcons[row.appId] || appIcons[row.appName];
                return (
                  <Box component="tr" key={row.id}>
                    <Box component="td">
                      <Checkbox
                        checked={leftId === row.id}
                        onCheckedChange={(v) => setCompareSide(row.id, v ? 'left' : null)}
                        aria-label="左侧"
                      />
                    </Box>
                    <Box component="td">
                      <Checkbox
                        checked={rightId === row.id}
                        onCheckedChange={(v) => setCompareSide(row.id, v ? 'right' : null)}
                        aria-label="右侧"
                      />
                    </Box>
                    <Box component="td">
                      <Box
                        sx={{
                          width: 8,
                          height: 8,
                          borderRadius: '9999px',
                          backgroundColor: stateDotColor(row.state),
                        }}
                      />
                    </Box>
                    <Box component="td">{row.sequence}</Box>
                    <Box component="td">
                      <MethodText method={row.method} />
                    </Box>
                    <Box component="td" title={row.appName}>
                      <Box
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          minWidth: 0,
                          overflow: 'hidden',
                        }}
                      >
                        <AppRealIcon icon={icon} name={row.appName} size={ICON_SM} />
                        <Box
                          component="span"
                          sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}
                        >
                          {row.appName || '—'}
                        </Box>
                      </Box>
                    </Box>
                    <Box component="td" title={row.url} sx={{ color: 'var(--text-primary)' }}>
                      {row.url}
                    </Box>
                    <Box component="td">{row.statusCode || ''}</Box>
                  </Box>
                );
              })}
            </Box>
          </Box>
        </Box>

        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            mt: '10px',
            borderRadius: '6px',
            border: '1px solid #424244',
            backgroundColor: '#2B2B2B',
            overflow: 'auto',
            fontFamily: 'var(--font-mono)',
            fontSize: 'var(--fs-base)',
            lineHeight: 1.55,
          }}
        >
          {!leftId || !rightId ? (
            <CompareEmptyHint />
          ) : lines.length === 0 ? (
            <Box sx={{ p: '12px', color: 'var(--text-muted)' }}>两侧内容相同</Box>
          ) : (
            lines.map((line, idx) => {
              const isModify = line.type === 'modify' && line.spans && line.spans.length > 0;
              const isRemove = line.type === 'remove';
              const isAdd = line.type === 'add';
              return (
                <Box
                  key={`${idx}-${line.type}`}
                  sx={{
                    display: 'flex',
                    minHeight: 22,
                    // Official: no full-row wash on modify; only fragment highlights.
                    backgroundColor: isRemove
                      ? 'rgba(239, 68, 68, 0.1)'
                      : isAdd
                        ? 'rgba(34, 197, 94, 0.08)'
                        : 'transparent',
                    color: isRemove
                      ? '#fca5a5'
                      : isAdd
                        ? '#86efac'
                        : 'var(--text-primary)',
                  }}
                >
                  <Box
                    sx={{
                      flexShrink: 0,
                      width: 40,
                      textAlign: 'right',
                      pr: '10px',
                      color: 'var(--text-muted)',
                      userSelect: 'none',
                    }}
                  >
                    {idx + 1}
                  </Box>
                  <Box
                    sx={{
                      flex: 1,
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-all',
                      pr: '10px',
                      textDecoration: isRemove && !isModify ? 'line-through' : 'none',
                    }}
                  >
                    {isModify ? (
                      line.spans!.map((span, i) => {
                        if (span.type === 'equal') {
                          return (
                            <Box component="span" key={i} sx={{ color: 'var(--text-primary)' }}>
                              {span.text}
                            </Box>
                          );
                        }
                        if (span.type === 'remove') {
                          return (
                            <Box
                              component="span"
                              key={i}
                              sx={{
                                backgroundColor: 'rgba(239, 68, 68, 0.45)',
                                color: '#fecaca',
                                textDecoration: 'line-through',
                                borderRadius: '2px',
                              }}
                            >
                              {span.text}
                            </Box>
                          );
                        }
                        return (
                          <Box
                            component="span"
                            key={i}
                            sx={{
                              backgroundColor: 'rgba(34, 197, 94, 0.4)',
                              color: '#bbf7d0',
                              borderRadius: '2px',
                            }}
                          >
                            {span.text}
                          </Box>
                        );
                      })
                    ) : (
                      line.text || ' '
                    )}
                  </Box>
                </Box>
              );
            })
          )}
        </Box>

        <Box
          sx={{
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            pt: '8px',
            minHeight: 40,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <RadioDot checked={side === 'request'} label="请求" onClick={() => { setSide('request'); setPart('all'); }} />
            <RadioDot checked={side === 'response'} label="响应" onClick={() => { setSide('response'); setPart('all'); }} />
          </Box>
          <ToolbarDivider />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            {partLabels.map((p) => (
              <RadioDot
                key={p.id}
                checked={part === p.id}
                label={p.label}
                onClick={() => setPart(p.id)}
              />
            ))}
          </Box>
          <ToolbarDivider />
          <CheckOpt checked={sortHeaders} label="排序头部" onChange={setSortHeaders} />
          <CheckOpt checked={lowercaseHeaders} label="头部小写" onChange={setLowercaseHeaders} />
        </Box>
      </Box>
    </AskableModal>
  );
};
