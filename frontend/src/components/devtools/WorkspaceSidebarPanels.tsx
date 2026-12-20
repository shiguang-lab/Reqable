import Box from '@mui/material/Box';
import ListItemButton from '@mui/material/ListItemButton';
import MuiMenu from '@mui/material/Menu';
import MuiMenuItem from '@mui/material/MenuItem';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Events } from '@wailsio/runtime';
import {
  ArrowLeftRight,
  Box as CubeIcon,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Crosshair,
  FileInput,
  FileOutput,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe,
  KeyRound,
  Link2,
  Lock,
  MoreHorizontal,
  PackageOpen,
  Pencil,
  Plus,
  QrCode,
  Radio,
  RotateCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { TOOL_CATEGORIES, TOOL_CATALOG } from './toolbox/toolCatalog';
import { ToolIcon } from './toolbox/ToolIcon';
import { DEFAULT_RAW_HTTP_MESSAGE, useAppStore, type RestBodyType } from '../../store/appStore';
import { downloadText, useWorkspaceStore } from '../../store/workspaceStore';
import { api } from '../../services/api';
import { buildCurlFromParts, parseCurl } from '../../lib/curl';
import { buildAskableCollectionJSON, buildPostmanCollectionJSON } from '../../lib/collectionExport';
import { serializeFormParts } from '../../lib/restHeaders';
import type { DebugSessionMeta, Environment, EnvVarItem, HeaderEntry, RestHistoryEntry, SavedRequest } from '../../types/models';
import { Scrollbar } from '../ui/scrollbar';
import { ICON_SM } from '../../designsystem/iconSizes';
import { AskableGlyph, GLYPH } from '../atoms/AskableIcons';
import { selectMethodColor } from '../atoms/Badges';
import {
  AskableModal,
  AskableModalActionButton,
  Checkbox,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TextInput,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../ui';

export const WorkspaceSidebarPanels: React.FC = () => {
  const activeNav = useAppStore((s) => s.activeNav);
  if (activeNav === 'collections') return <CollectionsPanel />;
  if (activeNav === 'environments') return <EnvironmentsPanel />;
  if (activeNav === 'history') return <HistoryPanel />;
  if (activeNav === 'mobile') return <DevicesPanel />;
  if (activeNav === 'tools') return <ToolsPanel />;
  return null;
};

const PanelHeader: React.FC<{ title: string; actions?: React.ReactNode }> = ({ title, actions }) => (
  <Box sx={{ display: 'flex', height: '31px', flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', px: '0.875rem' }}>
    <Box component="span" sx={{ fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>{title}</Box>
    {actions}
  </Box>
);

type ParsedImportedCollection = {
  folder: string;
  overview?: string;
  params?: HeaderEntry[];
  headers?: HeaderEntry[];
  scriptEnabled?: boolean;
  script?: string;
  authType?: string;
  authUser?: string;
  authPass?: string;
  authToken?: string;
  authKey?: string;
  authValue?: string;
  authApiKeyIn?: 'header' | 'query';
  authDigestRealm?: string;
  authDigestAlgorithm?: string;
  authDigestQop?: string;
  authDigestNonce?: string;
  authDigestOpaque?: string;
  requests: Omit<SavedRequest, 'id'>[];
};

function postmanAuthField(list: unknown, key: string): string {
  if (!Array.isArray(list)) return '';
  const hit = list.find((item) => item && typeof item === 'object' && (item as Record<string, unknown>).key === key);
  return hit && typeof hit === 'object' ? String((hit as Record<string, unknown>).value || '') : '';
}

function readPostmanAuth(auth: unknown): Partial<SavedRequest> {
  if (!auth || typeof auth !== 'object') return { authType: 'inherit' };
  const a = auth as Record<string, unknown>;
  const type = String(a.type || '').toLowerCase();
  if (type === 'bearer') return { authType: 'bearer', authToken: postmanAuthField(a.bearer, 'token') };
  if (type === 'basic') {
    return { authType: 'basic', authUser: postmanAuthField(a.basic, 'username'), authPass: postmanAuthField(a.basic, 'password') };
  }
  if (type === 'apikey') {
    return {
      authType: 'apikey',
      authKey: postmanAuthField(a.apikey, 'key'),
      authValue: postmanAuthField(a.apikey, 'value'),
      authApiKeyIn: postmanAuthField(a.apikey, 'in') === 'query' ? 'query' : 'header',
    };
  }
  if (type === 'digest') {
    return {
      authType: 'digest',
      authUser: postmanAuthField(a.digest, 'username'),
      authPass: postmanAuthField(a.digest, 'password'),
      authDigestRealm: postmanAuthField(a.digest, 'realm'),
      authDigestAlgorithm: postmanAuthField(a.digest, 'algorithm'),
      authDigestQop: postmanAuthField(a.digest, 'qop'),
      authDigestNonce: postmanAuthField(a.digest, 'nonce'),
      authDigestOpaque: postmanAuthField(a.digest, 'opaque'),
    };
  }
  if (type === 'noauth') return { authType: 'none' };
  return { authType: 'inherit' };
}

function postmanEventScript(event: unknown): string {
  if (!Array.isArray(event)) return '';
  const chunks: string[] = [];
  for (const item of event) {
    if (!item || typeof item !== 'object') continue;
    const script = (item as Record<string, unknown>).script;
    if (!script || typeof script !== 'object') continue;
    const exec = (script as Record<string, unknown>).exec;
    if (Array.isArray(exec)) chunks.push(exec.map((line) => String(line)).join('\n'));
    else if (typeof exec === 'string') chunks.push(exec);
  }
  return chunks.filter((s) => s.trim()).join('\n\n');
}

function openApiParams(raw: unknown): { params: HeaderEntry[]; headers: HeaderEntry[] } {
  const params: HeaderEntry[] = [];
  const headers: HeaderEntry[] = [];
  if (!Array.isArray(raw)) return { params, headers };
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const row = { key: String(p.name || ''), value: String((p.example ?? (p.schema as Record<string, unknown> | undefined)?.example ?? '') || '') };
    if (!row.key) continue;
    if (p.in === 'header') headers.push(row);
    else if (p.in === 'query' || p.in === 'path') params.push(row);
  }
  return { params, headers };
}

function openApiBody(op: Record<string, unknown>): { body: string; bodyType: string } {
  const rb = op.requestBody;
  if (!rb || typeof rb !== 'object') return { body: '', bodyType: 'none' };
  const content = (rb as Record<string, unknown>).content;
  if (!content || typeof content !== 'object') return { body: '', bodyType: 'none' };
  const entries = Object.entries(content as Record<string, unknown>);
  const json = entries.find(([ct]) => ct.includes('json'));
  const picked = json || entries[0];
  if (!picked) return { body: '', bodyType: 'none' };
  const media = picked[1] && typeof picked[1] === 'object' ? (picked[1] as Record<string, unknown>) : {};
  const example = media.example ?? (media.schema && typeof media.schema === 'object' ? (media.schema as Record<string, unknown>).example : undefined);
  if (example !== undefined) {
    return { body: typeof example === 'string' ? example : JSON.stringify(example, null, 2), bodyType: picked[0].includes('json') ? 'json' : 'raw' };
  }
  return { body: '', bodyType: picked[0].includes('json') ? 'json' : 'none' };
}

function flattenPostmanItems(
  items: unknown[],
  prefix = ''
): Array<{ name: string; folder: string; request: Record<string, unknown>; auth?: unknown; event?: unknown }> {
  const out: Array<{ name: string; folder: string; request: Record<string, unknown>; auth?: unknown; event?: unknown }> = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const node = raw as Record<string, unknown>;
    const nodeName = String(node.name || '').trim();
    if (Array.isArray(node.item)) {
      const nextPrefix = prefix ? `${prefix}/${nodeName}` : nodeName;
      out.push(...flattenPostmanItems(node.item, nextPrefix));
    } else if (node.request && typeof node.request === 'object') {
      out.push({
        name: nodeName || '未命名接口',
        folder: prefix,
        request: node.request as Record<string, unknown>,
        auth: node.request && typeof node.request === 'object' ? (node.request as Record<string, unknown>).auth : node.auth,
        event: node.event,
      });
    }
  }
  return out;
}

function parseImportedCollectionJSON(rawText: string): ParsedImportedCollection {
  const data = JSON.parse(rawText) as Record<string, unknown>;
  if (data.format === 'askable-collection' && data.collection && typeof data.collection === 'object') {
    const col = data.collection as Record<string, unknown>;
    const folder = String(col.name || '').trim() || '导入的集合';
    const rawReqs = Array.isArray(data.requests) ? data.requests : [];
    const requests: Omit<SavedRequest, 'id'>[] = rawReqs
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
      .map((r) => ({
        name: String(r.name || r.url || '未命名接口'),
        method: String(r.method || 'GET').toUpperCase(),
        url: String(r.url || ''),
        headers: Array.isArray(r.headers) ? (r.headers as HeaderEntry[]) : [],
        params: Array.isArray(r.params) ? (r.params as HeaderEntry[]) : [{ key: '', value: '' }],
        body: typeof r.body === 'string' ? r.body : '',
        bodyType: typeof r.bodyType === 'string' ? r.bodyType : 'none',
        apiKind: typeof r.apiKind === 'string' ? r.apiKind : 'http',
        authType: typeof r.authType === 'string' ? r.authType : 'inherit',
        authUser: typeof r.authUser === 'string' ? r.authUser : undefined,
        authPass: typeof r.authPass === 'string' ? r.authPass : undefined,
        authToken: typeof r.authToken === 'string' ? r.authToken : undefined,
        authKey: typeof r.authKey === 'string' ? r.authKey : undefined,
        authValue: typeof r.authValue === 'string' ? r.authValue : undefined,
        authApiKeyIn: r.authApiKeyIn === 'query' || r.authApiKeyIn === 'header' ? r.authApiKeyIn : undefined,
        authDigestRealm: typeof r.authDigestRealm === 'string' ? r.authDigestRealm : undefined,
        authDigestAlgorithm: typeof r.authDigestAlgorithm === 'string' ? r.authDigestAlgorithm : undefined,
        authDigestQop: typeof r.authDigestQop === 'string' ? r.authDigestQop : undefined,
        authDigestNonce: typeof r.authDigestNonce === 'string' ? r.authDigestNonce : undefined,
        authDigestOpaque: typeof r.authDigestOpaque === 'string' ? r.authDigestOpaque : undefined,
        docs: typeof r.docs === 'string' ? r.docs : undefined,
        scriptEnabled: typeof r.scriptEnabled === 'boolean' ? r.scriptEnabled : undefined,
        script: typeof r.script === 'string' ? r.script : undefined,
        protocol: typeof r.protocol === 'string' ? r.protocol : undefined,
        grpcProtoSource: typeof r.grpcProtoSource === 'string' ? (r.grpcProtoSource as SavedRequest['grpcProtoSource']) : undefined,
        grpcProtoPath: typeof r.grpcProtoPath === 'string' ? r.grpcProtoPath : undefined,
        grpcImportPaths: Array.isArray(r.grpcImportPaths) ? (r.grpcImportPaths as string[]) : undefined,
        grpcMethod: typeof r.grpcMethod === 'string' ? r.grpcMethod : undefined,
        grpcBytesBase64: typeof r.grpcBytesBase64 === 'boolean' ? r.grpcBytesBase64 : undefined,
        folder: typeof r.folder === 'string' && r.folder.trim() ? r.folder : folder,
      }));
    return {
      folder,
      overview: typeof col.overview === 'string' ? col.overview : undefined,
      params: Array.isArray(col.params) ? (col.params as HeaderEntry[]) : undefined,
      headers: Array.isArray(col.headers) ? (col.headers as HeaderEntry[]) : undefined,
      scriptEnabled: typeof col.scriptEnabled === 'boolean' ? col.scriptEnabled : undefined,
      script: typeof col.script === 'string' ? col.script : undefined,
      authType: typeof col.authType === 'string' ? col.authType : undefined,
      authUser: typeof col.authUser === 'string' ? col.authUser : undefined,
      authPass: typeof col.authPass === 'string' ? col.authPass : undefined,
      authToken: typeof col.authToken === 'string' ? col.authToken : undefined,
      authKey: typeof col.authKey === 'string' ? col.authKey : undefined,
      authValue: typeof col.authValue === 'string' ? col.authValue : undefined,
      authApiKeyIn:
        col.authApiKeyIn === 'query' || col.authApiKeyIn === 'header'
          ? col.authApiKeyIn
          : undefined,
      authDigestRealm: typeof col.authDigestRealm === 'string' ? col.authDigestRealm : undefined,
      authDigestAlgorithm: typeof col.authDigestAlgorithm === 'string' ? col.authDigestAlgorithm : undefined,
      authDigestQop: typeof col.authDigestQop === 'string' ? col.authDigestQop : undefined,
      authDigestNonce: typeof col.authDigestNonce === 'string' ? col.authDigestNonce : undefined,
      authDigestOpaque: typeof col.authDigestOpaque === 'string' ? col.authDigestOpaque : undefined,
      requests,
    };
  }

  if (data.info && typeof data.info === 'object' && Array.isArray(data.item)) {
    const info = data.info as Record<string, unknown>;
    const folder = String(info.name || '').trim() || '导入的集合';
    const flattened = flattenPostmanItems(data.item);
    const requests: Omit<SavedRequest, 'id'>[] = flattened.map(({ name, folder: sub, request, auth, event }) => {
      const method = String(request.method || 'GET').toUpperCase();
      const urlField = request.url;
      const url =
        typeof urlField === 'string'
          ? urlField
          : urlField && typeof urlField === 'object'
            ? String((urlField as Record<string, unknown>).raw || '')
            : '';
      const rawHeaders = Array.isArray(request.header) ? request.header : [];
      const headers: HeaderEntry[] = rawHeaders
        .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === 'object'))
        .map((h) => ({
          key: String(h.key || ''),
          value: String(h.value || ''),
          disabled: Boolean(h.disabled),
        }));
      const query =
        urlField && typeof urlField === 'object' && Array.isArray((urlField as Record<string, unknown>).query)
          ? ((urlField as Record<string, unknown>).query as Array<Record<string, unknown>>).map((q) => ({
              key: String(q.key || ''),
              value: String(q.value || ''),
              disabled: Boolean(q.disabled),
            }))
          : [];
      let body = '';
      let bodyType = 'none';
      if (request.body && typeof request.body === 'object') {
        const b = request.body as Record<string, unknown>;
        if (b.mode === 'raw' && typeof b.raw === 'string') {
          body = b.raw;
          bodyType = 'json';
        } else if (b.mode === 'urlencoded' && Array.isArray(b.urlencoded)) {
          bodyType = 'urlencoded';
          body = (b.urlencoded as Array<Record<string, unknown>>)
            .filter((p) => !p.disabled)
            .map((p) => `${String(p.key || '')}=${String(p.value || '')}`)
            .join('&');
        } else if (b.mode === 'formdata' && Array.isArray(b.formdata)) {
          bodyType = 'form-data';
          body = serializeFormParts(
            (b.formdata as Array<Record<string, unknown>>).map((p) => ({
              key: String(p.key || ''),
              value: String(p.value || p.src || ''),
              type: p.type === 'file' ? 'file' : 'text',
              fileName: p.type === 'file' ? String(p.src || p.value || '') : undefined,
              disabled: Boolean(p.disabled),
            })),
          );
        }
      }
      const script = postmanEventScript(event);
      return {
        folder: sub ? `${folder}/${sub}` : folder,
        name,
        method,
        url,
        headers,
        params: query.length ? query : [{ key: '', value: '' }],
        body,
        bodyType,
        apiKind: 'http',
        ...readPostmanAuth(auth || request.auth),
        scriptEnabled: Boolean(script),
        script: script || undefined,
      };
    });
    return {
      folder,
      overview: typeof info.description === 'string' ? info.description : undefined,
      ...readPostmanAuth(data.auth),
      requests,
    };
  }

  if (data.openapi || data.swagger) {
    const paths = (data.paths && typeof data.paths === 'object' ? data.paths : {}) as Record<string, Record<string, unknown>>;
    const info = (data.info && typeof data.info === 'object' ? data.info : {}) as Record<string, unknown>;
    const folder = String(info.title || '').trim() || 'OpenAPI 集合';
    let baseUrl = '';
    if (Array.isArray(data.servers) && data.servers[0] && typeof data.servers[0] === 'object') {
      baseUrl = String((data.servers[0] as Record<string, unknown>).url || '').replace(/\/+$/, '');
    } else if (typeof data.host === 'string' && data.host) {
      const scheme = Array.isArray(data.schemes) && data.schemes[0] ? String(data.schemes[0]) : 'https';
      const bp = typeof data.basePath === 'string' ? data.basePath : '';
      baseUrl = `${scheme}://${data.host}${bp}`.replace(/\/+$/, '');
    }
    const requests: Omit<SavedRequest, 'id'>[] = [];
    const httpMethods = new Set(['get', 'post', 'put', 'delete', 'patch', 'head', 'options']);
    for (const [p, ops] of Object.entries(paths)) {
      if (!ops || typeof ops !== 'object') continue;
      for (const [m, op] of Object.entries(ops)) {
        if (!httpMethods.has(m.toLowerCase()) || !op || typeof op !== 'object') continue;
        const opObj = op as Record<string, unknown>;
        const pathParams = openApiParams(ops.parameters);
        const opParams = openApiParams(opObj.parameters);
        const body = openApiBody(opObj);
        const params = [...pathParams.params, ...opParams.params];
        requests.push({
          folder,
          name: String(opObj.summary || opObj.operationId || `${m.toUpperCase()} ${p}`),
          method: m.toUpperCase(),
          url: baseUrl ? `${baseUrl}${p}` : p,
          headers: [...pathParams.headers, ...opParams.headers],
          params: params.length ? params : [{ key: '', value: '' }],
          body: body.body,
          bodyType: body.bodyType,
          apiKind: 'http',
          authType: Array.isArray(opObj.security) || Array.isArray(data.security) ? 'bearer' : 'inherit',
        });
      }
    }
    return { folder, overview: typeof info.description === 'string' ? info.description : undefined, requests };
  }

  if (data.log && typeof data.log === 'object' && Array.isArray((data.log as Record<string, unknown>).entries)) {
    const entries = (data.log as Record<string, unknown>).entries as Array<Record<string, unknown>>;
    const folder = 'HAR 导入';
    const requests: Omit<SavedRequest, 'id'>[] = entries
      .filter((e) => e.request && typeof e.request === 'object')
      .map((e, idx) => {
        const req = e.request as Record<string, unknown>;
        const headers = Array.isArray(req.headers)
          ? (req.headers as Array<Record<string, unknown>>).map((h) => ({
              key: String(h.name || ''),
              value: String(h.value || ''),
            }))
          : [];
        const postData = req.postData && typeof req.postData === 'object' ? (req.postData as Record<string, unknown>) : null;
        return {
          folder,
          name: String(req.url || `请求 ${idx + 1}`),
          method: String(req.method || 'GET').toUpperCase(),
          url: String(req.url || ''),
          headers,
          params: [{ key: '', value: '' }],
          body: typeof postData?.text === 'string' ? postData.text : '',
          bodyType: typeof postData?.text === 'string' && postData.text ? 'raw' : 'none',
          apiKind: 'http',
          authType: 'inherit',
        };
      });
    return { folder, requests };
  }

  if (data._type === 'export' && Array.isArray(data.resources)) {
    const resources = data.resources as Array<Record<string, unknown>>;
    const ws = resources.find((r) => r._type === 'workspace');
    const folder = String(ws?.name || '').trim() || 'Insomnia 集合';
    const requests: Omit<SavedRequest, 'id'>[] = resources
      .filter((r) => r._type === 'request')
      .map((r) => ({
        folder,
        name: String(r.name || r.url || '未命名接口'),
        method: String(r.method || 'GET').toUpperCase(),
        url: String(r.url || ''),
        headers: Array.isArray(r.headers)
          ? (r.headers as Array<Record<string, unknown>>).map((h) => ({
              key: String(h.name || ''),
              value: String(h.value || ''),
              disabled: Boolean(h.disabled),
            }))
          : [],
        params: [{ key: '', value: '' }],
        body: typeof (r.body as Record<string, unknown> | undefined)?.text === 'string'
          ? String((r.body as Record<string, unknown>).text)
          : '',
        bodyType: (r.body as Record<string, unknown> | undefined)?.text ? 'raw' : 'none',
        apiKind: 'http',
        authType: 'inherit',
      }));
    return { folder, requests };
  }

  if (Array.isArray(data.requests) || Array.isArray(data.folders)) {
    const folder = String(data.name || '').trim() || 'Hoppscotch 集合';
    const reqs: Array<Record<string, unknown>> = [];
    const collect = (node: Record<string, unknown>) => {
      if (Array.isArray(node.requests)) {
        for (const r of node.requests) {
          if (r && typeof r === 'object') reqs.push(r as Record<string, unknown>);
        }
      }
      if (Array.isArray(node.folders)) {
        for (const f of node.folders) {
          if (f && typeof f === 'object') collect(f as Record<string, unknown>);
        }
      }
    };
    collect(data);
    const requests: Omit<SavedRequest, 'id'>[] = reqs.map((r) => ({
      folder,
      name: String(r.name || r.endpoint || '未命名接口'),
      method: String(r.method || 'GET').toUpperCase(),
      url: String(r.endpoint || r.url || ''),
      headers: Array.isArray(r.headers)
        ? (r.headers as Array<Record<string, unknown>>).map((h) => ({
            key: String(h.key || ''),
            value: String(h.value || ''),
            disabled: h.active === false,
          }))
        : [],
      params: [{ key: '', value: '' }],
      body: typeof (r.body as Record<string, unknown> | undefined)?.body === 'string'
        ? String((r.body as Record<string, unknown>).body)
        : '',
      bodyType: (r.body as Record<string, unknown> | undefined)?.body ? 'raw' : 'none',
      apiKind: 'http',
      authType: 'inherit',
    }));
    return { folder, requests };
  }

  throw new Error('不支持的集合格式（支持 Askable / Postman / OpenAPI / Swagger / HAR / Insomnia / Hoppscotch / cURL）');
}

function parseImportedCollectionText(rawText: string, filename?: string): ParsedImportedCollection {
  const trimmed = rawText.trim();
  if (/^curl\s+/i.test(trimmed)) {
    const parsed = parseCurl(trimmed);
    if (!parsed) {
      throw new Error('无法解析 cURL 命令');
    }
    const folder = filename ? filename.replace(/\.[^.]+$/, '') : 'cURL 导入';
    return {
      folder,
      requests: [
        {
          folder,
          name: parsed.url || 'cURL 接口',
          method: parsed.method,
          url: parsed.url,
          headers: parsed.headers,
          params: [{ key: '', value: '' }],
          body: parsed.body,
          bodyType: parsed.body ? parsed.bodyType : 'none',
          apiKind: 'http',
          authType: 'inherit',
        },
      ],
    };
  }
  return parseImportedCollectionJSON(trimmed);
}

const CollectionsPanel: React.FC = () => {
  const collections = useWorkspaceStore((s) => s.collections);
  const folders = useWorkspaceStore((s) => s.collectionFolders);
  const saveRequest = useWorkspaceStore((s) => s.saveRequest);
  const deleteRequest = useWorkspaceStore((s) => s.deleteRequest);
  const refresh = useWorkspaceStore((s) => s.refreshCollections);
  const refreshFolders = useWorkspaceStore((s) => s.refreshCollectionFolders);
  const createCollectionFolder = useWorkspaceStore((s) => s.createCollectionFolder);
  const renameCollectionFolder = useWorkspaceStore((s) => s.renameCollectionFolder);
  const deleteCollectionFolder = useWorkspaceStore((s) => s.deleteCollectionFolder);
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const openNewRestTab = useAppStore((s) => s.openNewRestTab);
  const openCollectionTab = useAppStore((s) => s.openCollectionTab);
  const showToast = useAppStore((s) => s.showToast);

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [newApiAnchor, setNewApiAnchor] = useState<HTMLElement | null>(null);
  const [folderModal, setFolderModal] = useState<{ mode: 'create' | 'rename'; initial?: string } | null>(null);
  const [folderInput, setFolderInput] = useState('');
  const [renameReqTarget, setRenameReqTarget] = useState<SavedRequest | null>(null);
  const [renameReqInput, setRenameReqInput] = useState('');
  const [locatedId, setLocatedId] = useState<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importDragging, setImportDragging] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<'askable' | 'postman'>('askable');
  const [exportDir, setExportDir] = useState('');
  const [exportSelectedFolders, setExportSelectedFolders] = useState<Record<string, boolean>>({});
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    void Promise.all([refresh(), refreshFolders()]);
  }, [refresh, refreshFolders]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || null,
    [tabs, activeTabId]
  );
  const activeSavedRequestId =
    activeTab?.kind === 'rest' ? activeTab.savedRequestId || null : null;

  const folderCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const req of collections) {
      const key = (req.folder || '').trim();
      if (!key) continue;
      const parts = key.split('/').filter(Boolean);
      for (let i = 1; i <= parts.length; i++) {
        const name = parts.slice(0, i).join('/');
        map.set(name, (map.get(name) || 0) + 1);
      }
    }
    return map;
  }, [collections]);

  const folderNames = useMemo(() => {
    const set = new Set<string>(folders);
    for (const req of collections) {
      const f = (req.folder || '').trim();
      if (f) set.add(f);
    }
    for (const name of Array.from(set)) {
      const parts = name.split('/').filter(Boolean);
      for (let i = 1; i < parts.length; i++) set.add(parts.slice(0, i).join('/'));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [folders, collections]);

  const orphanRequests = useMemo(
    () => collections.filter((r) => !(r.folder || '').trim()),
    [collections]
  );

  const openRequest = (item: SavedRequest) => {
    const existing = useAppStore
      .getState()
      .tabs.find((t) => t.kind === 'rest' && t.savedRequestId === item.id);
    if (existing) {
      setActiveTab(existing.id);
      return;
    }
    openNewRestTab({
      title: item.name,
      method: item.method,
      url: item.url,
      headers: item.headers ?? [],
      body: item.body ?? '',
      bodyType: (item.bodyType as RestBodyType) || undefined,
      params: item.params,
      scriptEnabled: item.scriptEnabled,
      script: item.script,
      authType: item.authType,
      authUser: item.authUser,
      authPass: item.authPass,
      authToken: item.authToken,
      authKey: item.authKey,
      authValue: item.authValue,
      authApiKeyIn: item.authApiKeyIn,
      authDigestRealm: item.authDigestRealm,
      authDigestAlgorithm: item.authDigestAlgorithm,
      authDigestQop: item.authDigestQop,
      authDigestNonce: item.authDigestNonce,
      authDigestOpaque: item.authDigestOpaque,
      docs: item.docs,
      protocol: item.protocol,
      redirectMax: item.redirectMax,
      proxyMode: item.proxyMode,
      autoSaveHistory: item.autoSaveHistory,
      useCookie: item.useCookie,
      askableIdEnabled: item.askableIdEnabled,
      sslVerify: item.sslVerify,
      omitParamEquals: item.omitParamEquals,
      wsPingIntervalSec: item.wsPingIntervalSec,
      grpcProtoSource: item.grpcProtoSource,
      grpcProtoPath: item.grpcProtoPath,
      grpcImportPaths: item.grpcImportPaths,
      grpcMethod: item.grpcMethod,
      grpcBytesBase64: item.grpcBytesBase64,
      bodyFileName: item.bodyFileName,
      bodyFileSize: item.bodyFileSize,
      apiKind: (item.apiKind as 'http' | 'raw' | 'websocket' | 'grpc') || 'http',
      dirty: false,
      collectionFolder: item.folder || undefined,
      savedRequestId: item.id,
    });
  };

  const openCreateApiTab = (
    kind: 'http' | 'raw' | 'websocket' | 'grpc',
    collectionFolder?: string
  ) => {
    if (kind === 'raw') {
      openNewRestTab({
        method: 'GET',
        url: '',
        apiKind: 'raw',
        bodyType: 'raw',
        body: DEFAULT_RAW_HTTP_MESSAGE,
        collectionFolder,
      });
    } else if (kind === 'websocket') {
      openNewRestTab({
        method: 'GET',
        url: '',
        apiKind: 'websocket',
        bodyType: 'text',
        body: '',
        proxyMode: 'none',
        wsPingIntervalSec: 30,
        collectionFolder,
      });
    } else if (kind === 'grpc') {
      openNewRestTab({
        method: 'POST',
        url: '',
        apiKind: 'grpc',
        bodyType: 'json',
        body: '{}',
        proxyMode: 'none',
        collectionFolder,
      });
    } else {
      openNewRestTab({ collectionFolder });
    }
  };

  const handleLocateActiveApi = () => {
    if (activeTab?.kind === 'collection') {
      setExpanded((prev) => ({ ...prev, [activeTab.folder]: true }));
      const el = rowRefs.current[`folder:${activeTab.folder}`];
      el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    if (!activeSavedRequestId) {
      showToast('当前标签页未关联已保存的 API');
      return;
    }
    const target = collections.find((r) => r.id === activeSavedRequestId);
    if (!target) {
      showToast('未在集合中找到当前 API');
      return;
    }
    const folder = (target.folder || '').trim();
    if (folder) {
      const parts = folder.split('/').filter(Boolean);
      setExpanded((prev) => {
        const next = { ...prev };
        for (let i = 1; i <= parts.length; i++) next[parts.slice(0, i).join('/')] = true;
        return next;
      });
    }
    setLocatedId(target.id);
    window.setTimeout(() => {
      rowRefs.current[`req:${target.id}`]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 30);
    window.setTimeout(() => setLocatedId((cur) => (cur === target.id ? null : cur)), 1400);
  };

  const processImportFile = async (file: File) => {
    try {
      const parsed = parseImportedCollectionText(await file.text(), file.name);
      const importedFolders = new Set<string>([parsed.folder]);
      for (const req of parsed.requests) {
        const folder = (req.folder || parsed.folder).trim();
        if (!folder) continue;
        const parts = folder.split('/').filter(Boolean);
        for (let i = 1; i <= parts.length; i++) importedFolders.add(parts.slice(0, i).join('/'));
      }
      for (const folder of importedFolders) await createCollectionFolder(folder);
      if (
        parsed.overview ||
        parsed.params ||
        parsed.headers ||
        parsed.script ||
        parsed.authType
      ) {
        await api.saveCollectionMeta({
          name: parsed.folder,
          overview: parsed.overview,
          params: parsed.params,
          headers: parsed.headers,
          scriptEnabled: parsed.scriptEnabled,
          script: parsed.script,
          authType: parsed.authType || 'none',
          authUser: parsed.authUser,
          authPass: parsed.authPass,
          authToken: parsed.authToken,
          authKey: parsed.authKey,
          authValue: parsed.authValue,
          authApiKeyIn: parsed.authApiKeyIn,
          authDigestRealm: parsed.authDigestRealm,
          authDigestAlgorithm: parsed.authDigestAlgorithm,
          authDigestQop: parsed.authDigestQop,
          authDigestNonce: parsed.authDigestNonce,
          authDigestOpaque: parsed.authDigestOpaque,
        });
      }
      const baseTs = Date.now();
      for (let i = 0; i < parsed.requests.length; i++) {
        await saveRequest({
          ...parsed.requests[i],
          id: `req_${baseTs}_${i}`,
          folder: parsed.requests[i].folder || parsed.folder,
        });
      }
      setExpanded((prev) => {
        const next = { ...prev, [parsed.folder]: true };
        for (const folder of importedFolders) next[folder] = true;
        return next;
      });
      setImportModalOpen(false);
      showToast(`已导入集合「${parsed.folder}」（${parsed.requests.length} 个接口）`);
    } catch (err) {
      showToast(`导入失败：${(err as Error)?.message || String(err)}`);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processImportFile(file);
  };

  const openExportModal = async () => {
    const selected: Record<string, boolean> = {};
    for (const f of folders) selected[f] = true;
    setExportSelectedFolders(selected);
    setExportModalOpen(true);
    if (!exportDir) {
      const dir = await api.getDownloadsDir().catch(() => '');
      if (dir) setExportDir(dir);
    }
  };

  const handleBatchExport = async () => {
    const picked = folders.filter((f) => exportSelectedFolders[f]);
    if (picked.length === 0) {
      showToast('请至少选择一个集合');
      return;
    }
    try {
      for (const folder of picked) {
        const meta = await api.getCollectionMeta(folder);
        const reqs = collections.filter((r) => {
          const f = (r.folder || '').trim();
          return f === folder || f.startsWith(`${folder}/`);
        });
        const src = { ...meta, name: folder, requests: reqs };
        const payload =
          exportFormat === 'postman'
            ? buildPostmanCollectionJSON(src)
            : buildAskableCollectionJSON(src);
        const ext = exportFormat === 'postman' ? 'postman_collection.json' : 'askable-collection.json';
        await api.writeFileInDir(exportDir, `${folder}.${ext}`, JSON.stringify(payload, null, 2));
      }
      setExportModalOpen(false);
      showToast(`已导出 ${picked.length} 个集合`);
    } catch (err) {
      showToast(`导出失败：${(err as Error)?.message || String(err)}`);
    }
  };

  const handleSubmitFolderModal = async () => {
    const name = folderInput.trim();
    if (!name || !folderModal) return;
    try {
      if (folderModal.mode === 'create') {
        await createCollectionFolder(name);
        setExpanded((prev) => ({ ...prev, [name]: true }));
      } else if (folderModal.initial && folderModal.initial !== name) {
        const oldName = folderModal.initial;
        await renameCollectionFolder(oldName, name);
        setExpanded((prev) => {
          const next = { ...prev };
          if (oldName in next) {
            next[name] = next[oldName];
            delete next[oldName];
          }
          return next;
        });
      }
      setFolderModal(null);
      setFolderInput('');
    } catch (err) {
      showToast(String((err as Error)?.message || err || '操作失败'));
    }
  };

  const handleExportFolder = async (folder: string) => {
    try {
      const meta = await api.getCollectionMeta(folder);
      const reqs = collections.filter((r) => {
        const f = (r.folder || '').trim();
        return f === folder || f.startsWith(`${folder}/`);
      });
      const payload = buildAskableCollectionJSON({
        ...meta,
        name: folder,
        requests: reqs.map((r) => ({
          ...r,
          folder: (r.folder || folder).startsWith(`${folder}/`) || (r.folder || folder) === folder ? r.folder || folder : folder,
        })),
      });
      downloadText(`${folder}.askable-collection.json`, JSON.stringify(payload, null, 2));
      showToast(`已导出集合：${folder}`);
    } catch (err) {
      showToast(`导出失败：${(err as Error)?.message || String(err)}`);
    }
  };

  const handleDuplicateRequest = async (item: SavedRequest) => {
    try {
      await saveRequest({
        ...item,
        id: `req_${Date.now()}`,
        name: `${item.name || item.url || '接口'} (副本)`,
      });
    } catch (err) {
      showToast(`复制失败：${(err as Error)?.message || String(err)}`);
    }
  };

  const handleSubmitRenameRequest = async () => {
    const nextName = renameReqInput.trim();
    if (!renameReqTarget || !nextName) return;
    try {
      await saveRequest({ ...renameReqTarget, name: nextName });
      setRenameReqTarget(null);
      setRenameReqInput('');
    } catch (err) {
      showToast(`重命名失败：${(err as Error)?.message || String(err)}`);
    }
  };

  const headerActionSx = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 22,
    height: 22,
    borderRadius: '4px',
    cursor: 'pointer',
    color: 'var(--text-secondary)',
    '&:hover': {
      color: 'var(--text-primary)',
      backgroundColor: 'var(--bg-hover)',
    },
  } as const;

  return (
    <Box sx={{ display: 'flex', height: '100%', width: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-sidebar)' }}>
      <PanelHeader
        title="集合"
        actions={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase type="button" onClick={handleLocateActiveApi} sx={headerActionSx} aria-label="定位">
                  <Crosshair size={13} strokeWidth={1.75} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent side="bottom">定位</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  sx={headerActionSx}
                  aria-label="导入集合"
                >
                  <FileInput size={13} strokeWidth={1.75} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent side="bottom">导入集合</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase
                  type="button"
                  onClick={() => void openExportModal()}
                  sx={headerActionSx}
                  aria-label="导出集合"
                >
                  <FileOutput size={13} strokeWidth={1.75} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent side="bottom">导出集合</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase
                  type="button"
                  onClick={() => {
                    setFolderInput('');
                    setFolderModal({ mode: 'create' });
                  }}
                  sx={headerActionSx}
                  aria-label="新建集合"
                >
                  <FolderPlus size={13} strokeWidth={1.75} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent side="bottom">新建集合</TooltipContent>
            </Tooltip>

            <input
              ref={importInputRef}
              type="file"
              accept=".json,.har,.txt,.sh,.curl,application/json"
              style={{ display: 'none' }}
              onChange={(e) => void handleImportFile(e)}
            />
          </Box>
        }
      />

      <MuiMenu
        anchorEl={newApiAnchor}
        open={Boolean(newApiAnchor)}
        onClose={() => setNewApiAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            sx: {
              minWidth: 164,
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
              py: '4px',
            },
          },
        }}
      >
        {(
          [
            { kind: 'http', label: '新建 HTTP', glyph: GLYPH.API_HTTP },
            { kind: 'raw', label: '新建 HTTP 报文', glyph: GLYPH.API_RAW },
            { kind: 'websocket', label: '新建 WebSocket', glyph: GLYPH.API_WEBSOCKET },
            { kind: 'grpc', label: '新建 gRPC', glyph: GLYPH.API_GRPC },
          ] as const
        ).map((opt) => (
          <MuiMenuItem
            key={opt.kind}
            onClick={() => {
              setNewApiAnchor(null);
              openCreateApiTab(opt.kind);
            }}
            sx={{
              gap: '8px',
              fontSize: 'var(--fs-base)',
              color: 'var(--text-primary)',
              minHeight: 30,
              px: '10px',
              '&:hover': { backgroundColor: 'var(--bg-hover)' },
              '&[data-state="open"]': { boxShadow: 'inset 0 0 0 1.5px var(--accent)' },
            }}
          >
            <AskableGlyph code={opt.glyph} size={ICON_SM} sx={{ color: 'var(--text-secondary)' }} />
            <Box component="span">{opt.label}</Box>
          </MuiMenuItem>
        ))}
      </MuiMenu>

      <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', px: '0.375rem', py: '0.25rem' }}>
        {folderNames.length === 0 && orphanRequests.length === 0 && <Empty text="暂无集合" />}

        {folderNames.map((folder) => {
          const count = folderCounts.get(folder) || 0;
          const isOpen = Boolean(expanded[folder]);
          const children = collections.filter((r) => (r.folder || '').trim() === folder);
          const parts = folder.split('/').filter(Boolean);
          const depth = parts.length - 1;
          for (let i = 1; i < parts.length; i++) {
            if (!expanded[parts.slice(0, i).join('/')]) return null;
          }
          const label = folder.includes('/') ? folder.slice(folder.lastIndexOf('/') + 1) : folder;
          return (
            <Box key={folder} sx={{ mb: '2px', pl: `${depth * 12}px` }}>
              <ContextMenu>
                <ContextMenuTrigger asChild>
                  <ListItemButton
                    ref={(el: HTMLDivElement | null) => {
                      rowRefs.current[`folder:${folder}`] = el;
                    }}
                    onClick={() => setExpanded((prev) => ({ ...prev, [folder]: !isOpen }))}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      height: 28,
                      px: '10px',
                      borderRadius: '4px',
                      userSelect: 'none',
                      '& .collection-row-actions': { opacity: 0 },
                      '&:hover .collection-row-actions': { opacity: 1 },
                    }}
                  >
                    <AskableGlyph
                      code={GLYPH.DESKTOP_PC}
                      size={15}
                      sx={{ flexShrink: 0, color: 'var(--text-secondary)' }}
                    />
                    <Box
                      component="span"
                      sx={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        fontSize: 'var(--fs-base)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {label}
                    </Box>
                    <Box
                      component="span"
                      sx={{
                        flexShrink: 0,
                        fontSize: 'var(--fs-base)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      ({count})
                    </Box>
                    <Box
                      className="collection-row-actions"
                      sx={{
                        ml: 'auto',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '2px',
                        flexShrink: 0,
                        transition: 'opacity 120ms',
                      }}
                    >
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <ButtonBase
                            type="button"
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpanded((prev) => ({ ...prev, [folder]: !isOpen }));
                            }}
                            sx={headerActionSx}
                            aria-label={isOpen ? '折叠全部' : '展开全部'}
                          >
                            {isOpen ? <ChevronsDownUp size={13} /> : <ChevronsUpDown size={13} />}
                          </ButtonBase>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">{isOpen ? '折叠全部' : '展开全部'}</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <ButtonBase
                            type="button"
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              void openCollectionTab(folder);
                            }}
                            sx={headerActionSx}
                            aria-label="集合设置"
                          >
                            <AskableGlyph code={GLYPH.SETTINGS_GEAR} size={14} />
                          </ButtonBase>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">集合设置</TooltipContent>
                      </Tooltip>
                    </Box>
                  </ListItemButton>
                </ContextMenuTrigger>
                <ContextMenuContent>
                  <ContextMenuItem onSelect={() => void openCollectionTab(folder)}>
                    打开集合详情
                  </ContextMenuItem>
                  <ContextMenuItem
                    onSelect={() => {
                      window.setTimeout(() => {
                        setFolderInput(`${folder}/`);
                        setFolderModal({ mode: 'create' });
                      }, 0);
                    }}
                  >
                    新建子文件夹
                  </ContextMenuItem>
                  <ContextMenuSub>
                    <ContextMenuSubTrigger>新建 API</ContextMenuSubTrigger>
                    <ContextMenuSubContent>
                      <ContextMenuItem onSelect={() => openCreateApiTab('http', folder)}>
                        新建 HTTP
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => openCreateApiTab('raw', folder)}>
                        新建 HTTP 报文
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => openCreateApiTab('websocket', folder)}>
                        新建 WebSocket
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => openCreateApiTab('grpc', folder)}>
                        新建 gRPC
                      </ContextMenuItem>
                    </ContextMenuSubContent>
                  </ContextMenuSub>
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    onSelect={() => {
                      window.setTimeout(() => {
                        setFolderInput(folder);
                        setFolderModal({ mode: 'rename', initial: folder });
                      }, 0);
                    }}
                  >
                    重命名
                  </ContextMenuItem>
                  <ContextMenuItem onSelect={() => void handleExportFolder(folder)}>
                    导出集合 (JSON)
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    onSelect={() => {
                      void deleteCollectionFolder(folder);
                    }}
                  >
                    删除集合
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>

              {isOpen && children.length > 0 && (
                <Box
                  sx={{
                    ml: '17px',
                    pl: '10px',
                    borderLeft: '1px solid rgba(255, 255, 255, 0.12)',
                  }}
                >
                  {children.map((item) => (
                    <RequestRow
                      key={item.id}
                      item={item}
                      active={activeSavedRequestId === item.id || locatedId === item.id}
                      rowRef={(el) => {
                        rowRefs.current[`req:${item.id}`] = el;
                      }}
                      onOpen={openRequest}
                      onDuplicate={(req) => void handleDuplicateRequest(req)}
                      onRename={(req) => {
                        setRenameReqTarget(req);
                        setRenameReqInput(req.name || req.url || '');
                      }}
                      onDelete={(id) => void deleteRequest(id)}
                      onCopyCurl={(req) => {
                        const curl = buildCurlFromParts(
                          req.method,
                          req.url,
                          req.headers,
                          req.body,
                          req.bodyType
                        );
                        void navigator.clipboard.writeText(curl);
                        showToast('已复制 cURL');
                      }}
                    />
                  ))}
                </Box>
              )}
            </Box>
          );
        })}

        {orphanRequests.map((item) => (
          <RequestRow
            key={item.id}
            item={item}
            active={activeSavedRequestId === item.id || locatedId === item.id}
            rowRef={(el) => {
              rowRefs.current[`req:${item.id}`] = el;
            }}
            onOpen={openRequest}
            onDuplicate={(req) => void handleDuplicateRequest(req)}
            onRename={(req) => {
              setRenameReqTarget(req);
              setRenameReqInput(req.name || req.url || '');
            }}
            onDelete={(id) => void deleteRequest(id)}
            onCopyCurl={(req) => {
              const curl = buildCurlFromParts(
                req.method,
                req.url,
                req.headers,
                req.body,
                req.bodyType
              );
              void navigator.clipboard.writeText(curl);
              showToast('已复制 cURL');
            }}
          />
        ))}
      </Scrollbar>

      <AskableModal
        open={importModalOpen}
        onOpenChange={setImportModalOpen}
        title="导入集合"
        width={560}
        inset={false}
        footerLeft={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Box
              component="span"
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-muted)',
              }}
            >
              <Upload size={14} />
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
              {[
                {
                  name: 'Postman',
                  bg: '#FF6C37',
                  icon: (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="8" />
                      <path d="M12 12l5-5" />
                      <circle cx="12" cy="12" r="1.5" fill="#fff" />
                    </svg>
                  ),
                },
                {
                  name: 'Swagger / OpenAPI',
                  bg: '#16A34A',
                  icon: (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M8 4C6.5 4 6 5 6 6.5V9c0 1-1 2-2 2 1 0 2 1 2 2v2.5C6 17 6.5 18 8 18" />
                      <path d="M16 4c1.5 0 2 1 2 2.5V9c0 1 1 2 2 2-1 0-2 1-2 2v2.5c0 1.5-.5 2.5-2 2.5" />
                      <circle cx="9.5" cy="12" r="0.8" fill="#fff" />
                      <circle cx="12" cy="12" r="0.8" fill="#fff" />
                      <circle cx="14.5" cy="12" r="0.8" fill="#fff" />
                    </svg>
                  ),
                },
                {
                  name: 'Insomnia',
                  bg: '#5849BE',
                  icon: (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
                      <circle cx="12" cy="12" r="7.5" stroke="#fff" strokeWidth="2.2" />
                      <circle cx="10" cy="10" r="3" fill="#fff" />
                    </svg>
                  ),
                },
                {
                  name: 'Hoppscotch',
                  bg: '#0D3B32',
                  icon: (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#34D399" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <ellipse cx="12" cy="13" rx="8" ry="3.5" />
                      <path d="M8 10.5a4 4 0 0 1 8 0" />
                    </svg>
                  ),
                },
                {
                  name: 'Apifox',
                  bg: '#F4515C',
                  icon: (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="#fff">
                      <path d="M5 6l4.5 3.5h5L19 6l-1.5 7.5L12 19l-5.5-5.5L5 6z" />
                    </svg>
                  ),
                },
                {
                  name: 'Askable',
                  bg: '#1677FF',
                  icon: (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M7 18V7h5.5a3.5 3.5 0 0 1 0 7H7" />
                      <path d="M13 14l4 4" />
                    </svg>
                  ),
                },
                {
                  name: 'cURL',
                  bg: '#134E4A',
                  icon: (
                    <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontSize: '8.5px', fontWeight: 700, color: '#fff', lineHeight: 1 }}>
                      curl
                    </Box>
                  ),
                },
                {
                  name: 'HAR',
                  bg: '#0EA5E9',
                  icon: (
                    <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontSize: '8.5px', fontWeight: 700, color: '#fff', lineHeight: 1 }}>
                      HAR
                    </Box>
                  ),
                },
              ].map((item) => (
                <Tooltip key={item.name}>
                  <TooltipTrigger asChild>
                    <Box
                      component="span"
                      aria-label={item.name}
                      sx={{
                        width: 20,
                        height: 20,
                        borderRadius: '4px',
                        backgroundColor: item.bg,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        userSelect: 'none',
                      }}
                    >
                      {item.icon}
                    </Box>
                  </TooltipTrigger>
                  <TooltipContent>{item.name}</TooltipContent>
                </Tooltip>
              ))}
            </Box>
          </Box>
        }
        footerRight={
          <AskableModalActionButton onClick={() => setImportModalOpen(false)}>
            关闭
          </AskableModalActionButton>
        }
      >
        <Box sx={{ p: '0 16px' }}>
          <Box
            onClick={() => importInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setImportDragging(true);
            }}
            onDragLeave={() => setImportDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setImportDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void processImportFile(file);
            }}
            sx={{
              height: '280px',
              borderRadius: '6px',
              border: `1.5px dashed ${importDragging ? 'var(--accent)' : '#525256'}`,
              backgroundColor: importDragging ? 'rgba(232, 125, 30, 0.08)' : '#2B2B2B',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.75rem',
              cursor: 'pointer',
              color: 'var(--text-muted)',
              transition: 'border-color 150ms, background-color 150ms',
              '&:hover': { borderColor: '#727278' },
            }}
          >
            <Folder size={28} strokeWidth={1.5} />
            <Box sx={{ fontSize: 'var(--fs-lg)' }}>拖拽文件到此处</Box>
          </Box>
        </Box>
      </AskableModal>

      <AskableModal
        open={exportModalOpen}
        onOpenChange={setExportModalOpen}
        title="导出集合"
        width={560}
        height="min(520px, 82vh)"
        footerRight={
          <>
            <AskableModalActionButton tone="muted" onClick={() => setExportModalOpen(false)}>
              取消
            </AskableModalActionButton>
            <AskableModalActionButton
              disabled={folders.filter((f) => exportSelectedFolders[f]).length === 0}
              onClick={() => void handleBatchExport()}
            >
              导出
            </AskableModalActionButton>
          </>
        }
      >
        <Box sx={{ p: '1rem 1.25rem', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '1rem', fontSize: 'var(--fs-base)' }}>
          <Box>
            <Box sx={{ color: 'var(--text-secondary)', fontSize: 'var(--fs-sm)', mb: '0.375rem' }}>导出格式</Box>
            <Select value={exportFormat} onValueChange={(v) => setExportFormat(v as 'askable' | 'postman')}>
              <SelectTrigger sx={{ width: '160px' }}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="askable">Askable文件</SelectItem>
                <SelectItem value="postman">Postman文件</SelectItem>
              </SelectContent>
            </Select>
          </Box>

          <Box>
            <Box sx={{ color: 'var(--text-secondary)', fontSize: 'var(--fs-sm)', mb: '0.375rem' }}>导出路径</Box>
            <Box sx={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Input
                value={exportDir}
                onChange={(e) => setExportDir(e.target.value)}
                placeholder="选择导出文件夹"
                sx={{ width: '100%', pr: '2.25rem' }}
              />
              <ButtonBase
                type="button"
                title="选择文件夹"
                onClick={() => {
                  void api.pickDirectory(exportDir).then((dir) => {
                    if (dir) setExportDir(dir);
                  });
                }}
                sx={{
                  position: 'absolute',
                  right: '4px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: 24,
                  height: 24,
                  borderRadius: '9999px',
                  color: 'var(--text-secondary)',
                  '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
                }}
              >
                <FolderOpen size={13} />
              </ButtonBase>
            </Box>
          </Box>

          <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <Box sx={{ color: 'var(--text-secondary)', fontSize: 'var(--fs-sm)', mb: '0.375rem', flexShrink: 0 }}>选择集合</Box>
            <Scrollbar scrollX={false} defer={false} sx={{ flex: 1, minHeight: 0 }}>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.375rem', pr: '0.5rem' }}>
                {folders.length === 0 ? (
                  <Box sx={{ color: 'var(--text-muted)', py: '0.5rem' }}>暂无集合</Box>
                ) : (
                  folders.map((folder) => (
                    <Box
                      key={folder}
                      component="label"
                      sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', color: 'var(--text-primary)' }}
                    >
                      <Checkbox
                        checked={Boolean(exportSelectedFolders[folder])}
                        onCheckedChange={(checked) =>
                          setExportSelectedFolders((prev) => ({ ...prev, [folder]: Boolean(checked) }))
                        }
                      />
                      <span>{folder}</span>
                    </Box>
                  ))
                )}
              </Box>
            </Scrollbar>
          </Box>
        </Box>
      </AskableModal>

      <AskableModal
        open={Boolean(folderModal)}
        onOpenChange={(o) => {
          if (!o) {
            setFolderModal(null);
            setFolderInput('');
          }
        }}
        title={folderModal?.mode === 'rename' ? '重命名集合' : '新建集合'}
        width={420}
        inset={false}
        footerRight={
          <>
            <AskableModalActionButton
              tone="muted"
              onClick={() => {
                setFolderModal(null);
                setFolderInput('');
              }}
            >
              取消
            </AskableModalActionButton>
            <AskableModalActionButton
              disabled={!folderInput.trim()}
              onClick={() => void handleSubmitFolderModal()}
            >
              完成
            </AskableModalActionButton>
          </>
        }
      >
        <Box sx={{ px: '1.25rem', py: '0.75rem' }}>
          <Box sx={{ mb: '0.5rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
            名称 <Box component="span" sx={{ color: '#ef4444' }}>*</Box>
          </Box>
          <Input
            autoFocus
            value={folderInput}
            onChange={(e) => setFolderInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && folderInput.trim()) {
                e.preventDefault();
                void handleSubmitFolderModal();
              }
            }}
            sx={{ '&:focus-within': { borderColor: 'var(--accent)' } }}
          />
        </Box>
      </AskableModal>

      <AskableModal
        open={Boolean(renameReqTarget)}
        onOpenChange={(o) => {
          if (!o) {
            setRenameReqTarget(null);
            setRenameReqInput('');
          }
        }}
        title="重命名 API"
        width={380}
        inset={false}
        footerRight={
          <>
            <AskableModalActionButton
              tone="muted"
              onClick={() => {
                setRenameReqTarget(null);
                setRenameReqInput('');
              }}
            >
              取消
            </AskableModalActionButton>
            <AskableModalActionButton
              disabled={!renameReqInput.trim()}
              onClick={() => void handleSubmitRenameRequest()}
            >
              确定
            </AskableModalActionButton>
          </>
        }
      >
        <Box sx={{ px: '1.25rem', py: '0.75rem' }}>
          <Input
            autoFocus
            value={renameReqInput}
            onChange={(e) => setRenameReqInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && renameReqInput.trim()) {
                e.preventDefault();
                void handleSubmitRenameRequest();
              }
            }}
            placeholder="请输入 API 名称"
          />
        </Box>
      </AskableModal>
    </Box>
  );
};

