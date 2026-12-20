export type ToolCategoryId = 'encoding' | 'crypto' | 'viewer' | 'utility';

export interface ToolCatalogItem {
  id: string;
  label: string;
  title: string;
  description: string;
  category: ToolCategoryId;
  keywords: string[];
  accent?: string;
}

export interface ToolCategory {
  id: ToolCategoryId;
  name: string;
}

export const TOOL_CATEGORIES: ToolCategory[] = [
  { id: 'encoding', name: '编解码' },
  { id: 'crypto', name: '加解密' },
  { id: 'viewer', name: '视图' },
  { id: 'utility', name: '其他' },
];

export const TOOL_CATALOG: ToolCatalogItem[] = [
  // 编解码
  {
    id: 'base64',
    label: 'Base64',
    title: 'Base64 编解码',
    description: '支持标准 / URL-Safe、UTF-8 / Hex、换行格式化与文件 Base64 互转',
    category: 'encoding',
    keywords: ['base64', 'encode', 'decode', 'b64', 'urlsafe'],
  },
  {
    id: 'url',
    label: 'URL',
    title: 'URL 编解码与参数解析',
    description: 'URI / Component 编解码，支持 Query String 参数表格解析与实时编辑',
    category: 'encoding',
    keywords: ['url', 'uri', 'query', 'percent', 'querystring'],
  },
  {
    id: 'jwt',
    label: 'JWT',
    title: 'JWT 解析与签名验证',
    description: '解析 Header / Payload / Signature，校验有效期与 HS256/384/512 签名',
    category: 'encoding',
    keywords: ['jwt', 'token', 'json web token', 'bearer', 'hs256'],
  },
  {
    id: 'json-escape',
    label: 'JSON转义',
    title: 'JSON 字符串转义',
    description: 'JSON 字符串转义与反转义，处理换行、引号、斜杠与控制字符',
    category: 'encoding',
    keywords: ['json', 'escape', 'unescape', '转义'],
  },
  {
    id: 'unicode',
    label: 'Unicode',
    title: 'Unicode / HTML 实体',
    description: '支持 \\uXXXX、\\UXXXXXXXX 与 HTML 命名/数字实体双向转换',
    category: 'encoding',
    keywords: ['unicode', 'html', 'entity', 'utf8', 'ascii'],
  },
  {
    id: 'radix',
    label: '进制转换',
    title: '进制转换',
    description: '二进制、八进制、十进制、十六进制与 ASCII 字节实时同步转换',
    category: 'encoding',
    keywords: ['radix', 'base', 'binary', 'hex', 'octal', 'decimal', '进制'],
  },
  {
    id: 'yaml-json',
    label: 'YAML/JSON',
    title: 'YAML ↔ JSON 互转',
    description: 'YAML 与 JSON 双向转换、缩进控制与结构校验',
    category: 'encoding',
    keywords: ['yaml', 'json', 'yml', 'config', '转换'],
  },

  // 加解密
  {
    id: 'hash',
    label: 'Hash',
    title: 'Hash 摘要计算',
    description: '同时计算 MD5、SHA-1、SHA-256、SHA-512 等摘要，支持大小写与文件哈希',
    category: 'crypto',
    keywords: ['hash', 'md5', 'sha1', 'sha256', 'sha512', 'digest', '摘要'],
  },
  {
    id: 'hmac',
    label: 'HMAC',
    title: 'HMAC 签名计算',
    description: '支持多种哈希算法、UTF-8/Hex/Base64 密钥与 Hex/Base64 输出',
    category: 'crypto',
    keywords: ['hmac', 'signature', 'mac', 'sha256', '签名'],
  },
  {
    id: 'aes',
    label: 'AES',
    title: 'AES 加解密',
    description: '支持 CBC/GCM/CTR/CFB/OFB/ECB 模式、随机密钥/IV 生成与多编码输入输出',
    category: 'crypto',
    keywords: ['aes', 'encrypt', 'decrypt', 'cbc', 'gcm', '加密', '解密'],
  },
  {
    id: 'password',
    label: '密码生成',
    title: '随机强密码生成',
    description: '自定义长度与字符集、排除易混淆字符、密码熵值评估与批量生成',
    category: 'crypto',
    keywords: ['password', 'keygen', 'random', '密码'],
  },
  {
    id: 'rsa-pem',
    label: 'RSA密钥',
    title: 'RSA 密钥对与加解密',
    description: '生成 2048/4096 位 RSA 公私钥 PEM，支持 RSA-OAEP 公钥加密与私钥解密',
    category: 'crypto',
    keywords: ['rsa', 'pem', 'keypair', 'public', 'private', '非对称'],
  },

  // 视图
  {
    id: 'json',
    label: 'JSON',
    title: 'JSON 格式化与校验',
    description: '格式化、压缩、按键排序、JSONPath 提取与语法校验',
    category: 'viewer',
    keywords: ['json', 'format', 'pretty', 'minify', 'jsonpath', '格式化'],
  },
  {
    id: 'xml',
    label: 'XML',
    title: 'XML / HTML 格式化',
    description: 'XML 与 HTML 缩进格式化、压缩与标签结构校验',
    category: 'viewer',
    keywords: ['xml', 'html', 'format', 'soap', 'svg'],
  },
  {
    id: 'sql',
    label: 'SQL',
    title: 'SQL 格式化与压缩',
    description: 'SQL 语句自动缩进换行、关键字大小写转换与压缩',
    category: 'viewer',
    keywords: ['sql', 'mysql', 'postgres', 'format', 'query'],
  },
  {
    id: 'hex',
    label: 'Hex',
    title: 'Hex 十六进制视图',
    description: '经典 16 字节 Hex Dump 偏移视图，支持 Hex 与文本/Base64 互转',
    category: 'viewer',
    keywords: ['hex', 'hexdump', 'bytes', 'binary', '十六进制'],
  },
  {
    id: 'diff',
    label: '文本对比',
    title: '文本对比 Diff',
    description: '逐行 / 逐词对比两段文本差异，支持忽略空白、忽略大小写与统计',
    category: 'viewer',
    keywords: ['diff', 'compare', 'merge', '对比', '差异'],
  },
  {
    id: 'markdown',
    label: 'Markdown',
    title: 'Markdown 实时预览',
    description: '左右分栏 Markdown 实时渲染预览，支持一键导出 HTML',
    category: 'viewer',
    keywords: ['markdown', 'md', 'preview', 'html'],
  },
  {
    id: 'image',
    label: '图片',
    title: '图片与 Base64 转换',
    description: '图片预览、尺寸/MIME 信息查看、拖拽转 Base64 / Data URI 及下载',
    category: 'viewer',
    keywords: ['image', 'img', 'base64', 'datauri', 'png', 'svg', '图片'],
  },
  {
    id: 'color',
    label: '色彩',
    title: '色彩选择器与转换',
    description: 'HEX / RGB / HSL / HSV 互转、WCAG 对比度检测与明暗色阶生成',
    category: 'viewer',
    keywords: ['color', 'hex', 'rgb', 'hsl', 'wcag', 'palette', '颜色', '色彩'],
  },

  // 其他
  {
    id: 'timestamp',
    label: '时间戳',
    title: '时间戳转换',
    description: '实时秒表、Unix 秒/毫秒/微秒/纳秒与多时区日期格式双向解析',
    category: 'utility',
    keywords: ['timestamp', 'unix', 'date', 'time', 'iso8601', '时间戳'],
  },
  {
    id: 'uuid',
    label: 'UUID',
    title: 'UUID / ID 生成器',
    description: '批量生成 UUID v4、UUID v7、NanoID，支持大小写、连字符与花括号格式',
    category: 'utility',
    keywords: ['uuid', 'guid', 'nanoid', 'ulid', 'id'],
  },
  {
    id: 'regex',
    label: '正则表达式',
    title: '正则表达式测试',
    description: '实时匹配高亮、捕获组详情、替换预览与常用正则模板库',
    category: 'utility',
    keywords: ['regex', 'regexp', 'match', 'replace', '正则'],
  },
  {
    id: 'qrcode',
    label: '二维码',
    title: '二维码生成',
    description: '支持容错率 L/M/Q/H、尺寸、边距、前景/背景色定制与 PNG/SVG 导出',
    category: 'utility',
    keywords: ['qrcode', 'qr', 'barcode', '二维码'],
  },
  {
    id: 'ip',
    label: 'IP查询',
    title: 'IP 查询与子网计算',
    description: '本机公网 IP、IP/域名归属地 ASN 查询与 CIDR 子网掩码计算器',
    category: 'utility',
    keywords: ['ip', 'whois', 'cidr', 'subnet', 'asn', 'geo'],
  },
  {
    id: 'cron',
    label: 'Cron',
    title: 'Cron 表达式解析',
    description: '解析 5 段式 Cron 表达式含义、预设模板与未来 10 次执行时间预览',
    category: 'utility',
    keywords: ['cron', 'crontab', 'schedule', '定时'],
  },
  {
    id: 'text-case',
    label: '命名统计',
    title: '命名风格转换与文本统计',
    description: 'camelCase / snake_case / kebab-case 互转、按行去重排序与字数统计',
    category: 'utility',
    keywords: ['case', 'camel', 'snake', 'kebab', 'sort', 'dedup', '命名'],
  },
];

