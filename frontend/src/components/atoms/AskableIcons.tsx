import { ICON_SM, ICON_MD } from '../../designsystem/iconSizes';
import React from 'react';
import Box from '@mui/material/Box';
import type { SxProps, Theme } from '@mui/material/styles';
import { keyframes } from '@emotion/react';

const deviceSearchBob = keyframes`
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-6px); }
`;
const deviceSearchScan = keyframes`
  0%, 100% { transform: rotate(-18deg) translate(0, 0); }
  50% { transform: rotate(16deg) translate(4px, -2px); }
`;
const deviceSearchRadar = keyframes`
  0% { opacity: 0.55; transform: scale(0.55); }
  70% { opacity: 0.12; transform: scale(1.15); }
  100% { opacity: 0; transform: scale(1.35); }
`;
const deviceSearchBlink = keyframes`
  0%, 42%, 48%, 100% { transform: scaleY(1); }
  45% { transform: scaleY(0.12); }
`;
const deviceSearchDot = keyframes`
  0%, 80%, 100% { opacity: 0.25; transform: translateY(0); }
  40% { opacity: 1; transform: translateY(-3px); }
`;

export interface GlyphProps {
  code: number;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
  sx?: SxProps<Theme>;
}

export const AskableGlyph: React.FC<GlyphProps> = ({
  code,
  size = ICON_MD,
  className,
  style,
  sx,
}) => (
  <Box
    aria-hidden="true"
    className={className}
    sx={[
      {
        display: 'inline-flex',
        flexShrink: 0,
        alignItems: 'center',
        justifyContent: 'center',
        lineHeight: 1,
        userSelect: 'none',
        fontFamily: 'AskableDesign',
        fontSize: size,
        width: size,
        height: size,
        fontStyle: 'normal',
        fontWeight: 'normal',
      },
      ...(Array.isArray(sx) ? sx : [sx]),
      ...(style ? [style as SxProps<Theme>] : []),
    ]}
  >
    {String.fromCodePoint(code)}
  </Box>
);

// Exact AskableDesign.ttf glyph mappings verified against Reqable 3.3.17
export const GLYPH = {
  CAPTURE_ORBIT: 0xe8cf,
  COLLECTION_DOC: 0xe826,
  SCRIPT_SQRT: 0xe810,
  HISTORY_CLOCK: 0xe811,
  PROXY_CHAIN: 0xe8e0,
  MOBILE_PROXY: 0xe8db,
  TOOLS_WRENCH: 0xe84c,
  SETTINGS_GEAR: 0xe815,
  PALETTE_THEME: 0xe827,
  SIDEBAR_TOGGLE: 0xe813,
  EXPAND_ZEN: 0xe804,
  SPLIT_PANELS: 0xe80b,
  BOTTOM_PANEL: 0xe83c,
  SPARKLE_WINDOW: 0xe80c,
  CHAT_EDIT: 0xe85c,
  LIGHTNING: 0xe833,
  /** 官方集合/Tab：HTTP 纸飞机（描边 + 尾迹） */
  API_HTTP: 0xe8e3,
  /** 官方集合/Tab：HTTP (Raw) 气泡双横线 */
  API_RAW: 0xe851,
  /** 官方集合/Tab：WebSocket（斜插插头；流量帧类型仍用 MEDIA_WS） */
  API_WEBSOCKET: 0xe8e4,
  /** 官方「+」菜单：新建 gRPC（圆角方框 + G；流量媒体类型仍用 MEDIA_GRPC 立方体） */
  API_GRPC: 0xe857,
  /** 官方「+」菜单：新建规范文件（圆角方框 + A） */
  SPEC_FILE: 0xe858,
  /** 官方「+」→ 规范文件子项：Protobuf（圆角方框 + <>） */
  SPEC_PROTOBUF: 0xe853,
  /** 官方工具栏：气泡内 <>（代码 / 生成代码） */
  CODE_BUBBLE: 0xe87a,
  /** 官方「+」菜单：从剪贴板导入 */
  CLIPBOARD: 0xe808,
  /** 官方设置：恢复默认（圆环箭头） */
  SETTINGS_RESET: 0xe82b,
  /** 官方设置：设为全局（六边形勾） */
  SETTINGS_SET_GLOBAL: 0xe867,

  SIGNAL_LIVE: 0xe849,
  COPY_STACK: 0xe825,
  TIMER_CLOCK: 0xe85e,
  EDIT_PENCIL: 0xe8c1,
  REWRITE_LINK: 0xe8df,
  MCP_LINK: 0xe8df,
  REWRITE_PEN: 0xe8c1,
  REWRITE_MAGIC: 0xe83e,
  WORD_WRAP: 0xe835,
  COMPRESS: 0xe886,
  COMMAND_KEY: 0xe855,
  PAUSE_CIRCLE: 0xe842,
  INFO_CIRCLE: 0xe805,
  SYSPROXY_GLOBE: 0xe840,
  SYSPROXY_GLOBE_OFF: 0xe841,
  SHIELD_CERT: 0xe83d,
  PLATFORM_ANDROID: 0xe817,
  PLATFORM_IOS: 0xe81a,
  PLATFORM_FIREFOX: 0xe8af,
  PLATFORM_MAGISK: 0xe8b1,
  PLATFORM_JAVA: 0xe854,
  TRASH: 0xe81f,
  SAVED_DOC: 0xe80d,
  SESSION_SAVE: 0xe80a,
  RECORD_CUBE_SLASH: 0xe897,
  GRID_VIEW: 0xe84d,
  MINUS_CIRCLE: 0xe821,
  PLUS_CIRCLE: 0xe8bf,

  SEARCH: 0xe82f,
  REGEX_DOT_STAR: 0xe860,
  FILTER_CHAIN: 0xe8a2,
  CASE_AA: 0xe84f,
  WILDCARD_Q: 0xe846,
  PLUS: 0xe82c,

  BOOKMARK_FOLDER: 0xe883,
  /** 空心爱心：侧栏「我的收藏」与收藏 Tab */
  FAVORITE_HEART: 0xe8e1,
  /** 文件夹内带 +，官方「添加书签 → 新建文件夹」按钮 */
  FOLDER_PLUS: 0xe884,
  /** 官方选中勾（方角粗勾） */
  CHECK: 0xe83f,
  DESKTOP_PC: 0xe8ca,
  DOMAIN_GLOBE: 0xe86e,
  DOMAIN_CLOUD: 0xe864,
  FOLDER_OPEN: 0xe880,
  FOLDER_CLOSED: 0xe8e2,
  FILE_UNKNOWN: 0xe871,

  MEDIA_JSON: 0xe80f,
  MEDIA_JS: 0xe869,
  MEDIA_HTML: 0xe875,
  MEDIA_XML: 0xe856,
  MEDIA_TEXT: 0xe822,
  MEDIA_CSS: 0xe820,
  MEDIA_IMAGE: 0xe86a,
  MEDIA_VIDEO: 0xe86c,
  MEDIA_BINARY: 0xe873,
  MEDIA_WS: 0xe8de,
  MEDIA_GRPC: 0xe895,
  MEDIA_WEB: 0xe86e,
  CONNECT_LOCK: 0xe89b,
  /** 列表固定项右侧锁（与官方一致） */
  LOCK_FIXED: 0xe89b,
  CONNECT_BYPASS: 0xe8e4,

  /** 官方顶部状态栏：镜像（两侧框 + 中间虚线） */
  MIRROR_STATUS: 0xe8ef,
  /** 官方顶部状态栏：网关（盾牌 + 锁） */
  GATEWAY_STATUS: 0xe8eb,
  /** 官方顶部状态栏：断点（甲虫） */
  BREAKPOINT_STATUS: 0xe8ed,
} as const;

