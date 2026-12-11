using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal sealed class StartupSplash : Form
{
    private static readonly Rectangle CliCard = new Rectangle(46, 180, 388, 108);
    private static readonly Rectangle TitleBand = new Rectangle(24, 108, 432, 34);
    private readonly Color accentColor;
    private readonly string displayTitle;
    private readonly bool isTelemetry;
    private readonly Stopwatch clock = Stopwatch.StartNew();
    private readonly Font titleFont = new Font("Microsoft YaHei UI", 16.5F, FontStyle.Bold);
    private readonly Font monoFont = new Font("Consolas", 9.5F, FontStyle.Regular);
    private readonly Font monoBoldFont = new Font("Consolas", 9.5F, FontStyle.Bold);
    private readonly Font statusFont = new Font("Microsoft YaHei UI", 8.8F, FontStyle.Regular);
    private readonly Font tagFont = new Font("Microsoft YaHei UI", 8.5F, FontStyle.Bold);
    private readonly Bitmap artwork;
    private readonly bool animate;
    private readonly Process launcher;
    private bool unpacked;

    [DllImport("user32.dll")]
    private static extern bool SystemParametersInfo(uint action, uint param, out int value, uint flags);

    private StartupSplash(Bitmap artwork, string title, Color accent, bool isTelemetry, Process launcher)
    {
        this.artwork = artwork;
        this.displayTitle = string.IsNullOrEmpty(title) ? "PRTS 卫戍终端" : title;
        this.accentColor = accent;
        this.isTelemetry = isTelemetry;
        this.launcher = launcher;
        int animationsEnabled;
        const uint spiGetClientAreaAnimation = 0x1042;
        animate = !SystemParametersInfo(spiGetClientAreaAnimation, 0, out animationsEnabled, 0) || animationsEnabled != 0;
        Text = this.displayTitle;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        ShowInTaskbar = false;
        AutoScaleMode = AutoScaleMode.None;
        ClientSize = artwork.Size;
        DoubleBuffered = true;
        KeyPreview = true;
    }

    private int ComputePercent(long elapsedMs)
    {
        double t = elapsedMs / 1000.0;
        if (unpacked)
        {
            int p = 82 + (int)Math.Min(17.0, t * 4.5);
            return Math.Min(99, p);
        }
        int pct = (int)Math.Round(94.0 * (1.0 - Math.Exp(-t / 1.35)));
        if (pct < 4) pct = 4;
        if (pct > 94) pct = 94;
        return pct;
    }

    private string CurrentStatusLine(long elapsedMs, int pct)
    {
        long sec = elapsedMs / 1000;
        string root = isTelemetry ? "~/stronghold/lite" : "~/stronghold/terminal";
        if (unpacked)
        {
            if (sec >= 12) return "✓ cwd: " + root + "/kernel · 初始化较慢（按 Esc 隐藏）";
            return "✓ cwd: " + root + "/kernel · 正在打开主窗口…";
        }
        if (sec >= 25) return "✓ cwd: " + root + "/unpack · " + sec + "s（检查杀软或按 Esc）";
        if (sec >= 5) return "✓ cwd: " + root + "/unpack · 首次解包中 " + sec + "s…";
        if (pct >= 35) return "✓ cwd: " + root + "/vault · 挂载本地索引…";
        return "✓ cwd: " + root + "/init · 校验卫戍协议…";
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        base.OnKeyDown(e);
        if (e.KeyCode == Keys.Escape)
        {
            if (!unpacked)
            {
                try { if (launcher != null && !launcher.HasExited) launcher.Kill(); } catch { }
            }
            Close();
        }
    }

    private static void LoadMeta(out string title, out Color accent, out bool isTelemetry)
    {
        title = "PRTS 卫戍终端";
        isTelemetry = false;
        accent = Color.FromArgb(0, 229, 153);
        try
        {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("PRTS.SplashMeta"))
            {
                if (stream == null) return;
                using (var reader = new StreamReader(stream, Encoding.UTF8))
                {
                    string line1 = reader.ReadLine();
                    string line2 = reader.ReadLine();
                    isTelemetry = string.Equals(reader.ReadLine(), "telemetry", StringComparison.OrdinalIgnoreCase);
                    if (!string.IsNullOrWhiteSpace(line1)) title = line1.Trim();
                    if (!string.IsNullOrWhiteSpace(line2)) accent = ColorTranslator.FromHtml(line2.Trim());
                }
            }
        }
        catch { /* Fall back to defaults if metadata resource is missing or invalid. */ }
    }

    protected override bool ShowWithoutActivation { get { return true; } }

    private void DrawTagChip(Graphics g, int x, int y, string text, int state)
    {
        // state: 0 = wait, 1 = active, 2 = done
        Size textSz = TextRenderer.MeasureText(g, text, tagFont, new Size(160, 24), TextFormatFlags.NoPadding);
        int w = textSz.Width + 14;
        int h = 21;
        Rectangle r = new Rectangle(x, y, w, h);
        Color fill;
        Color border;
        Color fg;
        if (state == 2)
        {
            fill = accentColor;
            border = accentColor;
            fg = Color.FromArgb(11, 17, 21);
        }
        else if (state == 1)
        {
            fill = Color.FromArgb(28, accentColor.R, accentColor.G, accentColor.B);
            border = accentColor;
            fg = accentColor;
        }
        else
        {
            fill = Color.Transparent;
            border = Color.FromArgb(42, 53, 66);
            fg = Color.FromArgb(100, 116, 139);
        }
        if (fill.A > 0)
        {
            using (var fb = new SolidBrush(fill)) g.FillRectangle(fb, r);
        }
        using (var bp = new Pen(border, 1f)) g.DrawRectangle(bp, r.X, r.Y, r.Width - 1, r.Height - 1);
        TextRenderer.DrawText(g, text, tagFont, r, fg, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        long elapsedMs = clock.ElapsedMilliseconds;
        int pct = ComputePercent(elapsedMs);

        // 1. Base Scheme H artwork (grid + phosphor bloom + corners + Direction-2 emblem + protocol line)
        g.DrawImage(artwork, ClientRectangle, 0, 0, artwork.Width, artwork.Height, GraphicsUnit.Pixel);

        // 2. Centered Title + Blinking Emerald Terminal Square Cursor (900ms step blink)
        Size titleSz = TextRenderer.MeasureText(g, displayTitle, titleFont, TitleBand.Size, TextFormatFlags.NoPadding);
        int cursorW = 8;
        int cursorH = 16;
        int cursorGap = 6;
        int totalW = titleSz.Width + cursorGap + cursorW;
        int startX = (ClientSize.Width - totalW) / 2;
        int titleY = TitleBand.Y + (TitleBand.Height - titleSz.Height) / 2;
        TextRenderer.DrawText(
            g,
            displayTitle,
            titleFont,
            new Point(startX, titleY),
            Color.FromArgb(248, 250, 252),
            TextFormatFlags.NoPadding
        );
        bool cursorOn = !animate || ((elapsedMs / 450) % 2 == 0);
        using (var cb = new SolidBrush(Color.FromArgb(cursorOn ? 255 : 34, accentColor.R, accentColor.G, accentColor.B)))
        {
            g.FillRectangle(cb, startX + titleSz.Width + cursorGap, titleY + (titleSz.Height - cursorH) / 2 + 1, cursorW, cursorH);
        }

        // 3. Scheme H Compact CLI Card: PRTS · BOOT.log + cwd status + 3 stage chips
        using (var cardBg = new SolidBrush(Color.FromArgb(232, 11, 16, 21)))
        using (var cardBorder = new Pen(Color.FromArgb(108, accentColor.R, accentColor.G, accentColor.B), 1f))
        {
            g.FillRectangle(cardBg, CliCard);
            g.DrawRectangle(cardBorder, CliCard.X, CliCard.Y, CliCard.Width - 1, CliCard.Height - 1);
        }

        // Row 1: header + percentage
        int innerX = CliCard.X + 12;
        int innerW = CliCard.Width - 24;
        TextRenderer.DrawText(
            g,
            "◆ PRTS · BOOT.log",
            monoBoldFont,
            new Rectangle(innerX, CliCard.Y + 10, innerW - 48, 18),
            accentColor,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding
        );
        TextRenderer.DrawText(
            g,
            pct.ToString("00") + "%",
            monoBoldFont,
            new Rectangle(innerX + innerW - 48, CliCard.Y + 10, 48, 18),
            accentColor,
            TextFormatFlags.Right | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding
        );

        // Row 2: live status cwd line
        TextRenderer.DrawText(
            g,
            CurrentStatusLine(elapsedMs, pct),
            statusFont,
            new Rectangle(innerX, CliCard.Y + 34, innerW, 20),
            Color.FromArgb(203, 213, 225),
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding
        );

        // Row 3: 3 authentic Scheme H stage tags
        int s0 = (pct >= 35 || unpacked) ? 2 : 1;
        int s1 = unpacked ? 2 : (pct >= 35 ? 1 : 0);
        int s2 = unpacked ? 1 : 0;
        int tagY = CliCard.Y + 64;
        DrawTagChip(g, innerX, tagY, "协议校验", s0);
        DrawTagChip(g, innerX + 74, tagY, "索引挂载", s1);
        DrawTagChip(g, innerX + 148, tagY, "内核就绪", s2);

        // Subtle thin emerald progress accent at bottom edge of CLI card
        int barW = Math.Max(4, (int)Math.Round(CliCard.Width * (pct / 100.0)));
        using (var tb = new SolidBrush(Color.FromArgb(40, accentColor.R, accentColor.G, accentColor.B)))
        using (var fb = new SolidBrush(accentColor))
        {
            g.FillRectangle(tb, CliCard.X + 1, CliCard.Bottom - 3, CliCard.Width - 2, 2);
            g.FillRectangle(fb, CliCard.X + 1, CliCard.Bottom - 3, Math.Min(CliCard.Width - 2, barW), 2);
        }

        // 4. Subtle CRT Scanlines overlay (1px dark band every 3px)
        using (var scanBrush = new SolidBrush(Color.FromArgb(46, 0, 0, 0)))
        {
            for (int sy = 0; sy < ClientSize.Height; sy += 3)
            {
                g.FillRectangle(scanBrush, 0, sy, ClientSize.Width, 1);
            }
        }

        // 5. Scheme H CRT Wake Horizontal Beam Flash (first 660ms)
        if (animate && elapsedMs < 660)
        {
            double p = elapsedMs / 660.0;
            double scaleX = p < 0.22 ? (0.08 + (p / 0.22) * 0.94) : 1.0;
            int beamW = Math.Max(8, (int)(ClientSize.Width * scaleX));
            int beamX = (ClientSize.Width - beamW) / 2;
            int beamH;
            int alpha;
            if (p < 0.22)
            {
                beamH = 3;
                alpha = (int)(255 * (p / 0.22));
            }
            else if (p < 0.56)
            {
                double t = (p - 0.22) / 0.34;
                beamH = 3 + (int)(t * 48);
                alpha = (int)(235 - t * 65);
            }
            else
            {
                double t = (p - 0.56) / 0.44;
                beamH = 51 + (int)(t * 36);
                alpha = Math.Max(0, (int)(170 * (1.0 - t)));
            }
            int beamY = (ClientSize.Height - beamH) / 2;
            if (alpha > 0 && beamW > 0 && beamH > 0)
            {
                Rectangle br = new Rectangle(beamX, beamY, beamW, beamH);
                using (var lg = new LinearGradientBrush(br, Color.Transparent, Color.Transparent, LinearGradientMode.Horizontal))
                {
                    ColorBlend cb = new ColorBlend();
                    cb.Positions = new float[] { 0f, 0.14f, 0.5f, 0.86f, 1f };
                    cb.Colors = new Color[]
                    {
                        Color.FromArgb(0, accentColor),
                        Color.FromArgb(alpha, accentColor),
                        Color.FromArgb(Math.Min(255, alpha + 30), 209, 250, 229),
                        Color.FromArgb(alpha, accentColor),
                        Color.FromArgb(0, accentColor)
                    };
                    lg.InterpolationColors = cb;
                    g.FillRectangle(lg, br);
                }
            }
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            titleFont.Dispose();
            monoFont.Dispose();
            monoBoldFont.Dispose();
            statusFont.Dispose();
            tagFont.Dispose();
        }
        base.Dispose(disposing);
    }

    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length >= 4 && string.Equals(args[0], "--pick-storage", StringComparison.OrdinalIgnoreCase))
        {
            return RunStoragePicker(args[1], args[2], args[3], args.Length >= 5 ? args[4] : "");
        }
        int launcherId;
        if (args.Length != 1 || !int.TryParse(args[0], out launcherId)) return 0;
        string events = @"Local\PRTS.Stronghold.Splash." + launcherId + ".";
        try
        {
            string title;
            Color accent;
            bool isTelemetry;
            LoadMeta(out title, out accent, out isTelemetry);
            using (var launcher = Process.GetProcessById(launcherId))
            using (var done = EventWaitHandle.OpenExisting(events + "Done"))
            using (var extracted = EventWaitHandle.OpenExisting(events + "Unpacked"))
            using (var image = Assembly.GetExecutingAssembly().GetManifestResourceStream("PRTS.Startup"))
            using (var bitmap = new Bitmap(image))
            {
                if (launcher.HasExited || done.WaitOne(0)) return 0;
                Application.EnableVisualStyles();
                using (var splash = new StartupSplash(bitmap, title, accent, isTelemetry, launcher))
                using (var timer = new System.Windows.Forms.Timer { Interval = 33 })
                {
                    timer.Tick += delegate
                    {
                        if (done.WaitOne(0) || launcher.HasExited)
                        {
                            splash.Close();
                            return;
                        }
                        splash.unpacked = extracted.WaitOne(0);
                        splash.Invalidate();
                    };
                    splash.unpacked = extracted.WaitOne(0);
                    timer.Start();
                    Application.Run(splash);
                }
            }
        }
        catch (ArgumentException) { /* The launcher exited before the splash could start. */ }
        catch (WaitHandleCannotBeOpenedException) { /* The launcher's events are already closed. */ }
        return 0;
    }

    private static string RecommendNonSystemDir(string exeDir, string systemRoot)
    {
        try
        {
            DriveInfo best = null;
            foreach (var d in DriveInfo.GetDrives())
            {
                if (!d.IsReady || d.DriveType != DriveType.Fixed) continue;
                if (string.Equals(d.Name, systemRoot, StringComparison.OrdinalIgnoreCase)) continue;
                if (best == null || d.AvailableFreeSpace > best.AvailableFreeSpace)
                {
                    best = d;
                }
            }
            if (best != null)
            {
                return Path.Combine(best.RootDirectory.FullName, "PRTS-Stronghold-Data");
            }
        }
        catch { }
        return Path.Combine(exeDir, "PRTS-Data");
    }

    private static string DescribeDriveSpace(string dirPath)
    {
        try
        {
            string root = Path.GetPathRoot(Path.GetFullPath(dirPath));
            if (!string.IsNullOrEmpty(root))
            {
                var drive = new DriveInfo(root);
                if (drive.IsReady)
                {
                    double gb = drive.AvailableFreeSpace / (1024.0 * 1024.0 * 1024.0);
                    string tag = root.StartsWith("C:", StringComparison.OrdinalIgnoreCase) ? "（系统盘）" : "（非 C 盘 · 推荐）";
                    return string.Format("目标磁盘 {0} 可用空间：{1:F1} GB {2}", root.TrimEnd('\\'), gb, tag);
                }
            }
        }
        catch { }
        return "请选择可写入的本地磁盘目录";
    }

    private static int RunStoragePicker(string outFile, string productTitle, string exeDir, string reason)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        string title;
        Color accent;
        bool isTelemetry;
        LoadMeta(out title, out accent, out isTelemetry);
        if (!string.IsNullOrWhiteSpace(productTitle)) title = productTitle.Trim();
        string systemRoot = (Environment.GetEnvironmentVariable("SystemDrive") ?? "C:").TrimEnd('\\') + "\\";
        bool onSystemDrive = string.Equals(Path.GetPathRoot(exeDir), systemRoot, StringComparison.OrdinalIgnoreCase);
        string recommended = RecommendNonSystemDir(exeDir, systemRoot);
        string chosen = null;

        using (var form = new Form())
        {
            form.Text = title + " · 首次启动存储路径设置";
            form.ClientSize = new Size(560, 268);
            form.FormBorderStyle = FormBorderStyle.FixedDialog;
            form.MaximizeBox = false;
            form.MinimizeBox = false;
            form.StartPosition = FormStartPosition.CenterScreen;
            form.BackColor = Color.FromArgb(14, 19, 28);
            form.ForeColor = Color.FromArgb(230, 236, 245);
            form.Font = new Font("Microsoft YaHei UI", 9.5F);
            form.TopMost = true;

            var topBar = new Panel { Dock = DockStyle.Top, Height = 4, BackColor = accent };
            var heading = new Label
            {
                Left = 22, Top = 18, Width = 516, Height = 26,
                Font = new Font("Microsoft YaHei UI", 12F, FontStyle.Bold),
                ForeColor = Color.White,
                Text = string.Equals(reason, "missing", StringComparison.OrdinalIgnoreCase)
                    ? "原数据目录不可用，请重新选择存储位置"
                    : onSystemDrive ? "检测到程序位于系统盘，建议指定非系统盘数据目录" : "请选择可写入的数据目录",
            };
            var desc = new Label
            {
                Left = 22, Top = 48, Width = 516, Height = 44,
                ForeColor = Color.FromArgb(160, 174, 192),
                Text = (isTelemetry
                    ? "首次运行需释放约 390 MB 运行缓存，并用于保存热更新与历史战报。"
                    : "首次运行需释放约 500 MB 运行缓存，并用于保存热更新、历史战报与本地电台 BGM。")
                    + "\r\n后续替换新版 EXE 时将自动继承此处设置的路径，不会重复询问。",
            };
            var pathBox = new TextBox
            {
                Left = 22, Top = 104, Width = 414, Height = 28,
                BackColor = Color.FromArgb(22, 30, 44),
                ForeColor = Color.White,
                BorderStyle = BorderStyle.FixedSingle,
                Text = recommended,
            };
            var browseBtn = new Button
            {
                Left = 444, Top = 102, Width = 94, Height = 28,
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(30, 41, 59),
                ForeColor = Color.White,
                Text = "浏览目录…",
            };
            browseBtn.FlatAppearance.BorderColor = Color.FromArgb(71, 85, 105);

            var spaceLabel = new Label
            {
                Left = 22, Top = 140, Width = 516, Height = 22,
                ForeColor = Color.FromArgb(103, 232, 249),
                Text = DescribeDriveSpace(recommended),
            };
            var warnLabel = new Label
            {
                Left = 22, Top = 166, Width = 516, Height = 24,
                ForeColor = Color.FromArgb(252, 165, 165),
                Text = "",
            };

            pathBox.TextChanged += delegate
            {
                spaceLabel.Text = DescribeDriveSpace(pathBox.Text.Trim());
                warnLabel.Text = "";
            };

            browseBtn.Click += delegate
            {
                using (var dlg = new FolderBrowserDialog())
                {
                    dlg.Description = "选择 PRTS 数据存储根目录（建议 D / E / J 等非 C 盘）";
                    dlg.ShowNewFolderButton = true;
                    if (Directory.Exists(pathBox.Text.Trim())) dlg.SelectedPath = pathBox.Text.Trim();
                    if (dlg.ShowDialog(form) == DialogResult.OK && !string.IsNullOrWhiteSpace(dlg.SelectedPath))
                    {
                        string picked = dlg.SelectedPath.Trim();
                        if (picked.Length <= 3) picked = Path.Combine(picked, "PRTS-Stronghold-Data");
                        pathBox.Text = picked;
                    }
                }
            };

            var okBtn = new Button
            {
                Left = 22, Top = 208, Width = 176, Height = 36,
                FlatStyle = FlatStyle.Flat,
                BackColor = accent,
                ForeColor = Color.FromArgb(11, 13, 17),
                Font = new Font("Microsoft YaHei UI", 9.5F, FontStyle.Bold),
                Text = "确认使用此目录",
            };
            okBtn.FlatAppearance.BorderSize = 0;

            var stayBtn = new Button
            {
                Left = 210, Top = 208, Width = 188, Height = 36,
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(24, 34, 48),
                ForeColor = Color.FromArgb(203, 213, 225),
                Text = onSystemDrive ? "仍放当前 " + systemRoot.TrimEnd(':', '\\') + " 盘目录" : "使用程序同级目录",
            };
            stayBtn.FlatAppearance.BorderColor = Color.FromArgb(51, 65, 85);

            var cancelBtn = new Button
            {
                Left = 444, Top = 208, Width = 94, Height = 36,
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(20, 26, 36),
                ForeColor = Color.FromArgb(148, 163, 184),
                Text = "退出",
            };
            cancelBtn.FlatAppearance.BorderColor = Color.FromArgb(51, 65, 85);

            Action<string> acceptPath = delegate(string candidate)
            {
                string trimmed = (candidate ?? "").Trim();
                if (string.IsNullOrEmpty(trimmed) || trimmed.Length <= 3)
                {
                    warnLabel.Text = "不能直接选择磁盘根目录，请指定一个子文件夹（例如 D:\\PRTS-Stronghold-Data）。";
                    return;
                }
                try
                {
                    string fullPath = Path.GetFullPath(trimmed);
                    string root = Path.GetPathRoot(fullPath);
                    fullPath = fullPath.TrimEnd('\\');
                    if (string.Equals(fullPath, root.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
                    {
                        warnLabel.Text = "不能直接选择磁盘根目录，请指定一个子文件夹。";
                        return;
                    }
                    foreach (string name in new[] { "Windows", "Program Files", "Program Files (x86)", "ProgramData" })
                    {
                        string systemDir = Path.Combine(systemRoot, name);
                        if (string.Equals(fullPath, systemDir, StringComparison.OrdinalIgnoreCase)
                            || fullPath.StartsWith(systemDir + "\\", StringComparison.OrdinalIgnoreCase))
                        {
                            warnLabel.Text = "不能选择系统目录，请指定其他文件夹。";
                            return;
                        }
                    }
                    Directory.CreateDirectory(fullPath);
                    string probe = Path.Combine(fullPath, ".prts-probe-" + Process.GetCurrentProcess().Id);
                    File.WriteAllText(probe, "ok");
                    File.Delete(probe);
                    chosen = fullPath;
                    form.DialogResult = DialogResult.OK;
                    form.Close();
                }
                catch (Exception ex)
                {
                    warnLabel.Text = "目录不可写，请更换其他路径：" + ex.Message;
                }
            };

            okBtn.Click += delegate { acceptPath(pathBox.Text); };
            stayBtn.Click += delegate { acceptPath(Path.Combine(exeDir, "PRTS-Data")); };
            cancelBtn.Click += delegate { form.DialogResult = DialogResult.Cancel; form.Close(); };

            form.Controls.AddRange(new Control[] { topBar, heading, desc, pathBox, browseBtn, spaceLabel, warnLabel, okBtn, stayBtn, cancelBtn });
            form.AcceptButton = okBtn;
            form.CancelButton = cancelBtn;

            if (form.ShowDialog() != DialogResult.OK || string.IsNullOrEmpty(chosen))
            {
                return 2;
            }
        }

        try
        {
            File.WriteAllText(outFile, chosen, new UnicodeEncoding(false, true));
            return 0;
        }
        catch
        {
            return 2;
        }
    }
}
