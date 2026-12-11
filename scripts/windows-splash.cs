using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal sealed class StartupSplash : Form
{
    private const double RasterDurationMs = 680.0;
    private const double BeamDurationMs = 720.0;
    private const double ReadyHoldMs = 160.0;
    private const double ExitCollapseMs = 220.0;

    private static readonly Rectangle CliCard = new Rectangle(50, 178, 380, 90);

    private readonly Color accentColor;
    private readonly Color accentHighlight = Color.FromArgb(167, 243, 208);
    private readonly string displayTitle;
    private readonly string protocolLine;
    private readonly bool isTelemetry;
    private readonly Stopwatch clock = Stopwatch.StartNew();
    private readonly Font titleFont = new Font("Microsoft YaHei UI", 15.75F, FontStyle.Bold);
    private readonly Font subtitleFont = new Font("Consolas", 9.0F, FontStyle.Regular);
    private readonly Font monoFont = new Font("Consolas", 9.0F, FontStyle.Regular);
    private readonly Font monoBoldFont = new Font("Consolas", 9.0F, FontStyle.Bold);
    private readonly Font cwdFont = new Font("Microsoft YaHei UI", 8.8F, FontStyle.Regular);
    private readonly Font tagFont = new Font("Microsoft YaHei UI", 8.5F, FontStyle.Regular);
    private readonly Font tagBoldFont = new Font("Microsoft YaHei UI", 8.5F, FontStyle.Bold);
    private readonly Bitmap backdrop;
    private readonly Bitmap emblem;
    private readonly Bitmap rasterBuffer;
    private readonly Bitmap frameBuffer;
    private readonly bool animate;
    private readonly Process launcher;
    private bool unpacked;
    private bool exiting;
    private long exitStartMs = -1;
    private long? forcedElapsedMs = null;

    [DllImport("user32.dll")]
    private static extern bool SystemParametersInfo(uint action, uint param, out int value, uint flags);

    private StartupSplash(Bitmap backdrop, Bitmap emblem, string title, Color accent, bool isTelemetry, Process launcher)
    {
        this.backdrop = backdrop;
        this.emblem = emblem;
        this.displayTitle = string.IsNullOrEmpty(title) ? "PRTS 卫戍终端" : title;
        this.isTelemetry = isTelemetry;
        this.protocolLine = isTelemetry ? "STRONGHOLD PROTOCOL // LITE" : "STRONGHOLD PROTOCOL // TERMINAL";
        this.accentColor = accent;
        this.launcher = launcher;
        this.rasterBuffer = new Bitmap(backdrop.Width, backdrop.Height, PixelFormat.Format32bppArgb);
        this.frameBuffer = new Bitmap(backdrop.Width, backdrop.Height, PixelFormat.Format32bppArgb);

        int animationsEnabled;
        const uint spiGetClientAreaAnimation = 0x1042;
        animate = !SystemParametersInfo(spiGetClientAreaAnimation, 0, out animationsEnabled, 0) || animationsEnabled != 0;

        Text = this.displayTitle;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        ShowInTaskbar = false;
        AutoScaleMode = AutoScaleMode.None;
        ClientSize = backdrop.Size;
        BackColor = Color.FromArgb(13, 18, 23);
        DoubleBuffered = true;
        KeyPreview = true;
    }

    private double ComputePercent(long elapsedMs)
    {
        if (exiting) return 100.0;
        double sec = elapsedMs / 1000.0;
        double eased = Math.Min(94.0, 100.0 * (1.0 - Math.Exp(-sec / 1.15)));
        if (unpacked && eased < 82.0)
        {
            eased = Math.Min(94.0, 82.0 + sec * 6.0);
        }
        return Math.Max(0.0, Math.Min(94.0, eased));
    }

    private string CurrentCwdLine(long elapsedMs, double pct, bool ready)
    {
        if (ready) return "✓ ready: " + displayTitle + "已连接";
        long sec = elapsedMs / 1000;
        string baseCwd;
        if (pct >= 62.0) baseCwd = "✓ cwd: ~/stronghold/syncing";
        else if (pct >= 30.0) baseCwd = "✓ cwd: ~/stronghold/mounting";
        else baseCwd = "✓ cwd: ~/stronghold/verifying";

        if (!unpacked && sec >= 7)
        {
            return baseCwd + " · 首次解包中 " + sec + "s";
        }
        if (unpacked && sec >= 12)
        {
            return baseCwd + " · 按 Esc 隐藏";
        }
        return baseCwd;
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

    private static Bitmap LoadEmblem()
    {
        try
        {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("PRTS.Emblem"))
            {
                if (stream == null) return null;
                using (var temp = new Bitmap(stream))
                {
                    return new Bitmap(temp);
                }
            }
        }
        catch { return null; }
    }

    protected override bool ShowWithoutActivation { get { return true; } }

    private static GraphicsPath CreateRoundedRect(RectangleF bounds, float radius)
    {
        var path = new GraphicsPath();
        float d = radius * 2f;
        if (radius <= 0.1f)
        {
            path.AddRectangle(bounds);
            return path;
        }
        path.AddArc(bounds.X, bounds.Y, d, d, 180, 90);
        path.AddArc(bounds.Right - d, bounds.Y, d, d, 270, 90);
        path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0, 90);
        path.AddArc(bounds.X, bounds.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    private static float Lerp(float a, float b, float t)
    {
        return a + (b - a) * t;
    }

    private static float EaseOutCubic(float t)
    {
        float inv = 1f - t;
        return 1f - inv * inv * inv;
    }

    private static void DrawTrackedCenteredText(Graphics g, string text, Font font, Brush brush, float centerX, float topY, float extraSpacing)
    {
        using (var fmt = (StringFormat)StringFormat.GenericTypographic.Clone())
        {
            fmt.FormatFlags |= StringFormatFlags.MeasureTrailingSpaces;
            float totalW = 0f;
            float[] widths = new float[text.Length];
            for (int i = 0; i < text.Length; i++)
            {
                string ch = text.Substring(i, 1);
                SizeF sz = g.MeasureString(ch, font, PointF.Empty, fmt);
                widths[i] = sz.Width;
                totalW += sz.Width + (i < text.Length - 1 ? extraSpacing : 0f);
            }
            float x = centerX - totalW * 0.5f;
            for (int i = 0; i < text.Length; i++)
            {
                g.DrawString(text.Substring(i, 1), font, brush, x, topY, fmt);
                x += widths[i] + extraSpacing;
            }
        }
    }

    private static void DrawAsteriskIcon(Graphics g, float cx, float cy, float radius, Color color)
    {
        float diag = radius * 0.72f;
        using (var pen = new Pen(color, 1.35f))
        {
            pen.StartCap = LineCap.Flat;
            pen.EndCap = LineCap.Flat;
            g.DrawLine(pen, cx - radius, cy, cx + radius, cy);
            g.DrawLine(pen, cx, cy - radius, cx, cy + radius);
            g.DrawLine(pen, cx - diag, cy - diag, cx + diag, cy + diag);
            g.DrawLine(pen, cx - diag, cy + diag, cx + diag, cy - diag);
        }
    }

    private float DrawTagChip(Graphics g, float x, float y, string text, int state)
    {
        // state: 0 = wait, 1 = active, 2 = done
        Font f = state == 2 ? tagBoldFont : tagFont;
        float textW;
        float textH;
        using (var fmt = (StringFormat)StringFormat.GenericTypographic.Clone())
        {
            SizeF sz = g.MeasureString(text, f, PointF.Empty, fmt);
            textW = sz.Width;
            textH = sz.Height;
        }
        float w = (float)Math.Ceiling(textW) + 15f;
        float h = 21f;
        RectangleF r = new RectangleF(x, y, w, h);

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
            fill = Color.FromArgb(26, accentColor.R, accentColor.G, accentColor.B);
            border = accentColor;
            fg = accentColor;
        }
        else
        {
            fill = Color.Transparent;
            border = Color.FromArgb(42, 53, 66);
            fg = Color.FromArgb(100, 116, 139);
        }

        using (var path = CreateRoundedRect(r, 2f))
        {
            if (fill.A > 0)
            {
                using (var fb = new SolidBrush(fill)) g.FillPath(fb, path);
            }
            using (var bp = new Pen(border, 1f)) g.DrawPath(bp, path);
        }

        using (var tb = new SolidBrush(fg))
        using (var fmt = (StringFormat)StringFormat.GenericTypographic.Clone())
        {
            float tx = r.X + (r.Width - textW) * 0.5f;
            float ty = r.Y + (r.Height - textH) * 0.5f;
            g.DrawString(text, f, tb, tx, ty, fmt);
        }
        return w;
    }

    private void RenderRasterContent(long elapsedMs, double pct, bool ready)
    {
        using (var g = Graphics.FromImage(rasterBuffer))
        {
            g.Clear(Color.Transparent);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;

            float centerX = rasterBuffer.Width * 0.5f;

            // 1. High-DPI Direction-2 Emblem (78x78 centered at y=22)
            if (emblem != null)
            {
                g.DrawImage(emblem, new RectangleF(centerX - 39f, 22f, 78f, 78f));
            }

            // 2. Centered Title + Blinking Emerald Terminal Square Cursor (900ms step)
            using (var fmt = (StringFormat)StringFormat.GenericTypographic.Clone())
            {
                fmt.FormatFlags |= StringFormatFlags.MeasureTrailingSpaces;
                SizeF titleSz = g.MeasureString(displayTitle, titleFont, PointF.Empty, fmt);
                float cursorW = 8f;
                float cursorH = 17f;
                float gap = 7f;
                float totalW = titleSz.Width + gap + cursorW;
                float startX = centerX - totalW * 0.5f;
                float titleY = 112f;

                using (var tb = new SolidBrush(Color.FromArgb(248, 250, 252)))
                {
                    g.DrawString(displayTitle, titleFont, tb, startX, titleY, fmt);
                }

                bool cursorOn = !animate || ((elapsedMs / 450) % 2 == 0);
                int cursorAlpha = cursorOn ? 255 : 31;
                using (var cb = new SolidBrush(Color.FromArgb(cursorAlpha, accentColor.R, accentColor.G, accentColor.B)))
                {
                    g.FillRectangle(cb, startX + titleSz.Width + gap, titleY + (titleSz.Height - cursorH) * 0.5f + 1f, cursorW, cursorH);
                }
            }

            // 3. Wide-tracked Protocol Subtitle (letter-spacing: 0.16em)
            using (var sb = new SolidBrush(accentColor))
            {
                DrawTrackedCenteredText(g, protocolLine, subtitleFont, sb, centerX, 144f, 1.9f);
            }

            // 4. Scheme H CLI Self-Check Card (zero redundant progress bar)
            RectangleF cardRect = new RectangleF(CliCard.X, CliCard.Y, CliCard.Width, CliCard.Height);
            using (var cardPath = CreateRoundedRect(cardRect, 4f))
            using (var cardBg = new SolidBrush(Color.FromArgb(230, 11, 16, 21)))
            using (var cardBorder = new Pen(Color.FromArgb(97, accentColor.R, accentColor.G, accentColor.B), 1f))
            {
                g.FillPath(cardBg, cardPath);
                g.DrawPath(cardBorder, cardPath);
            }

            float innerX = CliCard.X + 12f;
            float innerRight = CliCard.Right - 12f;

            // Row 1: Vector ✳ + PRTS · BOOT.log + live percentage
            DrawAsteriskIcon(g, innerX + 5f, CliCard.Y + 17.5f, 4.4f, accentColor);
            using (var hb = new SolidBrush(accentColor))
            using (var fmt = (StringFormat)StringFormat.GenericTypographic.Clone())
            {
                g.DrawString("PRTS · BOOT.log", monoFont, hb, innerX + 14f, CliCard.Y + 10.5f, fmt);
                string pctStr = ((int)Math.Round(pct)).ToString("00") + "%";
                SizeF pctSz = g.MeasureString(pctStr, monoBoldFont, PointF.Empty, fmt);
                g.DrawString(pctStr, monoBoldFont, hb, innerRight - pctSz.Width, CliCard.Y + 10.5f, fmt);
            }

            // Row 2: Live cwd status line
            string cwd = CurrentCwdLine(elapsedMs, pct, ready);
            using (var cwdb = new SolidBrush(Color.FromArgb(203, 213, 225)))
            using (var fmt = new StringFormat(StringFormat.GenericTypographic))
            {
                fmt.Trimming = StringTrimming.EllipsisCharacter;
                fmt.FormatFlags = StringFormatFlags.NoWrap;
                g.DrawString(cwd, cwdFont, cwdb, new RectangleF(innerX, CliCard.Y + 33f, CliCard.Width - 24f, 20f), fmt);
            }

            // Row 3: 3 Scheme H stage tags
            int s0 = pct >= 35.0 ? 2 : 1;
            int s1 = pct >= 72.0 ? 2 : (pct >= 35.0 ? 1 : 0);
            int s2 = ready ? 2 : (pct >= 72.0 ? 1 : 0);
            float tx = innerX;
            float ty = CliCard.Y + 61f;
            tx += DrawTagChip(g, tx, ty, "协议校验", s0) + 6f;
            tx += DrawTagChip(g, tx, ty, "索引挂载", s1) + 6f;
            DrawTagChip(g, tx, ty, "内核就绪", s2);
        }
    }

    private static void DrawBitmapAdjusted(Graphics g, Bitmap bmp, RectangleF dest, float brightness, float alpha)
    {
        if (alpha <= 0.004f || dest.Width <= 0.5f || dest.Height <= 0.5f) return;
        float[][] matrixItems = new float[][]
        {
            new float[] { brightness, 0f, 0f, 0f, 0f },
            new float[] { 0f, brightness, 0f, 0f, 0f },
            new float[] { 0f, 0f, brightness, 0f, 0f },
            new float[] { 0f, 0f, 0f, alpha, 0f },
            new float[] { 0f, 0f, 0f, 0f, 1f },
        };
        using (var attrs = new ImageAttributes())
        {
            attrs.SetColorMatrix(new ColorMatrix(matrixItems), ColorMatrixFlag.Default, ColorAdjustType.Bitmap);
            PointF[] destPts = new PointF[]
            {
                new PointF(dest.Left, dest.Top),
                new PointF(dest.Right, dest.Top),
                new PointF(dest.Left, dest.Bottom),
            };
            g.DrawImage(bmp, destPts, new RectangleF(0, 0, bmp.Width, bmp.Height), GraphicsUnit.Pixel, attrs);
        }
    }

    private void DrawCornerCrosshairs(Graphics g, bool ready)
    {
        int w = ClientSize.Width;
        int h = ClientSize.Height;
        int[][] pts = new int[][]
        {
            new int[] { 18, 18 },
            new int[] { w - 19, 18 },
            new int[] { 18, h - 19 },
            new int[] { w - 19, h - 19 },
        };

        for (int i = 0; i < pts.Length; i++)
        {
            int kx = pts[i][0];
            int ky = pts[i][1];
            if (ready)
            {
                // Emerald phosphor glow matching CSS text-shadow: 0 0 8px rgba(0,229,153,0.9)
                using (var glowOuter = new Pen(Color.FromArgb(52, accentColor.R, accentColor.G, accentColor.B), 7f))
                using (var glowInner = new Pen(Color.FromArgb(120, accentColor.R, accentColor.G, accentColor.B), 3.5f))
                {
                    glowOuter.StartCap = LineCap.Round;
                    glowOuter.EndCap = LineCap.Round;
                    glowInner.StartCap = LineCap.Round;
                    glowInner.EndCap = LineCap.Round;
                    g.DrawLine(glowOuter, kx - 5, ky, kx + 5, ky);
                    g.DrawLine(glowOuter, kx, ky - 5, kx, ky + 5);
                    g.DrawLine(glowInner, kx - 4.5f, ky, kx + 4.5f, ky);
                    g.DrawLine(glowInner, kx, ky - 4.5f, kx, ky + 4.5f);
                }
            }
            Color stroke = ready ? accentHighlight : Color.FromArgb(199, accentColor.R, accentColor.G, accentColor.B);
            using (var pen = new Pen(stroke, 1.4f))
            {
                g.DrawLine(pen, kx - 4.5f, ky, kx + 4.5f, ky);
                g.DrawLine(pen, kx, ky - 4.5f, kx, ky + 4.5f);
            }
        }
    }

    private void DrawCrtBeam(Graphics g, long elapsedMs)
    {
        if (!animate || elapsedMs >= BeamDurationMs) return;
        float p = (float)(elapsedMs / BeamDurationMs);
        float scaleX;
        float scaleY;
        float opacity;
        if (p < 0.18f)
        {
            float u = EaseOutCubic(p / 0.18f);
            scaleX = Lerp(0.05f, 1.02f, u);
            scaleY = Lerp(0.4f, 1.0f, u);
            opacity = Lerp(0.0f, 1.0f, u);
        }
        else if (p < 0.52f)
        {
            float u = (p - 0.18f) / 0.34f;
            scaleX = Lerp(1.02f, 1.0f, u);
            scaleY = Lerp(1.0f, 18.0f, u);
            opacity = Lerp(1.0f, 0.9f, u);
        }
        else
        {
            float u = (p - 0.52f) / 0.48f;
            scaleX = 1.0f;
            scaleY = Lerp(18.0f, 28.0f, u);
            opacity = Lerp(0.9f, 0.0f, u);
        }

        if (opacity <= 0.01f) return;

        float beamW = Math.Max(12f, ClientSize.Width * scaleX);
        float beamX = (ClientSize.Width - beamW) * 0.5f;
        float centerY = ClientSize.Height * 0.5f;
        float coreH = Math.Max(2f, 3.0f * scaleY);

        // 4 concentric glow passes replicating CSS box-shadow: 0 0 18px 4px rgba(0,229,153,0.65)
        float[] heights = new float[] { coreH + 34f, coreH + 16f, coreH, Math.Max(1.5f, coreH * 0.32f) };
        float[] alphaScales = new float[] { 0.14f, 0.30f, 0.85f, 0.95f };
        bool[] whiteHot = new bool[] { false, false, true, true };

        for (int i = 0; i < heights.Length; i++)
        {
            float bh = heights[i];
            int a = (int)Math.Max(0, Math.Min(255, Math.Round(255f * opacity * alphaScales[i])));
            if (a <= 1) continue;
            RectangleF rect = new RectangleF(beamX, centerY - bh * 0.5f, beamW, bh);
            using (var lg = new LinearGradientBrush(rect, Color.Transparent, Color.Transparent, LinearGradientMode.Horizontal))
            {
                ColorBlend cb = new ColorBlend();
                cb.Positions = new float[] { 0f, 0.12f, 0.5f, 0.88f, 1f };
                Color mid = whiteHot[i] ? Color.FromArgb(Math.Min(255, a + 24), 209, 250, 229) : Color.FromArgb(a, accentColor);
                cb.Colors = new Color[]
                {
                    Color.FromArgb(0, accentColor),
                    Color.FromArgb(a, accentColor),
                    mid,
                    Color.FromArgb(a, accentColor),
                    Color.FromArgb(0, accentColor),
                };
                lg.InterpolationColors = cb;
                g.FillRectangle(lg, rect);
            }
        }
    }

    private void ComposeFullFrame(Graphics g, long elapsedMs)
    {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;

        double pct = ComputePercent(elapsedMs);
        bool ready = pct >= 99.9;

        // 1. Pure Scheme H backdrop (grid + radial phosphor bloom + 2px mint left stripe)
        g.DrawImage(backdrop, 0, 0, ClientSize.Width, ClientSize.Height);

        // 2. Render foreground into offscreen rasterBuffer & apply prtsCrtRaster vertical unfold
        RenderRasterContent(elapsedMs, pct, ready);
        float rasterScaleY = 1.0f;
        float rasterOpacity = 1.0f;
        float rasterBrightness = 1.0f;
        if (animate && elapsedMs < RasterDurationMs)
        {
            float p = (float)(elapsedMs / RasterDurationMs);
            if (p < 0.35f)
            {
                float u = p / 0.35f;
                rasterScaleY = Lerp(0.02f, 0.06f, u);
                rasterOpacity = Lerp(0.08f, 0.65f, u);
                rasterBrightness = Lerp(2.2f, 1.8f, u);
            }
            else if (p < 0.70f)
            {
                float u = EaseOutCubic((p - 0.35f) / 0.35f);
                rasterScaleY = Lerp(0.06f, 1.01f, u);
                rasterOpacity = Lerp(0.65f, 1.0f, u);
                rasterBrightness = Lerp(1.8f, 1.15f, u);
            }
            else
            {
                float u = (p - 0.70f) / 0.30f;
                rasterScaleY = Lerp(1.01f, 1.0f, u);
                rasterOpacity = 1.0f;
                rasterBrightness = Lerp(1.15f, 1.0f, u);
            }
        }

        float destH = Math.Max(4f, ClientSize.Height * rasterScaleY);
        float destY = (ClientSize.Height - destH) * 0.5f;
        RectangleF rasterDest = new RectangleF(0f, destY, ClientSize.Width, destH);
        if (rasterScaleY == 1.0f && rasterOpacity == 1.0f && rasterBrightness == 1.0f)
        {
            g.DrawImage(rasterBuffer, 0, 0);
        }
        else
        {
            DrawBitmapAdjusted(g, rasterBuffer, rasterDest, rasterBrightness, rasterOpacity);
        }

        // 3. CRT Scanlines (rgba(0,0,0,0.28) 1px every 3px)
        using (var scanBrush = new SolidBrush(Color.FromArgb(71, 0, 0, 0)))
        {
            for (int sy = 0; sy < ClientSize.Height; sy += 3)
            {
                g.FillRectangle(scanBrush, 0, sy, ClientSize.Width, 1);
            }
        }

        // 4. Four Tactical Corner Crosshairs (glow #A7F3D0 when ready)
        DrawCornerCrosshairs(g, ready);

        // 5. CRT Wake Horizontal Laser Beam
        DrawCrtBeam(g, elapsedMs);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        long elapsedMs = forcedElapsedMs.HasValue ? forcedElapsedMs.Value : clock.ElapsedMilliseconds;
        Graphics g = e.Graphics;

        if (exiting && animate && exitStartMs >= 0)
        {
            double exitAge = elapsedMs - exitStartMs;
            if (exitAge > ReadyHoldMs)
            {
                float u = (float)Math.Max(0.0, Math.Min(1.0, (exitAge - ReadyHoldMs) / ExitCollapseMs));
                float ease = u * u * u;
                using (var fg = Graphics.FromImage(frameBuffer))
                {
                    ComposeFullFrame(fg, elapsedMs);
                }
                g.Clear(Color.FromArgb(13, 18, 23));
                float sx = Lerp(1.0f, 1.04f, ease);
                float sy = Lerp(1.0f, 0.02f, ease);
                float br = Lerp(1.0f, 2.0f, ease);
                float op = Lerp(1.0f, 0.0f, ease);
                float dw = ClientSize.Width * sx;
                float dh = Math.Max(3f, ClientSize.Height * sy);
                RectangleF dest = new RectangleF((ClientSize.Width - dw) * 0.5f, (ClientSize.Height - dh) * 0.5f, dw, dh);
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                DrawBitmapAdjusted(g, frameBuffer, dest, br, op);
                // Glowing mint-white horizontal phosphor pinch line as CRT collapses shut
                if (u > 0.35f)
                {
                    float pinch = (u - 0.35f) / 0.65f;
                    int flashAlpha = (int)Math.Round(225f * (float)Math.Sin(pinch * Math.PI));
                    if (flashAlpha > 2)
                    {
                        float cy = ClientSize.Height * 0.5f;
                        float[] hs = new float[] { 16f, 6f, 2.5f };
                        float[] sc = new float[] { 0.25f, 0.65f, 1.0f };
                        for (int i = 0; i < hs.Length; i++)
                        {
                            int a = (int)Math.Max(0, Math.Min(255, Math.Round(flashAlpha * sc[i])));
                            if (a <= 1) continue;
                            RectangleF sr = new RectangleF(0, cy - hs[i] * 0.5f, ClientSize.Width, hs[i]);
                            using (var lg = new LinearGradientBrush(sr, Color.Transparent, Color.Transparent, LinearGradientMode.Horizontal))
                            {
                                ColorBlend cb = new ColorBlend();
                                cb.Positions = new float[] { 0f, 0.1f, 0.5f, 0.9f, 1f };
                                cb.Colors = new Color[]
                                {
                                    Color.FromArgb(0, accentColor),
                                    Color.FromArgb(a, accentColor),
                                    Color.FromArgb(Math.Min(255, a + 20), 209, 250, 229),
                                    Color.FromArgb(a, accentColor),
                                    Color.FromArgb(0, accentColor),
                                };
                                lg.InterpolationColors = cb;
                                g.FillRectangle(lg, sr);
                            }
                        }
                    }
                }
                return;
            }
        }

        ComposeFullFrame(g, elapsedMs);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            titleFont.Dispose();
            subtitleFont.Dispose();
            monoFont.Dispose();
            monoBoldFont.Dispose();
            cwdFont.Dispose();
            tagFont.Dispose();
            tagBoldFont.Dispose();
            if (emblem != null) emblem.Dispose();
            rasterBuffer.Dispose();
            frameBuffer.Dispose();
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
                Bitmap emblem = LoadEmblem();
                using (var splash = new StartupSplash(bitmap, emblem, title, accent, isTelemetry, launcher))
                using (var timer = new System.Windows.Forms.Timer { Interval = 16 })
                {
                    timer.Tick += delegate
                    {
                        long nowMs = splash.clock.ElapsedMilliseconds;
                        if (launcher.HasExited)
                        {
                            splash.Close();
                            return;
                        }
                        if (!splash.exiting && done.WaitOne(0))
                        {
                            if (!splash.animate)
                            {
                                splash.Close();
                                return;
                            }
                            splash.exiting = true;
                            splash.exitStartMs = nowMs;
                        }
                        if (splash.exiting && splash.exitStartMs >= 0 && (nowMs - splash.exitStartMs) >= (ReadyHoldMs + ExitCollapseMs))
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