export const SparkleAddIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_SM,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M9.2 2.5H3.8C3.08 2.5 2.5 3.08 2.5 3.8V12.2C2.5 12.92 3.08 13.5 3.8 13.5H12.2C12.92 13.5 13.5 12.92 13.5 12.2V7.2"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
    />
    <path d="M8 6.2V10.4M5.9 8.3H10.1" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    <path
      d="M12.6 1.4L13.1 2.9L14.6 3.4L13.1 3.9L12.6 5.4L12.1 3.9L10.6 3.4L12.1 2.9L12.6 1.4Z"
      fill="currentColor"
    />
  </svg>
);

export const BellDotIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_SM,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M12.2 6.8C12.2 4.48 10.32 2.6 8 2.6C5.68 2.6 3.8 4.48 3.8 6.8C3.8 10.1 2.4 11.4 2.4 11.4H13.6C13.6 11.4 12.2 10.1 12.2 6.8Z"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinejoin="round"
    />
    <path d="M6.8 13.2C7.08 13.7 7.5 14 8 14C8.5 14 8.92 13.7 9.2 13.2" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    <circle cx="12.2" cy="3.2" r="2.1" fill="currentColor" />
  </svg>
);

export const BookmarkPlusIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_MD,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M4.2 2.4H8.6M11.8 7.4V13.4L8 10.9L4.2 13.4V2.4"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M12.2 1.8V5.6M10.3 3.7H14.1" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
  </svg>
);

export const HorizontalSplitIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_SM,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <rect x="2.25" y="2.75" width="11.5" height="10.5" rx="1.3" stroke="currentColor" strokeWidth="1.25" />
    <path d="M2.5 8H13.5" stroke="currentColor" strokeWidth="1.25" />
  </svg>
);

export const VerticalSplitIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_SM,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <rect x="2.25" y="2.75" width="11.5" height="10.5" rx="1.3" stroke="currentColor" strokeWidth="1.25" />
    <path d="M8 2.9V13.1" stroke="currentColor" strokeWidth="1.25" />
  </svg>
);

/**
 * Askable 胶囊栏与列表行使用的编辑图标。
 * 取自官方 App 打包的 Material `edit` 实心字形（U+E21A，units/em 512）。
 * 字体轮廓是 y 轴向上的坐标系，直接当 SVG 用会整体上下颠倒，
 * 故沿水平轴翻一次校正，得到官方形态：笔尖在左下、橡皮小块在右上。
 * 字体里同名的 EDIT_PENCIL（e8c1）是另一支更细、方向不同的铅笔，
 * 与官方视觉不一致，故此处改用精确轮廓。
 */
export const PencilIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_SM,
  className,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 512 512"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <g transform="translate(0 512) scale(1 -1)">
      <path
        fill="currentColor"
        d="M64 144V64H144L380 300L300 380L64 144ZM442 362C450 370 450 384 442 392L392 442C384 450 370 450 362 442L323 403L403 323L442 362Z"
      />
    </g>
  </svg>
);

/**
 * 底部轮换提示文案左侧图标。
 * 官方用 Material `tips_and_updates_outlined`（U+F0681，units/em 512）：
 * 灯泡 + 右上两颗四角星，不是 Lucide 简化灯泡。
 * 字体坐标 y 轴向上，沿水平轴翻一次与官方一致。
 */
export const TipsAndUpdatesIcon: React.FC<{
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}> = ({ size = ICON_SM, className, style }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 512 512"
    fill="none"
    className={className}
    style={style}
    aria-hidden="true"
  >
    <g transform="translate(0 512) scale(1 -1)">
      <path
        fill="currentColor"
        d="M149 85H235C235 62 215 43 192 43C169 43 149 62 149 85ZM107 107H277V149H107V107ZM352 309C352 228 295 184 272 171H112C89 184 32 228 32 309C32 398 104 469 192 469C280 469 352 398 352 309ZM309 309C309 374 257 427 192 427C127 427 75 374 75 309C75 257 106 226 125 213H259C278 226 309 257 309 309ZM456 355 427 341 456 328 469 299 483 328 512 341 483 355 469 384 456 355ZM405 384 425 428 469 448 425 468 405 512 385 468 341 448 385 428 405 384Z"
      />
    </g>
  </svg>
);

/**
 * 搜索按钮图标。官方此处用的是 Material `search`（U+E567，units/em 512）的普通
 * 放大镜；而 AskableDesign 字体里只有「放大镜 + 刷新箭头 / 加减号 / 选择框」几款
 * 变体，没有纯放大镜，所以直接按官方字形轮廓转成 SVG。
 * 与铅笔同理：字体坐标 y 轴向上，需沿水平轴翻一次。
 */