const RequestKindIndicator: React.FC<{ item: SavedRequest }> = ({ item }) => {
  if (item.apiKind === 'raw') {
    return <AskableGlyph code={GLYPH.API_RAW} size={15} sx={{ color: '#38bdf8' }} />;
  }
  if (item.apiKind === 'websocket') {
    return <AskableGlyph code={GLYPH.API_WEBSOCKET} size={15} sx={{ color: '#ef4444' }} />;
  }
  if (item.apiKind === 'grpc') {
    return <AskableGlyph code={GLYPH.API_GRPC} size={15} sx={{ color: '#2dd4bf' }} />;
  }
  const method = (item.method || 'GET').toUpperCase();
  return (
    <Box
      component="span"
      sx={{
        fontFamily: 'var(--font-mono)',
        fontVariantNumeric: 'tabular-nums',
        fontSize: '11.5px',
        fontWeight: 600,
        lineHeight: 1,
        color: selectMethodColor(method),
      }}
    >
      {method}
    </Box>
  );
};

const RequestRow: React.FC<{
  item: SavedRequest;
  active?: boolean;
  rowRef?: (el: HTMLElement | null) => void;
  onOpen: (item: SavedRequest) => void;
  onDuplicate: (item: SavedRequest) => void;
  onRename: (item: SavedRequest) => void;
  onDelete: (id: string) => void;
  onCopyCurl: (item: SavedRequest) => void;
}> = ({ item, active, rowRef, onOpen, onDuplicate, onRename, onDelete, onCopyCurl }) => (
  <ContextMenu>
    <ContextMenuTrigger asChild>
      <ListItemButton
        ref={rowRef as React.Ref<HTMLDivElement>}
        selected={Boolean(active)}
        onClick={() => onOpen(item)}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          height: 28,
          px: '8px',
          borderRadius: '4px',
          userSelect: 'none',
        }}
      >
        <Box
          sx={{
            width: 38,
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <RequestKindIndicator item={item} />
        </Box>
        <Box
          component="span"
          sx={{
            minWidth: 0,
            flex: '1 1 0%',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontSize: 'var(--fs-base)',
            color: 'var(--text-primary)',
          }}
        >
          {item.name || item.url || '未命名接口'}
        </Box>
      </ListItemButton>
    </ContextMenuTrigger>
    <ContextMenuContent>
      <ContextMenuItem onSelect={() => onOpen(item)}>打开</ContextMenuItem>
      <ContextMenuItem onSelect={() => onCopyCurl(item)}>复制 cURL</ContextMenuItem>
      <ContextMenuItem onSelect={() => onDuplicate(item)}>创建副本</ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        onSelect={() => {
          window.setTimeout(() => onRename(item), 0);
        }}
      >
        重命名
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => onDelete(item.id)}>删除</ContextMenuItem>
    </ContextMenuContent>
  </ContextMenu>
);

