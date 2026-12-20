import { ICON_MD, ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Github, List, Maximize2, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  AskableGlyph,
  GLYPH,
  ScriptExportIcon,
  ScriptImportIcon,
  ScriptResetIcon,
  ScriptTemplateIcon,
  ScriptWrapIcon,
  VsCodeIcon,
} from '../atoms/AskableIcons';
import { CodeViewer } from './CodeViewer';
import { useAppStore } from '../../store/appStore';
import { api } from '../../services/api';
import {
  DEFAULT_SCRIPT_CODE,
  downloadText,
  useWorkspaceStore,
} from '../../store/workspaceStore';
import type { ScriptMode, ScriptRule, ScriptStoreEntry } from '../../types/models';
import {
  AskableModal,
  AskableModalActionButton,
  Button,
  Scrollbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  TextInput,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  UrlMatchField,
} from '../ui';

const SCRIPT_MODE_OPTIONS: { value: ScriptMode; label: string; hint: string }[] = [
  { value: 'mutate', label: '修改流量 (mutate)', hint: '可改写请求/响应并支持展示视图' },
  { value: 'inspect', label: '仅解码展示 (inspect)', hint: '只读：原封不动转发报文，仅输出明文到检视面板' },
  { value: 'mitm_codec', label: '双轨编解码 (mitm_codec)', hint: '可改写/重加密真实报文，同时保留独立明文展示' },
  { value: 'on_demand', label: '按需解码 (on_demand)', hint: '不在抓包链路运行，仅在详情页手动触发解码' },
];

export function scriptModeLabel(mode?: ScriptMode): string {
  switch (mode) {
    case 'inspect':
      return '仅解码展示';
    case 'mitm_codec':
      return '双轨编解码';
    case 'on_demand':
      return '按需解码';
    default:
      return '修改流量';
  }
}

const fieldLabelSx = {
  mb: '6px',
  fontSize: 'var(--fs-base)',
  color: 'var(--text-secondary)',
} as const;

const fieldInputSx = {
  boxSizing: 'border-box',
  height: '34px',
  width: '100%',
  m: 0,
  borderRadius: '4px',
  border: '1px solid #464648 !important',
  backgroundColor: '#242426',
  px: '10px',
  fontSize: 'var(--fs-lg)',
  fontFamily: 'var(--font-sans)',
  color: 'var(--text-primary)',
  outline: 'none',
  '&:hover': { borderColor: '#5a5a5c !important' },
  '&:focus': { borderColor: 'var(--accent) !important' },
} as const;

const toolbarBtnSx = {
  display: 'inline-flex',
  width: 28,
  height: 28,
  flexShrink: 0,
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: '50%',
  color: 'var(--text-secondary)',
  '&:hover': { color: 'var(--text-primary)', backgroundColor: 'var(--bg-hover)' },
} as const;

export interface ScriptTemplate {
  id: string;
  name: string;
  author: string;
  mode?: ScriptMode;
  code: string;
  builtin?: boolean;
}