export const SearchIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_MD,
  className,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 512 512"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <g transform="translate(0 512) scale(1 -1)">
      <path
        fill="currentColor"
        d="M331 213H314L308 219C329 243 341 275 341 309C341 386 279 448 203 448C126 448 64 386 64 309C64 233 126 171 203 171C237 171 269 183 293 204L299 198V181L405 75L437 107L331 213ZM203 213C150 213 107 256 107 309C107 362 150 405 203 405C256 405 299 362 299 309C299 256 256 213 203 213Z"
      />
    </g>
  </svg>
);

/** Official Visual Studio Code brand mark (script toolbar). */
export const VsCodeIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_MD,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
    <path
      fill="#007ACC"
      d="M23.15 2.587 18.21.21a1.494 1.494 0 0 0-1.705.29l-9.46 8.63-4.12-3.128a.999.999 0 0 0-1.276.057L.327 7.261A1 1 0 0 0 .326 8.74L3.899 12 .326 15.26a1 1 0 0 0 .001 1.479L1.65 17.94a.999.999 0 0 0 1.276.057l4.12-3.128 9.46 8.63a1.492 1.492 0 0 0 1.704.29l4.942-2.377A1.5 1.5 0 0 0 24 20.06V3.939a1.5 1.5 0 0 0-.85-1.352zm-5.146 14.861L10.826 12l7.178-5.448v10.896z"
    />
  </svg>
);

/**
 * Collection overview — Markdown.
 * Official: rounded-rect plate with M↓ (classic MD mark), monochrome.
 */
export const MarkdownDocIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_MD,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
    <rect x="2.25" y="4.25" width="19.5" height="15.5" rx="2.2" stroke="currentColor" strokeWidth="1.5" />
    <path
      fill="currentColor"
      d="M5.4 15.2V8.8h1.55l1.7 2.55L10.35 8.8H11.9v6.4h-1.45v-3.85l-1.55 2.25h-.7l-1.55-2.25v3.85H5.4Zm9.35 0-2.55-3.35h1.55V8.8h1.45v3.05h1.55L15.75 15.2h-1Z"
    />
  </svg>
);

/**
 * Collection overview — PDF.
 * Official: page + Adobe-style PDF mark, monochrome.
 */
export const PdfDocIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_MD,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
    <path
      d="M7 3.5h7.2L18.5 7.8V20a1.4 1.4 0 0 1-1.4 1.4H7A1.4 1.4 0 0 1 5.6 20V4.9A1.4 1.4 0 0 1 7 3.5Z"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinejoin="round"
    />
    <path d="M14.2 3.5V7.8h4.3" stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round" />
    {/* Adobe PDF “A” ribbon mark */}
    <path
      fill="currentColor"
      d="M8.2 16.6 11.9 8.9h1.35l3.7 7.7h-1.55l-.85-1.85H10.6l-.85 1.85H8.2Zm3.05-3.15h2.65L12.55 10.7 11.25 13.45Z"
    />
  </svg>
);