function parseImportedEnvironments(rawText: string, fileName: string): Environment[] {
  const parsed = JSON.parse(rawText) as unknown;
  const fallbackName = fileName.replace(/\.[^.]+$/, '') || '导入环境';

  const toEnv = (obj: Record<string, unknown>, idx: number): Environment | null => {
    const name = String(obj.name || (idx === 0 ? fallbackName : `${fallbackName} ${idx + 1}`)).trim();
    const items: EnvVarItem[] = [];
    const vars: Record<string, string> = {};

    if (Array.isArray(obj.items)) {
      for (const row of obj.items) {
        if (!row || typeof row !== 'object') continue;
        const r = row as Record<string, unknown>;
        const key = String(r.key ?? '').trim();
        const value = String(r.value ?? '');
        const enabled = r.enabled !== false;
        if (key) {
          items.push({ key, value, enabled });
          if (enabled) vars[key] = value;
        }
      }
    } else if (Array.isArray(obj.values)) {
      // Postman environment JSON
      for (const row of obj.values) {
        if (!row || typeof row !== 'object') continue;
        const r = row as Record<string, unknown>;
        const key = String(r.key ?? '').trim();
        const value = String(r.value ?? '');
        const enabled = r.enabled !== false;
        if (key) {
          items.push({ key, value, enabled });
          if (enabled) vars[key] = value;
        }
      }
    } else if (Array.isArray(obj.variables)) {
      // Hoppscotch / Apifox array format
      for (const row of obj.variables) {
        if (!row || typeof row !== 'object') continue;
        const r = row as Record<string, unknown>;
        const key = String(r.key ?? r.name ?? '').trim();
        const value = String(r.value ?? '');
        const enabled = r.enabled !== false;
        if (key) {
          items.push({ key, value, enabled });
          if (enabled) vars[key] = value;
        }
      }
    } else if (Array.isArray(obj.parameters)) {
      // Apifox parameters format
      for (const row of obj.parameters) {
        if (!row || typeof row !== 'object') continue;
        const r = row as Record<string, unknown>;
        const key = String(r.name ?? r.key ?? '').trim();
        const value = String(r.value ?? '');
        const enabled = r.enabled !== false;
        if (key) {
          items.push({ key, value, enabled });
          if (enabled) vars[key] = value;
        }
      }
    } else if (obj.variables && typeof obj.variables === 'object') {
      for (const [k, v] of Object.entries(obj.variables as Record<string, unknown>)) {
        const key = String(k).trim();
        const value = String(v ?? '');
        if (key) {
          items.push({ key, value, enabled: true });
          vars[key] = value;
        }
      }
    }

    const isGlobal = Boolean(obj.isGlobal) || obj.id === '__global__';
    return {
      id: isGlobal ? '__global__' : `env_${Date.now()}_${idx}`,
      name: isGlobal ? '全局' : name,
      color: typeof obj.color === 'string' ? obj.color : undefined,
      isGlobal,
      items,
      variables: vars,
    };
  };

  if (Array.isArray(parsed)) {
    return parsed
      .map((item, idx) => (item && typeof item === 'object' ? toEnv(item as Record<string, unknown>, idx) : null))
      .filter((x): x is Environment => Boolean(x));
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.environments)) {
      return obj.environments
        .map((item, idx) => (item && typeof item === 'object' ? toEnv(item as Record<string, unknown>, idx) : null))
        .filter((x): x is Environment => Boolean(x));
    }
    const single = toEnv(obj, 0);
    return single ? [single] : [];
  }
  return [];
}

