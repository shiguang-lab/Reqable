import { ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import { TextArea, TextInput } from '../ui/input';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Bug, Columns2, Gauge, Plane, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { api } from '../../services/api';
import { parseGatewayHostPortFromUrl, useAppStore } from '../../store/appStore';
import type { GatewayRule } from '../../types/models';
import { Checkbox, AskableModal, AskableModalActionButton, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Scrollbar,
} from '../ui';

const TABS: { id: 'breakpoint' | 'gateway' | 'mirror' | 'throttle' | 'proxy_chain'; label: string; icon: React.ReactNode }[] = [
  { id: 'breakpoint', label: '断点', icon: <Bug size={ICON_SM} /> },
  { id: 'gateway', label: '网关 / 访问控制', icon: <ShieldCheck size={ICON_SM} /> },
  { id: 'mirror', label: '镜像', icon: <Columns2 size={ICON_SM} /> },
  { id: 'throttle', label: '网络限制', icon: <Gauge size={ICON_SM} /> },
  { id: 'proxy_chain', label: '二级代理', icon: <Plane size={ICON_SM} /> },
];

export const InterceptionModal: React.FC = () => {
  const activeTab = useAppStore((s) => s.interceptionModalTab);
  const setActiveTab = useAppStore((s) => s.setInterceptionModalTab);
  const config = useAppStore((s) => s.interceptionConfig);
  const saveConfig = useAppStore((s) => s.saveInterceptionConfig);
  const pendingBreakpoints = useAppStore((s) => s.pendingBreakpoints);
  const resolveBreakpoint = useAppStore((s) => s.resolveBreakpoint);
  const prefs = useAppStore((s) => s.prefs);
  const setSecondaryProxy = useAppStore((s) => s.setSecondaryProxy);
  const showToast = useAppStore((s) => s.showToast);
  const openGatewayManager = useAppStore((s) => s.openGatewayManager);
  const openMirrorManager = useAppStore((s) => s.openMirrorManager);

  // New rule inputs
  const [bpUrl, setBpUrl] = useState('*');
  const [bpReq, setBpReq] = useState(true);
  const [bpResp, setBpResp] = useState(false);

  const [gwUrl, setGwUrl] = useState('');
  const [gwAction, setGwAction] = useState<'block' | 'allow'>('block');

  const [latencyMs, setLatencyMs] = useState(String(config.throttling.latencyMs));
  const [downKbps, setDownKbps] = useState(String(config.throttling.downloadKbps));
  const [upKbps, setUpKbps] = useState(String(config.throttling.uploadKbps));

  const [secProxy, setSecProxy] = useState(prefs.secondaryProxyUrl ?? '');
  const [secRules, setSecRules] = useState(prefs.secondaryProxyRules ?? []);
  const [rulePattern, setRulePattern] = useState('');
  const [ruleUrl, setRuleUrl] = useState('');

  // Active Breakpoint hit draft
  const firstHit = pendingBreakpoints[0] ?? null;
  const [hitMethod, setHitMethod] = useState('');
  const [hitUrl, setHitUrl] = useState('');
  const [hitStatus, setHitStatus] = useState('');
  const [hitBody, setHitBody] = useState('');

  useEffect(() => {
    setLatencyMs(String(config.throttling.latencyMs));
    setDownKbps(String(config.throttling.downloadKbps));
    setUpKbps(String(config.throttling.uploadKbps));
  }, [config.throttling]);

  useEffect(() => {
    setSecProxy(prefs.secondaryProxyUrl ?? '');
    setSecRules(prefs.secondaryProxyRules ?? []);
  }, [prefs.secondaryProxyUrl, prefs.secondaryProxyRules, activeTab]);

  useEffect(() => {
    if (!firstHit) return;
    setHitMethod(firstHit.method);
    setHitUrl(firstHit.url);
    setHitStatus(firstHit.statusCode ? String(firstHit.statusCode) : '');
    setHitBody(firstHit.body ?? '');
  }, [firstHit?.hitId]);

  const open = activeTab !== null;
  const currentTab = activeTab ?? 'breakpoint';

  return (
    <AskableModal
      open={open}
      onOpenChange={(v) => !v && setActiveTab(null)}
      title="流量控制与拦截规则"
      width={660}
      height={520}
      bodySx={{ p: 0 }}
      footerLeft={
        pendingBreakpoints.length > 0 ? (
          <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--warn-yellow)' }}>
            当前有 {pendingBreakpoints.length} 个请求正在断点暂停
          </Box>
        ) : undefined
      }
      footerRight={
        <AskableModalActionButton onClick={() => setActiveTab(null)}>关闭</AskableModalActionButton>
      }
    >
      {/* Top Tabs */}
      <Box sx={{ display: 'flex', flexShrink: 0, alignItems: 'center', gap: '0.25rem', borderBottom: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: '#2a2a2c', px: '0.75rem', py: '0.375rem' }}>
        {TABS.map((tab) => {
          const active = currentTab === tab.id;
          return (
            <ButtonBase
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              sx={[{ display: 'inline-flex', cursor: 'pointer', alignItems: 'center', gap: '0.375rem', borderRadius: '5px', px: '0.625rem', py: '0.375rem', fontSize: 'var(--fs-base)', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms' }, active ? { backgroundColor: '#3c3c3f', fontWeight: 500, color: 'var(--accent)' } : { color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }]}
            >
              {tab.icon}
              <Box component="span">{tab.label}</Box>
              {tab.id === 'breakpoint' && pendingBreakpoints.length > 0 && (
                <Box component="span" sx={{ borderRadius: '9999px', backgroundColor: 'var(--warn-yellow)', px: '0.375rem', fontSize: 'var(--fs-xs)', fontWeight: 700, color: '#1b1b1c' }}>
                  {pendingBreakpoints.length}
                </Box>
              )}
            </ButtonBase>
          );
        })}
      </Box>

      <Scrollbar scrollX={false} defer={false} sx={{ display: 'flex', flex: '1 1 0%', flexDirection: 'column', gap: '0.75rem', p: '1rem' }}>
        {currentTab === 'breakpoint' && (
          <>
            {firstHit && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.625rem', borderRadius: '6px', border: '1px solid var(--border-subtle)', borderColor: 'var(--warn-yellow)', backgroundColor: '#282620', p: '0.75rem' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--fs-base)', fontWeight: 500, color: 'var(--warn-yellow)' }}>
                    {firstHit.stage === 'request' ? <ArrowUpRight size={ICON_SM} /> : <ArrowDownLeft size={ICON_SM} />}
                    <Box component="span">
                      断点命中（{firstHit.stage === 'request' ? '请求阶段' : '响应阶段'}）— {firstHit.ruleName || '未命名规则'}
                    </Box>
                  </Box>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <ButtonBase
                      type="button"
                      onClick={() => void resolveBreakpoint({ hitId: firstHit.hitId, action: 'abort' })}
                      sx={{ cursor: 'pointer', borderRadius: '0.25rem', backgroundColor: '#4a2626', px: '0.625rem', py: '0.25rem', fontSize: 'var(--fs-base)', color: '#fca5a5', '&:hover': { filter: 'brightness(110%)' } }}
                    >
                      中止
                    </ButtonBase>
                    <ButtonBase
                      type="button"
                      onClick={() =>
                        void resolveBreakpoint({
                          hitId: firstHit.hitId,
                          action: 'continue',
                          method: hitMethod,
                          url: hitUrl,
                          statusCode: Number(hitStatus) || undefined,
                          headers: firstHit.headers,
                          body: hitBody,
                        })
                      }
                      sx={{ cursor: 'pointer', borderRadius: '0.25rem', backgroundColor: 'var(--askable-green)', px: '0.75rem', py: '0.25rem', fontSize: 'var(--fs-base)', fontWeight: 500, color: '#1b1b1c', '&:hover': { filter: 'brightness(110%)' } }}
                    >
                      放行继续
                    </ButtonBase>
                  </Box>
                </Box>
                {firstHit.stage === 'request' ? (
                  <Box sx={{ display: 'flex', gap: '0.5rem' }}>
                    <TextInput
                      value={hitMethod}
                      onChange={(e) => setHitMethod(e.target.value)}
                      sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '1.75rem', width: '76px', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: '#464648', backgroundColor: '#212122', px: '0.5rem', fontSize: 'var(--fs-base)', color: '#ffffff', outline: 'none' }}
                    />
                    <TextInput
                      value={hitUrl}
                      onChange={(e) => setHitUrl(e.target.value)}
                      sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '1.75rem', flex: '1 1 0%', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: '#464648', backgroundColor: '#212122', px: '0.5rem', fontSize: 'var(--fs-base)', color: '#ffffff', outline: 'none' }}
                    />
                  </Box>
                ) : (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>状态码:</Box>
                    <TextInput
                      value={hitStatus}
                      onChange={(e) => setHitStatus(e.target.value)}
                      sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '1.75rem', width: '76px', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: '#464648', backgroundColor: '#212122', px: '0.5rem', fontSize: 'var(--fs-base)', color: '#ffffff', outline: 'none' }}
                    />
                    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>{firstHit.url}</Box>
                  </Box>
                )}
                <TextArea
                  value={hitBody}
                  onChange={(e) => setHitBody(e.target.value)}
                  rows={5}
                  placeholder="请求/响应 Body"
                  sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', width: '100%', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: '#464648', backgroundColor: '#1e1e20', p: '0.5rem', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', outline: 'none' }}
                />
              </Box>
            )}

            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <Box sx={{ display: 'flex', cursor: 'pointer', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--fs-lg)', color: 'var(--text-primary)', ml: '-5px' }}>
                <Checkbox
                  checked={config.breakpointEnabled}
                  onCheckedChange={(v) =>
                    void saveConfig({ ...config, breakpointEnabled: Boolean(v) })
                  }
                />
                <Box component="span">启用全局断点拦截</Box>
              </Box>
            </Box>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-subtle)', borderColor: '#454547', backgroundColor: '#252527', p: '0.5rem', ml: '-5px' }}>
              <TextInput
                value={bpUrl}
                onChange={(e) => setBpUrl(e.target.value)}
                placeholder="匹配 URL 通配符，如 https://api.example.com/*"
                sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '1.75rem', minWidth: 0, flex: '1 1 0%', backgroundColor: 'transparent', px: '0.5rem', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', outline: 'none' }}
              />
              <Box sx={{ display: 'flex', cursor: 'pointer', alignItems: 'center', gap: '0.25rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
                <Checkbox checked={bpReq} onCheckedChange={(v) => setBpReq(Boolean(v))} />
                请求
              </Box>
              <Box sx={{ display: 'flex', cursor: 'pointer', alignItems: 'center', gap: '0.25rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
                <Checkbox checked={bpResp} onCheckedChange={(v) => setBpResp(Boolean(v))} />
                响应
              </Box>
              <ButtonBase
                type="button"
                onClick={() => {
                  if (!bpUrl.trim()) return;
                  void saveConfig({
                    ...config,
                    breakpointEnabled: true,
                    breakpointRules: [
                      ...config.breakpointRules,
                      {
                        id: `bp_${Date.now()}`,
                        name: bpUrl.trim(),
                        enabled: true,
                        url: bpUrl.trim(),
                        wildcard: true,
                        onRequest: bpReq,
                        onResponse: bpResp,
                      },
                    ],
                  });
                  setBpUrl('');
                }}
                sx={{ display: 'inline-flex', height: '1.75rem', cursor: 'pointer', alignItems: 'center', gap: '0.25rem', borderRadius: '0.25rem', backgroundColor: 'var(--accent)', px: '0.625rem', fontSize: 'var(--fs-base)', fontWeight: 500, color: '#ffffff' }}
              >
                <Plus size={ICON_SM} />
                添加
              </ButtonBase>
            </Box>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
              {config.breakpointRules.length === 0 ? (
                <Box sx={{ py: '1.5rem', textAlign: 'center', fontSize: 'var(--fs-base)', color: 'var(--text-muted)' }}>暂无断点规则</Box>
              ) : (
                config.breakpointRules.map((r) => (
                  <Box
                    key={r.id}
                    sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: '#424244', backgroundColor: '#29292b', px: '0.75rem', py: '0.5rem' }}
                  >
                    <Box sx={{ display: 'flex', minWidth: 0, flex: '1 1 0%', cursor: 'pointer', alignItems: 'center', gap: '0.5rem', ml: '-5px' }}>
                      <Checkbox
                        checked={r.enabled}
                        onCheckedChange={(v) =>
                          void saveConfig({
                            ...config,
                            breakpointRules: config.breakpointRules.map((x) =>
                              x.id === r.id ? { ...x, enabled: Boolean(v) } : x
                            ),
                          })
                        }
                      />
                      <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}>{r.url}</Box>
                      <Box component="span" sx={{ flexShrink: 0, borderRadius: '0.25rem', backgroundColor: '#3a3a3d', px: '0.375rem', py: '0.125rem', fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)' }}>
                        {[r.onRequest && '请求', r.onResponse && '响应'].filter(Boolean).join('+')}
                      </Box>
                    </Box>
                    <ButtonBase
                      type="button"
                      onClick={() =>
                        void saveConfig({
                          ...config,
                          breakpointRules: config.breakpointRules.filter((x) => x.id !== r.id),
                        })
                      }
                      sx={{ cursor: 'pointer', p: '0.25rem', color: 'var(--text-muted)', '&:hover': { color: 'var(--danger-red)' } }}
                    >
                      <Trash2 size={ICON_SM} />
                    </ButtonBase>
                  </Box>
                ))
              )}
            </Box>
          </>
        )}

        {currentTab === 'gateway' && (
          <>
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.5rem',
                ml: '-5px',
              }}
            >
              <Box
                sx={{
                  display: 'flex',
                  cursor: 'pointer',
                  alignItems: 'center',
                  gap: '0.5rem',
                  fontSize: 'var(--fs-lg)',
                  color: 'var(--text-primary)',
                }}
              >
                <Checkbox
                  checked={config.gatewayEnabled}
                  onCheckedChange={(v) => void saveConfig({ ...config, gatewayEnabled: Boolean(v) })}
                />
                <Box component="span">启用网关与访问控制规则</Box>
              </Box>
              <ButtonBase
                type="button"
                onClick={() => openGatewayManager()}
                sx={{
                  height: '1.75rem',
                  cursor: 'pointer',
                  borderRadius: '0.25rem',
                  border: '1px solid #454547',
                  backgroundColor: '#2d2d30',
                  px: '0.625rem',
                  fontSize: 'var(--fs-base)',
                  color: 'var(--text-primary)',
                  '&:hover': { backgroundColor: 'var(--bg-hover)' },
                }}
              >
                管理规则
              </ButtonBase>
            </Box>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-subtle)', borderColor: '#454547', backgroundColor: '#252527', p: '0.5rem', ml: '-5px' }}>
              <TextInput
                value={gwUrl}
                onChange={(e) => setGwUrl(e.target.value)}
                placeholder="匹配 URL 通配符，如 *analytics* 或 https://example.com/*"
                sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '1.75rem', minWidth: 0, flex: '1 1 0%', backgroundColor: 'transparent', px: '0.5rem', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', outline: 'none' }}
              />
              <Select value={gwAction} onValueChange={(v) => setGwAction(v as 'block' | 'allow')}>
                <SelectTrigger
                  sx={{ height: '1.75rem', width: 'auto', flexShrink: 0, borderRadius: '0.25rem', borderColor: '#454547', backgroundColor: '#2d2d30', fontSize: 'var(--fs-base)' }}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="block">拦截 (403)</SelectItem>
                  <SelectItem value="allow">放行</SelectItem>
                </SelectContent>
              </Select>
              <ButtonBase
                type="button"
                onClick={() => {
                  if (!gwUrl.trim()) return;
                  const pattern = gwUrl.trim();
                  const { host, port } = parseGatewayHostPortFromUrl(pattern);
                  const rule: GatewayRule = {
                    id: `gw_${Date.now()}`,
                    name: pattern,
                    enabled: true,
                    layer: 'L7',
                    matchType: 'domain',
                    action: gwAction,
                    entries: host
                      ? [{ enabled: true, host, port }]
                      : [{ enabled: true, host: pattern, port: '' }],
                    url: pattern,
                    wildcard: true,
                  };
                  void saveConfig({
                    ...config,
                    gatewayEnabled: true,
                    gatewayRules: [...config.gatewayRules, rule],
                  });
                  setGwUrl('');
                }}
                sx={{ display: 'inline-flex', height: '1.75rem', cursor: 'pointer', alignItems: 'center', gap: '0.25rem', borderRadius: '0.25rem', backgroundColor: 'var(--accent)', px: '0.625rem', fontSize: 'var(--fs-base)', fontWeight: 500, color: '#ffffff' }}
              >
                <Plus size={ICON_SM} />
                添加
              </ButtonBase>
            </Box>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
              {config.gatewayRules.length === 0 ? (
                <Box sx={{ py: '1.5rem', textAlign: 'center', fontSize: 'var(--fs-base)', color: 'var(--text-muted)' }}>暂无网关规则</Box>
              ) : (
                config.gatewayRules.map((r) => (
                  <Box
                    key={r.id}
                    sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: '#424244', backgroundColor: '#29292b', px: '0.75rem', py: '0.5rem' }}
                  >
                    <Box sx={{ display: 'flex', minWidth: 0, flex: '1 1 0%', cursor: 'pointer', alignItems: 'center', gap: '0.5rem', ml: '-5px' }}>
                      <Checkbox
                        checked={r.enabled}
                        onCheckedChange={(v) =>
                          void saveConfig({
                            ...config,
                            gatewayRules: config.gatewayRules.map((x) =>
                              x.id === r.id ? { ...x, enabled: Boolean(v) } : x
                            ),
                          })
                        }
                      />
                      <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}>{r.url}</Box>
                      <Box component="span"
                        sx={[
                          {
                            flexShrink: 0,
                            borderRadius: '4px',
                            padding: '2px 6px',
                            fontSize: 'var(--fs-xs)',
                          },
                          r.action === 'block'
                            ? { backgroundColor: 'rgba(239, 68, 68, 0.2)', color: '#fca5a5' }
                            : { backgroundColor: 'rgba(16, 185, 129, 0.2)', color: '#6ee7b7' },
                        ]}
                      >
                        {r.action === 'block' ? '拦截' : '放行'}
                      </Box>
                    </Box>
                    <ButtonBase
                      type="button"
                      onClick={() =>
                        void saveConfig({
                          ...config,
                          gatewayRules: config.gatewayRules.filter((x) => x.id !== r.id),
                        })
                      }
                      sx={{ cursor: 'pointer', p: '0.25rem', color: 'var(--text-muted)', '&:hover': { color: 'var(--danger-red)' } }}
                    >
                      <Trash2 size={ICON_SM} />
                    </ButtonBase>
                  </Box>
                ))
              )}
            </Box>
          </>
        )}

        {currentTab === 'mirror' && (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              ml: '-5px',
            }}
          >
            <Box
              sx={{
                display: 'flex',
                cursor: 'pointer',
                alignItems: 'center',
                gap: '0.5rem',
                fontSize: 'var(--fs-lg)',
                color: 'var(--text-primary)',
              }}
            >
              <Checkbox
                checked={config.mirrorEnabled}
                onCheckedChange={(v) => void saveConfig({ ...config, mirrorEnabled: Boolean(v) })}
              />
              <Box component="span">启用镜像</Box>
            </Box>
            <ButtonBase
              type="button"
              onClick={() => openMirrorManager()}
              sx={{
                height: '1.75rem',
                cursor: 'pointer',
                borderRadius: '0.25rem',
                border: '1px solid #454547',
                backgroundColor: '#2d2d30',
                px: '0.625rem',
                fontSize: 'var(--fs-base)',
                color: 'var(--text-primary)',
                '&:hover': { backgroundColor: 'var(--bg-hover)' },
              }}
            >
              管理规则
            </ButtonBase>
          </Box>
        )}

        {currentTab === 'throttle' && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <Box sx={{ display: 'flex', cursor: 'pointer', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--fs-lg)', color: 'var(--text-primary)', ml: '-5px' }}>
              <Checkbox
                checked={config.throttling.enabled}
                onCheckedChange={(v) =>
                  void saveConfig({
                    ...config,
                    throttling: { ...config.throttling, enabled: Boolean(v) },
                  })
                }
              />
              <Box component="span">启用弱网限速模拟</Box>
            </Box>

            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {[
                { label: '弱网 3G (300ms / 96KB/s)', lat: 300, down: 96, up: 48 },
                { label: '慢速 4G (100ms / 512KB/s)', lat: 100, down: 512, up: 256 },
                { label: '高延迟 (1500ms)', lat: 1500, down: 0, up: 0 },
              ].map((p) => (
                <ButtonBase
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setLatencyMs(String(p.lat));
                    setDownKbps(String(p.down));
                    setUpKbps(String(p.up));
                    void saveConfig({
                      ...config,
                      throttling: {
                        enabled: true,
                        latencyMs: p.lat,
                        downloadKbps: p.down,
                        uploadKbps: p.up,
                      },
                    });
                    showToast(`已应用弱网预设：${p.label}`);
                  }}
                  sx={{ cursor: 'pointer', borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: '#464648', backgroundColor: '#2a2a2d', px: '0.625rem', py: '0.375rem', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', '&:hover': { borderColor: 'var(--accent)' } }}
                >
                  {p.label}
                </ButtonBase>
              ))}
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.75rem' }}>
              <Box>
                <Box sx={{ mb: '0.25rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>额外延迟 (ms)</Box>
                <TextInput
                  value={latencyMs}
                  onChange={(e) => setLatencyMs(e.target.value.replace(/[^0-9]/g, ''))}
                  sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '2rem', width: '100%', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: '#464648', backgroundColor: '#232325', px: '0.625rem', fontSize: 'var(--fs-base)', color: '#ffffff', outline: 'none' }}
                />
              </Box>
              <Box>
                <Box sx={{ mb: '0.25rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>下行限速 (KB/s, 0=不限)</Box>
                <TextInput
                  value={downKbps}
                  onChange={(e) => setDownKbps(e.target.value.replace(/[^0-9]/g, ''))}
                  sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '2rem', width: '100%', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: '#464648', backgroundColor: '#232325', px: '0.625rem', fontSize: 'var(--fs-base)', color: '#ffffff', outline: 'none' }}
                />
              </Box>
              <Box>
                <Box sx={{ mb: '0.25rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>上行限速 (KB/s, 0=不限)</Box>
                <TextInput
                  value={upKbps}
                  onChange={(e) => setUpKbps(e.target.value.replace(/[^0-9]/g, ''))}
                  sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '2rem', width: '100%', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: '#464648', backgroundColor: '#232325', px: '0.625rem', fontSize: 'var(--fs-base)', color: '#ffffff', outline: 'none' }}
                />
              </Box>
            </Box>

            <Box>
              <ButtonBase
                type="button"
                onClick={() => {
                  void saveConfig({
                    ...config,
                    throttling: {
                      enabled: true,
                      latencyMs: Number(latencyMs) || 0,
                      downloadKbps: Number(downKbps) || 0,
                      uploadKbps: Number(upKbps) || 0,
                    },
                  });
                  showToast('网络限制参数已保存并生效');
                }}
                sx={{ cursor: 'pointer', borderRadius: '5px', backgroundColor: 'var(--accent)', px: '0.875rem', py: '0.375rem', fontSize: 'var(--fs-base)', fontWeight: 500, color: '#ffffff' }}
              >
                应用网络限制
              </ButtonBase>
            </Box>
          </Box>
        )}

        {currentTab === 'proxy_chain' && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
              默认上游代理用于所有未单独匹配的请求。也可以按主机添加规则，例如 *.example.com。留空保存即可关闭默认上游。
            </Box>
            <TextInput
              value={secProxy}
              onChange={(e) => setSecProxy(e.target.value)}
              placeholder="例如 http://127.0.0.1:7890 或 socks5://127.0.0.1:1080"
              sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '2.25rem', borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: '#464648', backgroundColor: '#232325', px: '0.75rem', fontSize: 'var(--fs-base)', color: '#ffffff', outline: 'none', '&:focus': { borderColor: 'var(--accent)' } }}
            />
            <Box sx={{ display: 'flex', gap: '0.5rem' }}>
              <ButtonBase
                type="button"
                onClick={() => void setSecondaryProxy(secProxy)}
                sx={{ cursor: 'pointer', borderRadius: '5px', backgroundColor: 'var(--accent)', px: '0.875rem', py: '0.375rem', fontSize: 'var(--fs-base)', fontWeight: 500, color: '#ffffff' }}
              >
                保存并应用
              </ButtonBase>
              {prefs.secondaryProxyUrl && (
                <ButtonBase
                  type="button"
                  onClick={() => {
                    setSecProxy('');
                    void setSecondaryProxy('');
                  }}
                  sx={{ cursor: 'pointer', borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: '#464648', px: '0.75rem', py: '0.375rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)', '&:hover': { color: '#ffffff' } }}
                >
                  清除二级代理
                </ButtonBase>
              )}
            </Box>
            {secRules.map((rule) => (
              <Box key={rule.id} sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Checkbox
                  checked={rule.enabled}
                  onCheckedChange={(checked) => {
                    const next = secRules.map((item) => item.id === rule.id ? { ...item, enabled: checked } : item);
                    setSecRules(next);
                    void api.setSecondaryProxyRules(next).then((saved) => {
                      setSecRules(saved);
                      void api.getPrefs().then((prefsSaved) => useAppStore.setState({ prefs: prefsSaved }));
                    }).catch((err: Error) => showToast(err.message));
                  }}
                />
                <Box sx={{ flex: 1, minWidth: 0, fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-sm)', color: 'var(--text-primary)' }}>
                  {(rule.pattern || '*')} → {rule.url}
                </Box>
                <ButtonBase
                  type="button"
                  onClick={() => {
                    const next = secRules.filter((item) => item.id !== rule.id);
                    void api.setSecondaryProxyRules(next).then((saved) => {
                      setSecRules(saved);
                      void api.getPrefs().then((prefsSaved) => useAppStore.setState({ prefs: prefsSaved }));
                    }).catch((err: Error) => showToast(err.message));
                  }}
                  sx={{ color: 'var(--text-secondary)', fontSize: 'var(--fs-sm)' }}
                >
                  删除
                </ButtonBase>
              </Box>
            ))}
            <TextInput
              value={rulePattern}
              onChange={(e) => setRulePattern(e.target.value)}
              placeholder="主机匹配，例如 *.example.com，留空表示全部"
              sx={{ fontFamily: 'var(--font-mono)', height: '2.25rem', borderRadius: '5px', border: '1px solid #464648', backgroundColor: '#232325', px: '0.75rem', fontSize: 'var(--fs-base)', color: '#ffffff', outline: 'none' }}
            />
            <TextInput
              value={ruleUrl}
              onChange={(e) => setRuleUrl(e.target.value)}
              placeholder="该规则的上游代理地址"
              sx={{ fontFamily: 'var(--font-mono)', height: '2.25rem', borderRadius: '5px', border: '1px solid #464648', backgroundColor: '#232325', px: '0.75rem', fontSize: 'var(--fs-base)', color: '#ffffff', outline: 'none' }}
            />
            <ButtonBase
              type="button"
              onClick={() => {
                const next = [...secRules, { id: '', name: rulePattern || '默认', enabled: true, pattern: rulePattern, url: ruleUrl }];
                void api.setSecondaryProxyRules(next).then((saved) => {
                  setSecRules(saved);
                  setRulePattern('');
                  setRuleUrl('');
                  void api.getPrefs().then((prefsSaved) => useAppStore.setState({ prefs: prefsSaved }));
                  showToast('二级代理规则已保存');
                }).catch((err: Error) => showToast(err.message || '保存失败'));
              }}
              sx={{ alignSelf: 'flex-start', cursor: 'pointer', borderRadius: '5px', border: '1px solid #464648', px: '0.75rem', py: '0.375rem', fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}
            >
              添加规则
            </ButtonBase>
          </Box>
        )}
      </Scrollbar>
    </AskableModal>
  );
};