export function getToolMeta(id: string): ToolCatalogItem {
  const normalized = normalizeToolId(id);
  return TOOL_CATALOG.find((t) => t.id === normalized) ?? TOOL_CATALOG[0];
}

/**
 * Maps legacy menu / store tool IDs (e.g. "tools.encode.Base64", "tools.viewer.JSON",
 * "tools.hash.SHA-256", "tools.ipLookup") to canonical tool IDs.
 */
export function normalizeToolId(rawId: string): string {
  const id = (rawId || '').trim();
  if (!id) return 'base64';
  if (TOOL_CATALOG.some((t) => t.id === id)) return id;

  const lower = id.toLowerCase();
  if (lower.includes('base64')) return 'base64';
  if (lower.includes('url')) return 'url';
  if (lower.includes('jwt')) return 'jwt';
  if (lower.includes('json转义') || lower.includes('json-escape')) return 'json-escape';
  if (lower.includes('unicode')) return 'unicode';
  if (lower.includes('radix')) return 'radix';
  if (lower.startsWith('tools.hash.')) return 'hash';
  if (lower.startsWith('tools.hmac.')) return 'hmac';
  if (lower.startsWith('tools.encrypt.') || lower.startsWith('tools.decrypt.')) return 'aes';
  if (lower.includes('json')) return 'json';
  if (lower.includes('xml')) return 'xml';
  if (lower.includes('hex')) return 'hex';
  if (lower.includes('diff')) return 'diff';
  if (lower.includes('图片') || lower.includes('image')) return 'image';
  if (lower.includes('色彩') || lower.includes('color')) return 'color';
  if (lower.includes('timestamp')) return 'timestamp';
  if (lower.includes('uuid')) return 'uuid';
  if (lower.includes('regex')) return 'regex';
  if (lower.includes('qrcode')) return 'qrcode';
  if (lower.includes('ip')) return 'ip';
  if (lower.includes('cron')) return 'cron';
  return 'base64';
}
