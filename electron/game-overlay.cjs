// 青逝痕 Tenkinoko 制作
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const electron = require('electron');
const { BrowserWindow, screen } = electron && typeof electron === 'object' ? electron : {};
const { isSafeGpuMode } = require('./startup-guard.cjs');

const DEFAULT_GAME_OVERLAY_SHORTCUT = 'Alt+S';
const DEFAULT_CALIBRATION_MS = 8000;
const MAX_CALIBRATION_MS = 60_000;
const MAX_WATCHER_STDOUT_BUF = 64 * 1024;
const WATCHER_SCRIPT_FILENAME = 'game-viewport-watcher-v1.ps1';

const DEFAULT_GAME_OVERLAY_PREFS = Object.freeze({
  enabled: true,
  shortcut: DEFAULT_GAME_OVERLAY_SHORTCUT,
  uiScale: 100,
  autoTriple: true,
  stopOnGold: true,
  showSubtag: true,
  suggestUpgrade: true,
  slotOrderMode: 'auto',
});

const ALLOWED_SLOT_ORDER_MODES = new Set([
  'auto',
  'ltr',
  'rtl',
  'left-to-right',
  'right-to-left',
  'normal',
  'reverse',
  'reversed',
  'asc',
  'desc',
  'packet',
  'fixed',
]);