/** Askable brand mark — own appicon bird silhouette (not official Reqable hummingbird). */
export const AskableBrandIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_MD,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 512 512" fill="none" className={className} aria-hidden>
    <g transform="translate(0 512) scale(0.1 -0.1)" fill="currentColor">
      <path d="M3755 4622 c-94 -86 -190 -176 -214 -199 -23 -24 -45 -43 -47 -43 -3 0 -30 -24 -61 -52 -30 -29 -68 -64 -83 -78 -16 -14 -43 -39 -62 -55 -18 -17 -70 -61 -115 -99 -46 -38 -83 -73 -83 -78 0 -4 -7 -8 -15 -8 -8 0 -24 -13 -37 -30 -12 -16 -26 -30 -31 -30 -5 0 -21 -12 -36 -27 -15 -16 -54 -52 -87 -82 -150 -136 -274 -266 -274 -287 0 -4 -6 -15 -14 -23 -13 -15 -75 -128 -135 -246 -14 -28 -35 -64 -46 -80 -12 -17 -27 -42 -34 -57 -22 -43 -68 -88 -91 -88 -27 0 -110 42 -134 69 -11 12 -25 21 -32 21 -7 0 -22 14 -34 30 -12 17 -25 30 -29 30 -4 0 -64 55 -132 123 -125 123 -202 178 -276 196 -21 5 -65 16 -98 25 -74 20 -152 20 -230 0 -33 -8 -76 -19 -96 -24 -38 -10 -110 -47 -172 -88 l-39 -26 -185 18 c-250 25 -376 14 -488 -42 -96 -48 -110 -77 -42 -87 23 -3 94 -9 157 -14 116 -9 205 -32 308 -77 29 -13 58 -24 65 -24 7 0 33 -12 58 -28 24 -15 61 -36 81 -47 21 -11 38 -23 38 -27 0 -5 8 -8 17 -8 l17 0 -20 -15 c-10 -8 -29 -15 -40 -15 -12 0 -51 -13 -87 -30 -37 -16 -73 -30 -81 -30 -9 0 -40 -11 -70 -25 -30 -14 -60 -25 -67 -25 -7 0 -37 -12 -68 -26 -158 -75 -191 -95 -191 -115 0 -22 21 -24 101 -9 29 6 101 15 159 20 58 5 145 14 194 20 l89 11 62 -21 c35 -12 71 -30 80 -40 10 -11 23 -20 29 -20 15 0 123 -119 143 -156 63 -119 103 -198 103 -205 0 -5 11 -33 25 -63 14 -30 25 -60 25 -66 0 -6 13 -36 30 -67 16 -31 30 -62 30 -70 0 -28 35 -8 40 22 l5 30 28 -50 c55 -98 106 -173 123 -179 8 -3 14 -10 14 -16 0 -11 146 -159 196 -197 29 -23 122 -87 159 -110 17 -11 93 -51 171 -91 54 -27 136 -62 146 -62 7 0 42 -11 78 -24 83 -31 279 -86 305 -86 46 0 197 -57 223 -85 40 -41 162 -244 162 -268 0 -5 11 -23 25 -41 14 -18 25 -40 25 -48 0 -8 13 -32 30 -54 16 -21 30 -46 30 -55 0 -9 6 -22 13 -28 8 -6 24 -32 38 -57 13 -25 29 -49 36 -51 7 -3 13 -11 13 -17 0 -7 39 -52 86 -100 82 -82 133 -116 175 -116 l19 0 0 55 c0 31 -9 79 -21 110 -26 70 -18 80 24 30 127 -155 347 -315 433 -315 36 0 31 37 -16 138 -43 92 -45 103 -12 72 12 -11 26 -20 31 -20 5 0 16 -7 24 -15 8 -8 37 -26 63 -41 27 -15 51 -30 54 -34 3 -3 24 -16 47 -27 23 -12 50 -26 60 -31 43 -23 151 -52 191 -52 l42 0 0 31 c0 33 -13 62 -41 93 -11 11 -19 25 -19 32 0 7 -3 14 -7 16 -5 2 -24 23 -44 48 -20 25 -64 74 -98 110 -33 35 -61 67 -61 71 0 4 26 -3 58 -16 108 -45 197 -67 284 -72 l88 -5 6 16 c3 9 3 28 -1 43 -7 30 -155 180 -228 233 -26 18 -47 37 -47 42 0 4 -5 8 -12 8 -6 0 -22 10 -34 21 -13 12 -32 27 -42 33 -11 6 -39 26 -63 45 l-44 34 25 -6 c14 -3 75 -11 136 -18 162 -17 242 0 204 46 -14 17 -137 105 -147 105 -3 0 -22 13 -42 28 -20 15 -47 33 -61 40 -14 6 -47 25 -75 42 -27 16 -61 35 -75 42 -14 6 -36 20 -50 29 -28 19 -84 51 -150 86 -25 13 -72 41 -105 63 -33 22 -67 43 -75 47 -84 40 -217 155 -434 371 -89 89 -166 162 -169 162 -3 0 -31 26 -62 58 l-55 57 38 6 c20 4 67 11 103 17 75 11 158 44 207 80 l34 24 -6 32 -6 32 52 18 c70 24 158 67 158 78 0 4 7 8 15 8 23 0 85 69 85 95 0 16 -8 26 -27 33 -16 6 -37 14 -48 18 l-20 8 24 4 c13 2 41 15 62 28 21 13 43 24 49 24 15 0 112 64 134 89 11 11 23 21 27 21 5 0 36 28 69 62 l60 63 0 32 c0 37 -4 38 -105 51 l-60 7 43 23 c23 12 47 22 53 22 16 0 193 107 232 140 10 8 28 26 40 39 12 12 32 32 45 44 12 11 22 26 22 33 0 6 6 14 13 17 16 6 57 88 57 113 l0 17 -136 -6 -137 -5 32 19 c17 10 38 19 46 19 8 0 15 3 15 8 0 4 17 16 38 27 62 32 170 105 208 140 19 18 42 36 50 39 9 3 18 15 21 26 3 10 16 26 29 35 13 8 24 20 24 25 0 6 12 23 26 39 57 64 91 165 59 177 -18 7 -100 -11 -180 -41 -33 -12 -80 -27 -105 -33 l-45 -10 31 26 c100 86 149 128 158 140 6 7 35 38 63 70 29 31 53 62 53 69 0 6 4 13 9 15 13 5 64 91 111 187 31 66 40 95 40 137 0 63 -8 66 -74 33 -22 -12 -49 -26 -59 -31 -10 -5 -48 -25 -85 -45 -37 -20 -75 -40 -84 -45 -10 -4 -26 -12 -35 -16 -10 -5 -48 -25 -85 -45 -37 -20 -76 -41 -87 -47 -12 -5 -31 -15 -43 -22 -13 -6 -75 -38 -138 -70 -63 -33 -119 -64 -125 -69 -5 -5 -17 -9 -26 -9 -10 0 -24 -6 -31 -13 -7 -7 -44 -29 -83 -48 -111 -57 -229 -120 -245 -132 -12 -9 -12 -8 1 8 9 11 19 27 23 35 4 8 24 42 46 75 139 213 268 585 203 585 -10 0 -95 -71 -188 -158z m-2417 -1312 c23 -38 -22 -75 -53 -43 -19 19 -19 32 1 54 18 20 34 17 52 -11z" />
    </g>
  </svg>
);

