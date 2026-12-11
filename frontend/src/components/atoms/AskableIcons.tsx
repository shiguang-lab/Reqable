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

  SIGNAL_LIVE: 0xe849,
  COPY_STACK: 0xe825,
  TIMER_CLOCK: 0xe85e,
  EDIT_PENCIL: 0xe8c1,
  REWRITE_LINK: 0xe8df,
  MCP_LINK: 0xe8df,
  REWRITE_PEN: 0xe8c1,
  REWRITE_MAGIC: 0xe83e,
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
  CONNECT_BYPASS: 0xe8e4,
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