const PS_VIEWPORT_WATCHER_SCRIPT = String.raw`
param([int]$PrtsPid = 0)
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
$cs = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class PrtsGameViewportWatcher {
  const uint TH32CS_SNAPPROCESS = 0x00000002;
  const uint GW_HWNDPREV = 3;
  const uint GA_ROOT = 2;
  const int GWL_EXSTYLE = -20;
  const long WS_EX_TRANSPARENT = 0x00000020L;
  const long WS_EX_TOOLWINDOW = 0x00000080L;
  const long WS_EX_LAYERED = 0x00080000L;
  const uint LWA_ALPHA = 0x00000002;
  const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
  const int DWMWA_CLOAKED = 14;
  const int VK_LBUTTON = 0x01;
  const int ACTIVE_POLL_MS = 65;
  const int IDLE_POLL_MS = 450;
  const int REDISCOVERY_MS = 450;
  const int DRAG_HOLD_MS = 140;

  static readonly HashSet<string> PcExes = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
    "arknights.exe"
  };
  static readonly HashSet<string> MumuExes = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
    "mumunxdevice.exe",
    "mumuplayer.exe",
    "nemuplayer.exe"
  };
  static readonly HashSet<string> LdExes = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
    "dnplayer.exe"
  };
  static readonly string[] ExcludedHubKeywords = new string[] {
    "\u591A\u5F00\u5668",
    "\u6E38\u620F\u4E2D\u5FC3",
    "\u5E94\u7528\u4E2D\u5FC3",
    "\u6A21\u62DF\u5668\u4E2D\u5FC3",
    "\u96F7\u7535\u5708",
    "multi-instance",
    "multi instance",
    "app center",
    "ldmultiplayer",
    "ldstore"
  };
  static readonly HashSet<string> IgnoredShellClasses = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
    "Progman",
    "WorkerW",
    "NotifyIconOverflowWindow"
  };

  [StructLayout(LayoutKind.Sequential)]
  struct RECT {
    public int Left;
    public int Top;
    public int Right;
    public int Bottom;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct POINT {
    public int X;
    public int Y;
  }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct PROCESSENTRY32W {
    public uint dwSize;
    public uint cntUsage;
    public uint th32ProcessID;
    public IntPtr th32DefaultHeapID;
    public uint th32ModuleID;
    public uint cntThreads;
    public uint th32ParentProcessID;
    public int pcPriClassBase;
    public uint dwFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
    public string szExeFile;
  }

  class TargetInfo {
    public string Client;
    public IntPtr TopHwnd;
    public IntPtr RenderHwnd;
    public uint GamePid;
    public uint RenderPid;
    public RECT Rect;
  }

  delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll")]
  static extern IntPtr SetProcessDpiAwarenessContext(IntPtr dpiContext);

  [DllImport("user32.dll")]
  static extern bool SetProcessDPIAware();

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern IntPtr CreateToolhelp32Snapshot(uint dwFlags, uint th32ProcessID);

  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
  static extern bool Process32FirstW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);

  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
  static extern bool Process32NextW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool CloseHandle(IntPtr hObject);

  [DllImport("user32.dll")]
  static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

  [DllImport("user32.dll")]
  static extern bool EnumChildWindows(IntPtr hWndParent, EnumWindowsProc lpEnumFunc, IntPtr lParam);

  [DllImport("user32.dll")]
  static extern bool IsWindow(IntPtr hWnd);

  [DllImport("user32.dll")]
  static extern bool IsWindowVisible(IntPtr hWnd);

  [DllImport("user32.dll")]
  static extern bool IsIconic(IntPtr hWnd);

  [DllImport("user32.dll")]
  static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern int GetWindowTextLengthW(IntPtr hWnd);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern int GetWindowTextW(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern int GetClassNameW(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

  [DllImport("user32.dll")]
  static extern bool GetClientRect(IntPtr hWnd, out RECT lpRect);

  [DllImport("user32.dll")]
  static extern bool ClientToScreen(IntPtr hWnd, ref POINT lpPoint);

  [DllImport("user32.dll")]
  static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

  [DllImport("user32.dll")]
  static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

  [DllImport("user32.dll")]
  static extern IntPtr GetAncestor(IntPtr hWnd, uint gaFlags);

  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
  static extern int GetWindowLong32(IntPtr hWnd, int nIndex);

  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
  static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

  [DllImport("user32.dll")]
  static extern bool GetLayeredWindowAttributes(IntPtr hwnd, out uint crKey, out byte bAlpha, out uint dwFlags);

  [DllImport("user32.dll")]
  static extern short GetAsyncKeyState(int vKey);

  [DllImport("dwmapi.dll")]
  static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

  [DllImport("dwmapi.dll")]
  static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

  static void EnablePerMonitorDpiAwareness() {
    try {
      IntPtr prev = SetProcessDpiAwarenessContext(new IntPtr(-4));
      if (prev != IntPtr.Zero) return;
    } catch {}
    try {
      SetProcessDPIAware();
    } catch {}
  }

  static long GetExStyle(IntPtr hwnd) {
    if (IntPtr.Size == 8) return GetWindowLongPtr64(hwnd, GWL_EXSTYLE).ToInt64();
    return (long)GetWindowLong32(hwnd, GWL_EXSTYLE);
  }

  static bool IsCloaked(IntPtr hwnd) {
    try {
      int cloaked = 0;
      if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, 4) == 0 && cloaked != 0) {
        return true;
      }
    } catch {}
    return false;
  }

  static string GetWindowTitle(IntPtr hwnd) {
    int len = GetWindowTextLengthW(hwnd);
    if (len <= 0) return string.Empty;
    if (len > 512) len = 512;
    StringBuilder sb = new StringBuilder(len + 1);
    GetWindowTextW(hwnd, sb, sb.Capacity);
    return sb.ToString().Trim();
  }

  static string GetWindowClass(IntPtr hwnd) {
    StringBuilder sb = new StringBuilder(256);
    int n = GetClassNameW(hwnd, sb, sb.Capacity);
    return n > 0 ? sb.ToString() : string.Empty;
  }

  static bool GetClientRectScreen(IntPtr hwnd, out RECT rect) {
    rect = new RECT();
    RECT cr;
    if (!GetClientRect(hwnd, out cr)) return false;
    int w = cr.Right - cr.Left;
    int h = cr.Bottom - cr.Top;
    if (w <= 0 || h <= 0) return false;
    POINT pt = new POINT();
    pt.X = cr.Left;
    pt.Y = cr.Top;
    if (!ClientToScreen(hwnd, ref pt)) return false;
    rect.Left = pt.X;
    rect.Top = pt.Y;
    rect.Right = pt.X + w;
    rect.Bottom = pt.Y + h;
    return true;
  }

  static bool GetVisibleFrameRect(IntPtr hwnd, out RECT rect) {
    rect = new RECT();
    try {
      RECT dwmRect;
      if (DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out dwmRect, Marshal.SizeOf(typeof(RECT))) == 0) {
        if (dwmRect.Right > dwmRect.Left && dwmRect.Bottom > dwmRect.Top) {
          rect = dwmRect;
          return true;
        }
      }
    } catch {}
    if (!GetWindowRect(hwnd, out rect)) return false;
    return rect.Right > rect.Left && rect.Bottom > rect.Top;
  }

  static bool IsArknightsTitle(string title) {
    if (string.IsNullOrEmpty(title)) return false;
    return title.IndexOf("\u660E\u65E5\u65B9\u821F", StringComparison.Ordinal) >= 0
      || title.IndexOf("arknights", StringComparison.OrdinalIgnoreCase) >= 0;
  }

  static bool IsExcludedHubTitle(string title) {
    if (string.IsNullOrEmpty(title)) return false;
    for (int i = 0; i < ExcludedHubKeywords.Length; i++) {
      if (title.IndexOf(ExcludedHubKeywords[i], StringComparison.OrdinalIgnoreCase) >= 0) {
        return true;
      }
    }
    return false;
  }

  static Dictionary<uint, string> SnapshotProcesses(uint prtsPid, out bool prtsAlive) {
    Dictionary<uint, string> map = new Dictionary<uint, string>();
    prtsAlive = (prtsPid == 0);
    IntPtr snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return map;
    try {
      PROCESSENTRY32W entry = new PROCESSENTRY32W();
      entry.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
      if (Process32FirstW(snap, ref entry)) {
        do {
          if (prtsPid != 0 && entry.th32ProcessID == prtsPid) {
            prtsAlive = true;
          }
          string exe = entry.szExeFile;
          if (!string.IsNullOrEmpty(exe)) {
            if (PcExes.Contains(exe) || MumuExes.Contains(exe) || LdExes.Contains(exe)) {
              map[entry.th32ProcessID] = exe;
            }
          }
        } while (Process32NextW(snap, ref entry));
      }
    } finally {
      CloseHandle(snap);
    }
    return map;
  }

  static void FindEmulatorRenderChild(IntPtr topHwnd, RECT outer, bool isMumu, out IntPtr renderHwnd, out RECT renderRect) {
    renderHwnd = topHwnd;
    renderRect = outer;
    int outerW = outer.Right - outer.Left;
    int outerH = outer.Bottom - outer.Top;
    long outerArea = (long)outerW * (long)outerH;
    if (outerArea <= 0) return;

    IntPtr bestHwnd = IntPtr.Zero;
    RECT bestRect = outer;
    int bestTier = 0;
    long bestArea = 0;

    EnumWindowsProc cb = delegate(IntPtr child, IntPtr lp) {
      if (!IsWindowVisible(child)) return true;
      RECT cr;
      if (!GetClientRectScreen(child, out cr)) return true;
      int cw = cr.Right - cr.Left;
      int ch = cr.Bottom - cr.Top;
      if (cw < 320 || ch < 180) return true;
      if (cr.Left < outer.Left - 8 || cr.Top < outer.Top - 8 || cr.Right > outer.Right + 8 || cr.Bottom > outer.Bottom + 8) {
        return true;
      }
      long area = (long)cw * (long)ch;
      string title = GetWindowTitle(child);
      string cls = GetWindowClass(child);
      int tier = 0;
      if (isMumu) {
        if (title.IndexOf("nemudisplay", StringComparison.OrdinalIgnoreCase) >= 0
          || cls.IndexOf("nemudisplay", StringComparison.OrdinalIgnoreCase) >= 0) {
          if (area * 100L >= outerArea * 30L) tier = 3;
        } else if (title.IndexOf("nemuwin", StringComparison.OrdinalIgnoreCase) >= 0
          || cls.IndexOf("nemuwin", StringComparison.OrdinalIgnoreCase) >= 0) {
          if (area * 100L >= outerArea * 30L) tier = 2;
        } else if (area * 100L >= outerArea * 55L) {
          tier = 1;
        }
      } else {
        if (cls.IndexOf("RenderWindow", StringComparison.OrdinalIgnoreCase) >= 0
          || title.IndexOf("RenderWindow", StringComparison.OrdinalIgnoreCase) >= 0
          || cls.IndexOf("TheRender", StringComparison.OrdinalIgnoreCase) >= 0
          || title.IndexOf("TheRender", StringComparison.OrdinalIgnoreCase) >= 0) {
          if (area * 100L >= outerArea * 30L) tier = 3;
        } else if (cls.IndexOf("subWin", StringComparison.OrdinalIgnoreCase) >= 0
          || title.IndexOf("subWin", StringComparison.OrdinalIgnoreCase) >= 0) {
          if (area * 100L >= outerArea * 30L) tier = 2;
        } else if (area * 100L >= outerArea * 55L) {
          tier = 1;
        }
      }
      if (tier > bestTier || (tier > 0 && tier == bestTier && area > bestArea)) {
        bestTier = tier;
        bestArea = area;
        bestHwnd = child;
        bestRect = cr;
      }
      return true;
    };

    EnumChildWindows(topHwnd, cb, IntPtr.Zero);
    if (bestHwnd != IntPtr.Zero) {
      renderHwnd = bestHwnd;
      renderRect = bestRect;
    }
  }

  static TargetInfo DiscoverTarget(Dictionary<uint, string> procMap) {
    if (procMap.Count == 0) return null;

    IntPtr pcHwnd = IntPtr.Zero;
    uint pcPid = 0;
    RECT pcRect = new RECT();
    int pcTier = -1;
    long pcArea = 0;

    IntPtr mumuHwnd = IntPtr.Zero;
    uint mumuPid = 0;
    RECT mumuOuter = new RECT();
    int mumuTier = -1;
    long mumuArea = 0;

    IntPtr ldHwnd = IntPtr.Zero;
    uint ldPid = 0;
    RECT ldOuter = new RECT();
    int ldTier = -1;
    long ldArea = 0;

    EnumWindowsProc cb = delegate(IntPtr hwnd, IntPtr lp) {
      if (!IsWindowVisible(hwnd) || IsIconic(hwnd) || IsCloaked(hwnd)) return true;
      uint pid;
      GetWindowThreadProcessId(hwnd, out pid);
      string exe;
      if (!procMap.TryGetValue(pid, out exe)) return true;

      long exStyle = GetExStyle(hwnd);
      if ((exStyle & (WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT)) != 0) return true;

      RECT cr;
      if (!GetClientRectScreen(hwnd, out cr)) return true;
      int w = cr.Right - cr.Left;
      int h = cr.Bottom - cr.Top;
      if (w < 480 || h < 270) return true;

      string title = GetWindowTitle(hwnd);
      if (IsExcludedHubTitle(title)) return true;
      long area = (long)w * (long)h;

      if (PcExes.Contains(exe)) {
        int tier = IsArknightsTitle(title) ? 2 : (string.IsNullOrEmpty(title) ? 0 : 1);
        if (tier > pcTier || (tier == pcTier && area > pcArea)) {
          pcTier = tier;
          pcArea = area;
          pcHwnd = hwnd;
          pcPid = pid;
          pcRect = cr;
        }
      } else if (MumuExes.Contains(exe)) {
        if (string.IsNullOrEmpty(title)) return true;
        int tier = IsArknightsTitle(title) ? 2 : 1;
        if (tier > mumuTier || (tier == mumuTier && area > mumuArea)) {
          mumuTier = tier;
          mumuArea = area;
          mumuHwnd = hwnd;
          mumuPid = pid;
          mumuOuter = cr;
        }
      } else if (LdExes.Contains(exe)) {
        if (string.IsNullOrEmpty(title)) return true;
        int tier = IsArknightsTitle(title) ? 2 : 1;
        if (tier > ldTier || (tier == ldTier && area > ldArea)) {
          ldTier = tier;
          ldArea = area;
          ldHwnd = hwnd;
          ldPid = pid;
          ldOuter = cr;
        }
      }
      return true;
    };

    EnumWindows(cb, IntPtr.Zero);

    if (pcHwnd != IntPtr.Zero) {
      TargetInfo t = new TargetInfo();
      t.Client = "pc";
      t.TopHwnd = pcHwnd;
      t.RenderHwnd = pcHwnd;
      t.GamePid = pcPid;
      t.RenderPid = pcPid;
      t.Rect = pcRect;
      return t;
    }

    if (mumuHwnd != IntPtr.Zero) {
      IntPtr renderHwnd;
      RECT renderRect;
      FindEmulatorRenderChild(mumuHwnd, mumuOuter, true, out renderHwnd, out renderRect);
      uint renderPid;
      GetWindowThreadProcessId(renderHwnd, out renderPid);
      TargetInfo t = new TargetInfo();
      t.Client = "mumu";
      t.TopHwnd = mumuHwnd;
      t.RenderHwnd = renderHwnd;
      t.GamePid = mumuPid;
      t.RenderPid = renderPid;
      t.Rect = renderRect;
      return t;
    }

    if (ldHwnd != IntPtr.Zero) {
      IntPtr renderHwnd;
      RECT renderRect;
      FindEmulatorRenderChild(ldHwnd, ldOuter, false, out renderHwnd, out renderRect);
      uint renderPid;
      GetWindowThreadProcessId(renderHwnd, out renderPid);
      TargetInfo t = new TargetInfo();
      t.Client = "ldplayer";
      t.TopHwnd = ldHwnd;
      t.RenderHwnd = renderHwnd;
      t.GamePid = ldPid;
      t.RenderPid = renderPid;
      t.Rect = renderRect;
      return t;
    }

    return null;
  }

  static bool IsOccluded(IntPtr topGameHwnd, uint gamePid, uint renderPid, uint prtsPid, RECT clientRect, out bool prtsOccluded) {
    prtsOccluded = false;
    int cw = clientRect.Right - clientRect.Left;
    int ch = clientRect.Bottom - clientRect.Top;
    if (cw <= 0 || ch <= 0) return false;
    long clientArea = (long)cw * (long)ch;
    int bottomTop = clientRect.Top + (int)(ch * 0.65);

    IntPtr cur = GetWindow(topGameHwnd, GW_HWNDPREV);
    int guard = 0;
    while (cur != IntPtr.Zero && guard < 512) {
      guard++;
      if (IsWindowVisible(cur) && !IsIconic(cur) && !IsCloaked(cur)) {
        long exStyle = GetExStyle(cur);
        bool skipByStyle = (exStyle & (WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW)) != 0;
        if (!skipByStyle && (exStyle & WS_EX_LAYERED) != 0) {
          uint crKey;
          byte alpha;
          uint lwaFlags;
          if (GetLayeredWindowAttributes(cur, out crKey, out alpha, out lwaFlags)) {
            if ((lwaFlags & LWA_ALPHA) != 0 && alpha == 0) skipByStyle = true;
          }
        }
        if (!skipByStyle) {
          uint pid;
          GetWindowThreadProcessId(cur, out pid);
          bool ownProcess = (pid == gamePid) || (renderPid != 0 && pid == renderPid);
          if (!ownProcess) {
            string cls = GetWindowClass(cur);
            if (!IgnoredShellClasses.Contains(cls)) {
              RECT wr;
              if (GetVisibleFrameRect(cur, out wr)) {
                int ww = wr.Right - wr.Left;
                int wh = wr.Bottom - wr.Top;
                if (prtsPid != 0 && pid == prtsPid) {
                  // Narrow PRTS companion surfaces (MuMu Drawer 416px, Lite Rail 460px, HUD Strip 540x260) never occlude the game
                  if (ww <= 540 || wh <= 360) {
                    cur = GetWindow(cur, GW_HWNDPREV);
                    continue;
                  }
                  int pix1 = Math.Max(wr.Left, clientRect.Left);
                  int piy1 = Math.Max(wr.Top, clientRect.Top);
                  int pix2 = Math.Min(wr.Right, clientRect.Right);
                  int piy2 = Math.Min(wr.Bottom, clientRect.Bottom);
                  if (pix2 > pix1 && piy2 > piy1) {
                    long pInterArea = (long)(pix2 - pix1) * (long)(piy2 - piy1);
                    if (pInterArea * 100L >= clientArea * 45L) {
                      prtsOccluded = true;
                    }
                  }
                  cur = GetWindow(cur, GW_HWNDPREV);
                  continue;
                }
                if (ww >= 32 && wh >= 32) {
                  int ix1 = Math.Max(wr.Left, clientRect.Left);
                  int iy1 = Math.Max(wr.Top, clientRect.Top);
                  int ix2 = Math.Min(wr.Right, clientRect.Right);
                  int iy2 = Math.Min(wr.Bottom, clientRect.Bottom);
                  if (ix2 > ix1 && iy2 > iy1) {
                    long interArea = (long)(ix2 - ix1) * (long)(iy2 - iy1);
                    if (interArea * 100L >= clientArea * 15L) return true;
                    int biy1 = Math.Max(wr.Top, bottomTop);
                    int biy2 = Math.Min(wr.Bottom, clientRect.Bottom);
                    if (biy2 > biy1 && (ix2 - ix1) >= 16 && (biy2 - biy1) >= 16) return true;
                  }
                }
              }
            }
          }
        }
      }
      cur = GetWindow(cur, GW_HWNDPREV);
    }
    return false;
  }

  public static void Run(int prtsPidInt) {
    EnablePerMonitorDpiAwareness();
    uint prtsPid = prtsPidInt > 0 ? (uint)prtsPidInt : 0u;
    Stopwatch sw = Stopwatch.StartNew();

    TargetInfo current = null;
    long lastDiscoveryMs = -10000;
    long lbtnDownSinceMs = -1;

    bool hasEmitted = false;
    string lastClient = "";
    int lastX = 0, lastY = 0, lastW = 0, lastH = 0;
    bool lastFg = false, lastPrtsFg = false, lastOcc = false, lastPrtsOcc = false, lastDrag = false;

    while (true) {
      long nowMs = sw.ElapsedMilliseconds;
      bool needDiscovery = (current == null)
        || !IsWindow(current.TopHwnd)
        || !IsWindowVisible(current.TopHwnd)
        || IsIconic(current.TopHwnd)
        || IsCloaked(current.TopHwnd)
        || (current.RenderHwnd != current.TopHwnd && (!IsWindow(current.RenderHwnd) || !IsWindowVisible(current.RenderHwnd)))
        || (nowMs - lastDiscoveryMs >= REDISCOVERY_MS);

      if (needDiscovery) {
        bool prtsAlive;
        Dictionary<uint, string> procMap = SnapshotProcesses(prtsPid, out prtsAlive);
        if (prtsPid != 0 && !prtsAlive) break;
        current = DiscoverTarget(procMap);
        lastDiscoveryMs = nowMs;
      }

      string client = "none";
      int x = 0, y = 0, width = 0, height = 0;
      bool foreground = false;
      bool prtsFocused = false;
      bool occluded = false;
      bool prtsOccluded = false;
      bool dragging = false;

      IntPtr fg = GetForegroundWindow();
      uint fgPid = 0;
      if (fg != IntPtr.Zero) {
        GetWindowThreadProcessId(fg, out fgPid);
        prtsFocused = (prtsPid != 0 && fgPid == prtsPid);
      }

      if (current != null) {
        RECT cr;
        if (!GetClientRectScreen(current.RenderHwnd, out cr)
          || (cr.Right - cr.Left) < 320
          || (cr.Bottom - cr.Top) < 180) {
          current = null;
          lastDiscoveryMs = -10000;
        } else {
          client = current.Client;
          x = cr.Left;
          y = cr.Top;
          width = cr.Right - cr.Left;
          height = cr.Bottom - cr.Top;

          bool gameFocused = (fg != IntPtr.Zero) && (
            fg == current.TopHwnd
            || fg == current.RenderHwnd
            || GetAncestor(fg, GA_ROOT) == current.TopHwnd
            || fgPid == current.GamePid
            || (current.RenderPid != 0 && fgPid == current.RenderPid)
          );
          foreground = gameFocused || prtsFocused;
          occluded = IsOccluded(current.TopHwnd, current.GamePid, current.RenderPid, prtsPid, cr, out prtsOccluded);

          bool lbtnDown = (GetAsyncKeyState(VK_LBUTTON) & 0x8000) != 0;
          if (lbtnDown && gameFocused) {
            if (lbtnDownSinceMs < 0) lbtnDownSinceMs = nowMs;
            dragging = (nowMs - lbtnDownSinceMs) >= DRAG_HOLD_MS;
          } else {
            lbtnDownSinceMs = -1;
            dragging = false;
          }
        }
      } else {
        lbtnDownSinceMs = -1;
      }

      bool changed = !hasEmitted
        || !string.Equals(client, lastClient, StringComparison.Ordinal)
        || Math.Abs(x - lastX) >= 1
        || Math.Abs(y - lastY) >= 1
        || Math.Abs(width - lastW) >= 1
        || Math.Abs(height - lastH) >= 1
        || foreground != lastFg
        || prtsFocused != lastPrtsFg
        || occluded != lastOcc
        || prtsOccluded != lastPrtsOcc
        || dragging != lastDrag;

      if (changed) {
        hasEmitted = true;
        lastClient = client;
        lastX = x;
        lastY = y;
        lastW = width;
        lastH = height;
        lastFg = foreground;
        lastPrtsFg = prtsFocused;
        lastOcc = occluded;
        lastPrtsOcc = prtsOccluded;
        lastDrag = dragging;
        try {
          Console.Out.WriteLine(string.Format(
            CultureInfo.InvariantCulture,
            "{{\"client\":\"{0}\",\"x\":{1},\"y\":{2},\"width\":{3},\"height\":{4},\"foreground\":{5},\"prtsFocused\":{6},\"occluded\":{7},\"prtsOccluded\":{8},\"dragging\":{9}}}",
            client, x, y, width, height,
            foreground ? "true" : "false",
            prtsFocused ? "true" : "false",
            occluded ? "true" : "false",
            prtsOccluded ? "true" : "false",
            dragging ? "true" : "false"
          ));
          Console.Out.Flush();
        } catch {
          break;
        }
      }

      Thread.Sleep(current != null ? ACTIVE_POLL_MS : IDLE_POLL_MS);
    }
  }
}
'@
Add-Type -TypeDefinition $cs -Language CSharp -ErrorAction Stop
[PrtsGameViewportWatcher]::Run($PrtsPid)
`;

