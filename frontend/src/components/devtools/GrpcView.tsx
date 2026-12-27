import { ICON_MD, ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import SvgIcon, { type SvgIconProps } from '@mui/material/SvgIcon';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CircleMinus,
  Copy,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Save,
  Wand2,
} from 'lucide-react';
import {
  expandEnvVars,
  useAppStore,
  type RestTabState,
} from '../../store/appStore';
import { encodeUtf8Base64 } from '../../lib/utf8Base64';
import { api } from '../../services/api';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { mergeHeaderRows, mergeScripts } from '../../lib/collectionInherit';
import { activeWorkspaceEnvVars } from '../../lib/workspaceEnv';
import { toggleFollowDebug } from '../../lib/restProxy';
import { applyParamsToUrl } from '../../store/appStore';
import type { RestRequestDefaults } from '../../types/models';
import { CodeViewer } from './CodeViewer';
import {
  AuthPane,
  DocsPane,
  KeyValueEditor,
  ScriptPane,
  orderHeadersForEditor,
  restPersistFields,
} from './RestView';
import { AskableGlyph, GLYPH, PencilIcon, SleepingClipboardIcon } from '../atoms/AskableIcons';
import {
  Button,
  Checkbox,
  HighlightedUrlInput,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Scrollbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../ui';

type GrpcSubTab = 'send' | 'definition' | 'metadata' | 'auth' | 'script' | 'docs' | 'settings';
type ProtoSource = 'reflection' | 'local' | 'spec';

type GrpcMsg = {
  id: string;
  dir: 'in' | 'out' | 'sys';
  text: string;
  at: number;
};

const SUB_TABS: Array<{ id: GrpcSubTab; label: string }> = [
  { id: 'send', label: '发送' },
  { id: 'definition', label: '定义' },
  { id: 'metadata', label: '元数据' },
  { id: 'auth', label: '授权' },
  { id: 'script', label: '脚本' },
  { id: 'docs', label: '文档' },
  { id: 'settings', label: '设置' },
];

const PROTO_SOURCE_LABEL: Record<ProtoSource, string> = {
  reflection: '服务反射',
  local: '本地文件',
  spec: '规范文件',
};

/** MUI Select 同款下拉三角（ArrowDropDown） */
const DropdownCaretIcon: React.FC<SvgIconProps> = (props) => (
  <SvgIcon viewBox="0 0 24 24" fontSize="small" {...props}>
    <path d="M7 10l5 5 5-5z" />
  </SvgIcon>
);

const dropdownCaretSx = (open: boolean) =>
  ({
    fontSize: 20,
    color: 'var(--text-secondary)',
    flexShrink: 0,
    opacity: 0.85,
    transition: 'transform 0.2s ease',
    transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
  }) as const;

const toolIconSx = {
  width: 28,
  height: 28,
  borderRadius: '4px',
  color: 'var(--text-secondary)',
  '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
} as const;

const FACTORY_GRPC_SETTINGS = {
  proxyMode: 'none' as RestTabState['proxyMode'],
  autoSaveHistory: true,
  grpcBytesBase64: true,
  sslVerify: true,
  askableIdEnabled: true,
};

function grpcSettingsBaseline(restDefaults?: RestRequestDefaults | null) {
  const d = restDefaults;
  return {
    proxyMode: d?.proxyMode ?? FACTORY_GRPC_SETTINGS.proxyMode,
    autoSaveHistory: d?.autoSaveHistory ?? FACTORY_GRPC_SETTINGS.autoSaveHistory,
    grpcBytesBase64: d?.grpcBytesBase64 ?? FACTORY_GRPC_SETTINGS.grpcBytesBase64,
    sslVerify: d?.sslVerify ?? FACTORY_GRPC_SETTINGS.sslVerify,
    askableIdEnabled: d?.askableIdEnabled ?? FACTORY_GRPC_SETTINGS.askableIdEnabled,
  };
}

function isGrpcSettingsDirty(tab: RestTabState, restDefaults?: RestRequestDefaults | null) {
  const b = grpcSettingsBaseline(restDefaults);
  return (
    (tab.proxyMode || 'none') !== b.proxyMode ||
    (tab.autoSaveHistory !== false) !== b.autoSaveHistory ||
    (tab.grpcBytesBase64 !== false) !== b.grpcBytesBase64 ||
    (tab.sslVerify !== false) !== b.sslVerify ||
    (tab.askableIdEnabled !== false) !== b.askableIdEnabled
  );
}

function prettyJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw || '{}'), null, 2);
  } catch {
    return raw;
  }
}