const BUILTIN_TEMPLATES: ScriptTemplate[] = [
  {
    id: 'aes_encrypt',
    name: 'AES加密',
    author: '@Askable',
    builtin: true,
    code: `from askable import *
from Crypto.Cipher import AES
from Crypto.Util.Padding import pad
import base64

# AES encryption key, must be 16/24/32 bytes
key = b'0123456789abcdef'
# AES encryption IV, must be 16 bytes, CBC mode needs this parameter
iv = b'0123456789abcdef'


def encrypt(text):
  # Create AES CBC cipher
  cipher = AES.new(key, AES.MODE_CBC, iv)
  # Convert text to bytes and pad
  text_bytes = text.encode('utf-8')
  padded_text = pad(text_bytes, AES.block_size)
  # Encrypt and convert to base64
  encrypted = cipher.encrypt(padded_text)
  return base64.b64encode(encrypted).decode('utf-8')


def onRequest(context, request):
  # Encrypt the payload
  # request.body = encrypt(request.body)
  return request


def onResponse(context, response):
  # Encrypt the payload
  # response.body = encrypt(response.body)
  return response
`,
  },
  {
    id: 'aes_decrypt',
    name: 'AES解密',
    author: '@Askable',
    builtin: true,
    code: `from askable import *
from Crypto.Cipher import AES
from Crypto.Util.Padding import unpad
import base64

key = b'0123456789abcdef'
iv = b'0123456789abcdef'


def decrypt(text):
  cipher = AES.new(key, AES.MODE_CBC, iv)
  encrypted = base64.b64decode(text)
  decrypted = unpad(cipher.decrypt(encrypted), AES.block_size)
  return decrypted.decode('utf-8')


def onRequest(context, request):
  # request.body = decrypt(request.body)
  return request


def onResponse(context, response):
  # response.body = decrypt(response.body)
  return response
`,
  },
  {
    id: 'aliyun_oss',
    name: '阿里云OSS签名',
    author: '@Askable',
    builtin: true,
    code: `from askable import *

# Fill in your Aliyun OSS credentials and implement signing as needed.

def onRequest(context, request):
  # request.headers['Authorization'] = 'OSS ...'
  return request
`,
  },
  {
    id: 'aws_sign',
    name: 'AWS签名',
    author: '@Askable',
    builtin: true,
    code: `from askable import *

# Fill in your AWS credentials and implement SigV4 signing as needed.

def onRequest(context, request):
  # request.headers['Authorization'] = 'AWS4-HMAC-SHA256 ...'
  return request
`,
  },
  {
    id: 'inspect_aes_decrypt',
    name: '只读解码展示（AES）',
    author: '@Askable',
    mode: 'inspect',
    builtin: true,
    code: `from askable import *
from Crypto.Cipher import AES
from Crypto.Util.Padding import unpad
import base64, json

# 只读解码模式（inspect）：不会修改真实发往服务器或返回客户端的密文
KEY = b'0123456789abcdef'

def decrypt_aes_ecb(b64_text):
  cipher = AES.new(KEY, AES.MODE_ECB)
  raw = unpad(cipher.decrypt(base64.b64decode(b64_text)), AES.block_size)
  return raw.decode('utf-8')

def onRequest(context, request):
  if not request.body:
    return request
  plain = decrypt_aes_ecb(request.body)
  try:
    body_obj = json.loads(plain)
  except Exception:
    body_obj = plain
  context.display.set(
    body=body_obj,
    content_type='application/json',
    label='AES 解密',
  )
  return request
`,
  },
  {
    id: 'mitm_envelope_codec',
    name: '双轨信封编解码（RSA+AES）',
    author: '@Askable',
    mode: 'mitm_codec',
    builtin: true,
    code: `from askable import *
from cryptography.hazmat.primitives import serialization, padding as sym_padding
from cryptography.hazmat.primitives.asymmetric import padding as asym_padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
import base64, json

# 通用双轨模板（使用标准 cryptography 库）：
# 响应阶段替换公钥并记录 token -> 真实公钥；
# 请求阶段用代理私钥解出对称密钥与明文展示（context.display），再用真实公钥重加密透传（wire）。
PROXY_PRIVATE_PEM = b'''-----BEGIN RSA PRIVATE KEY-----
# 请替换为本地生成的代理 RSA 私钥 PEM（建议 2048 位）
-----END RSA PRIVATE KEY-----'''

PROXY_PUBLIC_B64 = ''  # 对应公钥 Base64 (X.509 SubjectPublicKeyInfo)

def onResponse(context, response):
  # 示例：拦截公钥下发接口，缓存 token -> real_public_key 并替换为 PROXY_PUBLIC_B64
  # data = json.loads(response.body)
  # context.store.set(f"tpk:{data['token']}", data['publicKey'], ttl=600)
  # data['publicKey'] = PROXY_PUBLIC_B64
  # response.body = data
  return response

def onRequest(context, request):
  # 示例：从 query / body 读取密文并用代理私钥解出对称密钥，
  # 调用 context.display.set(queries=..., body=..., content_type='application/json')
  # 若缺少缓存映射，可调用 context.respond(200, {'code': '7009'}) 触发客户端刷新握手
  return request
`,
  },
  {
    id: 'md5_sign',
    name: '请求参数MD5签名',
    author: '@Askable',
    builtin: true,
    code: `from askable import *
import hashlib

def onRequest(context, request):
  # payload = request.body or ''
  # request.queries['sign'] = hashlib.md5(payload.encode()).hexdigest()
  return request
`,
  },
];

const MY_TEMPLATES_KEY = 'askable.scriptMyTemplates.v1';

