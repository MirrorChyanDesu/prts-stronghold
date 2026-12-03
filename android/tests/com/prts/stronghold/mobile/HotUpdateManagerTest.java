package com.prts.stronghold.mobile;

import java.io.*;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.zip.*;
import org.json.JSONArray;
import org.json.JSONObject;

public final class HotUpdateManagerTest {
    // 固定 Node crypto.sign(null, canonicalPayload, ephemeralKey) 互通向量。
    private static final String PEM = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA3l3lQcrS1P3Q+QiK7MUWCenAaY99hFL94b0RJKg3r4g=\n-----END PUBLIC KEY-----";
    private static final byte[] UI = Base64.getDecoder().decode("UEsDBBQAAAgAAAAAIQD3lpvGBwAAAAcAAAAKAAAAaW5kZXguaHRtbHVwZGF0ZWRQSwMEFAAACAAAAAAhAKrOFEgQAAAAEAAAAAwAAABwcm9kdWN0Lmpzb257ImlkIjoiZml4dHVyZSJ9UEsBAhQAFAAACAAAAAAhAPeWm8YHAAAABwAAAAoAAAAAAAAAAAAAAAAAAAAAAGluZGV4Lmh0bWxQSwECFAAUAAAIAAAAACEAqs4USBAAAAAQAAAADAAAAAAAAAAAAAAAAAAvAAAAcHJvZHVjdC5qc29uUEsFBgAAAAACAAIAcgAAAGkAAAAAAA==");
    private static final String PATCH1 = "{\"product\":\"fixture\",\"minNativeVersion\":\"2.2.3\",\"maxNativeVersion\":\"2.4.0\",\"kind\":\"ui\",\"version\":\"2.4.0-p1\",\"url\":\"https://github.com/ui\",\"size\":241,\"sha256\":\"edfd821403421f4186ff4bac4b115ae6480e1100c540e322d38d3c68449b423c\",\"signature\":\"uT0qdjTj/3m2OqEyZv7j78leqetFiwgFyUHUPay0hnuoHfyNZ73NjawgZefM6IlRtBJrSkMT4wZab2hjm0odAw==\"}";
    private static final String PATCH2 = "{\"product\":\"fixture\",\"minNativeVersion\":\"2.2.3\",\"maxNativeVersion\":\"2.4.0\",\"kind\":\"ui\",\"version\":\"2.4.0-p2\",\"url\":\"https://github.com/ui\",\"size\":241,\"sha256\":\"edfd821403421f4186ff4bac4b115ae6480e1100c540e322d38d3c68449b423c\",\"signature\":\"yyzepibqNLsVnthIwhzYXRgtWXOzXWQWqIBoxcDr0qxGJH6RjFLv1cog2Bl/5wvmYinFIza60htIPluOZd94Aw==\"}";
    private static final String DATA = "{\"product\":\"fixture\",\"minNativeVersion\":\"2.2.3\",\"maxNativeVersion\":\"2.4.0\",\"kind\":\"data\",\"version\":\"2.4.0\",\"url\":\"https://github.com/data\",\"size\":25,\"sha256\":\"1eaa680b27b46254c95f53a41947029e1d01cfd3591aa2ca5a32d46c08b5c7a5\",\"signature\":\"0tq2oKzDrgknKZXtrZM5OK4+STLXCMj+RW1DOzMOQ2G8nFGKRjMsfNT242mz3F8Y1PDobsdqTb6+kwp9JxtpCg==\"}";
    private static int checks;
    private static void check(boolean value, String label) {
        if (!value) throw new AssertionError(label);
        checks++;
    }
    private static byte[] hex(String s) {
        byte[] bytes = new byte[s.length()/2];
        for (int i=0; i<bytes.length; i++) bytes[i] = (byte)Integer.parseInt(s.substring(2*i, 2*i+2), 16);
        return bytes;
    }
    private static byte[] utf(String s) { return s.getBytes(StandardCharsets.UTF_8); }
    private static void signatures() throws Exception {
        byte[] key = hex("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a");
        byte[] signature = hex("e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155"
            + "5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b");
        check(Ed25519Verify.verify(new byte[0], signature, key), "RFC 8032 test 1");
        check(!Ed25519Verify.verify(utf("changed"), signature, key), "changed payload");
        check(!Ed25519Verify.verify(new byte[0], new byte[63], key), "signature length");
        byte[] bad = signature.clone();
        Arrays.fill(bad, 32, 64, (byte)255);
        check(!Ed25519Verify.verify(new byte[0], bad, key), "noncanonical S");
        Arrays.fill(bad, 0, 32, (byte)255);
        System.arraycopy(signature, 32, bad, 32, 32);
        check(!Ed25519Verify.verify(new byte[0], bad, key), "noncanonical R");
        check(!Ed25519Verify.verify(new byte[0], signature, Arrays.copyOf(bad, 32)), "noncanonical A");
        String desktop = new String(Files.readAllBytes(new File("electron/hot-update-pubkey.cjs").toPath()), StandardCharsets.UTF_8);
        check(desktop.contains(HotUpdateManager.PUBLIC_KEY_PEM.replace("\n", "\\n")) && desktop.contains(HotUpdateManager.KEY_ID), "packaged key");
    }

