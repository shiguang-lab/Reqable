import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { Monitor, Moon, RotateCcw, Sun, Trash2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { appIdentityRows } from '../../lib/appIdentity';
import { applyThemeTokens, parseEntitlementError, useAppStore } from '../../store/appStore';
import { UpgradeModal } from './UpgradeModal';
import type { AppPrefs } from '../../types/models';
import {
  AskableModal,
  AskableModalActionButton,
  Checkbox,
  Scrollbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from '../ui';

const ACCENT_SWATCHES: Array<{ name: string; color: string }> = [
  { name: '默认', color: '#EAB242' },
  { name: '浅绿', color: '#6BBF59' },
  { name: '深绿', color: '#228B22' },
  { name: '橄榄', color: '#808000' },
  { name: '青色', color: '#14B8A6' },
  { name: '蓝色', color: '#2196F3' },
  { name: '靛蓝', color: '#6366F1' },
  { name: '金黄', color: '#FACC15' },
  { name: '橙色', color: '#F97316' },
  { name: '珊瑚', color: '#FB7185' },
  { name: '琥珀', color: '#D97706' },
  { name: '紫色', color: '#9333EA' },
  { name: '粉红', color: '#EC4899' },
  { name: '酒红', color: '#991B1B' },
  { name: '红色', color: '#EF4444' },
  { name: '灰色', color: '#9CA3AF' },
];

const CODE_THEMES = ['Atom One', 'Monokai', 'Dracula', 'GitHub Dark', 'Solarized Dark', 'Xcode'];
const UI_SCALES = [80, 90, 100, 110, 125, 150];

const SectionRow: React.FC<{
  title: string;
  subtitle: string;
  last?: boolean;
  children: React.ReactNode;
}> = ({ title, subtitle, last, children }) => (
  <Box
    sx={{
      display: 'flex',
      gap: '32px',
      px: '28px',
      py: '22px',
      borderBottomWidth: last ? 0 : '0.5px',
      borderBottomStyle: 'solid',
      borderColor: 'var(--border-subtle)',
    }}
  >
    <Box sx={{ width: 180, flexShrink: 0 }}>
      <Box sx={{ fontSize: 'var(--fs-2xl)', fontWeight: 500, color: 'var(--text-primary)' }}>
        {title}
      </Box>
      <Box
        sx={{
          mt: '6px',
          fontSize: 'var(--fs-sm)',
          color: 'var(--text-secondary)',
          lineHeight: 1.5,
        }}
      >
        {subtitle}
      </Box>
    </Box>
    <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {children}
    </Box>
  </Box>
);

const ToggleSettingRow: React.FC<{
  title: string;
  desc: React.ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}> = ({ title, desc, checked, onCheckedChange }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '24px' }}>
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Box sx={{ fontSize: 'var(--fs-xl)', fontWeight: 500, color: 'var(--text-primary)' }}>
        {title}
      </Box>
      <Box
        sx={{
          mt: '4px',
          fontSize: 'var(--fs-sm)',
          color: 'var(--text-secondary)',
          lineHeight: 1.5,
        }}
      >
        {desc}
      </Box>
    </Box>
    <Switch checked={checked} onCheckedChange={onCheckedChange} />
  </Box>
);

const underlineSelectTriggerSx = {
  height: '28px',
  minWidth: '120px',
  width: 'fit-content',
  border: 'none',
  borderBottom: '1px solid var(--border-strong)',
  borderRadius: 0,
  backgroundColor: 'transparent',
  px: '2px',
  fontSize: 'var(--fs-base)',
  color: 'var(--text-primary)',
  '&:hover': { backgroundColor: 'transparent', borderBottomColor: 'var(--text-secondary)' },
} as const;