const PostmanBrandBadge: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <Box
    sx={{
      width: size,
      height: size,
      borderRadius: '6px',
      backgroundColor: '#ff6c37',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: '#ffffff',
      fontWeight: 700,
      fontSize: size * 0.5,
      flexShrink: 0,
    }}
  >
    P
  </Box>
);

const HoppscotchBrandBadge: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <Box
    sx={{
      width: size,
      height: size,
      borderRadius: '6px',
      backgroundColor: '#0f2d28',
      border: '1px solid #10b981',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: '#34d399',
      fontWeight: 700,
      fontSize: size * 0.48,
      flexShrink: 0,
    }}
  >
    H
  </Box>
);

const ApifoxBrandBadge: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <Box
    sx={{
      width: size,
      height: size,
      borderRadius: '6px',
      backgroundColor: '#f43f5e',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: '#ffffff',
      fontWeight: 700,
      fontSize: size * 0.5,
      flexShrink: 0,
    }}
  >
    A
  </Box>
);

const AskableBrandBadge: React.FC<{ size?: number }> = ({ size = 24 }) => (
  <Box
    sx={{
      width: size,
      height: size,
      borderRadius: '5px',
      backgroundColor: '#eab308',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: '#1b1b1c',
      fontWeight: 800,
      fontSize: size * 0.52,
      flexShrink: 0,
    }}
  >
    A
  </Box>
);