export const GrpcView: React.FC<{ tab: RestTabState }> = ({ tab }) => {
  const updateRestTab = useAppStore((s) => s.updateRestTab);
  const showToast = useAppStore((s) => s.showToast);
  const openCollectionTab = useAppStore((s) => s.openCollectionTab);
  const prefs = useAppStore((s) => s.prefs);
  const openSaveApiModal = useAppStore((s) => s.openSaveApiModal);
  const setViewModal = useAppStore((s) => s.setViewModal);
  const [subTab, setSubTab] = useState<GrpcSubTab>('send');
  const [urlEditing, setUrlEditing] = useState(false);
  const [calling, setCalling] = useState(false);
  const [streamOpen, setStreamOpen] = useState(false);
  const [streamHalfClosed, setStreamHalfClosed] = useState(false);
  const [methodMenuOpen, setMethodMenuOpen] = useState(false);
  const [protoSourceMenuEl, setProtoSourceMenuEl] = useState<null | HTMLElement>(null);
  const methodAnchorRef = useRef<HTMLButtonElement | null>(null);
  const messages = tab.grpcMessages || [];
  const followDebug = tab.followDebug === true || tab.proxyMode === 'debug';
  const settingsDirty = isGrpcSettingsDirty(tab, prefs.restDefaults);
  const protoSource: ProtoSource = tab.grpcProtoSource || 'spec';
  const services = tab.grpcServices || [];
  const methodGroups = useMemo(
    () =>
      services.map((svc) => ({
        fullName: svc.name,
        shortName: shortServiceName(svc.name),
        methods: (svc.methods || []).map((raw) => {
          const m = normalizeGrpcMethod(raw);
          return {
            id: `${svc.name}/${m.name}`,
            name: m.name,
            clientStreaming: m.clientStreaming,
            serverStreaming: m.serverStreaming,
          };
        }),
      })),
    [services],
  );
  const selectedMethodParts = useMemo(() => {
    const id = (tab.grpcMethod || '').trim();
    if (!id) return null;
    const slash = id.lastIndexOf('/');
    if (slash <= 0) return { service: '', method: id };
    return {
      service: shortServiceName(id.slice(0, slash)),
      method: id.slice(slash + 1),
    };
  }, [tab.grpcMethod]);
  const metadataRows = useMemo(
    () => orderHeadersForEditor(tab.headers?.length ? tab.headers : [{ key: '', value: '' }]),
    [tab.headers],
  );
  const metadataCount = metadataRows.filter((r) => String(r.key || '').trim()).length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // Strip HTTP builtin headers left over from shared Rest tab creation — gRPC metadata starts empty.
  useEffect(() => {
    const headers = tab.headers || [];
    if (!headers.some((h) => h.internal)) return;
    const next = headers.filter((h) => !h.internal && String(h.key || '').trim());
    if (!next.length || next[next.length - 1]?.key || next[next.length - 1]?.value) {
      next.push({ key: '', value: '' });
    }
    // Strip internal HTTP headers silently without marking an untouched gRPC tab dirty.
    useAppStore.setState((s) => ({
      tabs: s.tabs.map((t) => (t.id === tab.id && t.kind === 'rest' ? { ...t, headers: next } : t)),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.id]);

  useEffect(() => {
    const offState = api.onEvent('grpc:state', (payload: any) => {
      if (!payload || payload.tabId !== tab.id) return;
      if (payload.state === 'connecting') {
        setCalling(true);
        setStreamOpen(false);
        setStreamHalfClosed(false);
      } else if (payload.state === 'open') {
        setCalling(false);
        setStreamOpen(true);
        setStreamHalfClosed(false);
        pushMsg('sys', '流已打开，可继续发送消息，完成后点击「结束发送」');
      } else if (payload.state === 'closed') {
        setCalling(false);
        setStreamOpen(false);
        setStreamHalfClosed(false);
        if (payload.error) {
          pushMsg('sys', `流关闭: ${payload.error}`);
        } else {
          pushMsg('sys', '流已关闭');
        }
      }
    });
    const offMsg = api.onEvent('grpc:message', (payload: any) => {
      if (!payload || payload.tabId !== tab.id) return;
      const dir = (payload.dir || 'in') as GrpcMsg['dir'];
      const text = String(payload.text ?? '');
      pushMsg(dir, text);
    });
    return () => {
      offState();
      offMsg();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.id]);

  const pushMsg = (dir: GrpcMsg['dir'], text: string) => {
    const next: GrpcMsg = {
      id: `g_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dir,
      text,
      at: Date.now(),
    };
    const prev = useAppStore.getState().tabs.find((t) => t.id === tab.id);
    const list =
      prev && prev.kind === 'rest' && Array.isArray(prev.grpcMessages) ? prev.grpcMessages : [];
    updateRestTab(tab.id, { grpcMessages: [...list, next].slice(-2000) });
  };

  const handleSave = async () => {
    if (tab.collectionFolder && tab.savedRequestId) {
      try {
        const { useWorkspaceStore } = await import('../../store/workspaceStore');
        await useWorkspaceStore.getState().saveRequest({
          id: tab.savedRequestId,
          folder: tab.collectionFolder,
          name: tab.title || '未命名',
          ...restPersistFields(tab),
          method: 'POST',
          apiKind: 'grpc',
        });
        updateRestTab(tab.id, { dirty: false });
      } catch (err) {
        showToast(String((err as Error)?.message || err || '保存失败'), { variant: 'error' });
      }
      return;
    }
    let defaultName = tab.title?.trim() || '';
    if (!defaultName) {
      try {
        defaultName = new URL(tab.url).host || '未命名';
      } catch {
        defaultName = '未命名';
      }
    }
    openSaveApiModal({
      restTabId: tab.id,
      defaultName,
      method: 'POST',
      url: tab.url,
      headers: tab.headers,
      body: tab.body,
      initialFolder: tab.collectionFolder,
    });
  };

  const beautify = () => {
    const next = prettyJson(tab.body || '{}');
    updateRestTab(tab.id, { body: next, dirty: true });
    showToast('已美化');
  };

  const selectedStreamFlags = useMemo(() => {
    const id = (tab.grpcMethod || '').trim();
    for (const g of methodGroups) {
      for (const m of g.methods) {
        if (m.id === id) {
          return { clientStreaming: !!m.clientStreaming, serverStreaming: !!m.serverStreaming };
        }
      }
    }
    return { clientStreaming: false, serverStreaming: false };
  }, [methodGroups, tab.grpcMethod]);

  const prepareGrpcCall = async () => {
    const envVars = activeWorkspaceEnvVars();
    const expand = (s: string) => expandEnvVars(s || '', envVars);

    let collectionMeta: Awaited<ReturnType<typeof api.getCollectionMeta>> | null = null;
    if (tab.collectionFolder) {
      try {
        collectionMeta = await api.getCollectionMeta(tab.collectionFolder);
      } catch {
        collectionMeta = null;
      }
    }

    let authType = tab.authType || 'inherit';
    let authUser = expand(tab.authUser || '');
    let authPass = expand(tab.authPass || '');
    let authToken = expand(tab.authToken || '');
    let authKey = expand(tab.authKey || '');
    let authValue = expand(tab.authValue || '');
    let authApiKeyIn = tab.authApiKeyIn || 'header';
    if (authType === 'inherit') {
      if (collectionMeta?.authType && collectionMeta.authType !== 'none') {
        authType = collectionMeta.authType;
        authUser = expand(collectionMeta.authUser || '');
        authPass = expand(collectionMeta.authPass || '');
        authToken = expand(collectionMeta.authToken || '');
        authKey = expand(collectionMeta.authKey || '');
        authValue = expand(collectionMeta.authValue || '');
        authApiKeyIn = collectionMeta.authApiKeyIn || 'header';
      } else {
        authType = 'none';
      }
    }

    // Metadata merges collection headers then tab metadata (no HTTP builtins).
    const headers = mergeHeaderRows(collectionMeta?.headers, tab.headers || [])
      .filter((h) => String(h.key || '').trim() && !h.disabled && !h.internal)
      .map((h) => ({ key: expand(h.key), value: expand(h.value || ''), disabled: false }));

    const upsert = (name: string, value: string) => {
      const i = headers.findIndex((h) => h.key.toLowerCase() === name.toLowerCase());
      if (i >= 0) headers[i] = { key: name, value, disabled: false };
      else headers.push({ key: name, value, disabled: false });
    };

    if (authType === 'basic' && authUser) {
      upsert('authorization', `Basic ${encodeUtf8Base64(`${authUser}:${authPass || ''}`)}`);
    } else if (authType === 'bearer' && authToken) {
      upsert('authorization', `Bearer ${authToken}`);
    } else if (authType === 'apikey' && authKey && authApiKeyIn !== 'query') {
      upsert(authKey, authValue || '');
    } else     if (authType === 'digest') {
      return {
        url: expand((tab.url || '').trim()),
        body: expand(tab.body || '{}'),
        headers,
        error: 'gRPC 不支持 Digest，请改用 Bearer / API Key / 元数据',
      };
    }

    const mergedParams = mergeHeaderRows(collectionMeta?.params, tab.params || []).map((p) => ({
      key: expand(p.key),
      value: expand(p.value || ''),
      disabled: p.disabled,
    }));
    const callUrl = applyParamsToUrl(expand((tab.url || '').trim()), mergedParams, {
      omitEquals: tab.omitParamEquals !== false,
    });

    if (tab.askableIdEnabled !== false) {
      const askId =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `askable-${Date.now().toString(36)}`;
      if (!headers.some((h) => /^askable-id$/i.test(h.key))) {
        upsert('askable-id', askId);
      }
    }

    const mergedScript = mergeScripts(
      collectionMeta?.scriptEnabled,
      collectionMeta?.script,
      tab.scriptEnabled,
      tab.script,
    );
    return {
      url: callUrl,
      body: expand(tab.body || '{}'),
      headers,
      scriptEnabled: mergedScript.enabled,
      script: mergedScript.script,
    };
  };

  const generateExample = async () => {
    if (!tab.grpcMethod) {
      showToast('请先在「定义」中导入 Proto 并选择方法', { variant: 'error' });
      return;
    }
    try {
      const res = await api.buildGrpcExample({
        method: tab.grpcMethod,
        protoSource,
        protoPath: tab.grpcProtoPath,
        importPaths: tab.grpcImportPaths,
        url: tab.url,
        proxyMode: followDebug ? 'debug' : tab.proxyMode || 'none',
        sslVerify: tab.sslVerify !== false,
        bytesBase64: tab.grpcBytesBase64 !== false,
      });
      if (!res.ok || !res.body) {
        showToast(res.error || '生成示例失败', { variant: 'error' });
        return;
      }
      updateRestTab(tab.id, { body: res.body, dirty: true });
      showToast('已生成示例');
    } catch (err) {
      showToast(String((err as Error)?.message || err || '生成示例失败'), { variant: 'error' });
    }
  };

  const copyBody = async () => {
    try {
      await navigator.clipboard.writeText(tab.body || '');
      showToast('已复制到剪贴板');
    } catch {
      showToast('复制失败', { variant: 'error' });
    }
  };

  const openCodegen = () => {
    const headers = (tab.headers || []).filter(
      (h) => String(h.key || '').trim() && !h.disabled && !h.internal,
    );
    setViewModal({
      kind: 'codegen-rest',
      method: 'POST',
      url: tab.url,
      headers: [
        { key: 'Content-Type', value: 'application/grpc' },
        ...headers,
      ],
      body: tab.body || '{}',
    });
  };

  const sendStreamMessage = async () => {
    if (!streamOpen || streamHalfClosed) return;
    const payload = (tab.body || '{}').trim() || '{}';
    const res = await api.sendGrpcStream({ tabId: tab.id, payload });
    if (!res.ok) {
      showToast(res.error || '发送失败', { variant: 'error' });
    }
  };

  const endStreamSend = async () => {
    if (!streamOpen) return;
    setStreamHalfClosed(true);
    pushMsg('sys', '已结束发送，等待响应…');
    const res = await api.halfCloseGrpcStream(tab.id);
    if (!res.ok) {
      showToast(res.error || '结束发送失败', { variant: 'error' });
      setStreamHalfClosed(false);
    }
  };

  const stopStream = async () => {
    await api.stopGrpcStream(tab.id);
    setStreamOpen(false);
    setStreamHalfClosed(false);
    setCalling(false);
  };

  const invokeCall = async () => {
    if (streamOpen) {
      await endStreamSend();
      return;
    }
    if (!(tab.url || '').trim()) {
      showToast('请输入请求 URL', { variant: 'error' });
      return;
    }
    if (!tab.grpcMethod) {
      showToast('请选择方法', { variant: 'error' });
      return;
    }
    if (protoSource !== 'reflection' && !(tab.grpcProtoPath || '').trim()) {
      showToast('请先在「定义」中选择 Proto 文件', { variant: 'error' });
      return;
    }
    setCalling(true);
    try {
      const prepared = await prepareGrpcCall();
      if (prepared.error) {
        showToast(prepared.error, { variant: 'error' });
        setCalling(false);
        return;
      }
      if (!prepared.url) {
        showToast('请输入请求 URL', { variant: 'error' });
        setCalling(false);
        return;
      }

      // Client / bidi streaming → interactive session
      if (selectedStreamFlags.clientStreaming) {
        pushMsg('sys', `打开流 ${tab.grpcMethod} → ${prepared.url}`);
        const res = await api.startGrpcStream({
          tabId: tab.id,
          url: prepared.url,
          method: tab.grpcMethod,
          headers: prepared.headers,
          proxyMode: tab.proxyMode || 'none',
          sslVerify: tab.sslVerify !== false,
          followDebug,
          bytesBase64: tab.grpcBytesBase64 !== false,
          protoSource,
          protoPath: tab.grpcProtoPath,
          importPaths: tab.grpcImportPaths,
          scriptEnabled: Boolean(prepared.scriptEnabled),
          script: prepared.script,
          initialBody: prepared.body,
        });
        if (!res.ok) {
          showToast(res.error || '打开流失败', { variant: 'error' });
          pushMsg('sys', res.error || '打开流失败');
          setCalling(false);
        }
        // state events drive streamOpen / calling
      } else {
        pushMsg('sys', `调用 ${tab.grpcMethod} → ${prepared.url}`);
        pushMsg('out', prepared.body);
        const res = await api.invokeGrpc({
          url: prepared.url,
          method: tab.grpcMethod,
          body: prepared.body,
          headers: prepared.headers,
          proxyMode: tab.proxyMode || 'none',
          sslVerify: tab.sslVerify !== false,
          followDebug,
          bytesBase64: tab.grpcBytesBase64 !== false,
          protoSource,
          protoPath: tab.grpcProtoPath,
          importPaths: tab.grpcImportPaths,
          clientStreaming: selectedStreamFlags.clientStreaming,
          serverStreaming: selectedStreamFlags.serverStreaming,
          scriptEnabled: Boolean(prepared.scriptEnabled),
          script: prepared.script,
        });
        if (res.scriptError) {
          pushMsg('sys', `脚本: ${res.scriptError}`);
        }
        for (const log of res.scriptLogs || []) {
          pushMsg('sys', `脚本: ${log.message}`);
        }
        if (res.statusMessage || typeof res.statusCode === 'number') {
          pushMsg(
            'sys',
            `gRPC status ${res.statusCode ?? '?'}${res.statusMessage ? `: ${res.statusMessage}` : ''}`,
          );
        }
        const msgs = res.messages || [];
        if (msgs.length) {
          for (const m of msgs) pushMsg('in', m);
        } else if (res.error) {
          pushMsg('sys', res.error);
        } else if (!res.ok) {
          pushMsg('sys', '调用失败');
        } else {
          pushMsg('in', '{}');
        }
        if (!res.ok && res.error) {
          showToast(res.error, { variant: 'error' });
        }
        setCalling(false);
      }
    } catch (err) {
      const msg = String((err as Error)?.message || err || '调用失败');
      pushMsg('sys', msg);
      showToast(msg, { variant: 'error' });
      setCalling(false);
    }
    if (tab.autoSaveHistory !== false) {
      try {
        const { useWorkspaceStore } = await import('../../store/workspaceStore');
        await useWorkspaceStore.getState().addRestHistory({
          id: '',
          at: Date.now(),
          method: 'gRPC',
          url: tab.url,
          headers: tab.headers,
          body: tab.body,
          bodyType: tab.bodyType,
          params: tab.params,
          apiKind: 'grpc',
          grpcProtoSource: tab.grpcProtoSource,
          grpcProtoPath: tab.grpcProtoPath,
          grpcImportPaths: tab.grpcImportPaths,
          grpcMethod: tab.grpcMethod,
          folder: tab.collectionFolder,
          name: tab.title,
        });
      } catch {
        /* optional */
      }
    }
  };

  return (
    <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-panel)' }}>
      {/* Name / breadcrumb + save — same chrome as WebSocket */}
      <Box
        sx={{
          display: 'flex',
          flexShrink: 0,
          alignItems: 'center',
          gap: 0,
          minHeight: 36,
          px: '12px',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        {tab.collectionFolder ? (
          <Box sx={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
            <ButtonBase
              type="button"
              onClick={() => void openCollectionTab(tab.collectionFolder!)}
              sx={{
                maxWidth: 180,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                borderRadius: '4px',
                px: 0,
                py: '2px',
                color: 'var(--text-secondary)',
                fontSize: 'var(--fs-base)',
                '&:hover': {
                  color: 'var(--accent)',
                  backgroundColor: 'var(--bg-hover)',
                  textDecoration: 'underline',
                },
              }}
            >
              {tab.collectionFolder}
            </ButtonBase>
            <Box component="span" sx={{ ml: '6px', color: 'var(--text-muted)' }}>
              /
            </Box>
          </Box>
        ) : null}
        <Box
          component="input"
          value={tab.title}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            updateRestTab(tab.id, { title: e.target.value, dirty: true })
          }
          placeholder="未命名"
          sx={{
            flex: '1 1 0%',
            minWidth: 0,
            height: 28,
            pl: '6px',
            pr: '8px',
            border: '1px solid transparent',
            borderRadius: '4px',
            background: 'none',
            color: 'var(--text-primary)',
            fontSize: 'var(--fs-base)',
            outline: 'none',
            '&:focus': { borderColor: 'var(--accent)', backgroundColor: '#242426' },
          }}
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <ButtonBase
              type="button"
              onClick={() => void handleSave()}
              sx={{
                width: 28,
                height: 28,
                borderRadius: '4px',
                color: 'var(--text-secondary)',
                '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
              }}
            >
              <Save size={ICON_SM} />
            </ButtonBase>
          </TooltipTrigger>
          <TooltipContent>保存 (⌘S)</TooltipContent>
        </Tooltip>
      </Box>

      {/* URL + 选择方法 + 跟随调试 + 调用 */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: '10px',
          px: '12px',
          py: '10px',
        }}
      >
        <Box
          sx={{
            display: 'flex',
            flex: '1 1 0%',
            minWidth: 0,
            alignItems: 'stretch',
            height: 40,
            borderRadius: '5px',
            border: '1px solid',
            borderColor: urlEditing ? 'var(--accent)' : '#464648',
            backgroundColor: '#242426',
            overflow: 'visible',
          }}
        >
          <HighlightedUrlInput
            value={tab.url}
            placeholder="输入请求URL"
            embedded
            onEditingChange={setUrlEditing}
            onChange={(e) => updateRestTab(tab.id, { url: e.target.value, dirty: true })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) void invokeCall();
            }}
            trailing={
              <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '2px', pr: '4px' }}>
                <ButtonBase
                  ref={methodAnchorRef}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setMethodMenuOpen((v) => !v)}
                  sx={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    height: 28,
                    px: '8px',
                    borderRadius: '4px',
                    color: selectedMethodParts ? 'var(--text-primary)' : 'var(--text-muted)',
                    fontSize: 'var(--fs-base)',
                    maxWidth: 260,
                    '&:hover': { backgroundColor: 'var(--bg-hover)' },
                  }}
                >
                  <ArrowUpDown
                    size={14}
                    style={{
                      flexShrink: 0,
                      color: selectedMethodParts ? 'var(--text-muted)' : 'currentColor',
                    }}
                  />
                  <Box
                    component="span"
                    sx={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      maxWidth: 200,
                    }}
                  >
                    {selectedMethodParts ? (
                      <>
                        <Box component="span" sx={{ color: 'var(--text-muted)' }}>
                          {selectedMethodParts.service}
                        </Box>
                        <Box component="span" sx={{ color: 'var(--text-muted)' }}>
                          {' / '}
                        </Box>
                        <Box component="span" sx={{ color: 'var(--text-primary)' }}>
                          {selectedMethodParts.method}
                        </Box>
                      </>
                    ) : (
                      '选择方法'
                    )}
                  </Box>
                  <DropdownCaretIcon sx={dropdownCaretSx(methodMenuOpen)} />
                </ButtonBase>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() =>
                        updateRestTab(tab.id, { ...toggleFollowDebug(tab.proxyMode, tab.followDebug), dirty: tab.dirty })
                      }
                      sx={{
                        width: 28,
                        height: 28,
                        borderRadius: '50%',
                        color: followDebug ? 'var(--accent)' : 'var(--text-muted)',
                        '&:hover': { backgroundColor: 'var(--bg-hover)' },
                      }}
                    >
                      <AskableGlyph code={GLYPH.SIGNAL_LIVE} size={ICON_SM} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>跟随调试</TooltipContent>
                </Tooltip>
              </Box>
            }
          />
        </Box>
        <Button
          size="lg"
          loading={calling && !streamOpen}
          onClick={() => void invokeCall()}
          sx={{
            flexShrink: 0,
            minWidth: 96,
            height: 40,
            px: '18px',
            fontSize: 15,
            fontWeight: 600,
            gap: '8px',
          }}
        >
          {calling && !streamOpen ? (
            <Loader2 size={ICON_MD} strokeWidth={2.25} className="animate-spin" />
          ) : (
            <Play size={ICON_MD} strokeWidth={2.25} />
          )}
          <Box component="span">
            {streamOpen ? '结束发送' : calling ? '调用中…' : '调用'}
          </Box>
        </Button>
      </Box>

      {/* Method picker popover — official: service header + method rows with ⇅ */}
      <Menu
        open={methodMenuOpen}
        anchorEl={methodAnchorRef.current}
        onClose={() => setMethodMenuOpen(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            sx: {
              mt: '4px',
              minWidth: 220,
              maxHeight: 360,
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-strong)',
              borderRadius: '6px',
              py: '4px',
            },
          },
          list: { sx: { py: 0 } },
        }}
      >
        {methodGroups.length === 0 ? (
          <Box
            sx={{
              px: '16px',
              py: '28px',
              textAlign: 'center',
              color: 'var(--text-muted)',
              fontSize: 'var(--fs-base)',
            }}
          >
            未定义任何服务
          </Box>
        ) : (
          methodGroups.map((group) => (
            <Box key={group.fullName}>
              <Box
                sx={{
                  px: '12px',
                  py: '8px',
                  fontSize: 'var(--fs-base)',
                  color: 'var(--text-primary)',
                }}
              >
                {group.shortName}{' '}
                <Box component="span" sx={{ color: 'var(--text-muted)' }}>
                  ({group.methods.length})
                </Box>
              </Box>
              {group.methods.map((row) => {
                const active = tab.grpcMethod === row.id;
                return (
                  <MenuItem
                    key={row.id}
                    selected={active}
                    onClick={() => {
                      updateRestTab(tab.id, { grpcMethod: row.id, dirty: true });
                      setMethodMenuOpen(false);
                    }}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      px: '12px',
                      py: '6px',
                      minHeight: 32,
                      fontSize: 'var(--fs-base)',
                      color: active ? 'var(--accent)' : 'var(--text-primary)',
                      '&.Mui-selected': {
                        backgroundColor: 'transparent',
                        color: 'var(--accent)',
                      },
                      '&.Mui-selected:hover': {
                        backgroundColor: 'var(--bg-hover)',
                      },
                    }}
                  >
                    <Box
                      component="span"
                      sx={{
                        display: 'inline-flex',
                        color: 'currentColor',
                        opacity: active ? 1 : 0.75,
                      }}
                    >
                      <GrpcMethodStreamIcon
                        clientStreaming={row.clientStreaming}
                        serverStreaming={row.serverStreaming}
                      />
                    </Box>
                    {row.name}
                  </MenuItem>
                );
              })}
            </Box>
          ))
        )}
      </Menu>

      <Box sx={{ flex: '1 1 0%', minHeight: 0, overflow: 'hidden' }}>
        <ResizablePanelGroup orientation={prefs.splitDirection}>
          <ResizablePanel defaultSize="50%" minSize={prefs.splitDirection === 'horizontal' ? 220 : 160}>
            <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', minWidth: 0 }}>
              <Box
                sx={{
                  display: 'flex',
                  flexShrink: 0,
                  alignItems: 'center',
                  gap: '4px',
                  pl: 0,
                  pr: '8px',
                  minHeight: 40,
                }}
              >
                {SUB_TABS.map((item) => {
                  const active = subTab === item.id;
                  const count = item.id === 'metadata' ? metadataCount : 0;
                  const showCount = item.id === 'metadata' && count > 0;
                  const showDot = item.id === 'settings' && settingsDirty;
                  return (
                    <ButtonBase
                      key={item.id}
                      type="button"
                      onClick={() => setSubTab(item.id)}
                      sx={{
                        position: 'relative',
                        height: 40,
                        px: '12px',
                        flexShrink: 0,
                        gap: '6px',
                        fontSize: 'var(--fs-base)',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        backgroundColor: 'transparent',
                        '&:hover': { color: 'var(--text-primary)' },
                        '&::after': active
                          ? {
                              content: '""',
                              position: 'absolute',
                              left: 12,
                              right: 12,
                              bottom: 0,
                              height: 2,
                              backgroundColor: 'var(--accent)',
                            }
                          : undefined,
                      }}
                    >
                      <Box component="span">
                        {item.label}
                        {showCount ? (
                          <Box component="span" sx={{ color: 'var(--accent)', ml: '2px' }}>
                            ({count})
                          </Box>
                        ) : null}
                      </Box>
                      {showDot ? (
                        <Box
                          sx={{
                            width: 6,
                            height: 6,
                            borderRadius: '50%',
                            backgroundColor: 'var(--accent)',
                            flexShrink: 0,
                          }}
                        />
                      ) : null}
                    </ButtonBase>
                  );
                })}
              </Box>

              <Box sx={{ flex: '1 1 0%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                {subTab === 'send' && (
                  <Box
                    sx={{
                      display: 'flex',
                      flexDirection: 'column',
                      height: '100%',
                      minHeight: 0,
                      p: '10px',
                      gap: '8px',
                    }}
                  >
                    <Box
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        minHeight: 28,
                        flexShrink: 0,
                      }}
                    >
                      <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
                        消息
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <ButtonBase type="button" sx={{ ...toolIconSx, color: 'var(--accent)' }} onClick={beautify}>
                              <AskableGlyph code={GLYPH.REWRITE_MAGIC} size={ICON_SM} />
                            </ButtonBase>
                          </TooltipTrigger>
                          <TooltipContent>美化</TooltipContent>
                        </Tooltip>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <ButtonBase type="button" sx={toolIconSx} onClick={() => void generateExample()}>
                              <Wand2 size={ICON_SM} />
                            </ButtonBase>
                          </TooltipTrigger>
                          <TooltipContent>生成示例</TooltipContent>
                        </Tooltip>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <ButtonBase type="button" sx={toolIconSx} onClick={openCodegen}>
                              <AskableGlyph code={GLYPH.CODE_BUBBLE} size={ICON_SM} />
                            </ButtonBase>
                          </TooltipTrigger>
                          <TooltipContent>生成代码</TooltipContent>
                        </Tooltip>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <ButtonBase type="button" sx={toolIconSx} onClick={() => void copyBody()}>
                              <Copy size={ICON_SM} />
                            </ButtonBase>
                          </TooltipTrigger>
                          <TooltipContent>复制</TooltipContent>
                        </Tooltip>
                      </Box>
                    </Box>
                    <Box
                      sx={{
                        position: 'relative',
                        flex: '1 1 0%',
                        minHeight: 0,
                        border: '1px solid #3a3a3c',
                        borderRadius: '4px',
                        overflow: 'hidden',
                        backgroundColor: '#1e1e1e',
                      }}
                    >
                      <CodeViewer
                        value={tab.body || '{}'}
                        onChange={(body) => updateRestTab(tab.id, { body, dirty: true })}
                        language="json"
                        themeMode={prefs.themeMode}
                        readOnly={false}
                      />
                    </Box>
                  </Box>
                )}

                {subTab === 'definition' && (
                  <DefinitionPane
                    tab={tab}
                    protoSource={protoSource}
                    protoSourceMenuEl={protoSourceMenuEl}
                    onOpenSourceMenu={(el) => setProtoSourceMenuEl(el)}
                    onCloseSourceMenu={() => setProtoSourceMenuEl(null)}
                    onPickSource={(src) => {
                      const same = src === protoSource;
                      updateRestTab(tab.id, {
                        grpcProtoSource: src,
                        dirty: true,
                        ...(same
                          ? {}
                          : { grpcServices: [], grpcMethod: '', grpcProtoPath: undefined }),
                      });
                      setProtoSourceMenuEl(null);
                    }}
                  />
                )}

                {subTab === 'metadata' && (
                  <KeyValueEditor
                    title="元数据列表"
                    rows={metadataRows}
                    keyPlaceholder="请求头"
                    valuePlaceholder="值"
                    showEnable
                    allowTextMode
                    metadataToolbar
                    editMode={tab.headerEditMode || 'table'}
                    onEditModeChange={(headerEditMode) => updateRestTab(tab.id, { headerEditMode })}
                    onChange={(next) =>
                      updateRestTab(tab.id, {
                        headers: next.length ? next : [{ key: '', value: '' }],
                        dirty: true,
                      })
                    }
                    onClear={() => updateRestTab(tab.id, { headers: [{ key: '', value: '' }], dirty: true })}
                  />
                )}

                {subTab === 'auth' && (
                  <AuthPane
                    tab={tab}
                    excludeTypes={['digest']}
                    onChange={(patch) => updateRestTab(tab.id, { ...patch, dirty: true })}
                  />
                )}

                {subTab === 'script' && (
                  <ScriptPane
                    tab={tab}
                    themeMode={prefs.themeMode}
                    onChange={(patch) => updateRestTab(tab.id, { ...patch, dirty: true })}
                  />
                )}

                {subTab === 'docs' && (
                  <DocsPane
                    value={tab.docs || ''}
                    themeMode={prefs.themeMode}
                    onChange={(docs) => updateRestTab(tab.id, { docs, dirty: true })}
                  />
                )}

                {subTab === 'settings' && (
                  <GrpcSettingsPane
                    tab={tab}
                    onChange={(patch) => updateRestTab(tab.id, { ...patch, dirty: true })}
                    settingsDirty={settingsDirty}
                  />
                )}
              </Box>
            </Box>
          </ResizablePanel>

          <ResizableHandle orientation={prefs.splitDirection} />

          <ResizablePanel defaultSize="50%" minSize={prefs.splitDirection === 'horizontal' ? 220 : 160}>
            <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column' }}>
              <Box
                sx={{
                  display: 'flex',
                  height: 40,
                  flexShrink: 0,
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  pl: '12px',
                  pr: '8px',
                  fontSize: 'var(--fs-base)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Box component="span">消息</Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  {streamOpen ? (
                    <ButtonBase
                      type="button"
                      onClick={() => void stopStream()}
                      sx={{
                        px: '8px',
                        height: 28,
                        borderRadius: '4px',
                        fontSize: 'var(--fs-sm)',
                        color: 'var(--text-secondary)',
                        '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
                      }}
                    >
                      断开
                    </ButtonBase>
                  ) : null}
                  {messages.length > 0 ? (
                    <ButtonBase
                      type="button"
                      onClick={() => updateRestTab(tab.id, { grpcMessages: [] })}
                      sx={{
                        px: '8px',
                        height: 28,
                        borderRadius: '4px',
                        fontSize: 'var(--fs-sm)',
                        color: 'var(--text-secondary)',
                        '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
                      }}
                    >
                      清空
                    </ButtonBase>
                  ) : null}
                </Box>
              </Box>
              <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', minHeight: 0 }}>
                {messages.length === 0 ? (
                  <Box
                    sx={{
                      display: 'flex',
                      minHeight: '100%',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '12px',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <SleepingClipboardIcon size={72} />
                    <Box sx={{ fontSize: 'var(--fs-base)' }}>暂无消息</Box>
                  </Box>
                ) : (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px', p: '12px' }}>
                    {messages.map((m) => (
                      <Box
                        key={m.id}
                        sx={{
                          alignSelf: m.dir === 'out' ? 'flex-end' : 'flex-start',
                          maxWidth: '92%',
                          px: '10px',
                          py: '8px',
                          borderRadius: '8px',
                          backgroundColor:
                            m.dir === 'sys' ? 'transparent' : m.dir === 'out' ? '#2f3a2f' : '#2a2a2c',
                          border: m.dir === 'sys' ? 'none' : '1px solid #3a3a3c',
                          color:
                            m.dir === 'sys'
                              ? 'var(--text-muted)'
                              : m.dir === 'out'
                                ? '#c8e6c9'
                                : 'var(--text-primary)',
                          fontSize: m.dir === 'sys' ? 'var(--fs-sm)' : 'var(--fs-base)',
                          fontFamily: m.dir === 'sys' ? 'inherit' : 'var(--font-mono)',
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                        }}
                      >
                        {m.text}
                      </Box>
                    ))}
                  </Box>
                )}
              </Scrollbar>
              {streamOpen && !streamHalfClosed ? (
                <Box
                  sx={{
                    display: 'flex',
                    flexShrink: 0,
                    alignItems: 'center',
                    gap: '8px',
                    p: '10px',
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <Box
                    component="span"
                    sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-muted)', flex: 1, minWidth: 0 }}
                  >
                    编辑左侧请求体后点「发送」追加消息
                  </Box>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void sendStreamMessage()}
                    sx={{ flexShrink: 0 }}
                  >
                    发送
                  </Button>
                  <Button size="sm" onClick={() => void endStreamSend()} sx={{ flexShrink: 0 }}>
                    结束发送
                  </Button>
                </Box>
              ) : null}
            </Box>
          </ResizablePanel>
        </ResizablePanelGroup>
      </Box>
    </Box>
  );
};

function parentDir(path: string): string {
  const trimmed = path.trim();
  const i = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return i > 0 ? trimmed.slice(0, i) : '';
}

function baseName(path: string): string {
  const trimmed = path.trim();
  const i = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return i >= 0 ? trimmed.slice(i + 1) : trimmed;
}

/** Official selector label: `folder/name.proto` when under specs/. */
function specSelectLabel(absPath: string): string {
  const name = baseName(absPath);
  const folder = baseName(parentDir(absPath));
  if (!name) return '';
  if (folder && folder !== 'specs') return `${folder}/${name}`;
  return name;
}

/** Official service list: show bare service name without package prefix. */
function shortServiceName(fullName: string): string {
  const trimmed = fullName.trim();
  const i = trimmed.lastIndexOf('.');
  return i >= 0 ? trimmed.slice(i + 1) : trimmed;
}

type GrpcMethodInfo = {
  name: string;
  clientStreaming?: boolean;
  serverStreaming?: boolean;
};

function normalizeGrpcMethod(
  m: string | { name: string; clientStreaming?: boolean; serverStreaming?: boolean },
): GrpcMethodInfo {
  if (typeof m === 'string') return { name: m };
  return {
    name: m.name,
    clientStreaming: Boolean(m.clientStreaming),
    serverStreaming: Boolean(m.serverStreaming),
  };
}

/** Official: ↓ input-only / ↑ output-only / ⇅ both (unary or bidi). */
function GrpcMethodStreamIcon({
  clientStreaming,
  serverStreaming,
  size = 14,
}: {
  clientStreaming?: boolean;
  serverStreaming?: boolean;
  size?: number;
}) {
  if (clientStreaming && !serverStreaming) {
    return <ArrowDown size={size} style={{ flexShrink: 0, opacity: 0.85 }} />;
  }
  if (!clientStreaming && serverStreaming) {
    return <ArrowUp size={size} style={{ flexShrink: 0, opacity: 0.85 }} />;
  }
  return <ArrowUpDown size={size} style={{ flexShrink: 0, opacity: 0.85 }} />;
}

const refreshIconSx = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 22,
  height: 22,
  borderRadius: '4px',
  color: 'var(--text-muted)',
  '&:hover': { color: 'var(--text-primary)' },
} as const;

const DefinitionPane: React.FC<{
  tab: RestTabState;
  protoSource: ProtoSource;
  protoSourceMenuEl: HTMLElement | null;
  onOpenSourceMenu: (el: HTMLElement) => void;
  onCloseSourceMenu: () => void;
  onPickSource: (src: ProtoSource) => void;
}> = ({
  tab,
  protoSource,
  protoSourceMenuEl,
  onOpenSourceMenu,
  onCloseSourceMenu,
  onPickSource,
}) => {
  const updateRestTab = useAppStore((s) => s.updateRestTab);
  const services = tab.grpcServices || [];
  const [fileMenuEl, setFileMenuEl] = useState<null | HTMLElement>(null);
  const specs = useWorkspaceStore((s) => s.specs);
  const refreshSpecs = useWorkspaceStore((s) => s.refreshSpecs);

  useEffect(() => {
    if (protoSource === 'spec') void refreshSpecs();
  }, [protoSource, refreshSpecs]);

  const url = (tab.url || '').trim();
  const [reflectTick, setReflectTick] = useState(0);
  const [reflectState, setReflectState] = useState<'loading' | 'error' | 'ok'>(url ? 'loading' : 'error');

  useEffect(() => {
    if (protoSource !== 'reflection') return;
    if (!url) {
      setReflectState('error');
      const current = useAppStore.getState().tabs.find((t) => t.id === tab.id);
      const hasServices =
        current && current.kind === 'rest' && Array.isArray(current.grpcServices) && current.grpcServices.length > 0;
      if (hasServices) updateRestTab(tab.id, { grpcServices: [], grpcMethod: '' });
      return;
    }
    let cancelled = false;
    setReflectState('loading');
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await api.reflectGrpc({
            url,
            proxyMode: tab.followDebug === true || tab.proxyMode === 'debug' ? 'debug' : tab.proxyMode || 'none',
            sslVerify: tab.sslVerify !== false,
          });
          if (cancelled) return;
          const services = (res.ok ? res.services : []) || [];
          if (!services.length) {
            if (!res.ok && res.error && /ERR_(PLAN_REQUIRED|QUOTA_EXCEEDED):/.test(res.error)) {
              useAppStore.getState().showToast(res.error, { variant: 'error' });
            }
            setReflectState('error');
            updateRestTab(tab.id, { grpcServices: [], grpcMethod: '' });
            return;
          }
          const ids = new Set(
            services.flatMap((svc) =>
              (svc.methods || []).map((m) => `${svc.name}/${normalizeGrpcMethod(m).name}`),
            ),
          );
          const current = useAppStore.getState().tabs.find((t) => t.id === tab.id);
          const currentMethod =
            current && current.kind === 'rest' ? current.grpcMethod || '' : '';
          let method = ids.has(currentMethod) ? currentMethod : '';
          if (!method) {
            const first = services.find((svc) => (svc.methods || []).length > 0);
            if (first) {
              method = `${first.name}/${normalizeGrpcMethod(first.methods[0]).name}`;
            }
          }
          updateRestTab(tab.id, { grpcServices: services, grpcMethod: method });
          setReflectState('ok');
        } catch {
          if (cancelled) return;
          setReflectState('error');
          updateRestTab(tab.id, { grpcServices: [], grpcMethod: '' });
        }
      })();
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [protoSource, url, tab.proxyMode, tab.sslVerify, tab.followDebug, tab.id, reflectTick, updateRestTab]);

  const importPaths = tab.grpcImportPaths || [];
  const importKey = importPaths.join('\n');
  const [parseTick, setParseTick] = useState(0);
  const [parsing, setParsing] = useState(false);

  useEffect(() => {
    if (protoSource !== 'local' && protoSource !== 'spec') return;
    const path = (tab.grpcProtoPath || '').trim();
    if (!path) {
      const current = useAppStore.getState().tabs.find((t) => t.id === tab.id);
      const hasServices =
        current && current.kind === 'rest' && Array.isArray(current.grpcServices) && current.grpcServices.length > 0;
      if (hasServices) updateRestTab(tab.id, { grpcServices: [], grpcMethod: '' });
      setParsing(false);
      return;
    }
    let cancelled = false;
    setParsing(true);
    const paths = tab.grpcImportPaths || [];
    void (async () => {
      try {
        const services = await api.parseLocalProto(path, paths);
        if (cancelled) return;
        const ids = new Set(
          services.flatMap((svc) =>
            (svc.methods || []).map((m) => `${svc.name}/${normalizeGrpcMethod(m).name}`),
          ),
        );
        const current = useAppStore.getState().tabs.find((t) => t.id === tab.id);
        const currentMethod = current && current.kind === 'rest' ? current.grpcMethod || '' : '';
        let method = ids.has(currentMethod) ? currentMethod : '';
        if (!method) {
          const first = services.find((svc) => (svc.methods || []).length > 0);
          if (first) {
            method = `${first.name}/${normalizeGrpcMethod(first.methods[0]).name}`;
          }
        }
        updateRestTab(tab.id, { grpcServices: services, grpcMethod: method });
      } catch {
        if (cancelled) return;
        updateRestTab(tab.id, { grpcServices: [], grpcMethod: '' });
      } finally {
        if (!cancelled) setParsing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [protoSource, tab.grpcProtoPath, importKey, parseTick, tab.id, updateRestTab, tab.grpcImportPaths]);

  const pickLocalFile = async () => {
    const start = parentDir(tab.grpcProtoPath || '') || importPaths[importPaths.length - 1] || '';
    const path = await api.pickProtoFile(start);
    if (!path) return;
    updateRestTab(tab.id, { grpcProtoSource: 'local', grpcProtoPath: path, dirty: true });
  };

  const addImportPath = async () => {
    const start = importPaths[importPaths.length - 1] || parentDir(tab.grpcProtoPath || '');
    const dir = await api.pickDirectory(start);
    if (!dir || importPaths.includes(dir)) return;
    updateRestTab(tab.id, { grpcImportPaths: [...importPaths, dir], dirty: true });
  };

  const removeImportPath = (dir: string) => {
    updateRestTab(tab.id, {
      grpcImportPaths: importPaths.filter((p) => p !== dir),
      dirty: true,
    });
  };

  const openFileMenu = (el: HTMLElement) => {
    void refreshSpecs();
    setFileMenuEl(el);
  };

  return (
    <Box
      sx={{
        height: '100%',
        flex: '1 1 0%',
        minHeight: 0,
        overflowY: protoSource === 'reflection' && reflectState !== 'ok' ? 'hidden' : 'auto',
        p: '12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          height: 28,
          mb: protoSource === 'spec' || protoSource === 'local' ? '-4px' : 0,
          fontSize: 'var(--fs-base)',
          color: 'var(--text-secondary)',
        }}
      >
        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
          <Box component="span" sx={{ userSelect: 'none', pl: 0 }}>
            Proto
          </Box>
          <ButtonBase
            type="button"
            onClick={(e) => onOpenSourceMenu(e.currentTarget)}
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '2px',
              height: 28,
              px: 0,
              borderRadius: '4px',
              color: 'var(--text-secondary)',
              fontSize: 'var(--fs-base)',
              '&:hover': { color: 'var(--text-primary)' },
            }}
          >
            <Box component="span">{PROTO_SOURCE_LABEL[protoSource]}</Box>
            <DropdownCaretIcon sx={dropdownCaretSx(Boolean(protoSourceMenuEl))} />
          </ButtonBase>
          <Menu
            open={Boolean(protoSourceMenuEl)}
            anchorEl={protoSourceMenuEl}
            onClose={onCloseSourceMenu}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
            transformOrigin={{ vertical: 'top', horizontal: 'left' }}
            slotProps={{
              paper: {
                sx: {
                  mt: '4px',
                  minWidth: 160,
                  backgroundColor: 'var(--bg-elevated)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: '6px',
                },
              },
            }}
          >
            {(['reflection', 'local', 'spec'] as ProtoSource[]).map((src) => (
              <MenuItem
                key={src}
                selected={protoSource === src}
                onClick={() => onPickSource(src)}
                sx={{
                  fontSize: 'var(--fs-base)',
                  color: protoSource === src ? 'var(--accent)' : 'var(--text-primary)',
                }}
              >
                {PROTO_SOURCE_LABEL[src]}
              </MenuItem>
            ))}
          </Menu>
        </Box>
        {protoSource === 'spec' && tab.grpcProtoPath ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                sx={toolIconSx}
                onClick={() => {
                  const name = baseName(tab.grpcProtoPath || '');
                  const folder = baseName(parentDir(tab.grpcProtoPath || ''));
                  const file = specs.find(
                    (f) =>
                      f.name === name &&
                      (!folder || !f.folder || f.folder === folder || folder === 'specs'),
                  );
                  if (!file) {
                    useAppStore.getState().openNewProtoTab({ title: name || '未命名.proto' });
                    return;
                  }
                  const existing = useAppStore
                    .getState()
                    .tabs.find((t) => t.kind === 'proto' && t.savedFileId === file.id);
                  if (existing) {
                    useAppStore.getState().setActiveTab(existing.id);
                    return;
                  }
                  useAppStore.getState().openNewProtoTab({
                    title: file.name,
                    content: file.content || '',
                    savedContent: file.content || '',
                    folder: file.folder,
                    savedFileId: file.id,
                    dirty: false,
                  });
                }}
              >
                <PencilIcon size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>编辑</TooltipContent>
          </Tooltip>
        ) : null}
      </Box>

      {protoSource === 'reflection' && reflectState !== 'ok' ? (
        <Box
          sx={{
            flex: '1 1 0%',
            minHeight: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            color: 'var(--text-muted)',
            fontSize: 'var(--fs-base)',
          }}
        >
          {reflectState === 'error' ? <Box component="span">无法获取到服务信息</Box> : null}
          <ButtonBase
            type="button"
            aria-label="重新获取服务信息"
            disabled={reflectState === 'loading'}
            onClick={() => setReflectTick((n) => n + 1)}
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 22,
              height: 22,
              borderRadius: '4px',
              color: 'var(--text-muted)',
              ...(reflectState === 'loading'
                ? { animation: 'askable-reflect-spin 0.8s linear infinite' }
                : {}),
              '@keyframes askable-reflect-spin': {
                from: { transform: 'rotate(0deg)' },
                to: { transform: 'rotate(360deg)' },
              },
              '&:hover': { color: 'var(--text-primary)' },
            }}
          >
            <RefreshCw size={14} />
          </ButtonBase>
        </Box>
      ) : null}

      {protoSource === 'local' ? (
        <>
          <ButtonBase
            type="button"
            onClick={() => void pickLocalFile()}
            sx={{
              display: 'flex',
              alignItems: 'center',
              width: '100%',
              height: 40,
              px: '12px',
              borderRadius: '4px',
              border: '1px solid #464648',
              backgroundColor: '#242426',
              color: tab.grpcProtoPath ? 'var(--text-primary)' : 'var(--text-muted)',
              fontSize: 'var(--fs-base)',
              textAlign: 'left',
              '&:hover': { borderColor: 'var(--accent)' },
            }}
          >
            <Box
              component="span"
              sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}
            >
              {tab.grpcProtoPath || '选择文件'}
            </Box>
          </ButtonBase>

          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>导入路径</Box>
            <Box
              sx={{
                border: '1px solid #464648',
                borderRadius: '4px',
                backgroundColor: '#242426',
                overflow: 'hidden',
              }}
            >
              {importPaths.map((dir) => (
                <Box
                  key={dir}
                  sx={{
                    display: 'flex',
                    alignItems: 'stretch',
                    minHeight: 40,
                    borderBottom: '1px solid #464648',
                  }}
                >
                  <Box
                    sx={{
                      flex: '1 1 0%',
                      minWidth: 0,
                      display: 'flex',
                      alignItems: 'center',
                      px: '12px',
                      color: 'var(--text-primary)',
                      fontSize: 'var(--fs-base)',
                    }}
                  >
                    <Box
                      component="span"
                      sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}
                    >
                      {dir}
                    </Box>
                  </Box>
                  <ButtonBase
                    type="button"
                    aria-label="移除导入路径"
                    onClick={() => removeImportPath(dir)}
                    sx={{
                      width: 40,
                      flexShrink: 0,
                      borderLeft: '1px solid #464648',
                      color: 'var(--text-secondary)',
                      '&:hover': { color: 'var(--text-primary)', backgroundColor: 'var(--bg-hover)' },
                    }}
                  >
                    <CircleMinus size={16} />
                  </ButtonBase>
                </Box>
              ))}
              <ButtonBase
                type="button"
                onClick={() => void addImportPath()}
                sx={{
                  display: 'flex',
                  alignItems: 'stretch',
                  width: '100%',
                  minHeight: 40,
                  color: 'var(--text-muted)',
                  fontSize: 'var(--fs-base)',
                  textAlign: 'left',
                  '&:hover': { color: 'var(--text-secondary)' },
                }}
              >
                <Box sx={{ flex: '1 1 0%', display: 'flex', alignItems: 'center', px: '12px', minWidth: 0 }}>
                  {importPaths.length > 0 ? '添加导入路径' : '添加导入路径（可选）'}
                </Box>
                {importPaths.length > 0 ? (
                  <Box sx={{ width: 40, flexShrink: 0, borderLeft: '1px solid #464648' }} />
                ) : null}
              </ButtonBase>
            </Box>
          </Box>
        </>
      ) : null}

      {protoSource === 'spec' ? (
      <>
      <ButtonBase
        type="button"
        onClick={(e) => openFileMenu(e.currentTarget)}
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
          height: 36,
          px: '12px',
          borderRadius: '6px',
          border: '1px solid #464648',
          backgroundColor: '#242426',
          color: tab.grpcProtoPath ? 'var(--text-primary)' : 'var(--text-muted)',
          fontSize: 'var(--fs-base)',
          textAlign: 'left',
          '&:hover': { borderColor: 'var(--accent)' },
        }}
      >
        <Box
          component="span"
          sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}
        >
          {tab.grpcProtoPath ? specSelectLabel(tab.grpcProtoPath) : '选择规范文件'}
        </Box>
        <DropdownCaretIcon sx={dropdownCaretSx(Boolean(fileMenuEl))} />
      </ButtonBase>
      <Menu
        open={Boolean(fileMenuEl)}
        anchorEl={fileMenuEl}
        onClose={() => setFileMenuEl(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{
          paper: {
            sx: {
              mt: '4px',
              minWidth: fileMenuEl ? Math.max(fileMenuEl.offsetWidth, 200) : 200,
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-strong)',
              borderRadius: '6px',
            },
          },
        }}
      >
        <MenuItem
          onClick={() => {
            setFileMenuEl(null);
            useAppStore.getState().openNewProtoTab();
          }}
          sx={{
            fontSize: 'var(--fs-base)',
            color: 'var(--text-primary)',
            gap: '8px',
          }}
        >
          <Plus size={ICON_SM} style={{ opacity: 0.8 }} />
          新建规范文件
        </MenuItem>
        {specs.map((file) => {
          const selected =
            baseName(tab.grpcProtoPath || '') === file.name &&
            (!file.folder ||
              baseName(parentDir(tab.grpcProtoPath || '')) === file.folder ||
              tab.grpcProtoPath === file.name);
          return (
            <MenuItem
              key={file.id}
              selected={selected}
              onClick={() => {
                setFileMenuEl(null);
                void (async () => {
                  const abs = file.folder
                    ? await api.resolveSpecPath(file.folder, file.name).catch(() => '')
                    : '';
                  updateRestTab(tab.id, {
                    grpcProtoPath: abs || (file.folder ? `${file.folder}/${file.name}` : file.name),
                    grpcProtoSource: 'spec',
                    dirty: true,
                  });
                })();
              }}
              sx={{
                fontSize: 'var(--fs-base)',
                gap: '8px',
                color: selected ? 'var(--accent)' : 'var(--text-primary)',
              }}
            >
              <Box
                component="span"
                sx={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  minWidth: 0,
                }}
              >
                {file.name}
              </Box>
              {file.folder ? (
                <Box
                  component="span"
                  sx={{
                    flexShrink: 0,
                    color: 'var(--text-muted)',
                    fontSize: 'var(--fs-base)',
                  }}
                >
                  {file.folder}
                </Box>
              ) : null}
            </MenuItem>
          );
        })}
      </Menu>
      </>
      ) : null}

      {protoSource === 'reflection' && reflectState !== 'ok' ? null : (
      <>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          minHeight: 0,
          flex: services.length === 0 && (protoSource === 'local' || protoSource === 'spec') && tab.grpcProtoPath ? '1 1 0%' : undefined,
        }}
      >
      <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>服务列表</Box>

      {(protoSource === 'local' || protoSource === 'spec') &&
      tab.grpcProtoPath &&
      services.length === 0 ? (
        <Box
          sx={{
            flex: '1 1 0%',
            minHeight: 120,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            color: 'var(--text-muted)',
            fontSize: 'var(--fs-base)',
          }}
        >
          <Box component="span">无法解析Proto文件</Box>
          <ButtonBase
            type="button"
            aria-label="重新解析Proto文件"
            disabled={parsing}
            onClick={() => setParseTick((n) => n + 1)}
            sx={{
              ...refreshIconSx,
              ...(parsing ? { animation: 'askable-reflect-spin 0.8s linear infinite' } : {}),
              '@keyframes askable-reflect-spin': {
                from: { transform: 'rotate(0deg)' },
                to: { transform: 'rotate(360deg)' },
              },
            }}
          >
            <RefreshCw size={14} />
          </ButtonBase>
        </Box>
      ) : services.length === 0 ? (
        <Box sx={{ color: 'var(--text-muted)', fontSize: 'var(--fs-sm)', py: '8px' }}>
          尚未加载任何服务。请选择 Proto 来源并导入描述文件。
        </Box>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {services.map((svc) => {
            const methods = svc.methods || [];
            return (
              <Box
                key={svc.name}
                sx={{
                  border: '1px solid #3a3a3c',
                  borderRadius: '6px',
                  px: '12px',
                  py: '10px',
                  backgroundColor: '#242426',
                }}
              >
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    mb: '8px',
                    fontSize: 'var(--fs-base)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Box component="span">{shortServiceName(svc.name)}</Box>
                  <Box component="span" sx={{ color: 'var(--text-muted)', flexShrink: 0 }}>
                    ({methods.length})
                  </Box>
                </Box>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {methods.map((raw) => {
                    const m = normalizeGrpcMethod(raw);
                    const id = `${svc.name}/${m.name}`;
                    const active = tab.grpcMethod === id;
                    return (
                      <Box
                        key={id}
                        component="span"
                        sx={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          height: 26,
                          px: '8px',
                          borderRadius: '4px',
                          fontSize: 'var(--fs-sm)',
                          color: active ? '#111' : 'var(--text-secondary)',
                          backgroundColor: active ? 'var(--accent)' : 'transparent',
                          border: active ? 'none' : '1px solid #464648',
                          pointerEvents: 'none',
                          userSelect: 'none',
                        }}
                      >
                        <GrpcMethodStreamIcon
                          clientStreaming={m.clientStreaming}
                          serverStreaming={m.serverStreaming}
                          size={12}
                        />
                        {m.name}
                      </Box>
                    );
                  })}
                </Box>
              </Box>
            );
          })}
        </Box>
      )}
      </Box>
      </>
      )}
    </Box>
  );
};

const GrpcSettingsPane: React.FC<{
  tab: RestTabState;
  onChange: (patch: Partial<RestTabState>) => void;
  settingsDirty: boolean;
}> = ({ tab, onChange, settingsDirty }) => {
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const showToast = useAppStore((s) => s.showToast);
  const restDefaults = useAppStore((s) => s.prefs.restDefaults);

  const applyBaseline = () => {
    const b = grpcSettingsBaseline(restDefaults);
    onChange({
      proxyMode: b.proxyMode,
      autoSaveHistory: b.autoSaveHistory,
      grpcBytesBase64: b.grpcBytesBase64,
      sslVerify: b.sslVerify,
      askableIdEnabled: b.askableIdEnabled,
    });
    showToast(restDefaults ? '已恢复为全局默认' : '已恢复为出厂默认');
  };

  const setAsGlobal = () => {
    const next: RestRequestDefaults = {
      protocol: restDefaults?.protocol || '自动',
      redirectMax: restDefaults?.redirectMax ?? 10,
      proxyMode: tab.proxyMode || 'none',
      autoSaveHistory: tab.autoSaveHistory !== false,
      useCookie: restDefaults?.useCookie !== false,
      askableIdEnabled: tab.askableIdEnabled !== false,
      sslVerify: tab.sslVerify !== false,
      omitParamEquals: restDefaults?.omitParamEquals !== false,
      grpcBytesBase64: tab.grpcBytesBase64 !== false,
    };
    void updatePrefs({ restDefaults: next });
    showToast('已设为全局默认，新建请求将沿用');
  };

  return (
    <Scrollbar scrollX={false} defer={false} sx={{ height: '100%' }}>
      <Box
        sx={{
          p: '10px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
        }}
      >
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 }}>
        <Box sx={{ fontSize: 'var(--fs-lg)', color: 'var(--text-primary)', fontWeight: 600 }}>请求设置</Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
          {settingsDirty ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase type="button" sx={toolIconSx} onClick={applyBaseline}>
                  <AskableGlyph code={GLYPH.SETTINGS_RESET} size={ICON_MD} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>恢复默认</TooltipContent>
            </Tooltip>
          ) : null}
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase type="button" sx={toolIconSx} onClick={setAsGlobal}>
                <AskableGlyph code={GLYPH.SETTINGS_SET_GLOBAL} size={ICON_MD} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>设为全局</TooltipContent>
          </Tooltip>
        </Box>
      </Box>

      <SettingBlock title="代理">
        <Select
          value={tab.proxyMode || 'none'}
          onValueChange={(proxyMode) => onChange({ proxyMode: proxyMode as RestTabState['proxyMode'] })}
        >
          <SelectTrigger sx={{ height: 32, width: 160 }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">不使用</SelectItem>
            <SelectItem value="debug">跟随调试</SelectItem>
            <SelectItem value="system">系统代理</SelectItem>
          </SelectContent>
        </Select>
      </SettingBlock>

      <SettingBlock title="自动保存">
        <SettingCheckRow
          checked={tab.autoSaveHistory !== false}
          onCheckedChange={(v) => onChange({ autoSaveHistory: v })}
        >
          发送请求后是否自动保存到历史记录。
        </SettingCheckRow>
      </SettingBlock>

      <SettingBlock title="bytes转Base64">
        <SettingCheckRow
          checked={tab.grpcBytesBase64 !== false}
          onCheckedChange={(v) => onChange({ grpcBytesBase64: v })}
        >
          是否将bytes类型以Base64格式输入和输出。
        </SettingCheckRow>
      </SettingBlock>

      <SettingBlock title="SSL证书校验">
        <SettingCheckRow
          checked={tab.sslVerify !== false}
          onCheckedChange={(v) => onChange({ sslVerify: v })}
        >
          检查服务器返回的SSL证书是否合法，此选项仅在发送 HTTPS / gRPCS 时有效。
        </SettingCheckRow>
      </SettingBlock>

      <SettingBlock title="Askable-Id">
        <SettingCheckRow
          checked={tab.askableIdEnabled !== false}
          onCheckedChange={(v) => onChange({ askableIdEnabled: v })}
        >
          在每次调用的元数据中自动加入 Askable-Id，便于在流量中关联请求。
        </SettingCheckRow>
      </SettingBlock>
      </Box>
    </Scrollbar>
  );
};

const SettingCheckRow: React.FC<{
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  children: React.ReactNode;
}> = ({ checked, onCheckedChange, children }) => (
  <Box
    component="label"
    sx={{
      display: 'flex',
      alignItems: 'flex-start',
      gap: '8px',
      color: 'var(--text-secondary)',
      fontSize: 'var(--fs-base)',
      lineHeight: 1.5,
      cursor: 'pointer',
    }}
  >
    <Checkbox
      checked={checked}
      onCheckedChange={onCheckedChange}
      sx={{ padding: '1px', marginRight: '-1px', marginTop: '1px', flexShrink: 0 }}
    />
    <Box component="span" sx={{ flex: '1 1 0%', minWidth: 0, pt: '1px' }}>
      {children}
    </Box>
  </Box>
);

const SettingBlock: React.FC<{ title: string; desc?: string; children: React.ReactNode }> = ({
  title,
  desc,
  children,
}) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
    <Box sx={{ fontSize: 'var(--fs-base)', fontWeight: 650, color: 'var(--text-primary)' }}>{title}</Box>
    {desc ? <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>{desc}</Box> : null}
    {children}
  </Box>
);
