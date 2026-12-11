import { ICON_SM, ICON_MD, ICON_LG } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import { TextInput } from '../ui/input';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useRef, useState } from 'react';
import { Bell, BellOff, Box as BoxIcon, Check, ChevronDown, Plus, Trash2 } from 'lucide-react';
import { useAppStore } from '../../store/appStore';
import { formatBytes, formatDuration, MediaIcon, MethodText, statusColor } from '../atoms/Badges';
import { GLYPH, AskableGlyph } from '../atoms/AskableIcons';
import { Scrollbar } from '../ui/scrollbar';

export const EnvironmentMenuButton: React.FC = () => {
  const environments = useAppStore((s) => s.environments);
  const activeEnvId = useAppStore((s) => s.activeEnvId);
  const selectEnvironment = useAppStore((s) => s.selectEnvironment);
  const addEnvironment = useAppStore((s) => s.addEnvironment);

  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  const activeEnv = environments.find((e) => e.id === activeEnvId) ?? null;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setCreating(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const handleCreate = () => {
    if (!newName.trim()) return;
    addEnvironment(newName);
    setNewName('');
    setCreating(false);
    setOpen(false);
  };

  return (
    <Box ref={rootRef} sx={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
      <ButtonBase
        type="button"
        title={activeEnv ? `环境: ${activeEnv.name}` : '环境: 无'}
        onClick={() => setOpen((v) => !v)}
        sx={[{ display: 'inline-flex', height: '1.75rem', cursor: 'pointer', alignItems: 'center', gap: '0.25rem', borderRadius: '0.25rem', px: '0.375rem', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms', '&:hover': { backgroundColor: 'var(--bg-hover)' } }, activeEnv ? { color: 'var(--accent)' } : { color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }]}
      >
        {activeEnv ? (
          <>
            <BoxIcon size={ICON_SM} />
            <Box component="span" sx={{ maxWidth: '84px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-sm)' }}>{activeEnv.name}</Box>
          </>
        ) : (
          <AskableGlyph code={GLYPH.RECORD_CUBE_SLASH} size={ICON_MD} />
        )}
      </ButtonBase>

      {open && (
        <Box sx={{ position: 'absolute', right: '0px', top: '2rem', zIndex: 50, width: '210px', borderRadius: '7px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-strong)', backgroundColor: '#2d2d30', p: '0.375rem', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)' }}>
          <Box sx={{ px: '0.5rem', py: '0.25rem', fontSize: 'var(--fs-sm)', fontWeight: 500, color: 'var(--text-muted)' }}>选择环境</Box>
          <ButtonBase
            type="button"
            onClick={() => {
              selectEnvironment(null);
              setOpen(false);
            }}
            sx={{ display: 'flex', width: '100%', cursor: 'pointer', alignItems: 'center', justifyContent: 'space-between', borderRadius: '4px', px: '0.625rem', py: '0.375rem', textAlign: 'left', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
          >
            <Box component="span">无环境</Box>
            {!activeEnv && <Check size={ICON_SM} style={{ color: 'var(--accent)' }} />}
          </ButtonBase>

          {environments.map((env) => (
            <ButtonBase
              key={env.id}
              type="button"
              onClick={() => {
                selectEnvironment(env.id);
                setOpen(false);
              }}
              sx={{ display: 'flex', width: '100%', cursor: 'pointer', alignItems: 'center', justifyContent: 'space-between', borderRadius: '4px', px: '0.625rem', py: '0.375rem', textAlign: 'left', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
            >
              <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{env.name}</Box>
              {activeEnvId === env.id && <Check size={ICON_SM} style={{ flexShrink: 0, color: 'var(--accent)' }} />}
            </ButtonBase>
          ))}

          <Box sx={{ my: '0.25rem', borderTop: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)' }} />

          {creating ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.25rem', px: '0.25rem', py: '0.25rem' }}>
              <TextInput
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreate();
                  if (e.key === 'Escape') setCreating(false);
                }}
                placeholder="环境名称..."
                sx={{ height: '1.75rem', minWidth: 0, flex: '1 1 0%', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--accent)', backgroundColor: '#222224', px: '0.5rem', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', outline: 'none' }}
              />
              <ButtonBase
                type="button"
                onClick={handleCreate}
                sx={{ height: '1.75rem', flexShrink: 0, cursor: 'pointer', borderRadius: '0.25rem', backgroundColor: 'var(--accent)', px: '0.5rem', fontSize: 'var(--fs-sm)', fontWeight: 500, color: '#1b1b1c' }}
              >
                添加
              </ButtonBase>
            </Box>
          ) : (
            <ButtonBase
              type="button"
              onClick={() => setCreating(true)}
              sx={{ display: 'flex', width: '100%', cursor: 'pointer', alignItems: 'center', gap: '0.375rem', borderRadius: '4px', px: '0.625rem', py: '0.375rem', textAlign: 'left', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
            >
              <BoxIcon size={ICON_SM} style={{ color: 'var(--text-secondary)' }} />
              <Box component="span">新建环境</Box>
              <Plus size={ICON_SM} style={{ marginLeft: 'auto', color: 'var(--text-muted)' }} />
            </ButtonBase>
          )}
        </Box>
      )}
    </Box>
  );
};

export const NotificationPopover: React.FC = () => {
  const open = useAppStore((s) => s.notificationPopoverOpen);
  const setOpen = useAppStore((s) => s.setNotificationPopoverOpen);
  const notifications = useAppStore((s) => s.notifications);
  const notificationsMuted = useAppStore((s) => s.notificationsMuted);
  const toggleNotificationsMuted = useAppStore((s) => s.toggleNotificationsMuted);
  const clearNotifications = useAppStore((s) => s.clearNotifications);

  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('[data-notification-trigger="true"]')) return;
      if (popRef.current && !popRef.current.contains(target)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open, setOpen]);

  if (!open) return null;

  return (
    <Box
      ref={popRef}
      sx={{ position: 'fixed', bottom: '38px', right: '0.75rem', zIndex: 50, display: 'flex', width: '340px', flexDirection: 'column', overflow: 'hidden', borderRadius: '8px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-strong)', backgroundColor: '#2c2c2e', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.55)' }}
    >
      <Box sx={{ display: 'flex', height: '38px', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', px: '0.875rem' }}>
        <Box component="span" sx={{ fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}>通知</Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
          {notifications.length > 0 && (
            <ButtonBase
              type="button"
              title="清空通知"
              onClick={clearNotifications}
              sx={{ cursor: 'pointer', borderRadius: '0.25rem', p: '0.25rem', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
            >
              <Trash2 size={ICON_SM} />
            </ButtonBase>
          )}
          <ButtonBase
            type="button"
            title={notificationsMuted ? '取消静音' : '静音通知'}
            onClick={toggleNotificationsMuted}
            sx={{ cursor: 'pointer', borderRadius: '0.25rem', p: '0.25rem', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
          >
            {notificationsMuted ? <BellOff size={ICON_SM} style={{ color: 'var(--warn-yellow)' }} /> : <Bell size={ICON_SM} />}
          </ButtonBase>
          <ButtonBase
            type="button"
            title="收起"
            onClick={() => setOpen(false)}
            sx={{ cursor: 'pointer', borderRadius: '0.25rem', p: '0.25rem', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
          >
            <ChevronDown size={ICON_SM} />
          </ButtonBase>
        </Box>
      </Box>

      <Scrollbar scrollX={false} defer={false} sx={{ display: 'flex', maxHeight: '260px', minHeight: '150px', flexDirection: 'column', p: '0.5rem' }}>
        {notifications.length === 0 ? (
          <Box sx={{ display: 'flex', flex: '1 1 0%', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.375rem', py: '2rem', fontSize: 'var(--fs-base)', color: 'var(--text-muted)' }}>
            <Bell size={ICON_LG} style={{ opacity: 0.4 }} />
            <Box component="span">暂无通知消息</Box>
          </Box>
        ) : (
          notifications.map((n) => (
            <Box
              key={n.id}
              sx={{ borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: 'transparent', px: '0.625rem', py: '0.5rem', '&:hover': { borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-hover)' } }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)', fontWeight: 500, color: 'var(--text-primary)' }}>{n.title}</Box>
                <Box component="span" sx={{ flexShrink: 0, fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>{n.time}</Box>
              </Box>
              <Box sx={{ mt: '0.125rem', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>{n.detail}</Box>
            </Box>
          ))
        )}
      </Scrollbar>
    </Box>
  );
};

export const TrafficPreviewGrid: React.FC = () => {
  const items = useAppStore((s) => s.items);
  const selectedId = useAppStore((s) => s.selectedId);
  const setSelectedIds = useAppStore((s) => s.setSelectedIds);
  const selectRecord = useAppStore((s) => s.selectRecord);

  if (items.length === 0) {
    return (
      <Box sx={{ display: 'flex', height: '100%', width: '100%', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-panel)', fontSize: 'var(--fs-lg)', color: 'var(--text-muted)' }}>
        暂无捕获记录
      </Box>
    );
  }

  return (
    <Scrollbar scrollX={false} defer={false} sx={{ height: '100%', width: '100%', backgroundColor: 'var(--bg-panel)', p: '0.75rem' }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: '0.625rem' }}>
        {items.map((row) => {
          const isSelected = row.id === selectedId;
          return (
            <Box
              key={row.id}
              onClick={() => {
                setSelectedIds([row.id]);
                void selectRecord(row.id);
              }}
              onDoubleClick={() => void selectRecord(row.id, true)}
              sx={[{ display: 'flex', cursor: 'pointer', flexDirection: 'column', gap: '0.375rem', borderRadius: '6px', border: '1px solid var(--border-subtle)', p: '0.625rem', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms' }, isSelected ? { borderColor: 'var(--accent)', backgroundColor: 'var(--accent-soft)' } : { borderColor: 'var(--border-subtle)', backgroundColor: '#252527', '&:hover': { borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-hover)' } }]}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                  <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>#{row.sequence}</Box>
                  <MediaIcon category={row.mediaCategory} />
                  <MethodText method={row.method} />
                </Box>
                <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', fontSize: 'var(--fs-sm)', fontWeight: 500, color: statusColor(row.statusCode) }}>
                  {row.statusCode || ''}
                </Box>
              </Box>
              <Box sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)', fontWeight: 500, color: 'var(--text-primary)' }} title={row.url}>
                {row.host}
              </Box>
              <Box sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }} title={row.path}>
                {row.path || '/'}
              </Box>
              <Box sx={{ mt: '0.125rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>
                <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.appName || '未知应用'}</Box>
                <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                  {[formatDuration(row.durationMs), formatBytes(row.totalSize)].filter(Boolean).join(' · ')}
                </Box>
              </Box>
            </Box>
          );
        })}
      </Box>
    </Scrollbar>
  );
};