const EnvironmentsPanel: React.FC = () => {
  const environments = useWorkspaceStore((s) => s.environments);
  const refresh = useWorkspaceStore((s) => s.refreshEnvironments);
  const saveEnvironment = useWorkspaceStore((s) => s.saveEnvironment);
  const deleteEnvironment = useWorkspaceStore((s) => s.deleteEnvironment);
  const selectEnvironment = useWorkspaceStore((s) => s.selectEnvironment);
  const openEnvironmentTab = useAppStore((s) => s.openEnvironmentTab);
  const updateEnvTab = useAppStore((s) => s.updateEnvTab);
  const closeTab = useAppStore((s) => s.closeTab);
  const showToast = useAppStore((s) => s.showToast);

  const [createOpen, setCreateOpen] = useState(false);
  const [newEnvName, setNewEnvName] = useState('');
  const [renameTarget, setRenameTarget] = useState<Environment | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Environment | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportSelectedIds, setExportSelectedIds] = useState<Record<string, boolean>>({});
  const [exportFileName, setExportFileName] = useState('askable-environments.json');
  const [dragActive, setDragActive] = useState(false);
  const importFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const globalEnv = useMemo(
    () =>
      environments.find((e) => e.isGlobal || e.id === '__global__') ?? {
        id: '__global__',
        name: '全局',
        isGlobal: true,
        variables: {},
        items: [],
      },
    [environments]
  );

  const customEnvs = useMemo(
    () => environments.filter((e) => !e.isGlobal && e.id !== '__global__'),
    [environments]
  );

  const handleOpenCreate = () => {
    setNewEnvName('');
    setCreateOpen(true);
  };

  const handleCreateSubmit = async () => {
    const name = newEnvName.trim();
    if (!name) return;
    const env: Environment = {
      id: `env_${Date.now()}`,
      name,
      variables: {},
      items: [],
    };
    await saveEnvironment(env);
    setCreateOpen(false);
    openEnvironmentTab(env);
  };

  const handleDuplicateEnv = async (env: Environment) => {
    const dup: Environment = {
      id: `env_${Date.now()}`,
      name: `${env.name} - 复制`,
      color: env.color,
      isGlobal: false,
      items: env.items ? env.items.map((x) => ({ ...x })) : [],
      variables: { ...(env.variables || {}) },
    };
    await saveEnvironment(dup);
    openEnvironmentTab(dup);
  };

  const handleExportSingleEnv = (env: Environment) => {
    const safeName = (env.name || 'environment').replace(/[/\\:*?"<>|]/g, '_');
    downloadText(
      JSON.stringify([env], null, 2),
      `${safeName}.askable_environment.json`,
      'application/json'
    );
    showToast(`已导出环境：${env.name}`);
  };

  const handleOpenRename = (env: Environment) => {
    setRenameTarget(env);
    setRenameValue(env.name);
  };

  const handleRenameSubmit = async () => {
    if (!renameTarget) return;
    const nextName = renameValue.trim();
    if (!nextName) return;
    await saveEnvironment({ ...renameTarget, name: nextName });
    updateEnvTab(`env_${renameTarget.id}`, { title: nextName });
    setRenameTarget(null);
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    await deleteEnvironment(deleteTarget.id);
    closeTab(`env_${deleteTarget.id}`, { force: true });
    showToast(`已删除环境：${deleteTarget.name}`);
    setDeleteTarget(null);
  };

  const handleOpenExport = () => {
    const initial: Record<string, boolean> = {};
    initial[globalEnv.id] = true;
    for (const env of customEnvs) initial[env.id] = true;
    setExportSelectedIds(initial);
    setExportOpen(true);
  };

  const handleExportSubmit = () => {
    const allEnvs = [globalEnv, ...customEnvs];
    const selected = allEnvs.filter((e) => exportSelectedIds[e.id]);
    if (selected.length === 0) return;
    const file = exportFileName.trim() || 'askable-environments.json';
    downloadText(JSON.stringify(selected, null, 2), file, 'application/json');
    setExportOpen(false);
    showToast(`已导出 ${selected.length} 个环境`);
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const imported = parseImportedEnvironments(text, file.name);
      if (imported.length === 0) {
        showToast('未在文件中识别到环境变量', { variant: 'error' });
        return;
      }
      for (const env of imported) {
        await saveEnvironment(env);
      }
      setImportOpen(false);
      openEnvironmentTab(imported[0]);
      showToast(`已导入 ${imported.length} 个环境`);
    } catch (err: any) {
      showToast(`导入失败：${err?.message ?? 'JSON 格式无效'}`, { variant: 'error' });
    }
  };

  const headerBtnSx = {
    width: 26,
    height: 26,
    borderRadius: '50%',
    color: 'var(--text-secondary)',
    '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
  } as const;

  const allExportEnvs = [globalEnv, ...customEnvs];
  const exportCount = allExportEnvs.filter((e) => exportSelectedIds[e.id]).length;

  return (
    <Box sx={{ display: 'flex', height: '100%', width: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-sidebar)' }}>
      <PanelHeader
        title="环境变量"
        actions={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase type="button" onClick={() => setImportOpen(true)} sx={headerBtnSx}>
                  <FileInput size={15} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>导入环境</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase type="button" onClick={handleOpenExport} sx={headerBtnSx}>
                  <FileOutput size={15} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>导出环境</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase type="button" onClick={handleOpenCreate} sx={headerBtnSx}>
                  <Plus size={16} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>新建环境</TooltipContent>
            </Tooltip>
          </Box>
        }
      />

      {/* 全局环境行（始终置顶） */}
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <ButtonBase
            component="div"
            type="button"
            onClick={() => openEnvironmentTab(globalEnv)}
            sx={{
              display: 'flex',
              width: '100%',
              height: '36px',
              flexShrink: 0,
              alignItems: 'center',
              justifyContent: 'space-between',
              px: '0.875rem',
              textAlign: 'left',
              cursor: 'pointer',
              '&:hover': { backgroundColor: 'var(--bg-hover)' },
              '&[data-state="open"]': { boxShadow: 'inset 0 0 0 1.5px var(--accent)' },
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.625rem', minWidth: 0 }}>
              <Globe size={16} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
              <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}>
                全局
              </Box>
            </Box>
            <Lock size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          </ButtonBase>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem onSelect={() => void handleDuplicateEnv(globalEnv)}>复制</ContextMenuItem>
          <ContextMenuItem onSelect={() => handleExportSingleEnv(globalEnv)}>导出</ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem disabled>重命名</ContextMenuItem>
          <ContextMenuItem disabled>删除</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>

      {/* 自定义环境列表 / 空状态 */}
      {customEnvs.length === 0 ? (
        <Box
          sx={{
            flex: '1 1 0%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            px: '1rem',
            pb: '2rem',
            textAlign: 'center',
          }}
        >
          <PackageOpen size={44} strokeWidth={1.3} style={{ color: 'var(--text-muted)', opacity: 0.7 }} />
          <Box sx={{ mt: '0.75rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
            没有自定义环境
          </Box>
          <ButtonBase
            type="button"
            onClick={handleOpenCreate}
            sx={{
              mt: '0.875rem',
              borderRadius: '6px',
              border: '1px solid var(--accent)',
              px: '1.125rem',
              py: '0.4rem',
              fontSize: 'var(--fs-base)',
              color: 'var(--accent)',
              '&:hover': { backgroundColor: 'color-mix(in srgb, var(--accent) 12%, transparent)' },
            }}
          >
            新建环境
          </ButtonBase>

          <Box sx={{ mt: '1.5rem', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>导入自</Box>
          <Box
            sx={{
              mt: '0.75rem',
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              width: '100%',
              maxWidth: '240px',
              gap: '0.25rem',
            }}
          >
            {[
              { label: 'Postman', badge: <PostmanBrandBadge /> },
              { label: 'Hoppscotch', badge: <HoppscotchBrandBadge /> },
              { label: 'ApiFox', badge: <ApifoxBrandBadge /> },
            ].map((item) => (
              <ButtonBase
                key={item.label}
                type="button"
                onClick={() => setImportOpen(true)}
                sx={{
                  display: 'flex',
                  width: '100%',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '0.45rem',
                  borderRadius: '8px',
                  px: '0.25rem',
                  py: '0.625rem',
                  '&:hover': { backgroundColor: 'var(--bg-hover)' },
                }}
              >
                {item.badge}
                <Box component="span" sx={{ fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)' }}>
                  {item.label}
                </Box>
              </ButtonBase>
            ))}
          </Box>
        </Box>
      ) : (
        <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%' }}>
          {customEnvs.map((env) => (
            <ContextMenu key={env.id}>
              <ContextMenuTrigger asChild>
                <ButtonBase
                  component="div"
                  type="button"
                  onClick={() => openEnvironmentTab(env)}
                  sx={{
                    display: 'flex',
                    width: '100%',
                    height: '36px',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    px: '0.875rem',
                    textAlign: 'left',
                    cursor: 'pointer',
                    '&:hover': { backgroundColor: 'var(--bg-hover)' },
                    '&:hover .env-activate-btn': { opacity: 1 },
                    '&[data-state="open"]': { boxShadow: 'inset 0 0 0 1.5px var(--accent)' },
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.625rem', minWidth: 0 }}>
                    <CubeIcon
                      size={16}
                      style={{ color: env.color || 'var(--text-secondary)', flexShrink: 0 }}
                    />
                    <Box
                      component="span"
                      sx={{
                        fontSize: 'var(--fs-base)',
                        color: 'var(--text-primary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {env.name}
                    </Box>
                  </Box>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <ButtonBase
                        type="button"
                        className="env-activate-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          void selectEnvironment(env.selected ? null : env.id);
                        }}
                        sx={{
                          width: 24,
                          height: 24,
                          borderRadius: '50%',
                          flexShrink: 0,
                          opacity: env.selected ? 1 : 0,
                          color: env.selected ? 'var(--accent)' : 'var(--text-secondary)',
                          '&:hover': {
                            backgroundColor: 'rgba(255, 255, 255, 0.08)',
                            color: env.selected ? 'var(--accent)' : 'var(--text-primary)',
                          },
                        }}
                      >
                        <CheckCircle2 size={15} />
                      </ButtonBase>
                    </TooltipTrigger>
                    <TooltipContent>{env.selected ? '取消激活' : '激活'}</TooltipContent>
                  </Tooltip>
                </ButtonBase>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem
                  onSelect={() => void selectEnvironment(env.selected ? null : env.id)}
                >
                  {env.selected ? '取消激活' : '激活'}
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => void handleDuplicateEnv(env)}>复制</ContextMenuItem>
                <ContextMenuItem onSelect={() => handleExportSingleEnv(env)}>导出</ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => handleOpenRename(env)}>重命名</ContextMenuItem>
                <ContextMenuItem onSelect={() => setDeleteTarget(env)}>删除</ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          ))}
        </Scrollbar>
      )}

      {/* 隐藏的文件选择输入 */}
      <input
        ref={importFileRef}
        type="file"
        accept=".json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportFile(f);
          e.target.value = '';
        }}
      />

      {/* 新建环境 弹窗 */}
      <AskableModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="新建环境"
        width={440}
        inset={false}
        footerRight={
          <>
            <AskableModalActionButton onClick={() => setCreateOpen(false)}>取消</AskableModalActionButton>
            <AskableModalActionButton
              disabled={!newEnvName.trim()}
              onClick={() => void handleCreateSubmit()}
            >
              完成
            </AskableModalActionButton>
          </>
        }
      >
        <Box sx={{ px: '18px', pt: '4px', pb: '8px' }}>
          <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)', mb: '6px' }}>
            名称
            <Box component="span" sx={{ color: '#ef4444', ml: '3px' }}>
              *
            </Box>
          </Box>
          <Input
            autoFocus
            value={newEnvName}
            onChange={(e) => setNewEnvName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newEnvName.trim()) {
                e.preventDefault();
                void handleCreateSubmit();
              }
            }}
            sx={{
              width: '100%',
              backgroundColor: '#2B2B2B',
              borderColor: 'var(--accent)',
              '&:focus-within': { borderColor: 'var(--accent)' },
            }}
          />
        </Box>
      </AskableModal>

      {/* 重命名环境 弹窗 */}
      <AskableModal
        open={Boolean(renameTarget)}
        onOpenChange={(o) => !o && setRenameTarget(null)}
        title="重命名环境"
        width={440}
        inset={false}
        footerRight={
          <>
            <AskableModalActionButton onClick={() => setRenameTarget(null)}>取消</AskableModalActionButton>
            <AskableModalActionButton
              disabled={!renameValue.trim()}
              onClick={() => void handleRenameSubmit()}
            >
              完成
            </AskableModalActionButton>
          </>
        }
      >
        <Box sx={{ px: '18px', pt: '4px', pb: '8px' }}>
          <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)', mb: '6px' }}>
            名称
            <Box component="span" sx={{ color: '#ef4444', ml: '3px' }}>
              *
            </Box>
          </Box>
          <Input
            autoFocus
            value={renameValue}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && renameValue.trim()) {
                e.preventDefault();
                void handleRenameSubmit();
              }
            }}
            sx={{
              width: '100%',
              backgroundColor: '#2B2B2B',
              borderColor: 'var(--accent)',
              '&:focus-within': { borderColor: 'var(--accent)' },
            }}
          />
        </Box>
      </AskableModal>

      {/* 删除确认 弹窗 */}
      <AskableModal
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        width={360}
        inset={false}
        showClose={false}
        footerRight={
          <>
            <AskableModalActionButton onClick={() => setDeleteTarget(null)}>取消</AskableModalActionButton>
            <AskableModalActionButton onClick={() => void handleDeleteConfirm()}>
              <Box component="span" sx={{ color: '#ef4444' }}>删除</Box>
            </AskableModalActionButton>
          </>
        }
      >
        <Box
          sx={{
            px: '24px',
            pt: '24px',
            pb: '14px',
            textAlign: 'center',
            fontSize: '15px',
            lineHeight: 1.5,
            color: 'var(--text-primary)',
            wordBreak: 'break-word',
          }}
        >
          确定永久删除环境{' '}
          <Box component="span" sx={{ fontWeight: 600 }}>
            {deleteTarget?.name ?? ''}
          </Box>{' '}
          ？
        </Box>
      </AskableModal>

      {/* 导入环境 弹窗 */}
      <AskableModal
        open={importOpen}
        onOpenChange={setImportOpen}
        title="导入环境"
        width={560}
        inset={false}
        footerLeft={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <ButtonBase
              type="button"
              onClick={() => importFileRef.current?.click()}
              sx={{
                width: 26,
                height: 26,
                borderRadius: '4px',
                color: 'var(--text-secondary)',
                '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
              }}
            >
              <Upload size={16} />
            </ButtonBase>
            <ButtonBase type="button" onClick={() => importFileRef.current?.click()}>
              <AskableBrandBadge size={24} />
            </ButtonBase>
            <ButtonBase type="button" onClick={() => importFileRef.current?.click()}>
              <PostmanBrandBadge size={24} />
            </ButtonBase>
            <ButtonBase type="button" onClick={() => importFileRef.current?.click()}>
              <HoppscotchBrandBadge size={24} />
            </ButtonBase>
            <ButtonBase type="button" onClick={() => importFileRef.current?.click()}>
              <ApifoxBrandBadge size={24} />
            </ButtonBase>
          </Box>
        }
        footerRight={
          <AskableModalActionButton onClick={() => setImportOpen(false)}>关闭</AskableModalActionButton>
        }
      >
        <Box sx={{ px: '16px', pb: '8px' }}>
          <Box
            onClick={() => importFileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleImportFile(f);
            }}
            sx={{
              height: 230,
              borderRadius: '6px',
              border: '1.5px dashed',
              borderColor: dragActive ? 'var(--accent)' : 'var(--border-strong)',
              backgroundColor: dragActive ? 'color-mix(in srgb, var(--accent) 8%, transparent)' : 'transparent',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.625rem',
              cursor: 'pointer',
              color: 'var(--text-muted)',
              '&:hover': { borderColor: 'var(--text-secondary)' },
            }}
          >
            <Folder size={28} strokeWidth={1.5} />
            <Box sx={{ fontSize: 'var(--fs-lg)' }}>拖拽文件到此处</Box>
          </Box>
        </Box>
      </AskableModal>

      {/* 导出环境 弹窗 */}
      <AskableModal
        open={exportOpen}
        onOpenChange={setExportOpen}
        title="导出环境"
        width={520}
        inset={true}
        bodySx={{
          p: '14px 18px',
          maxHeight: 340,
        }}
        footerRight={
          <>
            <AskableModalActionButton onClick={() => setExportOpen(false)}>取消</AskableModalActionButton>
            <AskableModalActionButton disabled={exportCount === 0} onClick={handleExportSubmit}>
              导出
            </AskableModalActionButton>
          </>
        }
      >
        <Scrollbar scrollX={false} defer={false} sx={{ maxHeight: 220 }}>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: '8px 16px',
            }}
          >
            {allExportEnvs.map((env) => (
              <Box
                key={env.id}
                component="label"
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  cursor: 'pointer',
                  fontSize: 'var(--fs-base)',
                  color: 'var(--text-primary)',
                  minWidth: 0,
                  userSelect: 'none',
                }}
              >
                <Checkbox
                  checked={Boolean(exportSelectedIds[env.id])}
                  onCheckedChange={(checked) =>
                    setExportSelectedIds((prev) => ({ ...prev, [env.id]: checked }))
                  }
                />
                <Box
                  component="span"
                  sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {env.name}
                </Box>
              </Box>
            ))}
          </Box>
        </Scrollbar>

        <Box sx={{ mt: '14px', pt: '10px', borderTop: '0.5px solid var(--border-subtle)' }}>
          <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)', mb: '6px' }}>
            导出路径
          </Box>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              borderRadius: '4px',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-input)',
              px: '10px',
              height: '32px',
            }}
          >
            <TextInput
              value={exportFileName}
              onChange={(e) => setExportFileName(e.target.value)}
              sx={{
                flex: 1,
                border: 'none',
                backgroundColor: 'transparent',
                fontSize: 'var(--fs-base)',
                color: 'var(--text-primary)',
                outline: 'none',
              }}
            />
            <Folder size={15} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
          </Box>
        </Box>
      </AskableModal>
    </Box>
  );
};