/** Official Postman spaceman — from `ic_postman`, no circle / color. */
export const PostmanIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_MD,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 512 512" fill="none" className={className} aria-hidden>
    <g transform="translate(0 512) scale(0.1 -0.1)" fill="currentColor">
      <path d="M4120 4860 l0 -40 -35 0 -35 0 0 -40 0 -40 -40 0 -40 0 0 -35 0 -35 -40 0 -40 0 0 -40 0 -40 -35 0 -35 0 0 -275 0 -275 35 0 35 0 0 -80 0 -80 40 0 40 0 0 -35 0 -35 75 0 75 0 0 -40 0 -40 75 0 75 0 0 -40 0 -40 125 0 125 0 0 40 0 40 80 0 80 0 0 40 0 40 75 0 75 0 0 35 0 35 40 0 40 0 0 40 0 40 35 0 35 0 0 315 0 315 -35 0 -35 0 0 40 0 40 -80 0 -80 0 0 75 0 75 -35 0 -35 0 0 40 0 40 -280 0 -280 0 0 -40z m610 -240 l0 -30 -25 0 -25 0 0 30 0 30 25 0 25 0 0 -30z m-70 -80 l0 -30 -30 0 -30 0 0 30 0 30 30 0 30 0 0 -30z m-80 -75 l0 -25 -30 0 -30 0 0 25 0 25 30 0 30 0 0 -25z m-80 -75 l0 -30 -25 0 -25 0 0 30 0 30 25 0 25 0 0 -30z m-70 -80 l0 -30 -30 0 -30 0 0 30 0 30 30 0 30 0 0 -30z m460 -75 l0 -105 -70 0 -70 0 0 30 0 30 40 0 40 0 0 45 0 45 -40 0 -40 0 0 30 0 30 70 0 70 0 0 -105z m-540 -40 l0 -65 -30 0 -30 0 0 65 0 65 30 0 30 0 0 -65z m80 -110 l0 -25 -30 0 -30 0 0 25 0 25 30 0 30 0 0 -25z m70 -75 l0 -30 -25 0 -25 0 0 30 0 30 25 0 25 0 0 -30z m80 -80 l0 -30 -30 0 -30 0 0 30 0 30 30 0 30 0 0 -30z m80 -75 l0 -25 -30 0 -30 0 0 25 0 25 30 0 30 0 0 -25z M3430 3940 l0 -40 -75 0 -75 0 0 -35 0 -35 -75 0 -75 0 0 -40 0 -40 -40 0 -40 0 0 -40 0 -40 -75 0 -75 0 0 -35 0 -35 -40 0 -40 0 0 -40 0 -40 -35 0 -35 0 0 -40 0 -40 -40 0 -40 0 0 -35 0 -35 -40 0 -40 0 0 -40 0 -40 -35 0 -35 0 0 -40 0 -40 -40 0 -40 0 0 -35 0 -35 -40 0 -40 0 0 -40 0 -40 -35 0 -35 0 0 -35 0 -35 -80 0 -80 0 0 -40 0 -40 -35 0 -35 0 0 -40 0 -40 -40 0 -40 0 0 -35 0 -35 -35 0 -35 0 0 -115 0 -115 -115 0 -115 0 0 -40 0 -40 -40 0 -40 0 0 -40 0 -40 -40 0 -40 0 0 -35 0 -35 -35 0 -35 0 0 -90 0 -90 85 0 85 0 0 40 0 40 155 0 155 0 0 40 0 40 75 0 75 0 0 35 0 35 105 0 105 0 0 -75 0 -75 35 0 35 0 0 -40 0 -40 90 0 90 0 0 40 0 40 35 0 35 0 0 40 0 40 70 0 70 0 0 -30 0 -30 -40 0 -40 0 0 -40 0 -40 -40 0 -40 0 0 -35 0 -35 -35 0 -35 0 0 -75 0 -75 -30 0 -30 0 0 35 0 35 -75 0 -75 0 0 75 0 75 -40 0 -40 0 0 40 0 40 -50 0 -50 0 0 -40 0 -40 -35 0 -35 0 0 -35 0 -35 -40 0 -40 0 0 -50 0 -50 155 0 155 0 0 -25 0 -25 -190 0 -190 0 0 -40 0 -40 -80 0 -80 0 0 -40 0 -40 -35 0 -35 0 0 -35 0 -35 -40 0 -40 0 0 -40 0 -40 -40 0 -40 0 0 -40 0 -40 -35 0 -35 0 0 -35 0 -35 -40 0 -40 0 0 -40 0 -40 -40 0 -40 0 0 -40 0 -40 -35 0 -35 0 0 -35 0 -35 -40 0 -40 0 0 -40 0 -40 -40 0 -40 0 0 -40 0 -40 -35 0 -35 0 0 -35 0 -35 -40 0 -40 0 0 -40 0 -40 -35 0 -35 0 0 -35 0 -35 -40 0 -40 0 0 -40 0 -40 -40 0 -40 0 0 -40 0 -40 -35 0 -35 0 0 -85 0 -85 35 0 35 0 0 -40 0 -40 40 0 40 0 0 -35 0 -35 40 0 40 0 0 -40 0 -40 35 0 35 0 0 -40 0 -40 85 0 85 0 0 50 0 50 -35 0 -35 0 0 145 0 145 75 0 75 0 0 35 0 35 40 0 40 0 0 40 0 40 75 0 75 0 0 40 0 40 75 0 75 0 0 35 0 35 80 0 80 0 0 40 0 40 35 0 35 0 0 35 0 35 80 0 80 0 0 40 0 40 75 0 75 0 0 40 0 40 35 0 35 0 0 35 0 35 80 0 80 0 0 40 0 40 35 0 35 0 0 40 0 40 40 0 40 0 0 35 0 35 75 0 75 0 0 40 0 40 40 0 40 0 0 75 0 75 75 0 75 0 0 40 0 40 40 0 40 0 0 40 0 40 40 0 40 0 0 35 0 35 35 0 35 0 0 40 0 40 40 0 40 0 0 35 0 35 35 0 35 0 0 40 0 40 40 0 40 0 0 40 0 40 40 0 40 0 0 35 0 35 35 0 35 0 0 40 0 40 40 0 40 0 0 40 0 40 40 0 40 0 0 35 0 35 35 0 35 0 0 80 0 80 40 0 40 0 0 35 0 35 40 0 40 0 0 40 0 40 35 0 35 0 0 75 0 75 40 0 40 0 0 75 0 75 40 0 40 0 0 90 0 90 -50 0 -50 0 0 -40 0 -40 -40 0 -40 0 0 -40 0 -40 -35 0 -35 0 0 -35 0 -35 -40 0 -40 0 0 -40 0 -40 -40 0 -40 0 0 -35 0 -35 -65 0 -65 0 0 25 0 25 40 0 40 0 0 40 0 40 35 0 35 0 0 35 0 35 40 0 40 0 0 40 0 40 40 0 40 0 0 40 0 40 35 0 35 0 0 35 0 35 80 0 80 0 0 165 0 165 -80 0 -80 0 0 40 0 40 -45 0 -45 0 0 -40 0 -40 -70 0 -70 0 0 30 0 30 40 0 40 0 0 85 0 85 -165 0 -165 0 0 -40z m230 -240 l0 -30 -25 0 -25 0 0 30 0 30 25 0 25 0 0 -30z m-70 -75 l0 -25 -30 0 -30 0 0 25 0 25 30 0 30 0 0 -25z m-80 -75 l0 -30 -30 0 -30 0 0 30 0 30 30 0 30 0 0 -30z m-80 -80 l0 -30 -25 0 -25 0 0 30 0 30 25 0 25 0 0 -30z m-70 -75 l0 -25 -30 0 -30 0 0 25 0 25 30 0 30 0 0 -25z m-80 -75 l0 -30 -30 0 -30 0 0 30 0 30 30 0 30 0 0 -30z m-80 -80 l0 -30 -25 0 -25 0 0 30 0 30 25 0 25 0 0 -30z m-70 -75 l0 -25 -30 0 -30 0 0 25 0 25 30 0 30 0 0 -25z m-80 -75 l0 -30 -25 0 -25 0 0 30 0 30 25 0 25 0 0 -30z m-70 -75 l0 -25 -30 0 -30 0 0 25 0 25 30 0 30 0 0 -25z m-80 -75 l0 -30 -30 0 -30 0 0 30 0 30 30 0 30 0 0 -30z m610 0 l0 -30 -30 0 -30 0 0 30 0 30 30 0 30 0 0 -30z m-690 -80 l0 -30 -25 0 -25 0 0 30 0 30 25 0 25 0 0 -30z m610 0 l0 -30 -25 0 -25 0 0 30 0 30 25 0 25 0 0 -30z m-680 -75 l0 -25 -30 0 -30 0 0 25 0 25 30 0 30 0 0 -25z m610 0 l0 -25 -40 0 -40 0 0 -40 0 -40 -40 0 -40 0 0 -40 0 -40 -35 0 -35 0 0 -35 0 -35 -40 0 -40 0 0 -40 0 -40 -65 0 -65 0 0 30 0 30 40 0 40 0 0 35 0 35 35 0 35 0 0 40 0 40 40 0 40 0 0 40 0 40 35 0 35 0 0 35 0 35 70 0 70 0 0 -25z m-690 -75 l0 -30 -30 0 -30 0 0 30 0 30 30 0 30 0 0 -30z m-80 -80 l0 -30 -25 0 -25 0 0 30 0 30 25 0 25 0 0 -30z m-70 -75 l0 -25 -30 0 -30 0 0 25 0 25 30 0 30 0 0 -25z m-540 -75 l0 -30 -25 0 -25 0 0 30 0 30 25 0 25 0 0 -30z m460 0 l0 -30 -30 0 -30 0 0 30 0 30 30 0 30 0 0 -30z m-380 -80 l0 -30 -30 0 -30 0 0 30 0 30 30 0 30 0 0 -30z m300 0 l0 -30 -25 0 -25 0 0 30 0 30 25 0 25 0 0 -30z m540 0 l0 -30 -30 0 -30 0 0 30 0 30 30 0 30 0 0 -30z m-80 -75 c0 -20 -5 -25 -25 -25 -20 0 -25 5 -25 25 0 20 5 25 25 25 20 0 25 -5 25 -25z m-230 -455 l0 -30 -25 0 -25 0 0 30 0 30 25 0 25 0 0 -30z m80 -80 l0 -30 -30 0 -30 0 0 30 0 30 30 0 30 0 0 -30z M450 500 l0 -40 -35 0 -35 0 0 -35 0 -35 -40 0 -40 0 0 -40 0 -40 -40 0 -40 0 0 -85 0 -85 320 0 320 0 0 45 0 45 -40 0 -40 0 0 40 0 40 -40 0 -40 0 0 40 0 40 -35 0 -35 0 0 35 0 35 -40 0 -40 0 0 40 0 40 -50 0 -50 0 0 -40z" />
    </g>
  </svg>
);