    private static final class Fixture {
        final File root;
        final JSONObject manifest;
        byte[] ui = UI;
        int reloads;
        Fixture(File root) throws Exception {
            this.root = root;
            manifest = new JSONObject().put("schemaVersion", 1).put("product", "fixture").put("platform", "android")
                .put("native", new JSONObject().put("version", "2.5.0").put("downloadUrl", "https://github.com/apk"))
                .put("data", new JSONObject(DATA)).put("ui", new JSONObject(PATCH1));
        }
        HotUpdateManager start(String nativeVersion) {
            return new HotUpdateManager(root, "fixture", nativeVersion, "https://api.arknightsprts.ggff.net/v1/manifest.json", PEM,
                (url, limit, progress) -> {
                    if (url.endsWith("?product=fixture&platform=android&native=" + nativeVersion)) return utf(manifest.toString());
                    if (url.equals("https://github.com/data")) return utf("{\"announcement\":\"notice\"}");
                    if (url.equals("https://github.com/ui")) { progress.bytes(ui.length); return ui; }
                    throw new IOException("Unexpected test URL");
                }, () -> reloads++);
        }
    }
    private static JSONObject state(HotUpdateManager m) throws Exception { return new JSONObject(m.getStateJson()); }
    private static JSONObject settled(HotUpdateManager m) throws Exception {
        for (int i=0; i<1000; i++) {
            JSONObject state = state(m);
            if (!Arrays.asList("checking", "downloading").contains(state.getString("status"))) return state;
            Thread.sleep(10);
        }
        throw new AssertionError("background operation timed out");
    }
    private static void stage(HotUpdateManager m) throws Exception {
        m.checkForUpdates();
        check(settled(m).optJSONObject("availableUi") != null, "signed UI offered");
        m.downloadAndStageUi();
        check("ready-to-restart".equals(settled(m).getString("status")), "verified slot staged");
    }
    private static void explicitNullManifestFields(File root) throws Exception {
        Fixture f = new Fixture(root);
        f.manifest.getJSONObject("ui").put("maxNativeVersion", JSONObject.NULL)
            .put("kind", JSONObject.NULL).put("keyId", JSONObject.NULL);
        HotUpdateManager m = f.start("2.4.0");
        m.checkForUpdates();
        JSONObject offered = settled(m).optJSONObject("availableUi");
        check(offered != null && "2.4.0-p1".equals(offered.getString("version")), "signed UI offered with explicit null fields");
    }
    private static void slots(File root) throws Exception {
        Fixture f = new Fixture(root);
        HotUpdateManager m = f.start("2.2.0");
        m.checkForUpdates();
        JSONObject old = settled(m);
        check(old.isNull("availableUi") && !old.isNull("nativeUpdate") && old.isNull("announcement"), "native below min");
        m = f.start("2.4.1");
        m.checkForUpdates();
        check(settled(m).isNull("availableUi"), "native above max");
        m = f.start("2.2.3");
        stage(m);
        check("notice".equals(state(m).getString("announcement")), "signed data applied");
        check("builtin".equals(state(m).getString("activeKind")), "staging preserves active UI");
        m.applyPendingAndReload();
        check("pending".equals(state(m).getString("activeKind")) && f.reloads == 1, "pending reload");
        try (InputStream in = m.openUiAsset("index.html", n -> { throw new AssertionError(n); })) {
            check(in.read() == 'u', "slot overrides builtin");
        }
        try (InputStream in = m.openUiAsset("assets/font", n -> new ByteArrayInputStream(utf(n)))) {
            check(in.read() == 'a', "missing asset falls back");
        }
        m.confirmHealthy(null);
        check("pending".equals(state(m).getString("activeKind")), "stale builtin page cannot promote a pending slot");
        m.confirmHealthy(m.currentSlot());
        check("stable".equals(state(m).getString("activeKind")), "healthy promotion");
        f.manifest.put("ui", new JSONObject(PATCH2));
        stage(m);
        m.applyPendingAndReload();
        m.handleRendererCrash();
        check("stable".equals(state(m).getString("activeKind")) && "2.4.0-p1".equals(state(m).getString("uiVersion")), "crash restores prior stable");
        stage(m);
        check("pending".equals(state(f.start("2.2.3")).getString("activeKind")), "first unconfirmed boot");
        check("pending".equals(state(f.start("2.2.3")).getString("activeKind")), "second unconfirmed boot");
        JSONObject recovered = state(f.start("2.2.3"));
        check("stable".equals(recovered.getString("activeKind")) && "startup-failure-limit".equals(recovered.getString("lastRollbackReason")), "startup recovery");
        m = f.start("2.4.0");
        check("builtin".equals(state(m).getString("activeKind")) && "notice".equals(state(m).getString("announcement")), "APK upgrade invalidates UI, keeps compatible data");
        m.checkForUpdates();
        settled(m);
        f.ui = UI.clone(); f.ui[0] ^= 1;
        m.downloadAndStageUi();
        check("error".equals(settled(m).getString("status")) && state(m).isNull("stagedUiVersion"), "modified bytes rejected");
        f.manifest.getJSONObject("ui").put("signature", new JSONObject(DATA).getString("signature"));
        m.checkForUpdates();
        check(settled(m).isNull("availableUi"), "incorrect signature rejected");
    }
    private static void watchdog(File root) throws Exception {
        Fixture f = new Fixture(root);
        HotUpdateManager m = f.start("2.4.0");
        stage(m);
        m.applyPendingAndReload();
        long deadline = System.nanoTime() + 20_000_000_000L;
        while ("pending".equals(state(m).getString("activeKind")) && System.nanoTime() < deadline) Thread.sleep(100);
        check("builtin".equals(state(m).getString("activeKind")) && f.reloads == 2
            && "watchdog-timeout".equals(state(m).getString("lastRollbackReason")), "unhealthy page times out and reloads");
        stage(m);
        m.applyPendingAndReload();
        m.confirmHealthy();
        m.rollbackToBuiltin();
        check("builtin".equals(state(m).getString("activeKind"))
            && "manual-rollback".equals(state(m).getString("lastRollbackReason")), "manual return to builtin");
    }
    private static byte[] zip(String... names) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipOutputStream z = new ZipOutputStream(out)) {
            for (String name : names) {
                z.putNextEntry(new ZipEntry(name)); z.write(utf("content")); z.closeEntry();
            }
        }
        return out.toByteArray();
    }
    private static void archives(File root) throws Exception {
        String[][] invalid = {{"../x"}, {"/x"}, {"a\\b"}, {"a//b"}, {"NUL.txt"}, {"dir/\u0001x"},
            {"dir/a", "dir/A"}, {"A/a", "a/b"}};
        int i = 0;
        for (String[] names : invalid) {
            try { HotUpdateFiles.extract(zip(names), new File(root, "zip" + i++)); throw new AssertionError(Arrays.toString(names)); }
            catch (IOException expected) { checks++; }
        }
        String[] many = new String[501];
        for (int j=0; j<many.length; j++) many[j] = "file" + j;
        try { HotUpdateFiles.extract(zip(many), new File(root, "many")); throw new AssertionError("file limit"); }
        catch (IOException expected) { checks++; }
        HotUpdateManager manager = new Fixture(root).start("2.2.3");
        try { manager.extractSafeZip(zip("index.html", "product.json"), new File(root, "bad-product")); throw new AssertionError("invalid product"); }
        catch (IOException expected) { checks++; }
        try { manager.extractSafeZip(zip("product.json"), new File(root, "missing-html")); throw new AssertionError("missing entry"); }
        catch (IOException expected) { checks++; }
        check(HotUpdateFiles.allowed("https://github.com/file") && !HotUpdateFiles.allowed("https://user@github.com/file")
            && !HotUpdateFiles.allowed("http://github.com/file") && !HotUpdateFiles.allowed("https://github.com.example/file"), "HTTPS allowlist");
        check(HotUpdateFiles.allowed("https://api.prts325.top/v1/manifest.json")
            && HotUpdateFiles.allowed("https://cdn.prts325.top/releases/ui.zip"), "prts325.top allowlist");
        check(HotUpdateFiles.allowed("https://prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com/releases/hot-300-p4/ui.zip")
            && !HotUpdateFiles.allowed("https://evil-bucket.oss-cn-hangzhou.aliyuncs.com/releases/hot-300-p4/ui.zip")
            && !HotUpdateFiles.allowed("http://prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com/releases/hot-300-p4/ui.zip"),
            "exact Aliyun OSS host allowlist");
        check(HotUpdateFiles.buildCandidateUrls("https://api.prts325.top/v1/manifest.json?product=stronghold")
            .equals(Arrays.asList(
                "https://api.prts325.top/v1/manifest.json?product=stronghold",
                "https://api.arknightsprts.ggff.net/v1/manifest.json?product=stronghold"
            )), "api.prts325.top candidate fallback");
        check(HotUpdateFiles.buildCandidateUrls("https://cdn.arknightsprts.ggff.net/releases/ui.zip")
            .equals(Arrays.asList(
                "https://api.prts325.top/releases/ui.zip",
                "https://api.arknightsprts.ggff.net/releases/ui.zip",
                "https://cdn.arknightsprts.ggff.net/releases/ui.zip"
            )), "cdn candidate fallback");
    }
    private static void downloadRetries() throws Exception {
        List<Integer> progressEvents = new ArrayList<>();
        HotUpdateFiles.Progress progress = progressEvents::add;
        AtomicInteger transientAttempts = new AtomicInteger();
        byte[] ok = HotUpdateFiles.downloadWithRetry(() -> {
            if (transientAttempts.incrementAndGet() == 1) {
                progress.bytes(128);
                throw new SocketTimeoutException("read timed out");
            }
            progress.bytes(2);
            return utf("ok");
        }, 2, 1L, progress);
        check(transientAttempts.get() == 2 && Arrays.equals(ok, utf("ok")), "retry succeeds after transient timeout");
        check(progressEvents.equals(Arrays.asList(128, 0, 2)), "progress resets to 0 before retry");

        AtomicInteger nonRetryableAttempts = new AtomicInteger();
        try {
            HotUpdateFiles.downloadWithRetry(() -> {
                nonRetryableAttempts.incrementAndGet();
                throw new HotUpdateFiles.NonRetryableException("下载超过大小限制");
            }, 2, 1L, null);
            throw new AssertionError("non-retryable error should fail immediately");
        } catch (HotUpdateFiles.NonRetryableException expected) {
            check(nonRetryableAttempts.get() == 1 && "下载超过大小限制".equals(expected.getMessage()),
                "non-retryable error does not retry");
        }

        AtomicInteger exhaustedAttempts = new AtomicInteger();
        try {
            HotUpdateFiles.downloadWithRetry(() -> {
                exhaustedAttempts.incrementAndGet();
                throw new SocketTimeoutException("connect timed out");
            }, 2, 1L, null);
            throw new AssertionError("exhausted retries should throw");
        } catch (SocketTimeoutException expected) {
            check(exhaustedAttempts.get() == 2, "exhausted retries stop at maxAttempts");
        }

        AtomicInteger interruptedAttempts = new AtomicInteger();
        Thread.currentThread().interrupt();
        try {
            HotUpdateFiles.downloadWithRetry(() -> {
                interruptedAttempts.incrementAndGet();
                throw new SocketTimeoutException("timeout");
            }, 2, 10L, null);
            throw new AssertionError("interrupted backoff should throw");
        } catch (IOException expected) {
            check(interruptedAttempts.get() == 1 && Thread.interrupted() && "下载已中断".equals(expected.getMessage()),
                "interrupted backoff preserves interrupt flag");
        }
    }
    private static void mirrorUrlsFallbackAndValidation(File root) throws Exception {
        String ossMirror = "https://prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com/releases/p1/ui.zip";

        // 1. HotUpdateManager 优先从 mirrorUrls 下载并通过 SHA-256 校验
        List<String> mirrorHitUrls = new ArrayList<>();
        JSONObject mirrorManifest = new JSONObject()
            .put("schemaVersion", 1).put("product", "fixture").put("platform", "android")
            .put("ui", new JSONObject(PATCH1).put("mirrorUrls", new JSONArray(Collections.singletonList(ossMirror))));
        HotUpdateManager mirrorFirst = new HotUpdateManager(new File(root, "mirror-ok"), "fixture", "2.4.0",
            "https://api.prts325.top/v1/manifest.json", PEM,
            (url, limit, progress) -> {
                if (url.contains("/v1/manifest.json")) return utf(mirrorManifest.toString());
                mirrorHitUrls.add(url);
                if (ossMirror.equals(url)) {
                    if (progress != null) progress.bytes(UI.length);
                    return UI;
                }
                throw new AssertionError("Should not fall back when mirror succeeds: " + url);
            }, () -> {});
        stage(mirrorFirst);
        check(mirrorHitUrls.equals(Collections.singletonList(ossMirror)), "mirrorUrls used before primary url");

        // 2. mirrorUrls 返回 HTTP 403（一键熔断）自动平滑回退主 url 成功
        List<String> fuseUrls = new ArrayList<>();
        HotUpdateManager fuseFallback = new HotUpdateManager(new File(root, "mirror-403"), "fixture", "2.4.0",
            "https://api.prts325.top/v1/manifest.json", PEM,
            (url, limit, progress) -> {
                if (url.contains("/v1/manifest.json")) return utf(mirrorManifest.toString());
                fuseUrls.add(url);
                if (ossMirror.equals(url)) throw new HotUpdateFiles.NonRetryableException("更新请求失败 (HTTP 403)");
                if ("https://github.com/ui".equals(url)) {
                    if (progress != null) progress.bytes(UI.length);
                    return UI;
                }
                throw new IOException("Unexpected URL: " + url);
            }, () -> {});
        stage(fuseFallback);
        check(fuseUrls.equals(Arrays.asList(ossMirror, "https://github.com/ui")), "403 mirror fuse falls back to primary url");

        // 3. mirrorUrls 超时失败时重置进度并回退主 url 成功
        List<String> timeoutUrls = new ArrayList<>();
        List<Integer> progressTicks = new ArrayList<>();
        HotUpdateManager timeoutFallback = new HotUpdateManager(new File(root, "mirror-timeout"), "fixture", "2.4.0",
            "https://api.prts325.top/v1/manifest.json", PEM,
            (url, limit, progress) -> {
                if (url.contains("/v1/manifest.json")) return utf(mirrorManifest.toString());
                timeoutUrls.add(url);
                if (ossMirror.equals(url)) {
                    if (progress != null) {
                        progress.bytes(64);
                        progressTicks.add(64);
                    }
                    throw new SocketTimeoutException("read timed out");
                }
                if ("https://github.com/ui".equals(url)) {
                    if (progress != null) {
                        progress.bytes(0);
                        progress.bytes(UI.length);
                        progressTicks.add(UI.length);
                    }
                    return UI;
                }
                throw new IOException("Unexpected URL: " + url);
            }, () -> {});
        stage(timeoutFallback);
        check(timeoutUrls.equals(Arrays.asList(ossMirror, "https://github.com/ui")), "timeout on mirror falls back to primary url");
        check(progressTicks.equals(Arrays.asList(64, UI.length)), "fallback completes full UI payload");

        // 4. 非法域名或非数组类型的 mirrorUrls 会被 valid() 拒绝
        Object[] badMirrors = new Object[] {
            new JSONArray(Collections.singletonList("https://evil-bucket.oss-cn-hangzhou.aliyuncs.com/ui.zip")),
            ossMirror,
            new JSONArray(),
            new JSONArray(Arrays.asList(ossMirror, ossMirror, ossMirror, ossMirror, ossMirror)),
            new JSONArray(Collections.singletonList(123)),
        };
        for (int idx = 0; idx < badMirrors.length; idx++) {
            JSONObject invalidManifest = new JSONObject()
                .put("schemaVersion", 1).put("product", "fixture").put("platform", "android")
                .put("ui", new JSONObject(PATCH1).put("mirrorUrls", badMirrors[idx]));
            HotUpdateManager invalidMgr = new HotUpdateManager(new File(root, "mirror-bad-" + idx), "fixture", "2.4.0",
                "https://api.prts325.top/v1/manifest.json", PEM,
                (url, limit, progress) -> utf(invalidManifest.toString()), () -> {});
            invalidMgr.checkForUpdates();
            check(settled(invalidMgr).isNull("availableUi"), "invalid mirrorUrls rejected #" + idx);
        }
    }

    public static void main(String[] args) throws Exception {
        File root = Files.createTempDirectory("hot-update-tests-").toFile();
        try {
            signatures();
            downloadRetries();
            explicitNullManifestFields(new File(root, "explicit-null"));
            mirrorUrlsFallbackAndValidation(new File(root, "mirrors"));
            check(HotUpdateManager.compareVersions("2.4.0", "2.2.3") > 0 && HotUpdateManager.compareVersions("2.2.3", "2.2.0") > 0, "rollout ordering");
            check(HotUpdateManager.compareVersions("2.4.0-p10", "2.4.0-p2") > 0 && HotUpdateManager.compareVersions("2.4.0-p0", "2.4.0") > 0, "patch ordering");
            watchdog(new File(root, "watchdog"));
            slots(new File(root, "ab"));
            archives(root);
            System.out.println("HotUpdateManager: " + checks + " checks passed");
        } finally { HotUpdateFiles.removeSlot(root); }
    }
}