const CacheRetentionIcon: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <Box
    component="svg"
    viewBox="0 0 24 24"
    sx={{ width: size, height: size, flexShrink: 0, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }}
    aria-hidden
  >
    <path d="M12 3a9 9 0 1 0 9 9" />
    <path d="M12 3v9l4.5 2.5" />
    <circle cx="16.5" cy="5.5" r="0.8" fill="currentColor" stroke="none" />
    <circle cx="19.5" cy="8.5" r="0.8" fill="currentColor" stroke="none" />
  </Box>
);

const TimelineZigzagIcon: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <Box
    component="svg"
    viewBox="0 0 24 24"
    sx={{ width: size, height: size, flexShrink: 0, fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }}
    aria-hidden
  >
    <polyline points="3 17 9 11 13 15 21 7" />
    <circle cx="3" cy="17" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="9" cy="11" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="13" cy="15" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="21" cy="7" r="1.4" fill="currentColor" stroke="none" />
  </Box>
);

function formatHistoryTimestamp(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatSessionDuration(ms: number): string {
  if (!ms || ms < 0) return '0.00 s';
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(2)} s`;
  const min = sec / 60;
  if (min < 60) return `${min.toFixed(2)} m`;
  const hr = min / 60;
  return `${hr.toFixed(2)} h`;
}

function formatRelativeTimeGroup(ms: number, now: number): string {
  if (!ms) return '更早';
  const diffSec = Math.max(0, Math.floor((now - ms) / 1000));
  if (diffSec < 60) return '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return '昨天';
  if (diffDay < 7) return `${diffDay} 天前`;
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const RETENTION_OPTIONS: Array<{ days: number; label: string }> = [
  { days: 3, label: '3天' },
  { days: 7, label: '7天' },
  { days: 30, label: '30天' },
  { days: 0, label: '永远' },
];

const HistoryPanel: React.FC = () => {
  const restHistory = useWorkspaceStore((s) => s.restHistory);
  const refreshHistory = useWorkspaceStore((s) => s.refreshRestHistory);
  const clearRestHistory = useWorkspaceStore((s) => s.clearRestHistory);
  const deleteRestHistory = useWorkspaceStore((s) => s.deleteRestHistory);
  const prefs = useAppStore((s) => s.prefs);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const showToast = useAppStore((s) => s.showToast);
  const openNewRestTab = useAppStore((s) => s.openNewRestTab);
  const openDebugHistorySession = useAppStore((s) => s.openDebugHistorySession);

  const [mode, setMode] = useState<'debug' | 'api'>('debug');
  const [apiViewMode, setApiViewMode] = useState<'timeline' | 'url'>('timeline');
  const [debugSessions, setDebugSessions] = useState<DebugSessionMeta[]>([]);
  const [search, setSearch] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [modeMenuAnchor, setModeMenuAnchor] = useState<HTMLElement | null>(null);
  const [retentionMenuAnchor, setRetentionMenuAnchor] = useState<HTMLElement | null>(null);

  const retentionDays = prefs.historyRetentionDays ?? 7;

  const refreshDebugSessions = async () => {
    const list = await api.listDebugHistory().catch(() => [] as DebugSessionMeta[]);
    setDebugSessions(list);
  };

  useEffect(() => {
    void Promise.all([refreshHistory(), refreshDebugSessions()]);
  }, [refreshHistory, retentionDays]);

  useEffect(() => {
    let off: (() => void) | undefined;
    try {
      off = Events.On('history:debugUpdated', () => {
        void refreshDebugSessions();
      });
    } catch {
      /* non-wails */
    }
    return () => {
      if (off) off();
    };
  }, []);

  const filteredDebugSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return debugSessions;
    return debugSessions.filter((item) => {
      const title = formatHistoryTimestamp(item.startedAt).toLowerCase();
      const dur = formatSessionDuration(item.durationMs).toLowerCase();
      return title.includes(q) || String(item.recordCount).includes(q) || dur.includes(q);
    });
  }, [debugSessions, search]);

  const groupedApiHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? restHistory.filter(
          (item) =>
            (item.url || '').toLowerCase().includes(q) ||
            (item.method || '').toLowerCase().includes(q) ||
            (item.name || '').toLowerCase().includes(q)
        )
      : restHistory;
    const now = Date.now();
    const groups: Array<{ label: string; items: RestHistoryEntry[] }> = [];
    const byLabel = new Map<string, RestHistoryEntry[]>();
    for (const item of filtered) {
      let label: string;
      if (apiViewMode === 'url') {
        try {
          label = new URL(item.url).origin;
        } catch {
          label = item.url || '(empty)';
        }
      } else {
        label = formatRelativeTimeGroup(item.at, now);
      }
      let list = byLabel.get(label);
      if (!list) {
        list = [];
        byLabel.set(label, list);
        groups.push({ label, items: list });
      }
      list.push(item);
    }
    return groups;
  }, [restHistory, search, apiViewMode]);

  const toggleApiViewMode = () => {
    setApiViewMode((prev) => (prev === 'timeline' ? 'url' : 'timeline'));
    setCollapsedGroups({});
  };

  const openApiEntry = (item: RestHistoryEntry) => {
    let title = item.name || '';
    if (!title) {
      try {
        title = new URL(item.url).host;
      } catch {
        title = item.method || '历史请求';
      }
    }
    const apiKind =
      item.apiKind === 'raw' || item.apiKind === 'websocket' || item.apiKind === 'grpc' || item.apiKind === 'http'
        ? item.apiKind
        : item.method === 'WS'
          ? 'websocket'
          : item.method === 'gRPC'
            ? 'grpc'
            : 'http';
    openNewRestTab({
      title,
      apiKind,
      method: item.method === 'WS' || item.method === 'gRPC' ? 'GET' : item.method || 'GET',
      url: item.url || '',
      headers: item.headers ?? [],
      body: item.body ?? '',
      bodyType: (item.bodyType as RestBodyType) || undefined,
      params: item.params,
      authType: item.authType,
      authUser: item.authUser,
      authPass: item.authPass,
      authToken: item.authToken,
      authKey: item.authKey,
      authValue: item.authValue,
      authApiKeyIn: item.authApiKeyIn as 'header' | 'query' | undefined,
      authDigestRealm: item.authDigestRealm,
      authDigestAlgorithm: item.authDigestAlgorithm,
      authDigestQop: item.authDigestQop,
      authDigestNonce: item.authDigestNonce,
      authDigestOpaque: item.authDigestOpaque,
      grpcProtoSource: item.grpcProtoSource as 'reflection' | 'local' | 'spec' | undefined,
      grpcProtoPath: item.grpcProtoPath,
      grpcImportPaths: item.grpcImportPaths,
      grpcMethod: item.grpcMethod,
      protocol: item.protocol,
      collectionFolder: item.folder,
      response: item.response ?? null,
    });
  };

  const copyUrl = (item: RestHistoryEntry) => {
    void navigator.clipboard.writeText(item.url || '');
    showToast('已复制 URL');
  };

  const copyCurl = (item: RestHistoryEntry) => {
    void navigator.clipboard.writeText(
      buildCurlFromParts(item.method || 'GET', item.url || '', item.headers, item.body, item.bodyType)
    );
    showToast('已复制 cURL');
  };

  const handleClearAll = async () => {
    if (mode === 'debug') {
      await api.clearDebugHistory();
      setDebugSessions([]);
      showToast('已清空调试历史');
    } else {
      await clearRestHistory();
      showToast('已清空接口历史');
    }
  };

  const handleSelectRetention = async (days: number) => {
    setRetentionMenuAnchor(null);
    await updatePrefs({ ...prefs, historyRetentionDays: days });
    await Promise.all([refreshHistory(), refreshDebugSessions()]);
    const opt = RETENTION_OPTIONS.find((o) => o.days === days);
    showToast(`历史缓存时间已设为 ${opt?.label ?? `${days}天`}`);
  };

  const headerBtnSx = {
    width: 26,
    height: 26,
    borderRadius: '50%',
    color: 'var(--text-secondary)',
    '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
  } as const;

  const menuPaperSx = {
    minWidth: 120,
    borderRadius: '8px',
    backgroundColor: 'var(--bg-elevated)',
    border: '1px solid var(--border-strong)',
    boxShadow: 'var(--shadow-popup)',
    py: '4px',
  } as const;

  return (
    <Box sx={{ display: 'flex', height: '100%', width: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-sidebar)' }}>
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          height: '31px',
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottomWidth: '0.5px',
          borderBottomStyle: 'solid',
          borderColor: 'var(--border-subtle)',
          px: '0.875rem',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Box component="span" sx={{ fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>
            历史
          </Box>
          <ButtonBase
            type="button"
            onClick={(e) => setModeMenuAnchor(e.currentTarget)}
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              borderRadius: '4px',
              px: '4px',
              py: '2px',
              fontSize: 'var(--fs-lg)',
              color: 'var(--text-primary)',
              '&:hover': { backgroundColor: 'var(--bg-hover)' },
              '&[data-state="open"]': { boxShadow: 'inset 0 0 0 1.5px var(--accent)' },
            }}
          >
            <Box component="span">{mode === 'debug' ? '调试' : '接口'}</Box>
            <ChevronDown size={13} style={{ color: 'var(--text-secondary)' }} />
          </ButtonBase>
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
          {mode === 'api' && (
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase type="button" onClick={toggleApiViewMode} sx={headerBtnSx}>
                  {apiViewMode === 'timeline' ? <TimelineZigzagIcon size={15} /> : <Link2 size={15} />}
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>{apiViewMode === 'timeline' ? 'URL模式' : '时间线模式'}</TooltipContent>
            </Tooltip>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                onClick={(e) => setRetentionMenuAnchor(e.currentTarget)}
                sx={headerBtnSx}
              >
                <CacheRetentionIcon size={15} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>缓存时间</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase type="button" onClick={() => void handleClearAll()} sx={headerBtnSx}>
                <Trash2 size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>删除全部</TooltipContent>
          </Tooltip>
        </Box>
      </Box>

      {/* Body */}
      <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%' }}>
        {mode === 'debug' ? (
          filteredDebugSessions.length === 0 ? (
            <Empty text="暂无调试历史" />
          ) : (
            filteredDebugSessions.map((item) => {
              const title = formatHistoryTimestamp(item.startedAt);
              const duration = formatSessionDuration(item.durationMs);
              return (
                <ContextMenu key={item.id}>
                  <ContextMenuTrigger asChild>
                    <ButtonBase
                      component="div"
                      type="button"
                      onClick={() => void openDebugHistorySession(item)}
                      sx={{
                        display: 'block',
                        width: '100%',
                        px: '0.875rem',
                        py: '0.625rem',
                        textAlign: 'left',
                        cursor: 'pointer',
                        borderBottomWidth: '0.5px',
                        borderBottomStyle: 'solid',
                        borderColor: 'var(--border-subtle)',
                        '&:hover': { backgroundColor: 'var(--bg-hover)' },
                        '&[data-state="open"]': { boxShadow: 'inset 0 0 0 1.5px var(--accent)' },
                      }}
                    >
                      <Box
                        sx={{
                          fontSize: 'var(--fs-lg)',
                          fontWeight: 500,
                          color: 'var(--text-primary)',
                          fontVariantNumeric: 'tabular-nums',
                          lineHeight: 1.35,
                        }}
                      >
                        {title}
                      </Box>
                      <Box
                        sx={{
                          mt: '4px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.75rem',
                          fontSize: 'var(--fs-sm)',
                          color: 'var(--text-secondary)',
                          fontVariantNumeric: 'tabular-nums',
                          overflow: 'hidden',
                          whiteSpace: 'nowrap',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        <Box component="span">{`记录数： ${item.recordCount}`}</Box>
                        <Box
                          component="span"
                          sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}
                        >{`持续时间： ${duration}`}</Box>
                      </Box>
                    </ButtonBase>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem onSelect={() => void openDebugHistorySession(item)}>
                      打开
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      onSelect={async () => {
                        const next = await api.deleteDebugHistorySession(item.id);
                        setDebugSessions(next);
                        showToast('已删除调试记录');
                      }}
                    >
                      删除
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              );
            })
          )
        ) : groupedApiHistory.length === 0 ? (
          <Empty text="暂无接口历史" />
        ) : (
          groupedApiHistory.map((group) => {
            const collapsed = Boolean(collapsedGroups[group.label]);
            return (
              <Box key={group.label}>
                <ButtonBase
                  type="button"
                  onClick={() =>
                    setCollapsedGroups((prev) => ({ ...prev, [group.label]: !prev[group.label] }))
                  }
                  sx={{
                    display: 'flex',
                    width: '100%',
                    height: '30px',
                    alignItems: 'center',
                    gap: '0.5rem',
                    px: '0.75rem',
                    fontSize: 'var(--fs-base)',
                    color: 'var(--text-secondary)',
                    textAlign: 'left',
                    '&:hover': { backgroundColor: 'var(--bg-hover)' },
                  }}
                >
                  {collapsed ? <ChevronRight size={14} style={{ flexShrink: 0 }} /> : <ChevronDown size={14} style={{ flexShrink: 0 }} />}
                  <Box
                    component="span"
                    title={group.label}
                    sx={{
                      flex: '1 1 0%',
                      minWidth: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {group.label}
                  </Box>
                </ButtonBase>
                {!collapsed &&
                  group.items.map((item) => (
                    <ContextMenu key={item.id}>
                      <ContextMenuTrigger asChild>
                        <ButtonBase
                          component="div"
                          type="button"
                          onClick={() => openApiEntry(item)}
                          sx={{
                            display: 'flex',
                            width: '100%',
                            height: '32px',
                            alignItems: 'center',
                            gap: '0.625rem',
                            pl: '1.75rem',
                            pr: '0.75rem',
                            textAlign: 'left',
                            cursor: 'pointer',
                            '&:hover': { backgroundColor: 'var(--bg-hover)' },
                            '&[data-state="open"]': { boxShadow: 'inset 0 0 0 1.5px var(--accent)' },
                          }}
                        >
                          <Box
                            component="span"
                            sx={{
                              flexShrink: 0,
                              minWidth: 38,
                              fontFamily: 'var(--font-mono)',
                              fontSize: 'var(--fs-sm)',
                              fontWeight: 500,
                              color: selectMethodColor(item.method || 'GET'),
                            }}
                          >
                            {item.method || 'GET'}
                          </Box>
                          <Box
                            component="span"
                            title={item.url}
                            sx={{
                              flex: '1 1 0%',
                              minWidth: 0,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              fontSize: 'var(--fs-base)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            {item.url || '(empty)'}
                          </Box>
                        </ButtonBase>
                      </ContextMenuTrigger>
                      <ContextMenuContent>
                        <ContextMenuItem onSelect={() => openApiEntry(item)}>打开</ContextMenuItem>
                        <ContextMenuItem onSelect={() => copyUrl(item)}>复制 URL</ContextMenuItem>
                        <ContextMenuItem onSelect={() => copyCurl(item)}>复制 cURL</ContextMenuItem>
                        <ContextMenuSeparator />
                        <ContextMenuItem onSelect={() => void deleteRestHistory(item.id)}>
                          删除
                        </ContextMenuItem>
                      </ContextMenuContent>
                    </ContextMenu>
                  ))}
              </Box>
            );
          })
        )}
      </Scrollbar>

      {/* Bottom Search Bar */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          height: '34px',
          flexShrink: 0,
          borderTopWidth: '0.5px',
          borderTopStyle: 'solid',
          borderColor: 'var(--border-subtle)',
          px: '0.75rem',
        }}
      >
        <TextInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索"
          sx={{
            width: '100%',
            border: 'none',
            backgroundColor: 'transparent',
            padding: 0,
            fontSize: 'var(--fs-base)',
            color: 'var(--text-primary)',
            outline: 'none',
            '&::placeholder': { color: 'var(--text-muted)' },
          }}
        />
        {search && (
          <ButtonBase
            type="button"
            onClick={() => setSearch('')}
            sx={{
              width: 20,
              height: 20,
              borderRadius: '50%',
              color: 'var(--text-muted)',
              '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
            }}
          >
            <X size={12} />
          </ButtonBase>
        )}
      </Box>

      {/* 模式切换菜单: 调试 / 接口 */}
      <MuiMenu
        anchorEl={modeMenuAnchor}
        open={Boolean(modeMenuAnchor)}
        onClose={() => setModeMenuAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: menuPaperSx } }}
      >
        {(
          [
            ['debug', '调试'],
            ['api', '接口'],
          ] as const
        ).map(([id, label]) => (
          <MuiMenuItem
            key={id}
            onClick={() => {
              setMode(id);
              setModeMenuAnchor(null);
            }}
            sx={{
              fontSize: 'var(--fs-base)',
              px: '1rem',
              py: '0.5rem',
              color: mode === id ? 'var(--accent)' : 'var(--text-primary)',
              '&:hover': { backgroundColor: 'var(--bg-hover)' },
              '&[data-state="open"]': { boxShadow: 'inset 0 0 0 1.5px var(--accent)' },
            }}
          >
            {label}
          </MuiMenuItem>
        ))}
      </MuiMenu>

      {/* 缓存时间菜单: 3天 / 7天 / 30天 / 永远 */}
      <MuiMenu
        anchorEl={retentionMenuAnchor}
        open={Boolean(retentionMenuAnchor)}
        onClose={() => setRetentionMenuAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: menuPaperSx } }}
      >
        {RETENTION_OPTIONS.map((opt) => {
          const selected = retentionDays === opt.days;
          return (
            <MuiMenuItem
              key={opt.days}
              onClick={() => void handleSelectRetention(opt.days)}
              sx={{
                gap: '0.625rem',
                fontSize: 'var(--fs-base)',
                px: '0.875rem',
                py: '0.45rem',
                color: 'var(--text-primary)',
                '&:hover': { backgroundColor: 'var(--bg-hover)' },
              }}
            >
              <Box component="span" sx={{ width: 16, display: 'inline-flex', justifyContent: 'center' }}>
                {selected && <Check size={14} />}
              </Box>
              <Box component="span">{opt.label}</Box>
            </MuiMenuItem>
          );
        })}
      </MuiMenu>
    </Box>
  );
};

const AppleLogoIcon: React.FC<{ size?: number }> = ({ size = 24 }) => (
  <Box
    component="svg"
    viewBox="0 0 24 24"
    sx={{ width: size, height: size, flexShrink: 0, color: 'var(--text-secondary)', fill: 'currentColor' }}
    aria-hidden
  >
    <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.96 6.32c.67-.81 1.12-1.94.99-3.07-.96.04-2.12.64-2.81 1.45-.61.71-1.15 1.86-1 2.96 1.07.08 2.15-.53 2.82-1.34" />
  </Box>
);

const RemoteControlIcon: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <Box
    component="svg"
    viewBox="0 0 24 24"
    sx={{ width: size, height: size, flexShrink: 0, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }}
    aria-hidden
  >
    <rect x="6" y="2.5" width="12" height="19" rx="3" />
    <circle cx="12" cy="9" r="2.2" />
    <circle cx="9.5" cy="15.5" r="0.8" fill="currentColor" stroke="none" />
    <circle cx="14.5" cy="15.5" r="0.8" fill="currentColor" stroke="none" />
  </Box>
);

const DeviceSectionHeader: React.FC<{
  title: string;
  open: boolean;
  onToggle: () => void;
}> = ({ title, open, onToggle }) => (
  <ButtonBase
    type="button"
    onClick={onToggle}
    sx={{
      display: 'flex',
      width: '100%',
      height: '32px',
      alignItems: 'center',
      justifyContent: 'space-between',
      px: '0.875rem',
      fontSize: 'var(--fs-base)',
      fontWeight: 500,
      color: 'var(--text-primary)',
      textAlign: 'left',
      '&:hover': { backgroundColor: 'var(--bg-hover)' },
    }}
  >
    <Box component="span">{title}</Box>
    <Box component="span" sx={{ display: 'inline-flex', color: 'var(--text-secondary)' }}>
      {open ? <ChevronDown size={ICON_SM} /> : <ChevronRight size={ICON_SM} />}
    </Box>
  </ButtonBase>
);

const DevicesPanel: React.FC = () => {
  const proxyStatus = useAppStore((s) => s.proxyStatus);
  const prefs = useAppStore((s) => s.prefs);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const setDisplayHost = useAppStore((s) => s.setDisplayHost);
  const deviceQrModalOpen = useAppStore((s) => s.deviceQrModalOpen);
  const setDeviceQrModalOpen = useAppStore((s) => s.setDeviceQrModalOpen);
  const showToast = useAppStore((s) => s.showToast);

  const [ips, setIps] = useState<string[]>([]);
  const [defaultDeviceName, setDefaultDeviceName] = useState('mac@localhost');
  const [refreshing, setRefreshing] = useState(false);

  const [localOpen, setLocalOpen] = useState(true);
  const [connectedOpen, setConnectedOpen] = useState(true);
  const [availableOpen, setAvailableOpen] = useState(true);

  const [ipMenuAnchor, setIpMenuAnchor] = useState<HTMLElement | null>(null);
  const [moreMenuAnchor, setMoreMenuAnchor] = useState<HTMLElement | null>(null);
  const [qrIpMenuAnchor, setQrIpMenuAnchor] = useState<HTMLElement | null>(null);

  const [qrSelectedIp, setQrSelectedIp] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');

  const [nameModalOpen, setNameModalOpen] = useState(false);
  const [draftName, setDraftName] = useState('');

  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [draftToken, setDraftToken] = useState('');

  const loadLocalInfo = async () => {
    try {
      const [localIps, localName] = await Promise.all([
        api.listLocalIPs().catch(() => [] as string[]),
        api.getLocalDeviceName().catch(() => 'mac@localhost'),
      ]);
      setIps(localIps.length > 0 ? localIps : [proxyStatus.host || '127.0.0.1']);
      if (localName) setDefaultDeviceName(localName);
    } catch {
      setIps([proxyStatus.host || '127.0.0.1']);
    }
  };

  useEffect(() => {
    void loadLocalInfo();
  }, [proxyStatus.host]);

  const ipChoices = useMemo(() => {
    const list = ips.length > 0 ? ips : [proxyStatus.host || '127.0.0.1'];
    return Array.from(new Set(list));
  }, [ips, proxyStatus.host]);

  const displayIp = useMemo(() => {
    if (proxyStatus.host && proxyStatus.host !== '127.0.0.1' && proxyStatus.host !== '0.0.0.0') {
      return proxyStatus.host;
    }
    return ipChoices[0] || proxyStatus.host || '127.0.0.1';
  }, [proxyStatus.host, ipChoices]);

  const deviceName = prefs.deviceName?.trim() || defaultDeviceName;
  const deviceToken = prefs.deviceToken?.trim() || '';
  const deviceCollab = Boolean(prefs.deviceCollab);
  const deviceDiscovery = Boolean(prefs.deviceDiscovery);
  const qrAutoClose = Boolean(prefs.deviceQrAutoClose);

  useEffect(() => {
    if (deviceQrModalOpen) {
      setQrSelectedIp(displayIp);
    }
  }, [deviceQrModalOpen, displayIp]);

  const activeQrIp = qrSelectedIp || displayIp;
  const qrTarget = `http://${activeQrIp}:${proxyStatus.port}/askable/setup`;
  const [peers, setPeers] = useState<Array<{ id: string; name: string; ip: string; port: number; collab: boolean; connected: boolean }>>([]);

  useEffect(() => {
    if (!deviceQrModalOpen) return;
    let cancelled = false;
    void QRCode.toDataURL(qrTarget, {
      width: 200,
      margin: 0,
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [deviceQrModalOpen, qrTarget]);

  const handleRefresh = () => {
    setRefreshing(true);
    void Promise.all([loadLocalInfo(), refreshPeers()]).finally(() => {
      window.setTimeout(() => setRefreshing(false), 360);
    });
  };

  const handleOpenEditName = () => {
    setMoreMenuAnchor(null);
    setDraftName(deviceName);
    setNameModalOpen(true);
  };

  const handleSaveName = async () => {
    const next = draftName.trim();
    if (!next) return;
    await updatePrefs({ ...prefs, deviceName: next });
    setNameModalOpen(false);
    showToast('设备名称已更新');
  };

  const handleOpenDeviceToken = () => {
    setMoreMenuAnchor(null);
    setDraftToken(deviceToken);
    setTokenModalOpen(true);
  };

  const handleSaveToken = async () => {
    const next = draftToken.trim();
    if (!next) return;
    await updatePrefs({ ...prefs, deviceToken: next });
    setTokenModalOpen(false);
    showToast('设备令牌已更新');
  };

  const refreshPeers = async () => {
    const list = await api.listDevices().catch(() => []);
    setPeers(list);
  };

  useEffect(() => {
    void refreshPeers();
    const timer = window.setInterval(() => void refreshPeers(), 2000);
    const unsub = api.onEvent('device:setup-opened', () => {
      if (useAppStore.getState().prefs.deviceQrAutoClose) setDeviceQrModalOpen(false);
    });
    return () => {
      window.clearInterval(timer);
      unsub();
    };
  }, [setDeviceQrModalOpen]);

  const handleToggleCollab = async () => {
    setMoreMenuAnchor(null);
    const next = !deviceCollab;
    try {
      const saved = await api.setDeviceCollab(next);
      useAppStore.setState({ prefs: saved });
      showToast(next ? '已开启协同控制' : '已关闭协同控制');
    } catch (err: any) {
      showToast(err?.message ?? '无法切换协同控制');
    }
  };

  const handleToggleDiscovery = async () => {
    setMoreMenuAnchor(null);
    const next = !deviceDiscovery;
    try {
      const saved = await api.setDeviceDiscovery(next);
      useAppStore.setState({ prefs: saved });
      showToast(next ? '已开启设备发现' : '已关闭设备发现');
      void refreshPeers();
    } catch (err: any) {
      showToast(err?.message ?? '无法切换设备发现');
    }
  };

  const connectedDevices = peers.filter((peer) => peer.connected);
  const availableDevices = peers.filter((peer) => !peer.connected);

  const actionBtnSx = {
    width: 26,
    height: 26,
    borderRadius: '50%',
    color: 'var(--text-secondary)',
    '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
  } as const;

  const deviceMenuPaperSx = {
    minWidth: 156,
    borderRadius: '8px',
    backgroundColor: 'var(--bg-elevated)',
    border: '1px solid var(--border-strong)',
    boxShadow: 'var(--shadow-popup)',
    py: '4px',
  } as const;

  return (
    <Box sx={{ display: 'flex', height: '100%', width: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-sidebar)' }}>
      <PanelHeader
        title="设备"
        actions={
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase type="button" onClick={handleRefresh} sx={actionBtnSx}>
                <RotateCw
                  size={ICON_SM}
                  style={{
                    transition: 'transform 360ms ease',
                    transform: refreshing ? 'rotate(360deg)' : 'rotate(0deg)',
                  }}
                />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>刷新</TooltipContent>
          </Tooltip>
        }
      />

      <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', py: '0.25rem' }}>
        <DeviceSectionHeader title="本机设备" open={localOpen} onToggle={() => setLocalOpen((v) => !v)} />
        {localOpen && (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.625rem',
              px: '0.875rem',
              py: '0.45rem',
            }}
          >
            <AppleLogoIcon size={24} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Box
                sx={{
                  fontSize: 'var(--fs-lg)',
                  color: 'var(--text-primary)',
                  lineHeight: 1.3,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={deviceName}
              >
                {deviceName}
              </Box>
              <Box
                sx={{
                  fontSize: 'var(--fs-sm)',
                  color: 'var(--text-secondary)',
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: 1.3,
                  mt: '1px',
                }}
              >
                {displayIp}
              </Box>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <ButtonBase
                    type="button"
                    onClick={(e) => setIpMenuAnchor(e.currentTarget)}
                    sx={actionBtnSx}
                  >
                    <ArrowLeftRight size={ICON_SM} />
                  </ButtonBase>
                </TooltipTrigger>
                <TooltipContent>切换IP</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <ButtonBase
                    type="button"
                    onClick={() => setDeviceQrModalOpen(true)}
                    sx={actionBtnSx}
                  >
                    <QrCode size={ICON_SM} />
                  </ButtonBase>
                </TooltipTrigger>
                <TooltipContent>设备二维码</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <ButtonBase
                    type="button"
                    onClick={(e) => setMoreMenuAnchor(e.currentTarget)}
                    sx={actionBtnSx}
                  >
                    <MoreHorizontal size={ICON_SM} />
                  </ButtonBase>
                </TooltipTrigger>
                <TooltipContent>更多操作</TooltipContent>
              </Tooltip>
            </Box>
          </Box>
        )}

        <DeviceSectionHeader
          title={`连接设备 (${connectedDevices.length})`}
          open={connectedOpen}
          onToggle={() => setConnectedOpen((v) => !v)}
        />
        {connectedOpen && connectedDevices.map((device) => (
          <Box key={device.id} sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', px: '0.875rem', py: '0.4rem' }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}>{device.name}</Box>
              <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>{device.ip}:{device.port}</Box>
            </Box>
            <ButtonBase
              type="button"
              onClick={() => void api.disconnectDevice(device.id).then(setPeers)}
              sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}
            >
              断开
            </ButtonBase>
          </Box>
        ))}

        <DeviceSectionHeader
          title={`可用设备 (${availableDevices.length})`}
          open={availableOpen}
          onToggle={() => setAvailableOpen((v) => !v)}
        />
        {availableOpen && availableDevices.map((device) => (
          <Box key={device.id} sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', px: '0.875rem', py: '0.4rem' }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}>{device.name}</Box>
              <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>{device.ip}:{device.port}{device.collab ? ' · 可协同' : ''}</Box>
            </Box>
            <ButtonBase
              type="button"
              onClick={() => {
                const token = window.prompt(`输入 ${device.name} 的设备令牌`)?.trim();
                if (!token) return;
                void api.connectDevice(device.id, token).then(setPeers).catch((err: Error) => showToast(err.message || '连接失败'));
              }}
              sx={{ fontSize: 'var(--fs-sm)', color: 'var(--accent)' }}
            >
              连接
            </ButtonBase>
          </Box>
        ))}
      </Scrollbar>

      {/* 切换IP 菜单 */}
      <MuiMenu
        anchorEl={ipMenuAnchor}
        open={Boolean(ipMenuAnchor)}
        onClose={() => setIpMenuAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: deviceMenuPaperSx } }}
      >
        {ipChoices.map((ip) => (
          <MuiMenuItem
            key={ip}
            onClick={() => {
              setIpMenuAnchor(null);
              void setDisplayHost(ip);
            }}
            sx={{
              fontSize: 'var(--fs-base)',
              fontVariantNumeric: 'tabular-nums',
              px: '0.875rem',
              py: '0.45rem',
              color: ip === displayIp ? 'var(--accent)' : 'var(--text-primary)',
              '&:hover': { backgroundColor: 'var(--bg-hover)' },
              '&[data-state="open"]': { boxShadow: 'inset 0 0 0 1.5px var(--accent)' },
            }}
          >
            {ip}
          </MuiMenuItem>
        ))}
      </MuiMenu>

      {/* 更多操作 菜单 */}
      <MuiMenu
        anchorEl={moreMenuAnchor}
        open={Boolean(moreMenuAnchor)}
        onClose={() => setMoreMenuAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: deviceMenuPaperSx } }}
      >
        <MuiMenuItem
          onClick={handleOpenEditName}
          sx={{
            gap: '0.75rem',
            fontSize: 'var(--fs-base)',
            px: '0.875rem',
            py: '0.5rem',
            color: 'var(--text-primary)',
            '&:hover': { backgroundColor: 'var(--bg-hover)' },
          }}
        >
          <Pencil size={15} style={{ color: 'var(--text-secondary)' }} />
          <Box component="span">编辑名称</Box>
        </MuiMenuItem>
        <MuiMenuItem
          onClick={handleOpenDeviceToken}
          sx={{
            gap: '0.75rem',
            fontSize: 'var(--fs-base)',
            px: '0.875rem',
            py: '0.5rem',
            color: 'var(--text-primary)',
            '&:hover': { backgroundColor: 'var(--bg-hover)' },
          }}
        >
          <KeyRound size={15} style={{ color: 'var(--text-secondary)' }} />
          <Box component="span">设备令牌</Box>
        </MuiMenuItem>
        <MuiMenuItem
          onClick={() => void handleToggleCollab()}
          sx={{
            gap: '0.75rem',
            fontSize: 'var(--fs-base)',
            px: '0.875rem',
            py: '0.5rem',
            color: 'var(--text-primary)',
            '&:hover': { backgroundColor: 'var(--bg-hover)' },
          }}
        >
          <Box component="span" sx={{ display: 'inline-flex', color: 'var(--text-secondary)' }}>
            <RemoteControlIcon size={15} />
          </Box>
          <Box component="span">
            协同控制
            {deviceCollab && (
              <Box component="span" sx={{ color: 'var(--accent)', ml: '4px' }}>
                (✓)
              </Box>
            )}
          </Box>
        </MuiMenuItem>
        <MuiMenuItem
          onClick={() => void handleToggleDiscovery()}
          sx={{
            gap: '0.75rem',
            fontSize: 'var(--fs-base)',
            px: '0.875rem',
            py: '0.5rem',
            color: 'var(--text-primary)',
            '&:hover': { backgroundColor: 'var(--bg-hover)' },
          }}
        >
          <Radio size={15} style={{ color: 'var(--text-secondary)' }} />
          <Box component="span">
            设备发现
            {deviceDiscovery && (
              <Box component="span" sx={{ color: 'var(--accent)', ml: '4px' }}>
                (✓)
              </Box>
            )}
          </Box>
        </MuiMenuItem>
      </MuiMenu>

      {/* 手机版扫一扫 弹窗 */}
      <AskableModal
        open={deviceQrModalOpen}
        onOpenChange={setDeviceQrModalOpen}
        title="手机版扫一扫"
        width={340}
        inset={true}
        bodySx={{
          alignItems: 'center',
          justifyContent: 'center',
          py: '22px',
          px: '24px',
        }}
        footerLeft={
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
              checked={qrAutoClose}
              onCheckedChange={(checked) => {
                void updatePrefs({ ...prefs, deviceQrAutoClose: checked });
              }}
            />
            <Box component="span">自动关闭</Box>
          </Box>
        }
        footerRight={
          <AskableModalActionButton onClick={() => setDeviceQrModalOpen(false)}>
            完成
          </AskableModalActionButton>
        }
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#ffffff',
            p: '10px',
            borderRadius: '2px',
          }}
        >
          {qrDataUrl ? (
            <Box component="img" src={qrDataUrl} alt="手机版扫一扫" sx={{ width: 176, height: 176, display: 'block' }} />
          ) : (
            <Box sx={{ width: 176, height: 176 }} />
          )}
        </Box>
        <ButtonBase
          type="button"
          onClick={(e) => setQrIpMenuAnchor(e.currentTarget)}
          sx={{
            mt: '16px',
            minWidth: 168,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            borderBottom: '1px solid var(--border-strong)',
            pb: '4px',
            px: '2px',
            fontSize: 'var(--fs-base)',
            fontVariantNumeric: 'tabular-nums',
            color: 'var(--text-primary)',
          }}
        >
          <Box component="span">{`${activeQrIp}:${proxyStatus.port}`}</Box>
          <ChevronDown size={14} style={{ color: 'var(--text-secondary)' }} />
        </ButtonBase>
      </AskableModal>

      {/* 二维码 IP:Port 选择菜单 */}
      <MuiMenu
        anchorEl={qrIpMenuAnchor}
        open={Boolean(qrIpMenuAnchor)}
        onClose={() => setQrIpMenuAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        transformOrigin={{ vertical: 'top', horizontal: 'center' }}
        slotProps={{ paper: { sx: deviceMenuPaperSx } }}
      >
        {ipChoices.map((ip) => (
          <MuiMenuItem
            key={ip}
            onClick={() => {
              setQrSelectedIp(ip);
              setQrIpMenuAnchor(null);
            }}
            sx={{
              fontSize: 'var(--fs-base)',
              fontVariantNumeric: 'tabular-nums',
              px: '0.875rem',
              py: '0.45rem',
              color: ip === activeQrIp ? 'var(--accent)' : 'var(--text-primary)',
              '&:hover': { backgroundColor: 'var(--bg-hover)' },
              '&[data-state="open"]': { boxShadow: 'inset 0 0 0 1.5px var(--accent)' },
            }}
          >
            {`${ip}:${proxyStatus.port}`}
          </MuiMenuItem>
        ))}
      </MuiMenu>

      {/* 设备名称 弹窗 */}
      <AskableModal
        open={nameModalOpen}
        onOpenChange={setNameModalOpen}
        title="设备名称"
        width={440}
        inset={false}
        footerRight={
          <>
            <AskableModalActionButton onClick={() => setNameModalOpen(false)}>取消</AskableModalActionButton>
            <AskableModalActionButton disabled={!draftName.trim()} onClick={() => void handleSaveName()}>
              完成
            </AskableModalActionButton>
          </>
        }
      >
        <Box sx={{ px: '18px', pt: '4px', pb: '8px' }}>
          <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)', mb: '6px' }}>
            名称
            <Box component="span" sx={{ color: '#ef4444', ml: '3px' }}>
              *
            </Box>
          </Box>
          <Input
            autoFocus
            value={draftName}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && draftName.trim()) {
                e.preventDefault();
                void handleSaveName();
              }
            }}
            sx={{
              width: '100%',
              backgroundColor: '#2B2B2B',
              borderColor: 'var(--accent)',
              '&:focus-within': { borderColor: 'var(--accent)' },
            }}
          />
        </Box>
      </AskableModal>

      {/* 设备令牌 弹窗 */}
      <AskableModal
        open={tokenModalOpen}
        onOpenChange={setTokenModalOpen}
        title="设备令牌"
        width={440}
        inset={false}
        footerLeft={
          <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>
            协同连接需要对方的设备令牌。发现广播不会携带令牌。
          </Box>
        }
        footerRight={
          <>
            <AskableModalActionButton onClick={() => setTokenModalOpen(false)}>取消</AskableModalActionButton>
            <AskableModalActionButton disabled={!draftToken.trim()} onClick={() => void handleSaveToken()}>
              完成
            </AskableModalActionButton>
          </>
        }
      >
        <Box sx={{ px: '18px', pt: '4px', pb: '8px' }}>
          <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)', mb: '6px' }}>
            设备令牌
            <Box component="span" sx={{ color: '#ef4444', ml: '3px' }}>
              *
            </Box>
          </Box>
          <Input
            autoFocus
            value={draftToken}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setDraftToken(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && draftToken.trim()) {
                e.preventDefault();
                void handleSaveToken();
              }
            }}
            sx={{
              width: '100%',
              backgroundColor: '#2B2B2B',
              borderColor: 'var(--accent)',
              '&:focus-within': { borderColor: 'var(--accent)' },
            }}
          />
        </Box>
      </AskableModal>
    </Box>
  );
};