/** Official script-editor toolbar: `<>` in a rounded square (脚本模板). */
export const ScriptTemplateIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_MD,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" stroke="currentColor" strokeWidth="1.6" />
    <path
      d="M9.2 8.2 6.4 12l2.8 3.8M14.8 8.2 17.6 12l-2.8 3.8"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** Official script-editor toolbar: circular arrow with center dot (重置脚本). */
export const ScriptResetIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_MD,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
    <path
      d="M19.5 12a7.5 7.5 0 1 1-2.05-5.15"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
    />
    <path
      d="M19.6 4.8v4.3h-4.3"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="12" cy="12" r="1.55" fill="currentColor" />
  </svg>
);

/** Official script-editor toolbar: document + arrow in (导入脚本). */
export const ScriptImportIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_MD,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
    <path
      d="M9 3.75h6.2L19.25 8v12.25H9A1.75 1.75 0 0 1 7.25 18.5V5.5A1.75 1.75 0 0 1 9 3.75Z"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinejoin="round"
    />
    <path d="M15 3.8V8h4.1" stroke="currentColor" strokeWidth="1.55" strokeLinejoin="round" />
    <path
      d="M4.2 12.2H12m0 0-2.3-2.3M12 12.2l-2.3 2.3"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** Official script-editor toolbar: document + arrow out (导出脚本). */
export const ScriptExportIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_MD,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
    <path
      d="M5 3.75h6.2L15.25 8v12.25H5A1.75 1.75 0 0 1 3.25 18.5V5.5A1.75 1.75 0 0 1 5 3.75Z"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinejoin="round"
    />
    <path d="M11 3.8V8h4.1" stroke="currentColor" strokeWidth="1.55" strokeLinejoin="round" />
    <path
      d="M13.5 12.2H21m0 0-2.3-2.3M21 12.2l-2.3 2.3"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** Official script-editor toolbar: wrap lines (自动换行). Matches Lucide WrapText optical size. */
export const ScriptWrapIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_MD,
  className,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden
  >
    <line x1="3" x2="21" y1="6" y2="6" />
    <path d="M3 12h15a3 3 0 1 1 0 6h-4" />
    <polyline points="16 16 14 18 16 20" />
    <line x1="3" x2="10" y1="18" y2="18" />
  </svg>
);

/** Console bottom: list / level filter. */
export const ScriptConsoleFilterIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_MD,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
    <path d="M5 7h14M5 12h10M5 17h6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
);