function normalizeOverlayShortcut(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 48) return null;
  if (!/^[A-Za-z0-9+`~_-]+$/.test(trimmed)) return null;
  return trimmed;
}

function normalizeSlotOrderMode(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || !ALLOWED_SLOT_ORDER_MODES.has(trimmed)) return null;
  return trimmed;
}

function clampUiScale(value, fallback = DEFAULT_GAME_OVERLAY_PREFS.uiScale) {
  if (typeof value === 'boolean' || value === null || value === undefined || value === '') {
    return fallback;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(90, Math.min(100, Math.round(num)));
}

function normalizeGameOverlayPrefs(raw, fallback = DEFAULT_GAME_OVERLAY_PREFS) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const base = fallback && typeof fallback === 'object' ? fallback : DEFAULT_GAME_OVERLAY_PREFS;
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : Boolean(base.enabled),
    shortcut: normalizeOverlayShortcut(src.shortcut)
      || normalizeOverlayShortcut(base.shortcut)
      || DEFAULT_GAME_OVERLAY_SHORTCUT,
    uiScale: clampUiScale(src.uiScale, clampUiScale(base.uiScale, DEFAULT_GAME_OVERLAY_PREFS.uiScale)),
    autoTriple: typeof src.autoTriple === 'boolean' ? src.autoTriple : Boolean(base.autoTriple),
    stopOnGold: typeof src.stopOnGold === 'boolean' ? src.stopOnGold : Boolean(base.stopOnGold),
    showSubtag: typeof src.showSubtag === 'boolean' ? src.showSubtag : Boolean(base.showSubtag),
    suggestUpgrade: typeof src.suggestUpgrade === 'boolean' ? src.suggestUpgrade : Boolean(base.suggestUpgrade),
    slotOrderMode: normalizeSlotOrderMode(src.slotOrderMode)
      || normalizeSlotOrderMode(base.slotOrderMode)
      || DEFAULT_GAME_OVERLAY_PREFS.slotOrderMode,
  };
}

function readPersistedGameOverlayPrefs(prefsPath) {
  if (!prefsPath) return { ...DEFAULT_GAME_OVERLAY_PREFS };
  try {
    if (!fs.existsSync(prefsPath)) return { ...DEFAULT_GAME_OVERLAY_PREFS };
    const parsed = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
    return normalizeGameOverlayPrefs(parsed, DEFAULT_GAME_OVERLAY_PREFS);
  } catch {
    return { ...DEFAULT_GAME_OVERLAY_PREFS };
  }
}

function writePersistedGameOverlayPrefs(prefsPath, prefs) {
  if (!prefsPath) return false;
  try {
    fs.mkdirSync(path.dirname(prefsPath), { recursive: true });
    const clean = normalizeGameOverlayPrefs(prefs, DEFAULT_GAME_OVERLAY_PREFS);
    fs.writeFileSync(prefsPath, JSON.stringify(clean, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

function convertPhysicalRectToDip(physRect, screenApi = screen) {
  if (!physRect || typeof physRect !== 'object') return null;
  const x = Number(physRect.x);
  const y = Number(physRect.y);
  const width = Number(physRect.width);
  const height = Number(physRect.height);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) {
    return null;
  }
  if (width <= 0 || height <= 0) return null;
  const rounded = {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
  if (screenApi && typeof screenApi.screenToDipRect === 'function') {
    try {
      const converted = screenApi.screenToDipRect(null, rounded);
      if (
        converted
        && Number.isFinite(converted.x)
        && Number.isFinite(converted.y)
        && Number.isFinite(converted.width)
        && Number.isFinite(converted.height)
        && converted.width > 0
        && converted.height > 0
      ) {
        return {
          x: Math.round(converted.x),
          y: Math.round(converted.y),
          width: Math.round(converted.width),
          height: Math.round(converted.height),
        };
      }
    } catch {
      // fall through to safe fallback
    }
  }
  return rounded;
}

function hasVisibleSection(section) {
  if (!section || typeof section !== 'object') return false;
  if (Array.isArray(section)) return section.length > 0;
  if (typeof section.visible === 'boolean') return section.visible;
  if (typeof section.active === 'boolean') return section.active;
  if (typeof section.enabled === 'boolean' && !section.enabled) return false;
  const listKeys = [
    'slots',
    'cards',
    'items',
    'highlights',
    'hints',
    'markers',
    'cells',
    'tiles',
    'units',
    'operators',
    'badges',
    'banners',
    'arrows',
    'overlays',
  ];
  for (const key of listKeys) {
    if (Array.isArray(section[key]) && section[key].length > 0) return true;
  }
  if (section.upgradeHint || section.banner || section.summary || section.tip) return true;
  return false;
}

function hasVisibleOverlayPayload(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (typeof payload.hasVisibleContent === 'boolean') return payload.hasVisibleContent;
  if (typeof payload.visible === 'boolean') return payload.visible;
  if (typeof payload.active === 'boolean') return payload.active;
  if (hasVisibleSection(payload.shop)) return true;
  if (hasVisibleSection(payload.board)) return true;
  if (hasVisibleSection(payload)) return true;
  return false;
}

function computeGameOverlayShouldShow({
  disposed = false,
  safeGpu = false,
  tempHidden = false,
  enabled = false,
  viewport = null,
  hasVisibleContent = false,
  calibrationPreview = false,
} = {}) {
  if (disposed || safeGpu || tempHidden) return false;
  const enabledOk = Boolean(enabled) || Boolean(calibrationPreview);
  if (!enabledOk) return false;
  if (!viewport || viewport.client === 'none' || !viewport.dipRect) return false;
  if (viewport.dipRect.width < 160 || viewport.dipRect.height < 90) return false;
  if (viewport.occluded) return false;
  if (viewport.prtsOccluded && !calibrationPreview) return false;
  const focusedOk = Boolean(viewport.foreground) || Boolean(calibrationPreview && viewport.prtsFocused);
  if (!focusedOk) return false;
  if (!hasVisibleContent && !calibrationPreview) return false;
  return true;
}

function isTrustedOverlayUrl(url) {
  if (typeof url !== 'string' || !url) return false;
  if (url.startsWith('prts://app/')) return true;
  try {
    const parsed = new URL(url);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:')
      && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

function normalizeClientSource(value) {
  if (value === 'pc' || value === 'mumu' || value === 'ldplayer') return value;
  return 'none';
}

function createWin32ViewportWatcher({
  prtsPid = process.pid,
  onUpdate,
  spawnFn = spawn,
  scriptDir = path.join(os.tmpdir(), 'prts-overlay'),
  maxRestarts = 3,
  restartDelayMs = 1500,
} = {}) {
  if (process.platform !== 'win32' || typeof onUpdate !== 'function') return null;

  const pidArg = Number.isInteger(prtsPid) && prtsPid > 0 ? prtsPid : 0;
  const scriptPath = path.join(scriptDir, WATCHER_SCRIPT_FILENAME);
  let useScriptFile = true;
  try {
    fs.mkdirSync(scriptDir, { recursive: true });
    const scriptContent = `\uFEFF${PS_VIEWPORT_WATCHER_SCRIPT}`;
    const tmpPath = `${scriptPath}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmpPath, scriptContent, 'utf8');
      fs.renameSync(tmpPath, scriptPath);
    } catch {
      try { fs.unlinkSync(tmpPath); } catch {}
      fs.writeFileSync(scriptPath, scriptContent, 'utf8');
    }
  } catch {
    useScriptFile = false;
  }

  let child = null;
  let closed = false;
  let restartCount = 0;
  let restartTimer = null;

  function resolvePowershellExe() {
    const systemRoot = process.env.SystemRoot || 'C:\\Windows';
    const full = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return fs.existsSync(full) ? full : 'powershell.exe';
  }

  function startChild() {
    if (closed) return;
    const executable = resolvePowershellExe();
    const args = useScriptFile
      ? [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-WindowStyle',
          'Hidden',
          '-File',
          scriptPath,
          '-PrtsPid',
          String(pidArg),
        ]
      : [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-WindowStyle',
          'Hidden',
          '-EncodedCommand',
          Buffer.from(
            PS_VIEWPORT_WATCHER_SCRIPT.replace('param([int]$PrtsPid = 0)', `$PrtsPid = ${pidArg}`),
            'utf16le',
          ).toString('base64'),
        ];

    let proc;
    try {
      proc = spawnFn(executable, args, {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      });
    } catch {
      return;
    }
    child = proc;
    let buf = '';
    proc.stdout?.setEncoding?.('utf8');
    proc.stdout?.on('data', (chunk) => {
      if (closed || child !== proc) return;
      buf += String(chunk);
      if (buf.length > MAX_WATCHER_STDOUT_BUF) {
        buf = buf.slice(-MAX_WATCHER_STDOUT_BUF);
      }
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && typeof parsed === 'object') {
            restartCount = 0;
            onUpdate(parsed);
          }
        } catch {
          // ignore non-JSON output lines
        }
      }
    });

    let exitHandled = false;
    const handleExit = () => {
      if (exitHandled) return;
      exitHandled = true;
      if (child === proc) child = null;
      if (closed) return;
      if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }
      if (restartCount < maxRestarts) {
        restartCount += 1;
        restartTimer = setTimeout(() => {
          restartTimer = null;
          startChild();
        }, restartDelayMs);
        restartTimer.unref?.();
      }
    };
    proc.on('error', handleExit);
    proc.on('close', handleExit);
  }

  startChild();

  return {
    stop() {
      if (closed) return;
      closed = true;
      if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }
      const proc = child;
      child = null;
      try {
        proc?.kill();
      } catch {
        // ignore kill failure
      }
    },
  };
}