function loadMyTemplates(): ScriptTemplate[] {
  try {
    const raw = localStorage.getItem(MY_TEMPLATES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveMyTemplates(items: ScriptTemplate[]) {
  try {
    localStorage.setItem(MY_TEMPLATES_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

/** Official「脚本模板」built-in modal. */
export const ScriptTemplatesModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.scriptTemplatesOpen);
  const setOpen = useWorkspaceStore((s) => s.setScriptTemplatesOpen);
  const patchDraft = useWorkspaceStore((s) => s.patchScriptDraft);
  const showToast = useAppStore((s) => s.showToast);

  const [tab, setTab] = useState<'mine' | 'repo'>('repo');
  const [mine, setMine] = useState<ScriptTemplate[]>(() => loadMyTemplates());
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMine(loadMyTemplates());
    setTab('repo');
    setSelectedId(BUILTIN_TEMPLATES[0]?.id ?? null);
  }, [open]);

  const list = tab === 'mine' ? mine : BUILTIN_TEMPLATES;
  const selected = list.find((t) => t.id === selectedId) ?? null;

  useEffect(() => {
    if (!open) return;
    if (list.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!list.some((t) => t.id === selectedId)) {
      setSelectedId(list[0].id);
    }
  }, [open, list, selectedId]);

  const applyTemplate = (tpl: ScriptTemplate) => {
    const consumer = useWorkspaceStore.getState().scriptTemplateConsumer;
    if (consumer) {
      consumer(tpl.code, tpl.name || '未命名');
      useWorkspaceStore.getState().setScriptTemplateConsumer(null);
      setOpen(false);
      showToast(`已应用模板：${tpl.name}`);
      return;
    }
    patchDraft({
      code: tpl.code,
      name: tpl.name || '未命名',
      ...(tpl.mode ? { mode: tpl.mode } : {}),
    });
    setOpen(false);
    showToast(`已应用模板：${tpl.name}`);
  };

  const addCurrentAsMine = () => {
    const draft = useWorkspaceStore.getState().scriptDraft;
    if (!draft?.code?.trim()) {
      showToast('当前脚本为空，无法保存为模板');
      return;
    }
    const item: ScriptTemplate = {
      id: `mine_${Date.now()}`,
      name: draft.name?.trim() || '未命名',
      author: '@Me',
      code: draft.code,
    };
    const next = [item, ...mine];
    setMine(next);
    saveMyTemplates(next);
    setTab('mine');
    setSelectedId(item.id);
    showToast('已保存到我的模板');
  };

  return (
    <AskableModal
      open={open}
      onOpenChange={setOpen}
      title="脚本模板"
      width={920}
      height={620}
      showClose
      zIndex={1500}
      bodySx={{
        p: 0,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        flex: 1,
        overflow: 'hidden',
        margin: '0 16px 16px',
      }}
    >
      <Box sx={{ display: 'flex', minHeight: 0, flex: 1 }}>
        <Box
          sx={{
            display: 'flex',
            width: 260,
            flexShrink: 0,
            flexDirection: 'column',
            borderRight: '1px solid #424244',
            minHeight: 0,
          }}
        >
          <Box sx={{ display: 'flex', flexShrink: 0, gap: '16px', px: '14px', pt: '10px' }}>
            {(
              [
                { id: 'mine', label: '我的模板' },
                { id: 'repo', label: '模板仓库' },
              ] as const
            ).map((t) => {
              const active = tab === t.id;
              return (
                <ButtonBase
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  sx={{
                    pb: '8px',
                    fontSize: 'var(--fs-base)',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
                    '&:hover': { color: 'var(--text-primary)' },
                  }}
                >
                  {t.label}
                </ButtonBase>
              );
            })}
          </Box>

          {list.length === 0 ? (
            <Box
              sx={{
                display: 'flex',
                flex: '1 1 0%',
                minHeight: 0,
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-disabled)',
                fontSize: 'var(--fs-base)',
              }}
            >
              这里空空如也
            </Box>
          ) : (
            <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', minHeight: 0 }}>
              {list.map((tpl) => {
                const active = selectedId === tpl.id;
                return (
                  <ButtonBase
                    key={tpl.id}
                    type="button"
                    onClick={() => setSelectedId(tpl.id)}
                    onDoubleClick={() => applyTemplate(tpl)}
                    sx={{
                      display: 'flex',
                      width: '100%',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: '2px',
                      px: '14px',
                      py: '10px',
                      borderBottom: '1px solid #3a3a3c',
                      textAlign: 'left',
                      backgroundColor: active
                        ? 'color-mix(in srgb, var(--accent) 14%, transparent)'
                        : 'transparent',
                      '&:hover': { backgroundColor: 'var(--bg-hover)' },
                    }}
                  >
                    <Box
                      sx={{
                        fontSize: 'var(--fs-base)',
                        fontWeight: 600,
                        color: 'var(--accent)',
                      }}
                    >
                      {tpl.name}
                    </Box>
                    <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-disabled)' }}>
                      {tpl.author}
                    </Box>
                  </ButtonBase>
                );
              })}
            </Scrollbar>
          )}

          {tab === 'mine' && (
            <Box
              sx={{
                display: 'flex',
                flexShrink: 0,
                alignItems: 'center',
                justifyContent: 'space-between',
                height: 40,
                px: '12px',
                borderTop: '1px solid #424244',
              }}
            >
              <ButtonBase type="button" title="新建模板" onClick={addCurrentAsMine} sx={toolbarBtnSx}>
                <Plus size={ICON_MD} />
              </ButtonBase>
              <ButtonBase
                type="button"
                title="刷新"
                onClick={() => setMine(loadMyTemplates())}
                sx={toolbarBtnSx}
              >
                <RefreshCw size={ICON_SM} />
              </ButtonBase>
            </Box>
          )}
        </Box>

        <Box sx={{ display: 'flex', minWidth: 0, flex: 1, flexDirection: 'column', minHeight: 0 }}>
          {selected ? (
            <>
              <Box
                sx={{
                  display: 'flex',
                  flexShrink: 0,
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  height: 40,
                  px: '10px',
                  borderBottom: '1px solid #424244',
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {tab === 'repo' && (
                    <>
                      <Box sx={{ color: 'var(--text-secondary)', display: 'inline-flex' }}>
                        <Github size={ICON_MD} />
                      </Box>
                    </>
                  )}
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <ButtonBase
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(selected.code);
                          showToast('模板代码已复制');
                        }}
                        sx={toolbarBtnSx}
                      >
                        <Copy size={ICON_MD} />
                      </ButtonBase>
                    </TooltipTrigger>
                    <TooltipContent>复制</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <ButtonBase
                        type="button"
                        onClick={() => applyTemplate(selected)}
                        sx={toolbarBtnSx}
                      >
                        <Maximize2 size={ICON_MD} />
                      </ButtonBase>
                    </TooltipTrigger>
                    <TooltipContent>应用到编辑器</TooltipContent>
                  </Tooltip>
                </Box>
              </Box>
              <Box sx={{ minHeight: 0, flex: 1 }}>
                <CodeViewer value={selected.code} language="python" readOnly themeMode="dark" />
              </Box>
            </>
          ) : (
            <Box
              sx={{
                display: 'flex',
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-disabled)',
                fontSize: 'var(--fs-base)',
              }}
            >
              这里空空如也
            </Box>
          )}
        </Box>
      </Box>
    </AskableModal>
  );
};