export const McpRobotIcon: React.FC<{ size?: number; className?: string }> = ({
  size = ICON_MD,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 18 18" fill="none" className={className}>
    <path d="M5.4 5.8L4.1 3.5M12.6 5.8L13.9 3.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
    <path
      d="M3.2 12.2C3.2 8.75 5.8 6.2 9 6.2C12.2 6.2 14.8 8.75 14.8 12.2H3.2Z"
      fill="currentColor"
    />
    <circle cx="6.8" cy="10" r="0.95" fill="#272727" />
    <circle cx="11.2" cy="10" r="0.95" fill="#272727" />
  </svg>
);

/** Sleeping clipboard empty-state illustration matching official Askable rewrite placeholders. */
export const SleepingClipboardIcon: React.FC<{ size?: number; className?: string }> = ({
  size = 72,
  className,
}) => (
  <svg
    width={size}
    height={Math.round((size * 48) / 54)}
    viewBox="-1 3 54 48"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <g stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22.5 10.5C22.5 9.1 23.6 8 25 8H27C28.4 8 29.5 9.1 29.5 10.5" />
      <rect x="19" y="10.5" width="14" height="5" rx="2" />
      <path d="M19 13H13.5C12.1 13 11 14.1 11 15.5V45.5C11 46.9 12.1 48 13.5 48H38.5C39.9 48 41 46.9 41 45.5V15.5C41 14.1 39.9 13 38.5 13H33" />
      <path d="M19 17.5H16C15.45 17.5 15 17.95 15 18.5V42.5C15 43.05 15.45 43.5 16 43.5H23" />
      <path d="M29 43.5H36C36.55 43.5 37 43.05 37 42.5V18.5C37 17.95 36.55 17.5 36 17.5H33" />
      <path d="M19.5 28.5C20.2 30.3 22.8 30.3 23.5 28.5" />
      <path d="M28.5 28.5C29.2 30.3 31.8 30.3 32.5 28.5" />
      <path d="M24.5 34H27.5" />
    </g>
    <circle cx="26" cy="43.5" r="1.05" fill="currentColor" />
    <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M44 15.5H47.5L44 19.5H47.5" />
      <path d="M47 8.5H52L47 13.5H52" />
    </g>
  </svg>
);

const DotGrid2x2: React.FC<{ x: number; y: number }> = ({ x, y }) => (
  <g fill="currentColor">
    <rect x={x} y={y} width="2.4" height="2.4" rx="0.5" />
    <rect x={x + 4.2} y={y} width="2.4" height="2.4" rx="0.5" />
    <rect x={x} y={y + 4.2} width="2.4" height="2.4" rx="0.5" />
    <rect x={x + 4.2} y={y + 4.2} width="2.4" height="2.4" rx="0.5" />
  </g>
);

export const RewriteReplaceReqIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <rect x="4.2" y="4.2" width="7.6" height="7.6" rx="1.2" stroke="currentColor" strokeWidth="2" />
    <rect x="16.2" y="16.2" width="7.6" height="7.6" rx="1.2" stroke="currentColor" strokeWidth="2" />
    <DotGrid2x2 x={4.6} y={16.4} />
    <DotGrid2x2 x={16.4} y={4.6} />
    <path d="M19.2 3.4H23V7.2M14.2 7.2C17.1 4.4 20.4 3.8 23 3.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8.8 24.6H5V20.8M13.8 20.8C10.9 23.6 7.6 24.2 5 24.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const RewriteReplaceRespIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <rect x="16.2" y="16.2" width="7.6" height="7.6" rx="1.2" stroke="currentColor" strokeWidth="2" />
    <DotGrid2x2 x={4.6} y={4.6} />
    <DotGrid2x2 x={4.6} y={16.4} />
    <DotGrid2x2 x={16.4} y={4.6} />
    <path d="M12.8 6C17.6 6 20.8 8.4 21.4 13M18.4 10.6L21.2 13.2L23.4 10.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M15.2 22C10.4 22 7.2 19.6 6.6 15M9.6 17.4L6.8 14.8L4.6 17.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** 官方分类选择：竖杆路牌 + 右向箭头牌 */
export const RewriteRedirectIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <path d="M14 3.5V24.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M10.2 24.5H17.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <path
      d="M6.2 7.2H18.6L22.8 11L18.6 14.8H6.2C5.4 14.8 4.8 14.2 4.8 13.4V8.6C4.8 7.8 5.4 7.2 6.2 7.2Z"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
  </svg>
);

export const RewriteModifyReqIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <path d="M5.2 7.5H22.2M18.6 4.3L22.6 7.5L18.6 10.7" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="4.6" y="14.3" width="7.6" height="7.6" rx="1.2" stroke="currentColor" strokeWidth="2" />
    <DotGrid2x2 x={16} y={14.6} />
  </svg>
);

export const RewriteModifyRespIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <path d="M22.8 7.5H5.8M9.4 4.3L5.4 7.5L9.4 10.7" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    <DotGrid2x2 x={4.8} y={14.6} />
    <rect x="15.8" y="14.3" width="7.6" height="7.6" rx="1.2" stroke="currentColor" strokeWidth="2" />
  </svg>
);

/** 官方网关分类：对话气泡 + 勾 */
export const GatewayAllowIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <path
      d="M5.8 6.2H20.6C21.8 6.2 22.8 7.2 22.8 8.4V16.2C22.8 17.4 21.8 18.4 20.6 18.4H12.6L7.6 22.2V18.4H5.8C4.6 18.4 3.6 17.4 3.6 16.2V8.4C3.6 7.2 4.6 6.2 5.8 6.2Z"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinejoin="round"
    />
    <path
      d="M9.1 12.2L12.05 15L18.3 9.3"
      stroke="currentColor"
      strokeWidth="1.95"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** 官方网关分类：绕行（回弯后上扬箭头） */
export const GatewayBypassIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <path
      d="M7.2 21.2V12.6C7.2 8.9 10.1 6.2 13.8 6.2H18.8"
      stroke="currentColor"
      strokeWidth="1.95"
      strokeLinecap="round"
    />
    <path
      d="M15.2 3.4L19.4 6.2L15.2 9"
      stroke="currentColor"
      strokeWidth="1.95"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M7.2 21.2H11.4" stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" />
  </svg>
);

/** 官方网关分类：禁止圈 */
export const GatewayBlockIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <circle cx="14" cy="14" r="9.1" stroke="currentColor" strokeWidth="1.9" />
    <path d="M8.05 8.05L19.95 19.95" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

/** 官方网关分类：禁止圈内右向箭头（出） */
export const GatewayBlockOutIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <circle cx="14" cy="14" r="9.1" stroke="currentColor" strokeWidth="1.85" />
    <path d="M8.05 8.05L19.95 19.95" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" />
    <path
      d="M9.2 14H18.2M15.4 11L18.6 14L15.4 17"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** 官方网关分类：禁止圈内左向箭头（入） */