function installGameOverlay({
  app,
  mainWindow,
  ipcMain,
  globalShortcut,
  screen: screenParam,
  screenApi,
  product,
  safeGpu: safeGpuOverride,
  userDataDir,
  getHudWindow,
  createViewportWatcher,
  Window = BrowserWindow,
  readyShowFallbackMs = 1200,
} = {}) {
  const resolvedScreen = screenApi || screenParam || screen;
  const safeGpu = typeof safeGpuOverride === 'boolean'
    ? safeGpuOverride
    : isSafeGpuMode({ argv: process.argv, commandLine: app?.commandLine });

  const resolvedUserDataDir = userDataDir
    || (app && typeof app.getPath === 'function' ? app.getPath('userData') : null);
  const prefsPath = resolvedUserDataDir
    ? path.join(resolvedUserDataDir, 'game-overlay-prefs.json')
    : null;
  const watcherScriptDir = resolvedUserDataDir
    ? path.join(resolvedUserDataDir, 'overlay-watcher')
    : (prefsPath ? path.join(path.dirname(prefsPath), 'overlay-watcher') : undefined);

  let prefs = readPersistedGameOverlayPrefs(prefsPath);
  let overlayWindow = null;
  let overlayWindowReady = false;
  let overlayVisible = false;
  let lastAppliedBounds = null;
  let readyShowTimer = null;
  let calibrationTimer = null;
  let calibrationPreview = false;
  let tempHidden = false;
  let disposed = false;
  let shortcutAvailable = false;
  let registeredShortcut = null;
  let crashRecoveries = 0;
  let watcher = null;

  let latestPayload = null;
  let payloadUpdatedAt = 0;
  let hasVisibleContent = false;
  let currentViewport = null;

  function clearReadyShowTimer() {
    if (readyShowTimer) {
      clearTimeout(readyShowTimer);
      readyShowTimer = null;
    }
  }

  function clearCalibrationTimer() {
    if (calibrationTimer) {
      clearTimeout(calibrationTimer);
      calibrationTimer = null;
    }
  }

  function persistPrefs() {
    writePersistedGameOverlayPrefs(prefsPath, prefs);
  }

  function getState() {
    return {
      available: !safeGpu,
      reason: safeGpu ? 'safe-gpu' : '',
      safeGpu: Boolean(safeGpu),
      ...prefs,
      prefs: { ...prefs },
      visible: Boolean(overlayVisible),
      hasVisibleContent: Boolean(hasVisibleContent),
      calibrationPreview: Boolean(calibrationPreview),
      dragging: Boolean(currentViewport?.dragging),
      foreground: Boolean(currentViewport?.foreground),
      prtsFocused: Boolean(currentViewport?.prtsFocused),
      occluded: Boolean(currentViewport?.occluded),
      prtsOccluded: Boolean(currentViewport?.prtsOccluded),
      clientSource: currentViewport ? currentViewport.client : 'none',
      viewportWidth: currentViewport ? currentViewport.dipRect.width : 0,
      viewportHeight: currentViewport ? currentViewport.dipRect.height : 0,
      bounds: currentViewport ? { ...currentViewport.dipRect } : null,
      shortcutAvailable: Boolean(shortcutAvailable),
    };
  }

  function buildPayloadPush() {
    return {
      payload: latestPayload,
      viewport: currentViewport
        ? {
            clientSource: currentViewport.client,
            x: currentViewport.dipRect.x,
            y: currentViewport.dipRect.y,
            width: currentViewport.dipRect.width,
            height: currentViewport.dipRect.height,
            viewportWidth: currentViewport.dipRect.width,
            viewportHeight: currentViewport.dipRect.height,
            physicalRect: { ...currentViewport.physicalRect },
            foreground: Boolean(currentViewport.foreground),
            prtsFocused: Boolean(currentViewport.prtsFocused),
            occluded: Boolean(currentViewport.occluded),
            prtsOccluded: Boolean(currentViewport.prtsOccluded),
            dragging: Boolean(currentViewport.dragging),
          }
        : null,
      clientSource: currentViewport ? currentViewport.client : 'none',
      viewportWidth: currentViewport ? currentViewport.dipRect.width : 0,
      viewportHeight: currentViewport ? currentViewport.dipRect.height : 0,
      prefs: { ...prefs },
      dragging: Boolean(currentViewport?.dragging),
      calibrationPreview: Boolean(calibrationPreview),
      visible: Boolean(overlayVisible),
      updatedAt: payloadUpdatedAt,
    };
  }

  function pushPayloadToOverlay() {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    try {
      overlayWindow.webContents.send('game-overlay-payload-push', buildPayloadPush());
    } catch {
      // ignore send errors on closing window
    }
  }

  function broadcastState() {
    const snapshot = getState();
    if (mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.webContents.send('game-overlay-state', snapshot); } catch {}
    }
    const hudWin = typeof getHudWindow === 'function' ? getHudWindow() : null;
    if (hudWin && !hudWin.isDestroyed()) {
      try { hudWin.webContents.send('game-overlay-state', snapshot); } catch {}
    }
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      try { overlayWindow.webContents.send('game-overlay-state', snapshot); } catch {}
    }
    return snapshot;
  }

  function isTrustedSender(event) {
    const sender = event?.sender;
    const frame = event?.senderFrame;
    if (!sender || !frame || !isTrustedOverlayUrl(frame.url)) return false;
    if (mainWindow && !mainWindow.isDestroyed() && sender === mainWindow.webContents && frame === mainWindow.webContents.mainFrame) {
      return true;
    }
    const hudWin = typeof getHudWindow === 'function' ? getHudWindow() : null;
    if (hudWin && !hudWin.isDestroyed() && sender === hudWin.webContents && frame === hudWin.webContents.mainFrame) {
      return true;
    }
    if (overlayWindow && !overlayWindow.isDestroyed() && sender === overlayWindow.webContents && frame === overlayWindow.webContents.mainFrame) {
      return true;
    }
    return false;
  }

  function applyWindowBounds(dipRect) {
    if (!overlayWindow || overlayWindow.isDestroyed() || !dipRect) return;
    let currentBounds = lastAppliedBounds;
    try {
      if (typeof overlayWindow.getBounds === 'function') {
        const live = overlayWindow.getBounds();
        if (live && Number.isFinite(live.x) && Number.isFinite(live.y)) {
          currentBounds = live;
        }
      }
    } catch {
      // ignore getBounds error
    }
    if (
      !currentBounds
      || currentBounds.x !== dipRect.x
      || currentBounds.y !== dipRect.y
      || currentBounds.width !== dipRect.width
      || currentBounds.height !== dipRect.height
    ) {
      overlayWindow.setBounds(dipRect, false);
      let applied = dipRect;
      try {
        if (typeof overlayWindow.getBounds === 'function') {
          const after = overlayWindow.getBounds();
          if (
            after
            && Number.isFinite(after.x)
            && Number.isFinite(after.y)
            && Number.isFinite(after.width)
            && Number.isFinite(after.height)
          ) {
            const drifted = Math.abs(after.x - dipRect.x) >= 2
              || Math.abs(after.y - dipRect.y) >= 2
              || Math.abs(after.width - dipRect.width) >= 2
              || Math.abs(after.height - dipRect.height) >= 2;
            if (drifted) {
              try { overlayWindow.setResizable?.(true); } catch {}
              try { overlayWindow.setBounds(dipRect, false); } catch {}
              try { overlayWindow.setResizable?.(false); } catch {}
              const retried = overlayWindow.getBounds();
              if (
                retried
                && Number.isFinite(retried.x)
                && Number.isFinite(retried.y)
                && Number.isFinite(retried.width)
                && Number.isFinite(retried.height)
              ) {
                applied = retried;
              }
            } else {
              applied = after;
            }
          }
        }
      } catch {
        // ignore getBounds/setResizable error
      }
      lastAppliedBounds = { ...applied };
    }
  }

  function ensureOverlayWindow(dipRect) {
    if (disposed || safeGpu) return null;
    if (overlayWindow && !overlayWindow.isDestroyed()) return overlayWindow;
    if (typeof Window !== 'function') return null;

    overlayWindowReady = false;
    overlayVisible = false;
    lastAppliedBounds = { ...dipRect };

    const win = new Window({
      title: `${product?.shortName || 'PRTS'} 游戏覆层`,
      x: dipRect.x,
      y: dipRect.y,
      width: dipRect.width,
      height: dipRect.height,
      frame: false,
      transparent: true,
      focusable: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      closable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        additionalArguments: product?.mode ? [`--prts-mode=${product.mode}`] : [],
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: !safeGpu,
        backgroundThrottling: false,
      },
    });
    overlayWindow = win;

    try { win.setMenu?.(null); } catch {}
    try { win.setIgnoreMouseEvents(true); } catch {}
    try { win.setAlwaysOnTop(true, 'screen-saver'); } catch {}
    try { win.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true }); } catch {}

    win.webContents?.setWindowOpenHandler?.(() => ({ action: 'deny' }));
    win.webContents?.on?.('will-navigate', (event, url) => {
      if (!isTrustedOverlayUrl(url)) event.preventDefault();
    });

    win.webContents?.on?.('render-process-gone', (_event, details) => {
      if (disposed || overlayWindow !== win || win.isDestroyed() || details?.reason === 'clean-exit') return;
      if (crashRecoveries < 2) {
        crashRecoveries += 1;
        overlayWindowReady = false;
        setTimeout(() => {
          if (!disposed && overlayWindow === win && !win.isDestroyed()) {
            win.loadURL('prts://app/?game-overlay=1');
          }
        }, 300);
      } else {
        try { win.destroy(); } catch {}
      }
    });

    win.on?.('closed', () => {
      if (overlayWindow !== win) return;
      clearReadyShowTimer();
      overlayWindow = null;
      overlayWindowReady = false;
      overlayVisible = false;
      lastAppliedBounds = null;
      if (!disposed) {
        broadcastState();
      }
    });

    win.webContents?.on?.('did-finish-load', () => {
      if (disposed || overlayWindow !== win || win.isDestroyed()) return;
      overlayWindowReady = true;
      clearReadyShowTimer();
      pushPayloadToOverlay();
      reconcileWindow({ broadcastIfVisibilityChanged: true });
      broadcastState();
    });

    clearReadyShowTimer();
    if (readyShowFallbackMs > 0) {
      readyShowTimer = setTimeout(() => {
        readyShowTimer = null;
        if (disposed || overlayWindow !== win || win.isDestroyed()) return;
        overlayWindowReady = true;
        pushPayloadToOverlay();
        reconcileWindow({ broadcastIfVisibilityChanged: true });
      }, readyShowFallbackMs);
      readyShowTimer.unref?.();
    } else {
      overlayWindowReady = true;
    }

    win.loadURL('prts://app/?game-overlay=1');
    return win;
  }

  function reconcileWindow({ regainedFocus = false, broadcastIfVisibilityChanged = false } = {}) {
    const prevVisible = overlayVisible;
    const shouldShow = computeGameOverlayShouldShow({
      disposed,
      safeGpu,
      tempHidden,
      enabled: prefs.enabled,
      viewport: currentViewport,
      hasVisibleContent,
      calibrationPreview,
    });

    if (!shouldShow) {
      clearReadyShowTimer();
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        const isVis = typeof overlayWindow.isVisible === 'function' ? overlayWindow.isVisible() : overlayVisible;
        if (isVis) {
          try { overlayWindow.hide(); } catch {}
        }
      }
      overlayVisible = false;
      if (broadcastIfVisibilityChanged && prevVisible !== overlayVisible) {
        broadcastState();
      }
      return false;
    }

    const win = ensureOverlayWindow(currentViewport.dipRect);
    if (!win || win.isDestroyed()) {
      overlayVisible = false;
      return false;
    }

    applyWindowBounds(currentViewport.dipRect);

    if (overlayWindowReady) {
      const wasVisible = typeof win.isVisible === 'function' ? win.isVisible() : overlayVisible;
      if (!wasVisible) {
        try { win.setIgnoreMouseEvents(true); } catch {}
        try { win.setAlwaysOnTop(true, 'screen-saver'); } catch {}
        try { win.showInactive(); } catch {}
        try { win.moveTop?.(); } catch {}
      } else if (regainedFocus) {
        try { win.setAlwaysOnTop(true, 'screen-saver'); } catch {}
        try { win.moveTop?.(); } catch {}
      }
      overlayVisible = true;
    }

    if (broadcastIfVisibilityChanged && prevVisible !== overlayVisible) {
      broadcastState();
    }
    return overlayVisible;
  }

  function unregisterToggleShortcut() {
    if (registeredShortcut && globalShortcut) {
      try { globalShortcut.unregister(registeredShortcut); } catch {}
    }
    registeredShortcut = null;
    shortcutAvailable = false;
  }

  function registerToggleShortcut(shortcut) {
    unregisterToggleShortcut();
    if (disposed || safeGpu || !globalShortcut) return false;
    const target = normalizeOverlayShortcut(shortcut);
    if (!target) return false;
    try {
      const ok = globalShortcut.register(target, () => {
        if (disposed) return;
        updatePrefs({ enabled: !prefs.enabled });
      });
      if (ok) {
        registeredShortcut = target;
        shortcutAvailable = true;
        return true;
      }
    } catch {
      // shortcut already taken or unsupported; fail cleanly without blocking
    }
    shortcutAvailable = false;
    return false;
  }

  function updatePrefs(patch) {
    if (disposed) return getState();
    const prevShortcut = prefs.shortcut;
    const nextPrefs = normalizeGameOverlayPrefs(patch, prefs);
    prefs = nextPrefs;
    persistPrefs();
    if (prefs.shortcut !== prevShortcut) {
      registerToggleShortcut(prefs.shortcut);
    }
    reconcileWindow();
    pushPayloadToOverlay();
    return broadcastState();
  }

  function syncPayload(payload) {
    if (disposed) return getState();
    latestPayload = payload && typeof payload === 'object' ? payload : null;
    payloadUpdatedAt = Date.now();
    hasVisibleContent = hasVisibleOverlayPayload(latestPayload);
    const prevVisible = overlayVisible;
    reconcileWindow();
    pushPayloadToOverlay();
    if (prevVisible !== overlayVisible) {
      broadcastState();
    }
    return getState();
  }

  function triggerCalibration(durationMs) {
    if (disposed) return getState();
    clearCalibrationTimer();
    if (safeGpu) {
      calibrationPreview = false;
      return broadcastState();
    }
    if (durationMs === 0 || durationMs === false) {
      calibrationPreview = false;
      reconcileWindow();
      pushPayloadToOverlay();
      return broadcastState();
    }
    let ms = DEFAULT_CALIBRATION_MS;
    if (durationMs !== undefined && durationMs !== null) {
      const parsed = Number(durationMs);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        calibrationPreview = false;
        reconcileWindow();
        pushPayloadToOverlay();
        return broadcastState();
      }
      ms = Math.min(MAX_CALIBRATION_MS, Math.max(1, Math.round(parsed)));
    }
    calibrationPreview = true;
    reconcileWindow();
    pushPayloadToOverlay();
    calibrationTimer = setTimeout(() => {
      calibrationTimer = null;
      if (disposed || !calibrationPreview) return;
      calibrationPreview = false;
      reconcileWindow();
      pushPayloadToOverlay();
      broadcastState();
    }, ms);
    calibrationTimer.unref?.();
    return broadcastState();
  }

  function handleViewportUpdate(raw) {
    if (disposed || !raw || typeof raw !== 'object') return;
    const prevViewport = currentViewport;
    const prevVisible = overlayVisible;
    const client = normalizeClientSource(raw.client ?? raw.clientSource);

    let nextViewport = null;
    if (client !== 'none') {
      const physicalRect = {
        x: Math.round(Number(raw.x)),
        y: Math.round(Number(raw.y)),
        width: Math.round(Number(raw.width)),
        height: Math.round(Number(raw.height)),
      };
      const dipRect = convertPhysicalRectToDip(physicalRect, resolvedScreen);
      if (dipRect) {
        nextViewport = {
          client,
          physicalRect,
          dipRect,
          foreground: Boolean(raw.foreground),
          prtsFocused: Boolean(raw.prtsFocused),
          occluded: Boolean(raw.occluded),
          prtsOccluded: Boolean(raw.prtsOccluded),
          dragging: Boolean(raw.dragging),
        };
      }
    }

    const prevGameFocused = Boolean(prevViewport && prevViewport.foreground && !prevViewport.prtsFocused);
    const nextGameFocused = Boolean(nextViewport && nextViewport.foreground && !nextViewport.prtsFocused);
    const regainedFocus = (!prevViewport?.foreground && Boolean(nextViewport?.foreground))
      || (!prevGameFocused && nextGameFocused);

    const changed = (prevViewport?.client || 'none') !== (nextViewport?.client || 'none')
      || (prevViewport?.dipRect?.x ?? null) !== (nextViewport?.dipRect?.x ?? null)
      || (prevViewport?.dipRect?.y ?? null) !== (nextViewport?.dipRect?.y ?? null)
      || (prevViewport?.dipRect?.width ?? null) !== (nextViewport?.dipRect?.width ?? null)
      || (prevViewport?.dipRect?.height ?? null) !== (nextViewport?.dipRect?.height ?? null)
      || Boolean(prevViewport?.foreground) !== Boolean(nextViewport?.foreground)
      || Boolean(prevViewport?.prtsFocused) !== Boolean(nextViewport?.prtsFocused)
      || Boolean(prevViewport?.occluded) !== Boolean(nextViewport?.occluded)
      || Boolean(prevViewport?.prtsOccluded) !== Boolean(nextViewport?.prtsOccluded)
      || Boolean(prevViewport?.dragging) !== Boolean(nextViewport?.dragging);

    currentViewport = nextViewport;
    reconcileWindow({ regainedFocus });

    if (changed || prevVisible !== overlayVisible) {
      pushPayloadToOverlay();
      broadcastState();
    }
  }

  function setTemporarilyHidden(flag) {
    if (disposed) return false;
    const nextHidden = Boolean(flag);
    if (nextHidden) {
      if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
        tempHidden = true;
        clearReadyShowTimer();
        try { overlayWindow.hide(); } catch {}
        overlayVisible = false;
        return true;
      }
      return false;
    }
    if (!tempHidden) return false;
    tempHidden = false;
    reconcileWindow();
    return true;
  }

  function stopWatcher() {
    if (watcher) {
      try { watcher.stop(); } catch {}
      watcher = null;
    }
  }

  const onDisplayMetricsChanged = () => {
    if (disposed || !currentViewport || currentViewport.client === 'none' || !currentViewport.physicalRect) return;
    const nextDipRect = convertPhysicalRectToDip(currentViewport.physicalRect, resolvedScreen);
    if (!nextDipRect) return;
    currentViewport = {
      ...currentViewport,
      dipRect: nextDipRect,
    };
    reconcileWindow();
    pushPayloadToOverlay();
    broadcastState();
  };

  const onWillQuit = () => {
    stopWatcher();
    unregisterToggleShortcut();
  };
  app?.on?.('will-quit', onWillQuit);

  if (!safeGpu) {
    try { resolvedScreen?.on?.('display-metrics-changed', onDisplayMetricsChanged); } catch {}
    registerToggleShortcut(prefs.shortcut);
    const watcherFactory = typeof createViewportWatcher === 'function'
      ? createViewportWatcher
      : createWin32ViewportWatcher;
    watcher = watcherFactory({
      prtsPid: process.pid,
      onUpdate: handleViewportUpdate,
      ...(watcherScriptDir ? { scriptDir: watcherScriptDir } : {}),
    });
  }

  const ipcHandlers = {
    'game-overlay-get': (event) => {
      if (overlayWindow && !overlayWindow.isDestroyed() && event.sender === overlayWindow.webContents) {
        pushPayloadToOverlay();
      }
      return getState();
    },
    'game-overlay-prefs': (_event, patch) => updatePrefs(patch),
    'game-overlay-payload': (_event, payload) => syncPayload(payload),
    'game-overlay-calibrate': (_event, durationMs) => triggerCalibration(durationMs),
  };

  if (ipcMain && typeof ipcMain.handle === 'function') {
    for (const [channel, fn] of Object.entries(ipcHandlers)) {
      ipcMain.handle(channel, (event, arg) => {
        if (!isTrustedSender(event)) throw new Error('Forbidden');
        return fn(event, arg);
      });
    }
  }

  return {
    getState,
    getWindow: () => overlayWindow,
    isVisible: () => Boolean(overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()),
    getMediaSourceId: () => (
      overlayWindow && !overlayWindow.isDestroyed() && typeof overlayWindow.getMediaSourceId === 'function'
        ? overlayWindow.getMediaSourceId()
        : ''
    ),
    updatePrefs,
    syncPayload,
    triggerCalibration,
    handleViewportUpdate,
    setTemporarilyHidden,
    dispose() {
      if (disposed) return;
      disposed = true;
      clearReadyShowTimer();
      clearCalibrationTimer();
      stopWatcher();
      unregisterToggleShortcut();
      try {
        if (typeof resolvedScreen?.removeListener === 'function') {
          resolvedScreen.removeListener('display-metrics-changed', onDisplayMetricsChanged);
        } else if (typeof resolvedScreen?.off === 'function') {
          resolvedScreen.off('display-metrics-changed', onDisplayMetricsChanged);
        }
      } catch {}
      try { app?.removeListener?.('will-quit', onWillQuit); } catch {}
      if (ipcMain && typeof ipcMain.removeHandler === 'function') {
        for (const channel of Object.keys(ipcHandlers)) {
          try { ipcMain.removeHandler(channel); } catch {}
        }
      }
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        try { overlayWindow.destroy(); } catch {}
      }
      overlayWindow = null;
      overlayWindowReady = false;
      overlayVisible = false;
    },
  };
}

module.exports = {
  DEFAULT_GAME_OVERLAY_SHORTCUT,
  DEFAULT_CALIBRATION_MS,
  DEFAULT_GAME_OVERLAY_PREFS,
  ALLOWED_SLOT_ORDER_MODES,
  PS_VIEWPORT_WATCHER_SCRIPT,
  normalizeOverlayShortcut,
  normalizeSlotOrderMode,
  clampUiScale,
  normalizeGameOverlayPrefs,
  readPersistedGameOverlayPrefs,
  writePersistedGameOverlayPrefs,
  convertPhysicalRectToDip,
  hasVisibleOverlayPayload,
  computeGameOverlayShouldShow,
  isTrustedOverlayUrl,
  createWin32ViewportWatcher,
  installGameOverlay,
};