const ToolsPanel: React.FC = () => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [hoveredToolId, setHoveredToolId] = useState<string | null>(null);
  const showToast = useAppStore((s) => s.showToast);

  useEffect(() => {
    const clearHover = () => setHoveredToolId(null);
    window.addEventListener('blur', clearHover);
    return () => window.removeEventListener('blur', clearHover);
  }, []);

  const handleOpenTool = (toolId: string, e: React.MouseEvent<HTMLButtonElement>) => {
    setHoveredToolId(null);
    e.currentTarget.blur();
    void api.openToolWindow(toolId).catch((err) => {
      showToast(`打开工具窗口失败: ${err instanceof Error ? err.message : String(err)}`);
    });
  };

  return (
    <Box sx={{ display: 'flex', height: '100%', width: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-sidebar)' }}>
      <PanelHeader title="工具箱" />
      <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', px: '0.5rem', py: '0.375rem' }}>
        {TOOL_CATEGORIES.map((cat) => {
          const items = TOOL_CATALOG.filter((t) => t.category === cat.id);
          if (items.length === 0) return null;
          const isCollapsed = !!collapsed[cat.id];
          return (
            <Box key={cat.id} sx={{ mb: '0.75rem' }}>
              <ButtonBase
                type="button"
                onClick={() => setCollapsed((prev) => ({ ...prev, [cat.id]: !prev[cat.id] }))}
                sx={{
                  display: 'flex',
                  width: '100%',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  px: '0.375rem',
                  py: '0.35rem',
                  borderRadius: '0.25rem',
                  fontSize: 'var(--fs-base)',
                  fontWeight: 500,
                  color: 'var(--text-primary)',
                  '&:hover': { backgroundColor: 'var(--bg-hover)' },
                }}
              >
                <span>{cat.name}</span>
                {isCollapsed ? (
                  <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                ) : (
                  <ChevronDown size={14} style={{ color: 'var(--text-muted)' }} />
                )}
              </ButtonBase>
              {!isCollapsed && (
                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                    gap: '0.25rem',
                    pt: '0.375rem',
                  }}
                >
                  {items.map((tool) => (
                    <Tooltip key={tool.id} open={hoveredToolId === tool.id}>
                      <TooltipTrigger asChild>
                        <ButtonBase
                          type="button"
                          onMouseEnter={() => setHoveredToolId(tool.id)}
                          onMouseLeave={() => setHoveredToolId((cur) => (cur === tool.id ? null : cur))}
                          onClick={(e) => handleOpenTool(tool.id, e)}
                          sx={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.45rem',
                            py: '0.625rem',
                            px: '0.25rem',
                            borderRadius: '0.375rem',
                            color: 'var(--text-secondary)',
                            transition: 'background-color 0.12s ease, color 0.12s ease',
                            '&:hover': {
                              backgroundColor: 'var(--bg-hover)',
                              color: 'var(--text-primary)',
                            },
                            '&:active': {
                              backgroundColor: 'color-mix(in srgb, var(--accent) 16%, transparent)',
                              color: 'var(--accent)',
                            },
                          }}
                        >
                          <ToolIcon toolId={tool.id} size={22} />
                          <Box
                            component="span"
                            sx={{
                              fontSize: 'var(--fs-sm)',
                              lineHeight: '1.2',
                              textAlign: 'center',
                              maxWidth: '100%',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {tool.label}
                          </Box>
                        </ButtonBase>
                      </TooltipTrigger>
                      <TooltipContent side="right">
                        <Box sx={{ maxWidth: '220px' }}>
                          <Box sx={{ fontWeight: 500, mb: '2px' }}>{tool.title}</Box>
                          <Box sx={{ fontSize: '11px', opacity: 0.8 }}>{tool.description}</Box>
                        </Box>
                      </TooltipContent>
                    </Tooltip>
                  ))}
                </Box>
              )}
            </Box>
          );
        })}
      </Scrollbar>
    </Box>
  );
};

const SidebarButton: React.FC<{ label: string; onClick: () => void }> = ({ label, onClick }) => (
  <ButtonBase type="button" onClick={onClick} sx={{ flex: '1 1 0%', cursor: 'pointer', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', py: '0.25rem', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }}>
    {label}
  </ButtonBase>
);

const Empty: React.FC<{ text: string }> = ({ text }) => (
  <Box sx={{ py: '2rem', textAlign: 'center', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>{text}</Box>
);