export const SettingsWindow: React.FC = () => {
  const [prefs, setPrefs] = useState<AppPrefs>(() => useAppStore.getState().prefs);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [appInfo, setAppInfo] = useState({ version: '1.0.0', build: '1', arch: '', os: '' });

  const flashToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 2200);
  };

  useEffect(() => {
    let active = true;
    void useAppStore.getState().refreshEntitlementSnapshot();
    const offEntitlement = api.onEvent('entitlement:updated', () => {
      void useAppStore.getState().refreshEntitlementSnapshot();
    });
    void api.getAppInfo().then((info) => {
      if (!active || !info) return;
      setAppInfo({ version: info.version, build: info.build, arch: info.arch, os: info.os });
    }).catch(() => {});
    void api
      .getPrefs()
      .then((loaded) => {
        if (!active || !loaded) return;
        setPrefs(loaded);
        applyThemeTokens(loaded);
      })
      .catch(() => {});

    const off = api.onEvent('prefs:updated', (next: AppPrefs) => {
      if (!active || !next) return;
      setPrefs(next);
      applyThemeTokens(next);
    });
    return () => {
      active = false;
      off();
      offEntitlement();
    };
  }, []);

  const entitlementSnapshot = useAppStore((s) => s.entitlementSnapshot);
  const maskingAvailable = Boolean(entitlementSnapshot.features?.['privacy.data_masking']);

  const patchPrefs = async (patch: Partial<AppPrefs>) => {
    const previous = prefs;
    const next: AppPrefs = { ...prefs, ...patch };
    setPrefs(next);
    applyThemeTokens(next);
    try {
      const saved = await api.updatePrefs(next);
      setPrefs(saved);
      applyThemeTokens(saved);
    } catch (err) {
      setPrefs(previous);
      applyThemeTokens(previous);
      const message = String((err as Error)?.message || err || '保存设置失败');
      const prompt = parseEntitlementError(message);
      if (prompt) {
        useAppStore.getState().openUpgradePrompt(prompt);
        return;
      }
      flashToast(message);
    }
  };

  const handleClearCache = async () => {
    setConfirmClearOpen(false);
    try {
      await api.clearAllCache();
      flashToast('已清除全部缓存与历史记录');
    } catch {
      flashToast('清除缓存失败');
    }
  };

  const handleResetApp = async () => {
    setConfirmResetOpen(false);
    try {
      const defaults = await api.resetPrefs();
      setPrefs(defaults);
      applyThemeTokens(defaults);
      flashToast('已重置应用设置');
    } catch {
      flashToast('重置失败');
    }
  };

  const themeLabel =
    prefs.themeMode === 'system' ? '跟随系统' : prefs.themeMode === 'light' ? '浅色' : '暗色';
  const activeSwatch = ACCENT_SWATCHES.find(
    (s) => s.color.toLowerCase() === (prefs.accentColor || '').toLowerCase()
  );

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        width: '100vw',
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
        overflow: 'hidden',
      }}
    >
      {/* Native Window Title Bar */}
      <Box
        sx={{
          height: '30px',
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderBottomWidth: '0.5px',
          borderBottomStyle: 'solid',
          borderColor: 'var(--border-subtle)',
          backgroundColor: 'var(--bg-sidebar)',
          fontSize: 'var(--fs-base)',
          fontWeight: 500,
          color: 'var(--text-primary)',
          userSelect: 'none',
          WebkitAppRegion: 'drag',
        }}
        style={{ ['--wails-draggable' as string]: 'drag' }}
      >
        设置
      </Box>

      {/* Scrollable Settings Body */}
      <Scrollbar scrollX={false} defer={false} sx={{ flex: 1, minHeight: 0 }}>
        {/* 1. 主题 */}
        <SectionRow title="主题" subtitle="自定义您的应用主题">
          {/* 外观 */}
          <Box>
            <Box sx={{ fontSize: 'var(--fs-xl)', fontWeight: 500, color: 'var(--text-primary)' }}>
              外观
            </Box>
            <Box sx={{ mt: '2px', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
              {themeLabel}
            </Box>
            <Box sx={{ mt: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              {(
                [
                  { id: 'system', label: '跟随系统', icon: <Monitor size={18} /> },
                  { id: 'light', label: '浅色', icon: <Sun size={18} /> },
                  { id: 'dark', label: '暗色', icon: <Moon size={18} /> },
                ] as const
              ).map((item) => {
                const selected = (prefs.themeMode || 'dark') === item.id;
                return (
                  <ButtonBase
                    key={item.id}
                    type="button"
                    title={item.label}
                    onClick={() => void patchPrefs({ themeMode: item.id })}
                    sx={{
                      width: 38,
                      height: 38,
                      borderRadius: '6px',
                      backgroundColor: selected ? 'var(--bg-hover)' : 'transparent',
                      color: selected ? 'var(--accent)' : 'var(--text-secondary)',
                      '&:hover': { backgroundColor: 'var(--bg-hover)', color: selected ? 'var(--accent)' : 'var(--text-primary)' },
                    }}
                  >
                    {item.icon}
                  </ButtonBase>
                );
              })}
            </Box>
          </Box>

          {/* 强调色 */}
          <Box>
            <Box sx={{ fontSize: 'var(--fs-xl)', fontWeight: 500, color: 'var(--text-primary)' }}>
              强调色
            </Box>
            <Box sx={{ mt: '2px', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
              {activeSwatch?.name ?? prefs.accentColor}
            </Box>
            <Box sx={{ mt: '10px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
              {ACCENT_SWATCHES.map((sw) => {
                const active = (prefs.accentColor || '').toLowerCase() === sw.color.toLowerCase();
                return (
                  <ButtonBase
                    key={sw.color}
                    type="button"
                    title={sw.name}
                    onClick={() => void patchPrefs({ accentColor: sw.color })}
                    sx={{
                      width: 28,
                      height: 28,
                      borderRadius: '6px',
                      backgroundColor: active ? 'var(--bg-hover)' : 'transparent',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      '&:hover': { backgroundColor: 'var(--bg-hover)' },
                    }}
                  >
                    <Box
                      sx={{
                        width: 14,
                        height: 14,
                        borderRadius: '50%',
                        backgroundColor: sw.color,
                      }}
                    />
                  </ButtonBase>
                );
              })}
              <Box
                component="label"
                title="自定义颜色"
                sx={{
                  width: 28,
                  height: 28,
                  borderRadius: '6px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  '&:hover': { backgroundColor: 'var(--bg-hover)' },
                }}
              >
                <Box
                  sx={{
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    background:
                      'conic-gradient(from 0deg, #ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ef4444)',
                  }}
                />
                <input
                  type="color"
                  value={prefs.accentColor || '#EAB242'}
                  onChange={(e) => void patchPrefs({ accentColor: e.target.value })}
                  style={{ position: 'absolute', opacity: 0, width: 0, height: 0 }}
                />
              </Box>
            </Box>
          </Box>

          {/* 代码配色 */}
          <Box>
            <Box sx={{ fontSize: 'var(--fs-xl)', fontWeight: 500, color: 'var(--text-primary)', mb: '6px' }}>
              代码配色
            </Box>
            <Select
              value={prefs.codeTheme || 'Atom One'}
              onValueChange={(v) => void patchPrefs({ codeTheme: v })}
            >
              <SelectTrigger sx={underlineSelectTriggerSx}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CODE_THEMES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Box>

          {/* 显示缩放 */}
          <Box>
            <Box sx={{ fontSize: 'var(--fs-xl)', fontWeight: 500, color: 'var(--text-primary)', mb: '6px' }}>
              显示缩放
            </Box>
            <Select
              value={String(prefs.uiScale || 100)}
              onValueChange={(v) => void patchPrefs({ uiScale: Number(v) })}
            >
              <SelectTrigger sx={underlineSelectTriggerSx}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {UI_SCALES.map((s) => (
                  <SelectItem key={s} value={String(s)}>
                    {`${s}%`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Box>

          {/* 语言 */}
          <Box>
            <Box sx={{ fontSize: 'var(--fs-xl)', fontWeight: 500, color: 'var(--text-primary)', mb: '6px' }}>
              语言
            </Box>
            <Select
              value={prefs.language || 'zh-CN'}
              onValueChange={(v) => void patchPrefs({ language: v })}
            >
              <SelectTrigger sx={underlineSelectTriggerSx}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="zh-CN">简体中文</SelectItem>
                <SelectItem value="en">English</SelectItem>
              </SelectContent>
            </Select>
          </Box>
        </SectionRow>

        {/* 2. 视图 & 交互 */}
        <SectionRow title="视图 & 交互" subtitle="一些视图和交互功能选项">
          <ToggleSettingRow
            title="禅模式"
            desc="开启禅模式后，将会隐藏顶部操作栏等非必要的UI元素，让您专注于请求和响应的内容。"
            checked={Boolean(prefs.zenMode)}
            onCheckedChange={(v) => void patchPrefs({ zenMode: v })}
          />
          <ToggleSettingRow
            title="请求 & 响应布局"
            desc="切换水平布局或者垂直布局时，以请求和响应布局为标准而不是整体布局，保持全应用请求和响应布局方向一致。"
            checked={Boolean(prefs.syncSplitLayout)}
            onCheckedChange={(v) => void patchPrefs({ syncSplitLayout: v })}
          />
          <ToggleSettingRow
            title="表格模式"
            desc="在请求和响应中使用表格模式展示数据，例如参数、头信息。"
            checked={prefs.tableMode ?? true}
            onCheckedChange={(v) => void patchPrefs({ tableMode: v })}
          />
          <ToggleSettingRow
            title="URL输入提示"
            desc="在URL输入框下拉列表中提供近期访问的URL。"
            checked={prefs.urlAutocomplete ?? true}
            onCheckedChange={(v) => void patchPrefs({ urlAutocomplete: v })}
          />
          <ToggleSettingRow
            title="快速创建HTTP"
            desc='在工具条 "+" 号旁创建API时，默认创建HTTP请求而不再弹出选择菜单。'
            checked={Boolean(prefs.quickCreateHttp)}
            onCheckedChange={(v) => void patchPrefs({ quickCreateHttp: v })}
          />
          <ToggleSettingRow
            title="HTTP报文模式"
            desc="从调试列表编辑HTTP请求时，使用请求报文编辑模式而不是Postman风格的多标签页编辑模式。"
            checked={Boolean(prefs.httpRawMode)}
            onCheckedChange={(v) => void patchPrefs({ httpRawMode: v })}
          />
        </SectionRow>

        {/* 3. 特性 */}
        <SectionRow title="特性" subtitle="一些全局特性">
          <ToggleSettingRow
            title="自动调试"
            desc='开启自动调试后，Askable启动后将会自动开启代理服务，无需手动点击"调试"按钮。'
            checked={Boolean(prefs.autoStartProxy)}
            onCheckedChange={(v) => void patchPrefs({ autoStartProxy: v })}
          />
          <ToggleSettingRow
            title="调试日志"
            desc="开启调试日志后，会更多信息输出日志以便于开发者排查问题，其中可能会包含敏感信息，请勿向开发人员提供非安全信息。"
            checked={Boolean(prefs.debugLog)}
            onCheckedChange={(v) => void patchPrefs({ debugLog: v })}
          />
          <Box>
            <Box sx={{ fontSize: 'var(--fs-xl)', fontWeight: 500, color: 'var(--text-primary)' }}>
              更新提示
            </Box>
            <Box sx={{ mt: '4px', mb: '8px', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
              发现新版本时自动下载，并提示重启安装。选择不提示后，仍可从菜单手动检查更新。
            </Box>
            <Select
              value={prefs.updateChannel || 'all'}
              onValueChange={(v) =>
                void patchPrefs({ updateChannel: v as 'all' | 'stable' | 'none' })
              }
            >
              <SelectTrigger sx={underlineSelectTriggerSx}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部版本</SelectItem>
                <SelectItem value="stable">正式版本</SelectItem>
                <SelectItem value="none">不提示</SelectItem>
              </SelectContent>
            </Select>
          </Box>
        </SectionRow>

        {/* 4. 安全 & 隐私 */}
        <SectionRow title="安全 & 隐私" subtitle="一些安全和隐私相关的选项">
          <ToggleSettingRow
            title="API服务"
            desc="启用后，允许通过API向Askable发送指令或数据（例如MCP服务），请勿在非安全网络环境开启。"
            checked={prefs.apiServiceEnabled ?? true}
            onCheckedChange={(v) => void patchPrefs({ apiServiceEnabled: v })}
          />
          <ToggleSettingRow
            title="数据脱敏"
            desc="通过API或者MCP服务导出数据时，对敏感信息进行脱敏处理，如Cookie、Authorization等字段会被替换为*号。"
            checked={maskingAvailable && (prefs.dataMasking ?? true)}
            onCheckedChange={(v) => {
              if (!maskingAvailable) {
                useAppStore.getState().openUpgradePrompt({
                  reason: 'plan_required',
                  requiredPlan: 'pro',
                  key: 'privacy.data_masking',
                  rawMessage: 'ERR_PLAN_REQUIRED:pro:privacy.data_masking',
                });
                return;
              }
              void patchPrefs({ dataMasking: v });
            }}
          />
          <ToggleSettingRow
            title="本机监听"
            desc="代理服务器仅监听本机(127.0.0.1)，外部设备无法访问。"
            checked={Boolean(prefs.localhostOnly)}
            onCheckedChange={(v) => {
              void patchPrefs({ localhostOnly: v });
              if (v) void api.setDisplayHost('127.0.0.1').catch(() => {});
            }}
          />
          <ToggleSettingRow
            title="协同控制"
            desc="允许外部设备向本机发送请求或通过二维码进入调试模式。"
            checked={Boolean(prefs.deviceCollab)}
            onCheckedChange={(v) => {
              void api.setDeviceCollab(v).then((saved) => setPrefs(saved)).catch((err: Error) => useAppStore.getState().showToast(err.message));
            }}
          />
          <ToggleSettingRow
            title="设备发现"
            desc="启用广播发现，允许同一局域网下的其他设备自动搜索连接。"
            checked={Boolean(prefs.deviceDiscovery)}
            onCheckedChange={(v) => {
              void api.setDeviceDiscovery(v).then((saved) => setPrefs(saved)).catch((err: Error) => useAppStore.getState().showToast(err.message));
            }}
          />
          <Box>
            <Box sx={{ fontSize: 'var(--fs-xl)', fontWeight: 500, color: 'var(--text-primary)' }}>
              隐私
            </Box>
            <Box sx={{ mt: '4px', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
              发送崩溃报告和其他用户数据，以帮助Askable改善用户体验，我们不会收集任何个人隐私。
            </Box>
            <Box sx={{ mt: '8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Box
                component="label"
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                  fontSize: 'var(--fs-base)',
                  color: 'var(--text-primary)',
                  userSelect: 'none',
                }}
              >
                <Checkbox
                  checked={prefs.uploadCrashLog ?? true}
                  onCheckedChange={(v) => void patchPrefs({ uploadCrashLog: v })}
                />
                <Box component="span">上传崩溃日志</Box>
              </Box>
              <Box
                component="label"
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                  fontSize: 'var(--fs-base)',
                  color: 'var(--text-primary)',
                  userSelect: 'none',
                }}
              >
                <Checkbox
                  checked={prefs.uploadUsageStats ?? true}
                  onCheckedChange={(v) => void patchPrefs({ uploadUsageStats: v })}
                />
                <Box component="span">上传使用统计</Box>
              </Box>
            </Box>
          </Box>
        </SectionRow>

        {/* 5. 关于 */}
        <SectionRow title="关于" subtitle="关于 Askable 的信息">
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px', maxWidth: 280 }}>
            {appIdentityRows(appInfo).map((row) => (
              <Box key={row.label} sx={{ display: 'flex', justifyContent: 'space-between', gap: '16px', fontSize: 'var(--fs-sm)' }}>
                <Box sx={{ color: 'var(--text-secondary)' }}>{row.label}</Box>
                <Box sx={{ color: 'var(--text-primary)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{row.value}</Box>
              </Box>
            ))}
          </Box>
          <Box>
            <Box sx={{ fontSize: 'var(--fs-xl)', fontWeight: 500, color: 'var(--text-primary)' }}>
              其他
            </Box>
            <Box sx={{ mt: '6px', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '4px' }}>
              {[
                { label: '网站', url: 'https://askable.com' },
                { label: '服务条款', url: 'https://askable.com/terms' },
              ].map((link) => (
                <ButtonBase
                  key={link.label}
                  type="button"
                  onClick={() => void api.openExternalURL(link.url)}
                  sx={{
                    fontSize: 'var(--fs-sm)',
                    color: 'var(--accent)',
                    '&:hover': { textDecoration: 'underline' },
                  }}
                >
                  {link.label}
                </ButtonBase>
              ))}
            </Box>
          </Box>
        </SectionRow>

        {/* 6. 风险操作 */}
        <SectionRow
          title="风险操作"
          subtitle="这些行为都是不可恢复的，请谨慎操作。"
          last
        >
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '24px' }}>
            <Box>
              <Box sx={{ fontSize: 'var(--fs-xl)', fontWeight: 500, color: 'var(--text-primary)' }}>
                清除缓存
              </Box>
              <Box sx={{ mt: '4px', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
                删除全部历史记录、日志和本地缓存数据，但不会影响系统配置、API集合、环境变量和用户数据。
              </Box>
            </Box>
            <ButtonBase
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              sx={{
                width: 34,
                height: 34,
                borderRadius: '6px',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                color: '#ef4444',
                flexShrink: 0,
                '&:hover': { backgroundColor: 'rgba(239, 68, 68, 0.12)' },
              }}
            >
              <Trash2 size={16} />
            </ButtonBase>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '24px' }}>
            <Box>
              <Box sx={{ fontSize: 'var(--fs-xl)', fontWeight: 500, color: 'var(--text-primary)' }}>
                重置应用
              </Box>
              <Box sx={{ mt: '4px', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
                删除一切用户数据，并将应用恢复到初始状态。
              </Box>
            </Box>
            <ButtonBase
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              sx={{
                width: 34,
                height: 34,
                borderRadius: '6px',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                color: '#ef4444',
                flexShrink: 0,
                '&:hover': { backgroundColor: 'rgba(239, 68, 68, 0.12)' },
              }}
            >
              <RotateCcw size={16} />
            </ButtonBase>
          </Box>
        </SectionRow>
      </Scrollbar>

      {/* 清除缓存确认弹窗 */}
      <AskableModal
        open={confirmClearOpen}
        onOpenChange={setConfirmClearOpen}
        width={360}
        inset={false}
        showClose={false}
        footerRight={
          <>
            <AskableModalActionButton onClick={() => setConfirmClearOpen(false)}>取消</AskableModalActionButton>
            <AskableModalActionButton onClick={() => void handleClearCache()}>
              <Box component="span" sx={{ color: '#ef4444' }}>清除</Box>
            </AskableModalActionButton>
          </>
        }
      >
        <Box sx={{ px: '24px', pt: '22px', pb: '12px', textAlign: 'center', fontSize: '15px', color: 'var(--text-primary)' }}>
          确定清除全部历史记录与缓存数据？
        </Box>
      </AskableModal>

      {/* 重置应用确认弹窗 */}
      <AskableModal
        open={confirmResetOpen}
        onOpenChange={setConfirmResetOpen}
        width={360}
        inset={false}
        showClose={false}
        footerRight={
          <>
            <AskableModalActionButton onClick={() => setConfirmResetOpen(false)}>取消</AskableModalActionButton>
            <AskableModalActionButton onClick={() => void handleResetApp()}>
              <Box component="span" sx={{ color: '#ef4444' }}>重置</Box>
            </AskableModalActionButton>
          </>
        }
      >
        <Box sx={{ px: '24px', pt: '22px', pb: '12px', textAlign: 'center', fontSize: '15px', color: 'var(--text-primary)' }}>
          确定将应用偏好设置恢复到初始状态？
        </Box>
      </AskableModal>

      {toastMsg && (
        <Box
          sx={{
            position: 'fixed',
            bottom: 20,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1400,
            borderRadius: '6px',
            backgroundColor: 'var(--bg-elevated)',
            border: '1px solid var(--border-strong)',
            px: '14px',
            py: '6px',
            fontSize: 'var(--fs-sm)',
            color: 'var(--text-primary)',
            boxShadow: 'var(--shadow-popup)',
          }}
        >
          {toastMsg}
        </Box>
      )}
      <UpgradeModal />
    </Box>
  );
};