export const GatewayBlockInIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <circle cx="14" cy="14" r="9.1" stroke="currentColor" strokeWidth="1.85" />
    <path d="M8.05 8.05L19.95 19.95" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" />
    <path
      d="M18.8 14H9.8M12.6 11L9.4 14L12.6 17"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** 官方网关分类：圈内右向箭头被双竖线截断（挂起出） */
export const GatewaySuspendOutIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <circle cx="14" cy="14" r="9.1" stroke="currentColor" strokeWidth="1.85" />
    <path
      d="M7.6 14H18.6M15.8 11.1L18.9 14L15.8 16.9"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M12.2 9.6V18.4M15 9.6V18.4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);

/** 官方网关分类：圈内左向箭头被双竖线截断（挂起入） */
export const GatewaySuspendInIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <circle cx="14" cy="14" r="9.1" stroke="currentColor" strokeWidth="1.85" />
    <path
      d="M20.4 14H9.4M12.2 11.1L9.1 14L12.2 16.9"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M13 9.6V18.4M15.8 9.6V18.4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);

/** Cartoon character scanning for an Android device — used as Android cert modal loading. */
export const DeviceSearchLoading: React.FC<{ label?: string; size?: number }> = ({
  label = '正在查找设备…',
  size = 148,
}) => (
  <Box
    sx={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '1rem',
      color: 'var(--text-secondary)',
      userSelect: 'none',
    }}
  >
    <Box
      sx={{
        position: 'relative',
        width: size,
        height: Math.round(size * 0.86),
        animation: `${deviceSearchBob} 2.4s ease-in-out infinite`,
      }}
      aria-hidden="true"
    >
      <Box
        sx={{
          position: 'absolute',
          left: '58%',
          top: '42%',
          width: '46%',
          height: '46%',
          borderRadius: '50%',
          border: '1.5px solid color-mix(in srgb, var(--warn-yellow) 55%, transparent)',
          animation: `${deviceSearchRadar} 2.1s ease-out infinite`,
          pointerEvents: 'none',
        }}
      />
      <Box
        sx={{
          position: 'absolute',
          left: '58%',
          top: '42%',
          width: '46%',
          height: '46%',
          borderRadius: '50%',
          border: '1.5px solid color-mix(in srgb, var(--warn-yellow) 35%, transparent)',
          animation: `${deviceSearchRadar} 2.1s ease-out infinite 0.7s`,
          pointerEvents: 'none',
        }}
      />
      <svg width="100%" height="100%" viewBox="0 0 160 138" fill="none">
        <g stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" opacity="0.92">
          <rect x="98" y="38" width="36" height="62" rx="7" />
          <path d="M110 44.5H122" />
          <circle cx="116" cy="88" r="2.2" fill="currentColor" stroke="none" />
          <rect x="106" y="52" width="20" height="28" rx="2.5" opacity="0.55" />
        </g>
        <g stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="58" cy="54" r="18" />
          <g style={{ transformOrigin: '52px 52px', transformBox: 'fill-box', animation: `${deviceSearchBlink} 3.2s ease-in-out infinite` }}>
            <circle cx="52" cy="52" r="2.15" fill="currentColor" stroke="none" />
          </g>
          <g style={{ transformOrigin: '64px 52px', transformBox: 'fill-box', animation: `${deviceSearchBlink} 3.2s ease-in-out infinite 0.08s` }}>
            <circle cx="64" cy="52" r="2.15" fill="currentColor" stroke="none" />
          </g>
          <path d="M53.5 60.5C55.8 63.2 60.4 63.2 62.7 60.5" />
          <path d="M50 39C53 33.5 58 32 62.5 34.5" />
          <path d="M42 96C42 80.5 49 73 58 73C67 73 74 80.5 74 96" />
          <path d="M50 96V112M66 96V112" />
          <path d="M44 112H54M62 112H72" />
          <path d="M45 82C39 86 36 92 36 98" />
        </g>
        <g
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ transformOrigin: '72px 78px', animation: `${deviceSearchScan} 2.6s ease-in-out infinite` }}
        >
          <path d="M71 78C78 74 86 70 94 66" />
          <circle cx="104" cy="58" r="11" />
          <path d="M112 66L122 78" strokeWidth="2.4" />
          <circle cx="104" cy="58" r="5.5" opacity="0.35" fill="color-mix(in srgb, var(--warn-yellow) 40%, transparent)" stroke="none" />
        </g>
        <g fill="var(--warn-yellow)">
          <circle cx="84" cy="28" r="2.2" style={{ animation: `${deviceSearchDot} 1.4s ease-in-out infinite` }} />
          <circle cx="94" cy="22" r="1.6" style={{ animation: `${deviceSearchDot} 1.4s ease-in-out infinite 0.2s` }} />
          <circle cx="76" cy="22" r="1.4" style={{ animation: `${deviceSearchDot} 1.4s ease-in-out infinite 0.35s` }} />
        </g>
      </svg>
    </Box>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: 'var(--fs-lg)', color: 'var(--text-primary)' }}>
      <Box component="span">{label}</Box>
      <Box sx={{ display: 'inline-flex', gap: '3px', ml: '2px' }}>
        {[0, 1, 2].map((i) => (
          <Box
            key={i}
            sx={{
              width: 4,
              height: 4,
              borderRadius: '50%',
              backgroundColor: 'var(--warn-yellow)',
              animation: `${deviceSearchDot} 1.2s ease-in-out infinite`,
              animationDelay: `${i * 0.16}s`,
            }}
          />
        ))}
      </Box>
    </Box>
    <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>请保持 USB 连接并开启调试</Box>
  </Box>
);

/** 官方顶部状态栏：镜像 */
export const MirrorStatusIcon: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <AskableGlyph code={GLYPH.MIRROR_STATUS} size={size} />
);

/** 官方顶部状态栏：网关 */
export const GatewayStatusIcon: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <AskableGlyph code={GLYPH.GATEWAY_STATUS} size={size} />
);

/** 官方顶部状态栏：断点 */
export const BreakpointStatusIcon: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <AskableGlyph code={GLYPH.BREAKPOINT_STATUS} size={size} />
);
