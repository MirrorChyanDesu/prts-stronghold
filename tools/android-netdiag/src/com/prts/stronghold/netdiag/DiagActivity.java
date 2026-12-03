package com.prts.stronghold.netdiag;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.ProxyInfo;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.Closeable;
import java.io.File;
import java.io.InputStream;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.cert.Certificate;
import java.security.cert.X509Certificate;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SNIHostName;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSession;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

public final class DiagActivity extends Activity {
    private static final String TOOL_VERSION = "1.0.0";
    private static final String LOCAL_HOST = "app.prts.local";
    private static final int TCP_TLS_TIMEOUT_MS = 5000;
    private static final int HTTP_TIMEOUT_MS = 8000;
    private static final int MAX_BODY_BYTES = 512 * 1024;
    private static final long WEBVIEW_WAIT_SECONDS = 25L;
    private static final long OLD_SHELL_THRESHOLD_BYTES = 45L * 1024L * 1024L;

    private static final String[] PROBE_HOSTS = {
        "api.prts325.top",
        "api.arknightsprts.ggff.net",
        "plaza.prts325.top",
        "prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com",
        "connect.rom.miui.com"
    };

    private static final Set<String> ALLOWED_REMOTE_HOSTS = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
        "api.prts325.top",
        "cdn.prts325.top",
        "api.arknightsprts.ggff.net",
        "cdn.arknightsprts.ggff.net"
    )));

    private static final String CONTENT_SECURITY_POLICY =
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            + "img-src 'self' data: blob: https://api.prts325.top https://cdn.prts325.top https://api.arknightsprts.ggff.net https://cdn.arknightsprts.ggff.net; "
            + "media-src 'self' blob: https://api.prts325.top https://cdn.prts325.top https://api.arknightsprts.ggff.net https://cdn.arknightsprts.ggff.net; "
            + "connect-src 'self' https://api.prts325.top https://cdn.prts325.top https://api.arknightsprts.ggff.net https://cdn.arknightsprts.ggff.net; "
            + "object-src 'none'; frame-src 'none'";

    private static final String DIAG_HTML =
        "<!doctype html><html><head><meta charset=\"utf-8\">"
            + "<link rel=\"icon\" href=\"data:,\">"
            + "<title>PRTS Diag</title>"
            + "</head><body><script src=\"/diag.js\"></script></body></html>";

    private static final String DIAG_JS =
        "(function(){\n"
            + "  try {\n"
            + "    if (window.PRTSDiag && window.PRTSDiag.onUserAgent) {\n"
            + "      window.PRTSDiag.onUserAgent(String(navigator.userAgent || ''));\n"
            + "    }\n"
            + "  } catch (e) {}\n"
            + "  var urls = [\n"
            + "    'https://api.prts325.top/health',\n"
            + "    'https://api.prts325.top/v1/comps/sync?season=act3autochess-v3_1_1',\n"
            + "    'https://api.arknightsprts.ggff.net/health'\n"
            + "  ];\n"
            + "  function probeOne(url) {\n"
            + "    var start = Date.now();\n"
            + "    var timer = null;\n"
            + "    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;\n"
            + "    var opts = { cache: 'no-store' };\n"
            + "    if (ctrl) opts.signal = ctrl.signal;\n"
            + "    var timedOut = false;\n"
            + "    var timeoutPromise = new Promise(function(_, reject) {\n"
            + "      timer = setTimeout(function() {\n"
            + "        timedOut = true;\n"
            + "        if (ctrl) { try { ctrl.abort(); } catch (e) {} }\n"
            + "        reject(new Error('timeout after 8000ms'));\n"
            + "      }, 8000);\n"
            + "    });\n"
            + "    var fetchPromise = fetch(url, opts).then(function(res) {\n"
            + "      return res.arrayBuffer().then(function(buf) {\n"
            + "        return { status: res.status || 0, bytes: buf ? buf.byteLength : 0 };\n"
            + "      });\n"
            + "    });\n"
            + "    return Promise.race([fetchPromise, timeoutPromise]).then(function(info) {\n"
            + "      if (timer) clearTimeout(timer);\n"
            + "      var ms = Date.now() - start;\n"
            + "      if (window.PRTSDiag && window.PRTSDiag.onFetchResult) {\n"
            + "        window.PRTSDiag.onFetchResult(url, info.status, ms, info.bytes, '');\n"
            + "      }\n"
            + "    }, function(err) {\n"
            + "      if (timer) clearTimeout(timer);\n"
            + "      var ms = Date.now() - start;\n"
            + "      var msg = timedOut\n"
            + "        ? 'TimeoutError: AbortController 8000ms timeout'\n"
            + "        : (err && (err.name || err.message)\n"
            + "            ? ((err.name ? err.name + ': ' : '') + (err.message || ''))\n"
            + "            : String(err));\n"
            + "      if (window.PRTSDiag && window.PRTSDiag.onFetchResult) {\n"
            + "        window.PRTSDiag.onFetchResult(url, -1, ms, 0, msg);\n"
            + "      }\n"
            + "    });\n"
            + "  }\n"
            + "  var chain = Promise.resolve();\n"
            + "  for (var i = 0; i < urls.length; i++) {\n"
            + "    (function(u) {\n"
            + "      chain = chain.then(function() { return probeOne(u); });\n"
            + "    })(urls[i]);\n"
            + "  }\n"
            + "  chain.then(function() {\n"
            + "    if (window.PRTSDiag && window.PRTSDiag.onComplete) window.PRTSDiag.onComplete();\n"
            + "  }, function(err) {\n"
            + "    try {\n"
            + "      if (window.PRTSDiag && window.PRTSDiag.onFetchResult) {\n"
            + "        window.PRTSDiag.onFetchResult('runner', -1, 0, 0, String(err));\n"
            + "      }\n"
            + "    } catch (e) {}\n"
            + "    if (window.PRTSDiag && window.PRTSDiag.onComplete) window.PRTSDiag.onComplete();\n"
            + "  });\n"
            + "})();\n";

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private FrameLayout outerRoot;
    private Button copyBtn;
    private Button rerunBtn;
    private TextView statusView;
    private TextView reportView;
    private ScrollView reportScroll;

    private boolean running = false;
    private int runGeneration = 0;
    private Thread workerThread;
    private WebView activeWebView;
    private String latestReportText = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        buildUi();
        startDiagnostics();
    }

    @Override
    protected void onDestroy() {
        runGeneration++;
        Thread worker = workerThread;
        workerThread = null;
        if (worker != null) {
            worker.interrupt();
        }
        destroyWebView(activeWebView);
        activeWebView = null;
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private GradientDrawable roundedBox(int fillColor, int radiusDp, int strokeColor) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fillColor);
        d.setCornerRadius(dp(radiusDp));
        d.setStroke(dp(1), strokeColor);
        return d;
    }

    private void buildUi() {
        outerRoot = new FrameLayout(this);
        outerRoot.setBackgroundColor(0xff0b0f1c);

        LinearLayout mainLayout = new LinearLayout(this);
        mainLayout.setOrientation(LinearLayout.VERTICAL);
        mainLayout.setFitsSystemWindows(true);
        mainLayout.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets safe = insets.getInsets(
                    WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout()
                        | WindowInsets.Type.ime());
                v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            } else {
                v.setPadding(
                    insets.getSystemWindowInsetLeft(),
                    insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),
                    insets.getSystemWindowInsetBottom());
            }
            return insets;
        });

        LinearLayout contentLayout = new LinearLayout(this);
        contentLayout.setOrientation(LinearLayout.VERTICAL);
        contentLayout.setPadding(dp(14), dp(12), dp(14), dp(12));

        TextView titleView = new TextView(this);
        titleView.setText("PRTS 手机网络诊断工具 v" + TOOL_VERSION);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        titleView.setTypeface(null, Typeface.BOLD);
        titleView.setTextColor(0xfff1f5f9);
        contentLayout.addView(titleView);

        TextView subtitleView = new TextView(this);
        subtitleView.setText("仅测 PRTS 服务器连通性 · 不采集手机号/IMEI/账号");
        subtitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        subtitleView.setTextColor(0xff94a3b8);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT);
        subLp.topMargin = dp(4);
        subLp.bottomMargin = dp(10);
        contentLayout.addView(subtitleView, subLp);

        LinearLayout buttonRow = new LinearLayout(this);
        buttonRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT);
        rowLp.bottomMargin = dp(8);

        copyBtn = new Button(this);
        copyBtn.setText("一键复制诊断报告");
        copyBtn.setAllCaps(false);
        copyBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        copyBtn.setTypeface(null, Typeface.BOLD);
        copyBtn.setTextColor(0xffffffff);
        copyBtn.setMinHeight(dp(42));
        copyBtn.setMinimumHeight(dp(42));
        copyBtn.setBackground(roundedBox(0xff1d4ed8, 6, 0xff60a5fa));
        copyBtn.setOnClickListener(v -> copyReportToClipboard());
        LinearLayout.LayoutParams copyLp = new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        copyLp.rightMargin = dp(6);
        buttonRow.addView(copyBtn, copyLp);

        rerunBtn = new Button(this);
        rerunBtn.setText("重新检测");
        rerunBtn.setAllCaps(false);
        rerunBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        rerunBtn.setTypeface(null, Typeface.BOLD);
        rerunBtn.setTextColor(0xffe2e8f0);
        rerunBtn.setMinHeight(dp(42));
        rerunBtn.setMinimumHeight(dp(42));
        rerunBtn.setBackground(roundedBox(0xff1e293b, 6, 0xff475569));
        rerunBtn.setOnClickListener(v -> startDiagnostics());
        LinearLayout.LayoutParams rerunLp = new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        rerunLp.leftMargin = dp(6);
        buttonRow.addView(rerunBtn, rerunLp);

        contentLayout.addView(buttonRow, rowLp);

        statusView = new TextView(this);
        statusView.setText("准备就绪，即将自动开始检测...");
        statusView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        statusView.setTextColor(0xff38bdf8);
        statusView.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams statusLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT);
        statusLp.bottomMargin = dp(8);
        contentLayout.addView(statusView, statusLp);

        reportScroll = new ScrollView(this);
        reportScroll.setBackground(roundedBox(0xff0f172a, 8, 0xff334155));
        reportScroll.setFillViewport(true);

        reportView = new TextView(this);
        reportView.setTypeface(Typeface.MONOSPACE);
        reportView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        reportView.setTextColor(0xffe2e8f0);
        reportView.setTextIsSelectable(true);
        reportView.setPadding(dp(12), dp(12), dp(12), dp(12));
        reportView.setLineSpacing(dp(2), 1.05f);
        reportView.setText("正在等待诊断输出...\n");
        reportScroll.addView(reportView, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.WRAP_CONTENT));

        LinearLayout.LayoutParams scrollLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f);
        contentLayout.addView(reportScroll, scrollLp);

        mainLayout.addView(contentLayout, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.MATCH_PARENT));

        outerRoot.addView(mainLayout, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT));

        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
        } else {
            getWindow().setStatusBarColor(0xff0b0f1c);
            getWindow().setNavigationBarColor(0xff0b0f1c);
        }

        setContentView(outerRoot);
        mainLayout.requestApplyInsets();

        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.setSystemBarsAppearance(
                    0,
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
            }
        }
    }

    private void copyReportToClipboard() {
        String text = latestReportText;
        if (text == null || text.trim().isEmpty()) {
            text = reportView != null ? reportView.getText().toString() : "";
        }
        if (text.trim().isEmpty()) {
            Toast.makeText(this, "暂无可复制的诊断报告", Toast.LENGTH_SHORT).show();
            return;
        }
        try {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm == null) {
                Toast.makeText(this, "无法访问系统剪贴板", Toast.LENGTH_SHORT).show();
                return;
            }
            cm.setPrimaryClip(ClipData.newPlainText("PRTS NetDiag Report", text));
            Toast.makeText(this, "诊断报告已复制到剪贴板", Toast.LENGTH_SHORT).show();
        } catch (Throwable t) {
            Toast.makeText(this, "复制失败：" + t.getClass().getSimpleName(), Toast.LENGTH_SHORT).show();
        }
    }

    private void setRunningState(boolean active, String statusText, int statusColor) {
        running = active;
        if (rerunBtn != null) {
            rerunBtn.setEnabled(!active);
            rerunBtn.setAlpha(active ? 0.5f : 1.0f);
            rerunBtn.setText(active ? "检测中..." : "重新检测");
        }
        if (statusView != null && statusText != null) {
            statusView.setText(statusText);
            statusView.setTextColor(statusColor);
        }
    }

    private void startDiagnostics() {
        if (running) {
            return;
        }
        final int gen = ++runGeneration;
        setRunningState(true, "正在检测 [1/6] 设备与已装 PRTS 版本...", 0xff38bdf8);
        latestReportText = "PRTS 手机网络诊断报告 v" + TOOL_VERSION + "\n正在执行检测，请稍候...\n";
        reportView.setText(latestReportText);

        Thread t = new Thread(() -> runAllProbes(gen), "prts-netdiag-" + gen);
        t.setDaemon(true);
        workerThread = t;
        t.start();
    }

    private void postProgress(final int gen, final String statusText, final int statusColor, final String currentReport) {
        mainHandler.post(() -> {
            if (isFinishing() || isDestroyed() || gen != runGeneration) {
                return;
            }
            if (statusText != null) {
                statusView.setText(statusText);
                statusView.setTextColor(statusColor);
            }
            if (currentReport != null) {
                latestReportText = currentReport;
                reportView.setText(currentReport);
            }
        });
    }

    private void runAllProbes(final int gen) {
        long totalStartNs = System.nanoTime();
        DiagFacts facts = new DiagFacts();
        StringBuilder report = new StringBuilder();
        report.append("=== PRTS 手机网络诊断报告 v").append(TOOL_VERSION).append(" ===\n");
        report.append("隐私声明：已屏蔽手机号/IMEI/IMSI/MAC/Wi-Fi SSID/本机IP\n\n");

        // [1] Device & installed PRTS versions
        collectSection1DeviceAndApps(report, facts);
        if (isCancelled(gen)) return;
        postProgress(gen, "正在检测 [2/6] 活跃网络、DNS 与代理状态...", 0xff38bdf8, report.toString());

        // [2] Network, DNS & Proxy
        collectSection2NetworkAndProxy(report, facts);
        if (isCancelled(gen)) return;
        postProgress(gen, "正在检测 [3/6] DNS 解析与 IPv4/IPv6 TCP+TLS 握手...", 0xff38bdf8, report.toString());

        // [3] DNS + IPv4/IPv6 TCP+TLS probes
        collectSection3DnsAndTls(report, facts, gen);
        if (isCancelled(gen)) return;
        postProgress(gen, "正在检测 [4/6] 原生 Java HTTPS（系统默认 vs NO_PROXY）...", 0xff38bdf8, report.toString());

        // [4] Native Java HTTPS probes
        collectSection4JavaHttps(report, facts, gen);
        if (isCancelled(gen)) return;
        postProgress(gen, "正在检测 [5/6] 真实 WebView fetch() 环境（最多 25 秒）...", 0xff38bdf8, report.toString());

        // [5] Real WebView fetch() probes
        collectSection5WebViewFetch(report, facts, gen);
        if (isCancelled(gen)) return;
        postProgress(gen, "正在生成 [6/6] 自动初诊摘要...", 0xff38bdf8, report.toString());

        // [6] Auto diagnosis summary
        collectSection6Summary(report, facts);

        long totalMs = elapsedMs(totalStartNs);
        report.append("\n=== 诊断结束（总耗时 ").append(totalMs).append(" ms）===\n");
        final String finalReport = report.toString();

        mainHandler.post(() -> {
            if (isFinishing() || isDestroyed() || gen != runGeneration) {
                return;
            }
            latestReportText = finalReport;
            reportView.setText(finalReport);
            setRunningState(false, "检测完成（总耗时 " + totalMs + " ms，可点击左上角一键复制）", 0xff34d399);
        });
    }

    private boolean isCancelled(int gen) {
        return isFinishing() || isDestroyed() || gen != runGeneration || Thread.currentThread().isInterrupted();
    }

    // =========================================================================
    // [1] 设备与已装 PRTS 版本
    // =========================================================================
    private void collectSection1DeviceAndApps(StringBuilder sb, DiagFacts facts) {
        sb.append("[1] 设备与已装 PRTS 版本\n");
        sb.append("  Android: ").append(safeStr(Build.VERSION.RELEASE))
            .append(" (SDK ").append(Build.VERSION.SDK_INT).append(")\n");
        sb.append("  Device: ").append(safeStr(Build.MANUFACTURER)).append(' ')
            .append(safeStr(Build.MODEL)).append('\n');
        long nowMs = System.currentTimeMillis();
        facts.deviceUtcMs = nowMs;
        sb.append("  Device UTC Time: ").append(formatUtc(nowMs)).append('\n');

        try {
            PackageInfo wv = WebView.getCurrentWebViewPackage();
            if (wv != null) {
                sb.append("  System WebView: ").append(safeStr(wv.packageName))
                    .append(" | v").append(safeStr(wv.versionName))
                    .append(" (code ").append(getPackageVersionCode(wv)).append(")\n");
            } else {
                sb.append("  System WebView: UNAVAILABLE (null)\n");
            }
        } catch (Throwable t) {
            sb.append("  System WebView: ERROR (").append(formatExceptionChain(t)).append(")\n");
        }

        PackageManager pm = getPackageManager();
        facts.strongholdApp = inspectInstalledApp(pm, "com.prts.stronghold.mobile");
        facts.telemetryApp = inspectInstalledApp(pm, "com.stronghold.telemetry");
        appendAppLine(sb, "com.prts.stronghold.mobile", facts.strongholdApp);
        appendAppLine(sb, "com.stronghold.telemetry", facts.telemetryApp);
        sb.append('\n');
    }

    private AppInfo inspectInstalledApp(PackageManager pm, String pkgName) {
        AppInfo info = new AppInfo();
        info.packageName = pkgName;
        try {
            PackageInfo pkg = pm.getPackageInfo(pkgName, 0);
            info.installed = true;
            info.versionName = safeStr(pkg.versionName);
            info.versionCode = getPackageVersionCode(pkg);
            info.lastUpdateTimeMs = pkg.lastUpdateTime;
            if (pkg.applicationInfo != null && pkg.applicationInfo.sourceDir != null) {
                File apkFile = new File(pkg.applicationInfo.sourceDir);
                if (apkFile.exists()) {
                    info.apkSizeBytes = apkFile.length();
                }
            }
        } catch (PackageManager.NameNotFoundException e) {
            info.installed = false;
        } catch (Throwable t) {
            info.error = formatExceptionChain(t);
        }
        return info;
    }

    private static void appendAppLine(StringBuilder sb, String pkgName, AppInfo info) {
        sb.append("  App ").append(pkgName).append(": ");
        if (info.error != null) {
            sb.append("ERROR (").append(info.error).append(")\n");
            return;
        }
        if (!info.installed) {
            sb.append("未安装\n");
            return;
        }
        sb.append("已安装 | versionName=").append(info.versionName)
            .append(", versionCode=").append(info.versionCode)
            .append(", lastUpdateTime=").append(formatBeijingTime(info.lastUpdateTimeMs));
        if (info.apkSizeBytes >= 0) {
            sb.append(", apkSize=").append(info.apkSizeBytes)
                .append(" B (").append(String.format(Locale.ROOT, "%.2f MB", info.apkSizeBytes / (1024.0 * 1024.0))).append(')');
        } else {
            sb.append(", apkSize=unavailable");
        }
        sb.append('\n');
    }

    @SuppressWarnings("deprecation")
    private static long getPackageVersionCode(PackageInfo pkg) {
        if (Build.VERSION.SDK_INT >= 28) {
            return pkg.getLongVersionCode();
        }
        return pkg.versionCode;
    }

    // =========================================================================
    // [2] 活跃网络、DNS 与代理状态
    // =========================================================================
    private void collectSection2NetworkAndProxy(StringBuilder sb, DiagFacts facts) {
        sb.append("[2] 活跃网络、DNS 与代理状态\n");
        ConnectivityManager cm = null;
        try {
            cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        } catch (Throwable t) {
            sb.append("  ConnectivityManager ERROR: ").append(formatExceptionChain(t)).append('\n');
        }

        if (cm == null) {
            sb.append("  ActiveNetwork: ConnectivityManager unavailable\n");
        } else {
            Network active = null;
            try {
                active = cm.getActiveNetwork();
            } catch (Throwable t) {
                sb.append("  getActiveNetwork ERROR: ").append(formatExceptionChain(t)).append('\n');
            }

            if (active == null) {
                sb.append("  ActiveNetwork: NONE\n");
            } else {
                NetworkCapabilities nc = null;
                LinkProperties lp = null;
                try {
                    nc = cm.getNetworkCapabilities(active);
                } catch (Throwable t) {
                    sb.append("  getNetworkCapabilities ERROR: ").append(formatExceptionChain(t)).append('\n');
                }
                try {
                    lp = cm.getLinkProperties(active);
                } catch (Throwable t) {
                    sb.append("  getLinkProperties ERROR: ").append(formatExceptionChain(t)).append('\n');
                }

                if (nc != null) {
                    List<String> transports = new ArrayList<>();
                    if (nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) transports.add("WIFI");
                    if (nc.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) transports.add("CELLULAR");
                    if (nc.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) transports.add("VPN");
                    if (nc.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) transports.add("ETHERNET");
                    if (nc.hasTransport(NetworkCapabilities.TRANSPORT_BLUETOOTH)) transports.add("BLUETOOTH");
                    if (nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI_AWARE)) transports.add("WIFI_AWARE");
                    boolean hasVpn = nc.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
                        || !nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN);
                    facts.hasVpn = hasVpn;

                    sb.append("  Transports: ").append(transports.isEmpty() ? "NONE" : joinStrings(transports, ", "))
                        .append(" | hasVPN=").append(hasVpn).append('\n');
                    sb.append("  Capabilities: INTERNET=").append(nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET))
                        .append(", VALIDATED=").append(nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED))
                        .append(", NOT_VPN=").append(nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN))
                        .append(", NOT_METERED=").append(nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED))
                        .append('\n');
                } else {
                    sb.append("  NetworkCapabilities: null\n");
                }

                if (lp != null) {
                    boolean hasIPv4 = false;
                    boolean hasGlobalIPv6 = false;
                    boolean hasLinkLocalIPv6 = false;
                    try {
                        List<LinkAddress> addrs = lp.getLinkAddresses();
                        if (addrs != null) {
                            for (LinkAddress la : addrs) {
                                if (la == null) continue;
                                InetAddress addr = la.getAddress();
                                if (addr == null || addr.isLoopbackAddress()) continue;
                                if (addr instanceof Inet4Address) {
                                    hasIPv4 = true;
                                } else if (addr instanceof Inet6Address) {
                                    if (addr.isLinkLocalAddress()) {
                                        hasLinkLocalIPv6 = true;
                                    } else {
                                        hasGlobalIPv6 = true;
                                    }
                                }
                            }
                        }
                    } catch (Throwable t) {
                        sb.append("  LinkAddresses ERROR: ").append(formatExceptionChain(t)).append('\n');
                    }
                    sb.append("  AddressFamilies: hasIPv4=").append(hasIPv4)
                        .append(", hasIPv6=").append(hasGlobalIPv6);
                    if (!hasGlobalIPv6 && hasLinkLocalIPv6) {
                        sb.append(" (linkLocalOnly=true)");
                    }
                    sb.append('\n');

                    List<String> dnsList = new ArrayList<>();
                    try {
                        List<InetAddress> servers = lp.getDnsServers();
                        if (servers != null) {
                            for (InetAddress dns : servers) {
                                if (dns != null && dns.getHostAddress() != null) {
                                    dnsList.add(dns.getHostAddress());
                                }
                            }
                        }
                    } catch (Throwable t) {
                        dnsList.add("ERROR:" + t.getClass().getSimpleName());
                    }
                    sb.append("  DNS Servers: ").append(dnsList.isEmpty() ? "NONE" : joinStrings(dnsList, ", ")).append('\n');

                    if (Build.VERSION.SDK_INT >= 28) {
                        try {
                            boolean pDnsActive = lp.isPrivateDnsActive();
                            String pDnsName = lp.getPrivateDnsServerName();
                            facts.privateDnsActive = pDnsActive;
                            facts.privateDnsName = pDnsName;
                            sb.append("  Private DNS (API 28+): active=").append(pDnsActive)
                                .append(", server=").append(pDnsName != null && !pDnsName.isEmpty() ? pDnsName : "NONE (auto/off)")
                                .append('\n');
                        } catch (Throwable t) {
                            sb.append("  Private DNS (API 28+): ERROR (").append(formatExceptionChain(t)).append(")\n");
                        }
                    } else {
                        sb.append("  Private DNS: N/A (SDK < 28)\n");
                    }
                } else {
                    sb.append("  LinkProperties: null\n");
                }
            }

            try {
                ProxyInfo proxy = cm.getDefaultProxy();
                String proxyDesc = describeProxyInfo(proxy);
                facts.systemProxyDesc = proxyDesc;
                sb.append("  System Proxy (getDefaultProxy): ").append(proxyDesc).append('\n');
            } catch (Throwable t) {
                facts.systemProxyDesc = "ERROR";
                sb.append("  System Proxy (getDefaultProxy): ERROR (").append(formatExceptionChain(t)).append(")\n");
            }
        }

        String httpProxy = formatSysPropProxy("http.proxyHost", "http.proxyPort");
        String httpsProxy = formatSysPropProxy("https.proxyHost", "https.proxyPort");
        facts.javaHttpProxy = httpProxy;
        facts.javaHttpsProxy = httpsProxy;
        sb.append("  Java System Proxy: http=").append(httpProxy)
            .append(", https=").append(httpsProxy).append("\n\n");
    }

    private static String describeProxyInfo(ProxyInfo proxy) {
        if (proxy == null) {
            return "NONE";
        }
        Uri pac = proxy.getPacFileUrl();
        if (pac != null && !Uri.EMPTY.equals(pac) && !pac.toString().isEmpty()) {
            return "PAC(" + pac + ")";
        }
        String host = proxy.getHost();
        int port = proxy.getPort();
        if (host != null && !host.isEmpty()) {
            return host + ":" + port;
        }
        return "NONE";
    }

    private static String formatSysPropProxy(String hostKey, String portKey) {
        try {
            String host = System.getProperty(hostKey);
            String port = System.getProperty(portKey);
            if (host == null || host.trim().isEmpty()) {
                return "NONE";
            }
            return host.trim() + ":" + (port != null && !port.trim().isEmpty() ? port.trim() : "?");
        } catch (Throwable t) {
            return "ERROR";
        }
    }

    // =========================================================================
    // [3] DNS 解析与 IPv4/IPv6 独立 TCP+TLS 握手探针
    // =========================================================================
    private void collectSection3DnsAndTls(StringBuilder sb, DiagFacts facts, int gen) {
        sb.append("[3] DNS 解析与 IPv4/IPv6 独立 TCP+TLS 握手探针\n");
        for (String host : PROBE_HOSTS) {
            if (isCancelled(gen)) return;
            HostProbeResult hostRes = new HostProbeResult();
            hostRes.host = host;

            long dnsStart = System.nanoTime();
            List<Inet4Address> v4List = new ArrayList<>();
            List<Inet6Address> v6List = new ArrayList<>();
            String dnsError = null;
            try {
                InetAddress[] resolved = InetAddress.getAllByName(host);
                if (resolved != null) {
                    for (InetAddress addr : resolved) {
                        if (addr instanceof Inet4Address) {
                            v4List.add((Inet4Address) addr);
                            hostRes.ipv4Addresses.add(addr.getHostAddress());
                        } else if (addr instanceof Inet6Address) {
                            v6List.add((Inet6Address) addr);
                            hostRes.ipv6Addresses.add(addr.getHostAddress());
                        }
                    }
                }
            } catch (Throwable t) {
                dnsError = formatExceptionChain(t);
            }
            hostRes.dnsMs = elapsedMs(dnsStart);
            hostRes.dnsError = dnsError;

            sb.append("  * ").append(host).append('\n');
            if (dnsError != null) {
                sb.append("    DNS: FAIL (").append(hostRes.dnsMs).append(" ms) | ").append(dnsError).append('\n');
            } else {
                sb.append("    DNS (").append(hostRes.dnsMs).append(" ms): IPv4=[")
                    .append(hostRes.ipv4Addresses.isEmpty() ? "NONE" : joinStrings(hostRes.ipv4Addresses, ", "))
                    .append("] | IPv6=[")
                    .append(hostRes.ipv6Addresses.isEmpty() ? "NONE" : joinStrings(hostRes.ipv6Addresses, ", "))
                    .append("]\n");

                if (!v4List.isEmpty()) {
                    hostRes.v4Handshake = probeTcpTls(host, v4List.get(0));
                    appendTcpTlsLine(sb, "IPv4", hostRes.v4Handshake);
                } else {
                    sb.append("    IPv4 TCP+TLS: SKIP (no A record)\n");
                }

                if (!v6List.isEmpty()) {
                    hostRes.v6Handshake = probeTcpTls(host, v6List.get(0));
                    appendTcpTlsLine(sb, "IPv6", hostRes.v6Handshake);
                } else {
                    sb.append("    IPv6 TCP+TLS: SKIP (no AAAA record)\n");
                }
            }

            facts.hostResults.put(host, hostRes);
        }
        sb.append('\n');
    }

    private static HandshakeResult probeTcpTls(String host, InetAddress targetIp) {
        HandshakeResult res = new HandshakeResult();
        res.ip = targetIp.getHostAddress();
        Socket raw = null;
        SSLSocket ssl = null;
        long tcpStart = System.nanoTime();
        String phase = "TCP";
        try {
            raw = new Socket();
            raw.connect(new InetSocketAddress(targetIp, 443), TCP_TLS_TIMEOUT_MS);
            res.tcpMs = elapsedMs(tcpStart);
            raw.setSoTimeout(TCP_TLS_TIMEOUT_MS);

            phase = "TLS";
            SSLSocketFactory factory = (SSLSocketFactory) SSLSocketFactory.getDefault();
            ssl = (SSLSocket) factory.createSocket(raw, host, 443, true);
            ssl.setUseClientMode(true);
            ssl.setSoTimeout(TCP_TLS_TIMEOUT_MS);

            SSLParameters params = ssl.getSSLParameters();
            params.setServerNames(Collections.singletonList(new SNIHostName(host)));
            params.setEndpointIdentificationAlgorithm("HTTPS");
            ssl.setSSLParameters(params);

            long tlsStart = System.nanoTime();
            ssl.startHandshake();
            res.tlsMs = elapsedMs(tlsStart);

            SSLSession session = ssl.getSession();
            res.protocol = session != null ? safeStr(session.getProtocol()) : "?";
            res.issuerSummary = extractIssuerSummary(session);
            res.ok = true;
        } catch (Throwable t) {
            if ("TCP".equals(phase)) {
                res.tcpMs = elapsedMs(tcpStart);
            }
            res.failedPhase = phase;
            res.error = formatExceptionChain(t);
        } finally {
            closeQuietly(ssl);
            closeQuietly(raw);
        }
        return res;
    }

    private static void appendTcpTlsLine(StringBuilder sb, String family, HandshakeResult res) {
        sb.append("    ").append(family).append(" (").append(res.ip).append(":443): ");
        if (res.ok) {
            sb.append("OK | tcp=").append(res.tcpMs).append(" ms, tls=").append(res.tlsMs)
                .append(" ms, proto=").append(res.protocol)
                .append(", issuer=[").append(res.issuerSummary).append("]\n");
        } else {
            sb.append("FAIL@").append(res.failedPhase);
            if (res.tcpMs >= 0) {
                sb.append(" (tcp=").append(res.tcpMs).append(" ms)");
            }
            sb.append(" | ").append(res.error).append('\n');
        }
    }

    private static String extractIssuerSummary(SSLSession session) {
        if (session == null) return "unknown";
        try {
            Certificate[] certs = session.getPeerCertificates();
            if (certs != null && certs.length > 0 && certs[0] instanceof X509Certificate) {
                String dn = ((X509Certificate) certs[0]).getIssuerX500Principal().getName();
                return summarizeDn(dn);
            }
        } catch (Throwable ignored) {}
        return "unknown";
    }

    private static String summarizeDn(String dn) {
        if (dn == null || dn.isEmpty()) return "unknown";
        String cn = extractDnPart(dn, "CN=");
        String org = extractDnPart(dn, "O=");
        if (cn != null && org != null) {
            return "CN=" + cn + ", O=" + org;
        }
        if (cn != null) {
            return "CN=" + cn;
        }
        if (org != null) {
            return "O=" + org;
        }
        return dn.length() > 80 ? dn.substring(0, 80) + "..." : dn;
    }

    private static String extractDnPart(String dn, String prefix) {
        List<String> parts = splitRfc2253Parts(dn);
        for (String part : parts) {
            String trimmed = part.trim();
            if (trimmed.regionMatches(true, 0, prefix, 0, prefix.length())) {
                return trimmed.substring(prefix.length()).trim();
            }
        }
        return null;
    }

    private static List<String> splitRfc2253Parts(String dn) {
        List<String> parts = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean escaping = false;
        for (int i = 0; i < dn.length(); i++) {
            char c = dn.charAt(i);
            if (escaping) {
                cur.append(c);
                escaping = false;
            } else if (c == '\\') {
                escaping = true;
            } else if (c == ',') {
                parts.add(cur.toString());
                cur.setLength(0);
            } else {
                cur.append(c);
            }
        }
        if (cur.length() > 0) {
            parts.add(cur.toString());
        }
        return parts;
    }

    // =========================================================================
    // [4] 原生 Java HTTPS 请求探针（系统默认 vs 强制直连 NO_PROXY）
    // =========================================================================
    private void collectSection4JavaHttps(StringBuilder sb, DiagFacts facts, int gen) {
        sb.append("[4] 原生 Java HTTPS 请求探针（系统默认 vs 强制直连 NO_PROXY）\n");
        HttpProbeSpec[] specs = {
            new HttpProbeSpec("default_health", "GET", "https://api.prts325.top/health", false),
            new HttpProbeSpec("noproxy_health", "GET", "https://api.prts325.top/health", true),
            new HttpProbeSpec("noproxy_manifest", "GET", "https://api.prts325.top/v1/manifest.json?channel=stable&product=stronghold&platform=android&native=3.0.0", true),
            new HttpProbeSpec("noproxy_sync", "GET", "https://api.prts325.top/v1/comps/sync?season=act3autochess-v3_1_1", true),
            new HttpProbeSpec("noproxy_ggff", "GET", "https://api.arknightsprts.ggff.net/health", true),
            new HttpProbeSpec("noproxy_oss_head", "HEAD", "https://prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com/releases/hot-300-p4-a/PRTS-HotUI-stronghold-android-p4.zip", true)
        };

        for (HttpProbeSpec spec : specs) {
            if (isCancelled(gen)) return;
            HttpProbeResult res = executeHttpProbe(spec, facts);
            facts.httpResults.put(spec.key, res);
            sb.append("  ").append(spec.noProxy ? "[NO_PROXY] " : "[SYS_DEF]  ")
                .append(spec.method).append(' ').append(spec.url).append('\n');
            if (res.error != null) {
                sb.append("    ERROR (").append(res.ms).append(" ms) | ").append(res.error).append('\n');
            } else {
                sb.append("    HTTP ").append(res.status)
                    .append(" | ").append(res.ms).append(" ms")
                    .append(" | body=").append(res.bytes).append(" B")
                    .append(res.bodyCapped ? " (capped 512KB)" : "")
                    .append(" | headers=[").append(res.headerSummary).append("]\n");
            }
        }
        sb.append('\n');
    }

    private static HttpProbeResult executeHttpProbe(HttpProbeSpec spec, DiagFacts facts) {
        HttpProbeResult res = new HttpProbeResult();
        HttpsURLConnection conn = null;
        long start = System.nanoTime();
        try {
            URL url = new URL(spec.url);
            conn = (HttpsURLConnection) (spec.noProxy
                ? url.openConnection(Proxy.NO_PROXY)
                : url.openConnection());
            conn.setRequestMethod(spec.method);
            conn.setConnectTimeout(HTTP_TIMEOUT_MS);
            conn.setReadTimeout(HTTP_TIMEOUT_MS);
            conn.setUseCaches(false);
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.setRequestProperty("User-Agent", "PRTS-NetDiag/" + TOOL_VERSION);

            int status = conn.getResponseCode();
            res.status = status;

            long serverDateMs = conn.getHeaderFieldDate("Date", 0L);
            if (serverDateMs > 0L && facts.serverDateMs == 0L) {
                facts.serverDateMs = serverDateMs;
            }

            if (!"HEAD".equals(spec.method)) {
                InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                if (is != null) {
                    try (InputStream stream = is) {
                        byte[] buf = new byte[8192];
                        int total = 0;
                        while (true) {
                            int remaining = MAX_BODY_BYTES - total;
                            if (remaining <= 0) {
                                int extra = stream.read();
                                if (extra != -1) {
                                    res.bodyCapped = true;
                                }
                                break;
                            }
                            int n = stream.read(buf, 0, Math.min(buf.length, remaining));
                            if (n < 0) break;
                            total += n;
                        }
                        res.bytes = total;
                    }
                }
            }

            res.ms = elapsedMs(start);
            res.headerSummary = collectKeyHeaders(conn);
        } catch (Throwable t) {
            res.ms = elapsedMs(start);
            res.error = formatExceptionChain(t);
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Throwable ignored) {}
            }
        }
        return res;
    }

    private static String collectKeyHeaders(HttpsURLConnection conn) {
        List<String> items = new ArrayList<>();
        String[] keys = {"EO-LOG-UUID", "EO-Cache-Status", "CF-RAY", "Content-Length"};
        for (String key : keys) {
            String val = conn.getHeaderField(key);
            if (val != null && !val.trim().isEmpty()) {
                items.add(key + "=" + val.trim());
            }
        }
        return items.isEmpty() ? "none" : joinStrings(items, ", ");
    }

    // =========================================================================
    // [5] 真实 Android WebView fetch() 探针（还原 PRTS 悬浮窗同款环境）
    // =========================================================================
    @SuppressLint("SetJavaScriptEnabled")
    private void collectSection5WebViewFetch(StringBuilder sb, DiagFacts facts, final int gen) {
        sb.append("[5] 真实 Android WebView fetch() 探针（还原 PRTS 悬浮窗同款环境）\n");

        final CountDownLatch doneLatch = new CountDownLatch(1);
        final AtomicReference<String> userAgentRef = new AtomicReference<>("");
        final List<WebFetchResult> fetchResults = Collections.synchronizedList(new ArrayList<>());
        final List<String> webErrors = Collections.synchronizedList(new ArrayList<>());
        final List<String> sslErrors = Collections.synchronizedList(new ArrayList<>());
        final List<String> consoleErrors = Collections.synchronizedList(new ArrayList<>());
        final AtomicBoolean completedFlag = new AtomicBoolean(false);
        final AtomicReference<WebView> localWebViewRef = new AtomicReference<>();

        mainHandler.post(() -> {
            if (isCancelled(gen)) {
                doneLatch.countDown();
                return;
            }
            try {
                WebView webView = new WebView(DiagActivity.this);
                activeWebView = webView;
                localWebViewRef.set(webView);
                webView.setVisibility(View.INVISIBLE);
                webView.setFocusable(false);
                webView.setClickable(false);

                WebSettings settings = webView.getSettings();
                settings.setJavaScriptEnabled(true);
                settings.setDomStorageEnabled(true);
                settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
                settings.setAllowFileAccess(false);
                settings.setAllowContentAccess(false);
                settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
                settings.setSupportMultipleWindows(false);
                settings.setJavaScriptCanOpenWindowsAutomatically(false);

                webView.addJavascriptInterface(new Object() {
                    @JavascriptInterface
                    public void onUserAgent(String ua) {
                        userAgentRef.set(safeStr(ua));
                    }

                    @JavascriptInterface
                    public void onFetchResult(String url, int status, long ms, long bytes, String error) {
                        WebFetchResult r = new WebFetchResult();
                        r.url = safeStr(url);
                        r.status = status;
                        r.ms = ms;
                        r.bytes = bytes;
                        r.error = safeStr(error);
                        fetchResults.add(r);
                    }

                    @JavascriptInterface
                    public void onComplete() {
                        completedFlag.set(true);
                        doneLatch.countDown();
                    }
                }, "PRTSDiag");

                webView.setWebChromeClient(new WebChromeClient() {
                    @Override
                    public boolean onConsoleMessage(ConsoleMessage cm) {
                        if (cm != null && cm.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                            consoleErrors.add(safeStr(cm.sourceId()) + ":" + cm.lineNumber() + " " + safeStr(cm.message()));
                        }
                        return true;
                    }
                });

                webView.setWebViewClient(new WebViewClient() {
                    private boolean isLocal(Uri uri) {
                        return uri != null && "https".equalsIgnoreCase(uri.getScheme()) && LOCAL_HOST.equals(uri.getHost());
                    }

                    @Override
                    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        return request == null || !isLocal(request.getUrl());
                    }

                    @Override
                    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                        if (request == null || request.getUrl() == null) {
                            return emptyResp(403, "Forbidden");
                        }
                        Uri uri = request.getUrl();
                        if (isAllowedRemoteUri(uri)) {
                            return null;
                        }
                        String path = uri.getPath();
                        if (!isLocal(uri) || !"GET".equals(request.getMethod()) || path == null || path.contains("..") || path.contains("\\")) {
                            return emptyResp(403, "Forbidden");
                        }
                        if ("/diag.html".equals(path)) {
                            return localResp("text/html", DIAG_HTML);
                        }
                        if ("/diag.js".equals(path)) {
                            return localResp("text/javascript", DIAG_JS);
                        }
                        return emptyResp(404, "Not Found");
                    }

                    @Override
                    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                        String u = request != null && request.getUrl() != null ? request.getUrl().toString() : "unknown";
                        boolean mainFrame = request != null && request.isForMainFrame();
                        int code = error != null ? error.getErrorCode() : -1;
                        String desc = error != null && error.getDescription() != null ? error.getDescription().toString() : "";
                        webErrors.add("main=" + mainFrame + " code=" + code + " desc=" + desc + " url=" + u);
                        if (mainFrame) {
                            doneLatch.countDown();
                        }
                    }

                    @Override
                    public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                        // 安全红线：严禁调用 handler.proceed()
                        if (handler != null) {
                            handler.cancel();
                        }
                        int primary = error != null ? error.getPrimaryError() : -1;
                        String u = error != null ? safeStr(error.getUrl()) : "";
                        sslErrors.add(sslPrimaryErrorName(primary) + "(" + primary + ") url=" + u);
                    }

                    @Override
                    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                        webErrors.add("onRenderProcessGone didCrash=" + (detail != null && detail.didCrash()));
                        doneLatch.countDown();
                        return true;
                    }

                    private WebResourceResponse localResp(String mime, String body) {
                        Map<String, String> headers = new HashMap<>();
                        headers.put("Cache-Control", "no-store");
                        headers.put("Content-Security-Policy", CONTENT_SECURITY_POLICY);
                        return new WebResourceResponse(
                            mime, "UTF-8", 200, "OK", headers,
                            new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8)));
                    }

                    private WebResourceResponse emptyResp(int status, String reason) {
                        return new WebResourceResponse(
                            "text/plain", "UTF-8", status, reason, null,
                            new ByteArrayInputStream(new byte[0]));
                    }
                });

                outerRoot.addView(webView, new FrameLayout.LayoutParams(1, 1));
                webView.loadUrl("https://" + LOCAL_HOST + "/diag.html");
            } catch (Throwable t) {
                webErrors.add("WebView init failed: " + formatExceptionChain(t));
                doneLatch.countDown();
            }
        });

        boolean completedInTime = false;
        try {
            completedInTime = doneLatch.await(WEBVIEW_WAIT_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            webErrors.add("Interrupted while waiting WebView probes");
        } finally {
            final WebView wvToDestroy = localWebViewRef.get();
            mainHandler.post(() -> {
                if (activeWebView == wvToDestroy) {
                    activeWebView = null;
                }
                destroyWebView(wvToDestroy);
            });
        }

        facts.webViewCompleted = completedInTime && completedFlag.get();
        String ua = userAgentRef.get();
        sb.append("  User-Agent: ").append(ua.isEmpty() ? "(unavailable)" : ua).append('\n');
        sb.append("  Completed: ").append(facts.webViewCompleted ? "true" : "false (timeout=" + !completedInTime + ")").append('\n');

        synchronized (fetchResults) {
            if (fetchResults.isEmpty()) {
                sb.append("  fetch() Results: NONE\n");
            } else {
                for (WebFetchResult r : fetchResults) {
                    facts.webFetchResults.put(r.url, r);
                    sb.append("  fetch ").append(r.url).append('\n');
                    if (r.status > 0) {
                        sb.append("    HTTP ").append(r.status)
                            .append(" | ").append(r.ms).append(" ms | bytes=").append(r.bytes).append('\n');
                    } else {
                        sb.append("    FAIL | ").append(r.ms).append(" ms | ")
                            .append(r.error.isEmpty() ? "unknown error" : r.error).append('\n');
                    }
                }
            }
        }

        appendErrorList(sb, "onReceivedError", webErrors);
        appendErrorList(sb, "onReceivedSslError", sslErrors);
        appendErrorList(sb, "ConsoleErrors", consoleErrors);
        facts.webSslErrorCount = sslErrors.size();
        sb.append('\n');
    }

    private void destroyWebView(WebView webView) {
        if (webView == null) return;
        try {
            webView.stopLoading();
        } catch (Throwable ignored) {}
        try {
            webView.removeJavascriptInterface("PRTSDiag");
        } catch (Throwable ignored) {}
        try {
            if (outerRoot != null && webView.getParent() == outerRoot) {
                outerRoot.removeView(webView);
            }
        } catch (Throwable ignored) {}
        try {
            webView.destroy();
        } catch (Throwable ignored) {}
    }

    private static boolean isAllowedRemoteUri(Uri uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) return false;
        if (uri.getUserInfo() != null && !uri.getUserInfo().isEmpty()) return false;
        String host = uri.getHost();
        return host != null && ALLOWED_REMOTE_HOSTS.contains(host.toLowerCase(Locale.ROOT));
    }

    private static String sslPrimaryErrorName(int code) {
        switch (code) {
            case SslError.SSL_NOTYETVALID: return "SSL_NOTYETVALID";
            case SslError.SSL_EXPIRED: return "SSL_EXPIRED";
            case SslError.SSL_IDMISMATCH: return "SSL_IDMISMATCH";
            case SslError.SSL_UNTRUSTED: return "SSL_UNTRUSTED";
            case SslError.SSL_DATE_INVALID: return "SSL_DATE_INVALID";
            case SslError.SSL_INVALID: return "SSL_INVALID";
            default: return "SSL_UNKNOWN";
        }
    }

    private static void appendErrorList(StringBuilder sb, String label, List<String> errors) {
        synchronized (errors) {
            if (errors.isEmpty()) {
                sb.append("  ").append(label).append(": NONE\n");
                return;
            }
            sb.append("  ").append(label).append(" (").append(errors.size()).append("):\n");
            for (String err : errors) {
                sb.append("    - ").append(err).append('\n');
            }
        }
    }

    // =========================================================================
    // [6] 自动初诊摘要
    // =========================================================================
    private void collectSection6Summary(StringBuilder sb, DiagFacts facts) {
        sb.append("[6] 自动初诊摘要\n");

        // 1. Installed APK evaluation
        if (facts.strongholdApp != null && facts.strongholdApp.installed) {
            long sz = facts.strongholdApp.apkSizeBytes;
            String ver = facts.strongholdApp.versionName;
            if (sz >= OLD_SHELL_THRESHOLD_BYTES) {
                sb.append("  1) 主程序底壳：已安装 com.prts.stronghold.mobile v").append(ver)
                    .append("（").append(String.format(Locale.ROOT, "%.2f MB", sz / (1024.0 * 1024.0)))
                    .append("，>= 45 MB，符合新版完整底壳体积特征）\n");
            } else if (sz > 0) {
                sb.append("  1) 主程序底壳：已安装 com.prts.stronghold.mobile v").append(ver)
                    .append("（").append(String.format(Locale.ROOT, "%.2f MB", sz / (1024.0 * 1024.0)))
                    .append("，< 45 MB，体积偏小，请确认是否为旧版底壳）\n");
            } else {
                sb.append("  1) 主程序底壳：已安装 com.prts.stronghold.mobile v").append(ver)
                    .append("（无法读取 APK 文件大小）\n");
            }
        } else if (facts.telemetryApp != null && facts.telemetryApp.installed) {
            sb.append("  1) 主程序底壳：未安装完整版，已安装纯净版 com.stronghold.telemetry v")
                .append(facts.telemetryApp.versionName).append('\n');
        } else {
            sb.append("  1) 主程序底壳：未检测到 com.prts.stronghold.mobile 或 com.stronghold.telemetry\n");
        }

        // 2. api.prts325.top DNS -> EdgeOne 43.159.x.x check
        HostProbeResult apiRes = facts.hostResults.get("api.prts325.top");
        if (apiRes == null || apiRes.dnsError != null) {
            sb.append("  2) api.prts325.top 解析：DNS 解析失败（")
                .append(apiRes != null ? apiRes.dnsError : "未执行").append("）\n");
        } else {
            List<String> eoIps = new ArrayList<>();
            for (String ip : apiRes.ipv4Addresses) {
                if (ip.startsWith("43.159.")) {
                    eoIps.add(ip);
                }
            }
            if (!eoIps.isEmpty()) {
                sb.append("  2) api.prts325.top 解析：正常命中 EdgeOne 节点 43.159.x.x（")
                    .append(joinStrings(eoIps, ", ")).append("）\n");
            } else if (!apiRes.ipv4Addresses.isEmpty()) {
                sb.append("  2) api.prts325.top 解析：警告 - 未解析到 43.159.x.x（实际 IPv4=")
                    .append(joinStrings(apiRes.ipv4Addresses, ", "))
                    .append("，可能命中旧缓存/VPN Fake-IP/DNS 劫持）\n");
            } else {
                sb.append("  2) api.prts325.top 解析：无 IPv4 A 记录（仅 IPv6=")
                    .append(joinStrings(apiRes.ipv6Addresses, ", ")).append("）\n");
            }
        }

        // 3. IPv4 vs IPv6 handshake comparison
        int v4Ok = 0, v4Fail = 0, v6Ok = 0, v6Fail = 0;
        for (HostProbeResult hr : facts.hostResults.values()) {
            if (hr.v4Handshake != null) {
                if (hr.v4Handshake.ok) v4Ok++; else v4Fail++;
            }
            if (hr.v6Handshake != null) {
                if (hr.v6Handshake.ok) v6Ok++; else v6Fail++;
            }
        }
        StringBuilder v4v6Summary = new StringBuilder();
        v4v6Summary.append("全局 IPv4 成功 ").append(v4Ok).append("/").append(v4Ok + v4Fail);
        if (v6Ok + v6Fail == 0) {
            v4v6Summary.append("；IPv6 无 AAAA 解析记录");
        } else {
            v4v6Summary.append("；IPv6 成功 ").append(v6Ok).append("/").append(v6Ok + v6Fail);
            if (v4Ok > 0 && v6Fail > 0 && v6Ok == 0) {
                v4v6Summary.append("（疑似 IPv6 黑洞/超时导致部分请求慢或卡顿）");
            }
        }
        if (apiRes != null && apiRes.dnsError == null) {
            v4v6Summary.append("；主域 api.prts325.top: IPv4=")
                .append(apiRes.v4Handshake == null ? "SKIP" : (apiRes.v4Handshake.ok ? "OK" : "FAIL"))
                .append(", IPv6=")
                .append(apiRes.v6Handshake == null ? "SKIP" : (apiRes.v6Handshake.ok ? "OK" : "FAIL"));
        }
        sb.append("  3) IPv4 vs IPv6 握手：").append(v4v6Summary).append('\n');

        // 4. Java direct vs WebView fetch comparison
        HttpProbeResult javaSysHealth = facts.httpResults.get("default_health");
        HttpProbeResult javaDirectHealth = facts.httpResults.get("noproxy_health");
        HttpProbeResult javaDirectSync = facts.httpResults.get("noproxy_sync");
        HttpProbeResult javaGgff = facts.httpResults.get("noproxy_ggff");
        HostProbeResult miuiHost = facts.hostResults.get("connect.rom.miui.com");
        boolean baselineOk = miuiHost != null && ((miuiHost.v4Handshake != null && miuiHost.v4Handshake.ok)
            || (miuiHost.v6Handshake != null && miuiHost.v6Handshake.ok));

        WebFetchResult wvHealth = facts.webFetchResults.get("https://api.prts325.top/health");
        WebFetchResult wvSync = facts.webFetchResults.get("https://api.prts325.top/v1/comps/sync?season=act3autochess-v3_1_1");

        boolean javaSysOk = javaSysHealth != null && javaSysHealth.error == null && javaSysHealth.status >= 200 && javaSysHealth.status < 400;
        boolean javaDirectOk = javaDirectHealth != null && javaDirectHealth.error == null && javaDirectHealth.status >= 200 && javaDirectHealth.status < 400;
        boolean javaSyncOk = javaDirectSync != null && javaDirectSync.error == null && javaDirectSync.status >= 200 && javaDirectSync.status < 400;
        boolean wvHealthOk = wvHealth != null && wvHealth.status >= 200 && wvHealth.status < 400;
        boolean wvSyncOk = wvSync != null && wvSync.status >= 200 && wvSync.status < 400;

        sb.append("  4) Java 直连 vs WebView fetch：");
        if (!javaSysOk && javaDirectOk) {
            sb.append("系统默认请求失败而 Proxy.NO_PROXY 成功 -> 疑似系统代理配置异常或代理断连；");
        }
        if (javaDirectOk && !wvHealthOk) {
            sb.append("Java NO_PROXY 通畅但 WebView fetch(/health) 失败 -> 疑似 WebView 内核/代理/SSL 拦截异常");
            if (facts.webSslErrorCount > 0) {
                sb.append("（检测到 WebView SSL 错误）");
            }
            sb.append('；');
        } else if (javaDirectOk && javaSyncOk && wvHealthOk && wvSyncOk) {
            sb.append("Java 直连与 WebView fetch 均正常（主域名 api.prts325.top 链路健康）；");
        } else if (!javaDirectOk && !wvHealthOk) {
            sb.append("Java 直连与 WebView 均不通 -> ");
            sb.append(baselineOk
                ? "国内对照域 connect.rom.miui.com 正常，疑似 PRTS 域名/证书或链路受阻；"
                : "国内对照域亦不通，疑似当前设备整体离线或本地代理拦截；");
        } else {
            sb.append("Java health=").append(javaDirectOk ? "OK" : "FAIL")
                .append(", Java sync=").append(javaSyncOk ? "OK" : "FAIL")
                .append(", WebView health=").append(wvHealthOk ? "OK" : "FAIL")
                .append(", WebView sync=").append(wvSyncOk ? "OK" : "FAIL").append('；');
        }
        if (javaGgff != null && javaDirectOk && (javaGgff.error != null || javaGgff.status < 200 || javaGgff.status >= 400)) {
            sb.append("备用域 .ggff.net 异常但主域 api.prts325.top 正常");
        }
        sb.append('\n');

        // 5. VPN / Proxy / Private DNS / Clock skew
        boolean hasProxy = !"NONE".equals(facts.systemProxyDesc)
            || !"NONE".equals(facts.javaHttpProxy)
            || !"NONE".equals(facts.javaHttpsProxy);
        sb.append("  5) 网络环境标记：VPN=")
            .append(facts.hasVpn ? "检测到 VPN" : "无")
            .append(" | 系统/Java代理=").append(hasProxy ? "检测到代理(" + facts.systemProxyDesc + ")" : "无")
            .append(" | 私人DNS=").append(facts.privateDnsActive
                ? ("已开启(" + (facts.privateDnsName != null && !facts.privateDnsName.isEmpty() ? facts.privateDnsName : "自动") + ")")
                : "未开启/不支持")
            .append('\n');

        if (facts.serverDateMs > 0L) {
            long skewSec = Math.abs(facts.deviceUtcMs - facts.serverDateMs) / 1000L;
            if (skewSec > 120L) {
                sb.append("  6) 设备时钟偏差警告：本地时间与服务端 HTTP Date 相差 ")
                    .append(skewSec).append(" 秒，可能导致 TLS 证书校验失败！\n");
            }
        }
    }

    // =========================================================================
    // Helpers & Data Structures
    // =========================================================================
    private static long elapsedMs(long startNs) {
        return Math.max(0L, (System.nanoTime() - startNs) / 1_000_000L);
    }

    private static String safeStr(String s) {
        return s == null ? "" : s;
    }

    private static String formatUtc(long epochMs) {
        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss 'UTC'", Locale.ROOT);
        fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        return fmt.format(new Date(epochMs));
    }

    private static String formatBeijingTime(long epochMs) {
        if (epochMs <= 0L) return "unknown";
        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.ROOT);
        fmt.setTimeZone(TimeZone.getTimeZone("GMT+8"));
        return fmt.format(new Date(epochMs)) + " (CST)";
    }

    private static String formatExceptionChain(Throwable t) {
        if (t == null) return "unknown";
        StringBuilder sb = new StringBuilder();
        Set<Throwable> seen = Collections.newSetFromMap(new IdentityHashMap<>());
        Throwable cur = t;
        int depth = 0;
        while (cur != null && depth < 6 && seen.add(cur)) {
            if (depth > 0) sb.append(" -> ");
            sb.append(cur.getClass().getSimpleName());
            String msg = cur.getMessage();
            if (msg != null && !msg.trim().isEmpty()) {
                sb.append(": ").append(msg.trim());
            }
            cur = cur.getCause();
            depth++;
        }
        return sb.toString();
    }

    private static String joinStrings(List<String> list, String sep) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < list.size(); i++) {
            if (i > 0) sb.append(sep);
            sb.append(list.get(i));
        }
        return sb.toString();
    }

    private static void closeQuietly(Closeable c) {
        if (c == null) return;
        try {
            c.close();
        } catch (Throwable ignored) {}
    }

    private static final class AppInfo {
        String packageName;
        boolean installed;
        String versionName = "";
        long versionCode = 0L;
        long lastUpdateTimeMs = 0L;
        long apkSizeBytes = -1L;
        String error;
    }

    private static final class HandshakeResult {
        String ip = "";
        boolean ok;
        long tcpMs = -1L;
        long tlsMs = -1L;
        String protocol = "";
        String issuerSummary = "";
        String failedPhase = "";
        String error = "";
    }

    private static final class HostProbeResult {
        String host = "";
        long dnsMs = 0L;
        String dnsError;
        final List<String> ipv4Addresses = new ArrayList<>();
        final List<String> ipv6Addresses = new ArrayList<>();
        HandshakeResult v4Handshake;
        HandshakeResult v6Handshake;
    }

    private static final class HttpProbeSpec {
        final String key;
        final String method;
        final String url;
        final boolean noProxy;

        HttpProbeSpec(String key, String method, String url, boolean noProxy) {
            this.key = key;
            this.method = method;
            this.url = url;
            this.noProxy = noProxy;
        }
    }

    private static final class HttpProbeResult {
        int status = -1;
        long ms = 0L;
        int bytes = 0;
        boolean bodyCapped = false;
        String headerSummary = "none";
        String error;
    }

    private static final class WebFetchResult {
        String url = "";
        int status = -1;
        long ms = 0L;
        long bytes = 0L;
        String error = "";
    }

    private static final class DiagFacts {
        long deviceUtcMs = 0L;
        long serverDateMs = 0L;
        AppInfo strongholdApp;
        AppInfo telemetryApp;
        boolean hasVpn = false;
        boolean privateDnsActive = false;
        String privateDnsName = "";
        String systemProxyDesc = "NONE";
        String javaHttpProxy = "NONE";
        String javaHttpsProxy = "NONE";
        final Map<String, HostProbeResult> hostResults = new HashMap<>();
        final Map<String, HttpProbeResult> httpResults = new HashMap<>();
        final Map<String, WebFetchResult> webFetchResults = new HashMap<>();
        boolean webViewCompleted = false;
        int webSslErrorCount = 0;
    }
}