/** Official script editor — opened directly from the traffic「脚本」menu. */
export const ScriptModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.scriptModalOpen);
  const draft = useWorkspaceStore((s) => s.scriptDraft);
  const close = useWorkspaceStore((s) => s.closeScriptModal);
  const patchDraft = useWorkspaceStore((s) => s.patchScriptDraft);
  const saveScript = useWorkspaceStore((s) => s.saveScript);
  const setTemplatesOpen = useWorkspaceStore((s) => s.setScriptTemplatesOpen);
  const setScriptManagerOpen = useWorkspaceStore((s) => s.setScriptManagerOpen);
  const setEnabled = useWorkspaceStore((s) => s.setScriptEnabled);
  const liveScriptLogs = useWorkspaceStore((s) => s.liveScriptLogs);
  const clearLiveScriptLogs = useWorkspaceStore((s) => s.clearLiveScriptLogs);
  const showToast = useAppStore((s) => s.showToast);
  const themeMode = useAppStore((s) => s.prefs.themeMode);

  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [wrap, setWrap] = useState(false);
  const [consoleOpen, setConsoleOpen] = useState(true);
  const [consoleTimestamp, setConsoleTimestamp] = useState(false);
  const [consoleWrap, setConsoleWrap] = useState(false);
  const [consoleLogs, setConsoleLogs] = useState<{ text: string; at: number; level?: string }[]>([]);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const savedSnapshot = useRef('');
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open || !draft) return;
    savedSnapshot.current = JSON.stringify({
      name: draft.name,
      method: draft.method || '',
      url: draft.url,
      wildcard: draft.wildcard,
      mode: draft.mode || 'mutate',
      code: draft.code,
    });
    setDirty(false);
    setConsoleLogs([]);
    const lines = Math.max(1, (draft.code || '').split('\n').length);
    setCursor({ line: lines, col: 1 });
  }, [open, draft?.id]);

  useEffect(() => {
    if (!open || !draft) return;
    const snap = JSON.stringify({
      name: draft.name,
      method: draft.method || '',
      url: draft.url,
      wildcard: draft.wildcard,
      mode: draft.mode || 'mutate',
      code: draft.code,
    });
    setDirty(snap !== savedSnapshot.current);
  }, [open, draft]);

  const canSave = Boolean(draft && draft.url.trim() && draft.code.trim());

  const handleSave = async (quiet = false) => {
    if (!draft || !canSave || saving) return;
    setSaving(true);
    try {
      const saved = await saveScript(
        {
          ...draft,
          mode: draft.mode || 'mutate',
          onRequest: draft.code.includes('onRequest') || draft.code.includes('onInspectRequest') || draft.onRequest,
          onResponse: draft.code.includes('onResponse') || draft.code.includes('onInspectResponse') || draft.onResponse,
        },
        { keepOpen: true }
      );
      await setEnabled(true);
      savedSnapshot.current = JSON.stringify({
        name: saved.name,
        method: saved.method || '',
        url: saved.url,
        wildcard: saved.wildcard,
        mode: saved.mode || 'mutate',
        code: saved.code,
      });
      setDirty(false);
      if (!quiet) showToast('脚本已保存');
    } catch (err) {
      if (!quiet) showToast(String((err as Error)?.message || err || '保存失败'));
    } finally {
      setSaving(false);
    }
  };

  // Official: auto-save while editing; status shows 已保存 / 未保存.
  useEffect(() => {
    if (!open || !draft || !dirty || !canSave) return;
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(() => {
      void handleSave(true);
    }, 800);
    return () => {
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, dirty, draft?.name, draft?.method, draft?.url, draft?.wildcard, draft?.mode, draft?.code, canSave]);

  const handleDryRun = async () => {
    if (!draft || testing) return;
    setTesting(true);
    setConsoleOpen(true);
    try {
      const appState = useAppStore.getState();
      const targetId = appState.selectedIds[0] || appState.items[appState.items.length - 1]?.id || '';
      const hasRespFn = draft.code.includes('onResponse') || draft.code.includes('onInspectResponse');
      const hasReqFn = draft.code.includes('onRequest') || draft.code.includes('onInspectRequest');
      const stage: 'request' | 'response' = !hasReqFn && hasRespFn ? 'response' : 'request';
      const res = await api.dryRunScript(draft.code, stage, draft.mode || 'mutate', targetId);
      const now = Date.now();
      const nextEntries: { text: string; at: number; level?: string }[] = [
        { text: `=== 试跑 (${stage}${targetId ? ` · 记录#${targetId}` : ' · 示例载荷'}) ===`, at: now },
      ];
      for (const l of res.logs || []) {
        nextEntries.push({ text: l.message, at: l.timestampMs || now, level: l.level });
      }
      if (!res.ok) {
        nextEntries.push({ text: `错误: ${res.error || '执行失败'}`, at: now, level: 'error' });
      } else {
        if (res.decoded) {
          nextEntries.push({
            text: `[展示视图 Display] ${res.decoded.label || ''}\n${res.decoded.bodyText || JSON.stringify(res.decoded.queries || {})}`,
            at: now,
          });
        }
        if (res.shortCircuit) {
          nextEntries.push({
            text: `[短接响应 Short-Circuit] HTTP ${res.shortCircuit.statusCode}\n${res.shortCircuit.bodyText || ''}`,
            at: now,
          });
        } else if (res.wireModified) {
          nextEntries.push({
            text: `[线上报文 Wire 已修改]\n${res.wireBodyText || '(空)'}`,
            at: now,
          });
        } else if (!res.decoded && !(res.logs && res.logs.length > 0)) {
          nextEntries.push({ text: '执行完成（未修改线上报文，也未输出展示视图）', at: now });
        }
      }
      setConsoleLogs((prev) => [...prev, ...nextEntries].slice(-120));
    } catch (err) {
      setConsoleLogs((prev) => [
        ...prev,
        { text: `试跑异常: ${String((err as Error)?.message || err)}`, at: Date.now(), level: 'error' },
      ]);
    } finally {
      setTesting(false);
    }
  };

  const mergedLogs = useMemo(() => {
    if (!draft) return consoleLogs;
    const matchedLive = liveScriptLogs
      .filter((l) => !draft.id || !l.ruleId || l.ruleId === draft.id || l.ruleName === draft.name)
      .map((l) => ({
        text: `[${l.stage}] ${l.message}`,
        at: l.timestampMs || Date.now(),
        level: l.level,
      }));
    return [...matchedLive, ...consoleLogs].sort((a, b) => a.at - b.at).slice(-150);
  }, [liveScriptLogs, consoleLogs, draft]);

  const handleReset = () => {
    if (!draft) return;
    patchDraft({ code: DEFAULT_SCRIPT_CODE });
    showToast('已重置为默认脚本');
  };

  const handleImport = async (file: File) => {
    const text = await file.text();
    patchDraft({ code: text });
    showToast(`已导入：${file.name}`);
  };

  const handleExport = () => {
    if (!draft) return;
    downloadText(draft.code, `${draft.name || 'script'}.py`, 'text/x-python');
    showToast('脚本已导出');
  };

  const handleOpenVsCode = () => {
    if (!draft) return;
    void (async () => {
      try {
        await api.openInVSCode(draft.code || '', `${draft.name || 'script'}.py`);
        showToast('已在编辑器打开');
      } catch (err) {
        showToast(String((err as Error)?.message || err || '打开失败'));
      }
    })();
  };

  if (!open || !draft) {
    return <ScriptTemplatesModal />;
  }

  return (
    <>
      <AskableModal
        open={open}
        onOpenChange={(v) => !v && close()}
        title="脚本编辑器"
        width={980}
        height={680}
        showClose
        bodySx={{
          p: 0,
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          flex: 1,
          overflow: 'hidden',
          margin: '0 16px 16px',
        }}
      >
        <Box sx={{ display: 'flex', minHeight: 0, flex: 1 }}>
          <Box
            sx={{
              display: 'flex',
              minWidth: 0,
              flex: '1 1 0%',
              flexDirection: 'column',
              borderRight: consoleOpen ? '1px solid #424244' : 'none',
              minHeight: 0,
            }}
          >
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 220px', gap: '10px', flexShrink: 0, px: '14px', pt: '12px', pb: '8px' }}>
              <Box>
                <Box sx={fieldLabelSx}>名称</Box>
                <TextInput
                  value={draft.name}
                  onChange={(e) => patchDraft({ name: e.target.value })}
                  sx={fieldInputSx}
                />
              </Box>
              <Box>
                <Box sx={fieldLabelSx}>运行模式</Box>
                <Select
                  value={draft.mode || 'mutate'}
                  onValueChange={(val) => patchDraft({ mode: val as ScriptMode })}
                >
                  <SelectTrigger sx={{ height: '34px', backgroundColor: '#242426', border: '1px solid #464648' }}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent sx={{ zIndex: 1600 }}>
                    {SCRIPT_MODE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Box>
            </Box>
            <Box sx={{ px: '14px', pb: '8px', fontSize: 'var(--fs-sm)', color: 'var(--text-disabled)' }}>
              {SCRIPT_MODE_OPTIONS.find((o) => o.value === (draft.mode || 'mutate'))?.hint}
            </Box>

            <Box sx={{ flexShrink: 0, px: '14px', pb: '10px' }}>
              <UrlMatchField
                value={draft.url}
                onChange={(url) => patchDraft({ url })}
                required
                showMethod
                method={draft.method || ''}
                onMethodChange={(method) => patchDraft({ method })}
                showWildcard
                wildcard={draft.wildcard}
                onWildcardChange={(wildcard) => patchDraft({ wildcard })}
                placeholder="https://example.com/api"
              />
            </Box>

            <Box
              sx={{
                display: 'flex',
                flexShrink: 0,
                alignItems: 'center',
                justifyContent: 'space-between',
                px: '14px',
                pb: '6px',
              }}
            >
              <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Box
                  sx={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    backgroundColor: dirty ? 'var(--warn-yellow)' : 'var(--askable-green)',
                  }}
                />
                <Box
                  sx={{
                    fontSize: 'var(--fs-sm)',
                    color: dirty ? 'var(--warn-yellow)' : 'var(--askable-green)',
                  }}
                >
                  {dirty ? '未保存' : '已保存'}
                </Box>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase
                      type="button"
                      onClick={() => void handleDryRun()}
                      disabled={testing}
                      sx={[toolbarBtnSx, { color: 'var(--askable-green)' }]}
                    >
                      <Play size={ICON_MD} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>用选中抓包试跑 (Dry Run)</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase
                      type="button"
                      onClick={() => setScriptManagerOpen(true)}
                      sx={toolbarBtnSx}
                    >
                      <List size={ICON_MD} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>管理全部脚本规则</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase type="button" onClick={handleOpenVsCode} sx={toolbarBtnSx}>
                      <VsCodeIcon size={ICON_MD} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>VS Code打开</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase type="button" onClick={() => setTemplatesOpen(true)} sx={toolbarBtnSx}>
                      <ScriptTemplateIcon size={ICON_MD} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>脚本模板</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase type="button" onClick={handleReset} sx={toolbarBtnSx}>
                      <ScriptResetIcon size={ICON_MD} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>重置脚本</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      sx={toolbarBtnSx}
                    >
                      <ScriptImportIcon size={ICON_MD} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>导入脚本</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase type="button" onClick={handleExport} sx={toolbarBtnSx}>
                      <ScriptExportIcon size={ICON_MD} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>导出脚本</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase
                      type="button"
                      onClick={() => setWrap((v) => !v)}
                      sx={[
                        toolbarBtnSx,
                        wrap ? { color: 'var(--accent)' } : { color: 'var(--text-secondary)' },
                      ]}
                    >
                      <ScriptWrapIcon size={ICON_MD} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>自动换行</TooltipContent>
                </Tooltip>
              </Box>
            </Box>

            <Box sx={{ minHeight: 0, flex: 1, borderTop: '1px solid #424244' }}>
              <CodeViewer
                value={draft.code}
                language="python"
                readOnly={false}
                themeMode={themeMode === 'light' ? 'light' : 'dark'}
                wrap={wrap}
                cursorAtEnd
                onChange={(next) => patchDraft({ code: next })}
                onCursorChange={(line, col) => setCursor({ line, col })}
              />
            </Box>
          </Box>

          {consoleOpen && (
            <Box
              sx={{
                display: 'flex',
                width: 280,
                flexShrink: 0,
                flexDirection: 'column',
                alignSelf: 'stretch',
                minHeight: 0,
                backgroundColor: '#252527',
              }}
            >
              {mergedLogs.length === 0 ? (
                <Box
                  sx={{
                    display: 'flex',
                    flex: '1 1 0%',
                    minHeight: 0,
                    height: '100%',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    px: '20px',
                    textAlign: 'center',
                  }}
                >
                  <Box
                    sx={{
                      fontSize: 'var(--fs-lg)',
                      fontWeight: 500,
                      color: 'var(--text-primary)',
                    }}
                  >
                    脚本控制台
                  </Box>
                  <Box
                    sx={{
                      fontSize: 'var(--fs-base)',
                      lineHeight: 1.5,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    脚本运行日志显示在这里
                  </Box>
                </Box>
              ) : (
                <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', minHeight: 0, p: '12px' }}>
                  {mergedLogs.map((line, i) => {
                    const time = new Date(line.at);
                    const stamp = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}:${String(time.getSeconds()).padStart(2, '0')}`;
                    return (
                      <Box
                        key={`${line.at}_${i}`}
                        sx={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: 'var(--fs-sm)',
                          color: line.level === 'error' ? 'var(--status-5xx)' : 'var(--text-secondary)',
                          whiteSpace: consoleWrap ? 'pre-wrap' : 'pre',
                          overflowWrap: consoleWrap ? 'anywhere' : 'normal',
                          overflowX: consoleWrap ? 'hidden' : 'auto',
                          mb: '4px',
                        }}
                      >
                        {consoleTimestamp ? `[${stamp}] ${line.text}` : line.text}
                      </Box>
                    );
                  })}
                </Scrollbar>
              )}
            </Box>
          )}
        </Box>

        {/* Official bottom bar: line/col + panel toggle on left; console actions under right panel. */}
        <Box
          sx={{
            display: 'flex',
            flexShrink: 0,
            alignItems: 'stretch',
            height: 36,
            borderTop: '1px solid #424244',
            backgroundColor: '#2B2B2B',
          }}
        >
          <Box
            sx={{
              display: 'flex',
              minWidth: 0,
              flex: '1 1 0%',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              pl: '14px',
              pr: '8px',
              borderRight: consoleOpen ? '1px solid #424244' : 'none',
            }}
          >
            <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-disabled)' }}>
              行{cursor.line}, 列{cursor.col}
            </Box>
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase
                  type="button"
                  onClick={() => setConsoleOpen((v) => !v)}
                  sx={[toolbarBtnSx, consoleOpen ? { color: 'var(--accent)' } : null]}
                >
                  <AskableGlyph code={GLYPH.SIDEBAR_TOGGLE} size={ICON_MD} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>{consoleOpen ? '隐藏控制台' : '显示控制台'}</TooltipContent>
            </Tooltip>
          </Box>
          {consoleOpen && (
            <Box
              sx={{
                display: 'flex',
                width: 280,
                flexShrink: 0,
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                px: '8px',
                backgroundColor: '#252527',
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase
                      type="button"
                      onClick={() => setConsoleTimestamp((v) => !v)}
                      sx={[toolbarBtnSx, consoleTimestamp ? { color: 'var(--accent)' } : null]}
                    >
                      <AskableGlyph code={GLYPH.TIMER_CLOCK} size={ICON_MD} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>{consoleTimestamp ? '隐藏时间戳' : '显示时间戳'}</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase
                      type="button"
                      onClick={() => setConsoleWrap((v) => !v)}
                      sx={[toolbarBtnSx, consoleWrap ? { color: 'var(--accent)' } : null]}
                    >
                      <ScriptWrapIcon size={ICON_MD} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>自动换行</TooltipContent>
                </Tooltip>
              </Box>
              <Tooltip>
                <TooltipTrigger asChild>
                  <ButtonBase
                    type="button"
                    onClick={() => {
                      setConsoleLogs([]);
                      clearLiveScriptLogs();
                    }}
                    sx={toolbarBtnSx}
                  >
                    <AskableGlyph code={GLYPH.TRASH} size={ICON_MD} />
                  </ButtonBase>
                </TooltipTrigger>
                <TooltipContent>清空</TooltipContent>
              </Tooltip>
            </Box>
          )}
        </Box>

        <Box
          component="input"
          ref={fileInputRef}
          type="file"
          accept=".py,.txt,text/plain"
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void handleImport(file);
          }}
          sx={{ display: 'none' }}
        />
      </AskableModal>

      <ScriptTemplatesModal />
    </>
  );
};

/** Script rule & persistent KV store manager modal. */
export const ScriptManagerModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.scriptManagerOpen);
  const setOpen = useWorkspaceStore((s) => s.setScriptManagerOpen);
  const scripts = useWorkspaceStore((s) => s.scripts);
  const scriptEnabled = useWorkspaceStore((s) => s.scriptEnabled);
  const setScriptEnabled = useWorkspaceStore((s) => s.setScriptEnabled);
  const saveScript = useWorkspaceStore((s) => s.saveScript);
  const deleteScript = useWorkspaceStore((s) => s.deleteScript);
  const openScriptModal = useWorkspaceStore((s) => s.openScriptModal);
  const refreshScripts = useWorkspaceStore((s) => s.refreshScripts);
  const showToast = useAppStore((s) => s.showToast);

  const [tab, setTab] = useState<'rules' | 'store'>('rules');
  const [storeEntries, setStoreEntries] = useState<ScriptStoreEntry[]>([]);

  const loadStore = async () => {
    try {
      const list = await api.listScriptStore();
      setStoreEntries(Array.isArray(list) ? list : []);
    } catch {
      setStoreEntries([]);
    }
  };

  useEffect(() => {
    if (!open) return;
    void refreshScripts();
    void loadStore();
  }, [open, refreshScripts]);

  const handleToggleRule = async (rule: ScriptRule) => {
    await saveScript({ ...rule, enabled: !rule.enabled }, { keepOpen: true });
    showToast(`${rule.name} 已${!rule.enabled ? '启用' : '停用'}`);
  };

  const handleDeleteRule = async (rule: ScriptRule) => {
    await deleteScript(rule.id);
    showToast(`已删除脚本：${rule.name}`);
  };

  const handleClearStore = async () => {
    const next = await api.clearScriptStore();
    setStoreEntries(Array.isArray(next) ? next : []);
    showToast('已清空脚本持久化 KV 缓存');
  };

  return (
    <AskableModal
      open={open}
      onOpenChange={setOpen}
      title="脚本与编解码管理"
      width={760}
      height={540}
      showClose
      zIndex={1450}
      bodySx={{ p: 0, display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}
      footerLeft={
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Switch
            checked={scriptEnabled}
            onCheckedChange={(v) => void setScriptEnabled(Boolean(v))}
          />
          <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
            {scriptEnabled ? '脚本引擎已全局启用' : '脚本引擎已全局暂停'}
          </Box>
        </Box>
      }
      footerRight={
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {tab === 'rules' && (
            <Button
              size="sm"
              onClick={() => {
                setOpen(false);
                openScriptModal();
              }}
            >
              <Plus size={ICON_SM} />
              新建脚本
            </Button>
          )}
          <AskableModalActionButton onClick={() => setOpen(false)}>关闭</AskableModalActionButton>
        </Box>
      }
    >
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: '16px', py: '8px', borderBottom: '1px solid var(--border-subtle)' }}>
        <Box sx={{ display: 'flex', gap: '12px' }}>
          {(
            [
              { id: 'rules', label: `规则列表 (${scripts.length})` },
              { id: 'store', label: `KV 状态缓存 (${storeEntries.length})` },
            ] as const
          ).map((t) => (
            <ButtonBase
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                if (t.id === 'store') void loadStore();
              }}
              sx={{
                pb: '4px',
                fontSize: 'var(--fs-base)',
                fontWeight: tab === t.id ? 600 : 400,
                color: tab === t.id ? 'var(--accent)' : 'var(--text-secondary)',
                borderBottom: tab === t.id ? '2px solid var(--accent)' : '2px solid transparent',
              }}
            >
              {t.label}
            </ButtonBase>
          ))}
        </Box>
        {tab === 'store' && storeEntries.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => void handleClearStore()}>
            <Trash2 size={ICON_SM} />
            清空缓存
          </Button>
        )}
      </Box>

      {tab === 'rules' ? (
        scripts.length === 0 ? (
          <Box sx={{ display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 'var(--fs-base)' }}>
            暂无脚本规则，点击右下角「新建脚本」创建
          </Box>
        ) : (
          <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', minHeight: 0, p: '12px 16px' }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {scripts.map((r) => (
                <Box
                  key={r.id}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    p: '10px 12px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-panel-alt)',
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                    <Switch checked={r.enabled} onCheckedChange={() => void handleToggleRule(r)} />
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Box component="span" sx={{ fontWeight: 600, fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}>
                          {r.name}
                        </Box>
                        <Box
                          component="span"
                          sx={{
                            px: '6px',
                            py: '1px',
                            borderRadius: '4px',
                            fontSize: 'var(--fs-xs)',
                            backgroundColor: 'color-mix(in srgb, var(--accent) 16%, transparent)',
                            color: 'var(--accent)',
                          }}
                        >
                          {scriptModeLabel(r.mode)}
                        </Box>
                      </Box>
                      <Box sx={{ mt: '2px', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {(r.method || 'ANY').toUpperCase()} {r.url}
                      </Box>
                    </Box>
                  </Box>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setOpen(false);
                        openScriptModal(r);
                      }}
                    >
                      编辑
                    </Button>
                    <ButtonBase
                      type="button"
                      title="删除"
                      onClick={() => void handleDeleteRule(r)}
                      sx={toolbarBtnSx}
                    >
                      <Trash2 size={ICON_SM} />
                    </ButtonBase>
                  </Box>
                </Box>
              ))}
            </Box>
          </Scrollbar>
        )
      ) : storeEntries.length === 0 ? (
        <Box sx={{ display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 'var(--fs-base)' }}>
          当前没有跨请求 KV 状态缓存（脚本调用 context.store.set 后会显示在这里）
        </Box>
      ) : (
        <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', minHeight: 0, p: '12px 16px' }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {storeEntries.map((entry) => (
              <Box
                key={entry.key}
                sx={{
                  p: '8px 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-panel-alt)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 'var(--fs-sm)',
                }}
              >
                <Box sx={{ display: 'flex', justifyContent: 'space-between', color: 'var(--accent)', mb: '4px' }}>
                  <span>{entry.key}</span>
                  {entry.expiresAtMs ? (
                    <Box component="span" sx={{ color: 'var(--text-muted)' }}>
                      过期: {new Date(entry.expiresAtMs).toLocaleTimeString()}
                    </Box>
                  ) : null}
                </Box>
                <Box sx={{ color: 'var(--text-primary)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                  {typeof entry.value === 'string' ? entry.value : JSON.stringify(entry.value)}
                </Box>
              </Box>
            ))}
          </Box>
        </Scrollbar>
      )}
    </AskableModal>
  );
};
