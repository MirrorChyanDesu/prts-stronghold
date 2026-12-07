package com.prts.stronghold.mobile;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.*;
import java.math.BigInteger;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.*;

final class HotUpdateManager {
    static final String KEY_ID = "prts-hot-2026-v2";
    static final String PUBLIC_KEY_PEM = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAitlQijKZkVH6SkXF7dcoIluxBMcbRNVvsr+9bnH5px0=\n-----END PUBLIC KEY-----";
    private static final String MANIFEST = "https://api.prts325.top/v1/manifest.json";
    private static final Pattern VERSION = Pattern.compile("(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(?:-p(0|[1-9][0-9]*))?");
    private static HotUpdateManager instance;
    interface Fetch { byte[] get(String url, int limit, HotUpdateFiles.Progress progress) throws IOException; }
    interface Assets { InputStream open(String name) throws IOException; }
    private final File slots, dataDir, stateFile;
    private final String product, nativeVersion, manifest;
    private final byte[] publicKey;
    private final Fetch fetch;
    private final Runnable reload;
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "ui-health"); t.setDaemon(true); return t;
    });
    private ScheduledFuture<?> watchdog;
    private JSONObject saved, data, availableUi, nativeUpdate;
    private String kind = "builtin", status = "idle", error, lastChecked;
    private File uiRoot;
    private volatile int progress;
    private boolean busy;
    private int generation;

    static synchronized HotUpdateManager getInstance(Context ctx) {
        if (instance == null) {
            Context app = ctx.getApplicationContext();
            try {
                String version = app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionName;
                instance = new HotUpdateManager(app.getFilesDir(), app.getString(R.string.product_id), version,
                    MANIFEST, PUBLIC_KEY_PEM, HotUpdateFiles::download, GuideWebView::reloadActive);
            } catch (PackageManager.NameNotFoundException impossible) { throw new IllegalStateException(impossible); }
        }
        return instance;
    }

    HotUpdateManager(File files, String product, String nativeVersion, String manifest, String pem, Fetch fetch, Runnable reload) {
        this.product = product; this.nativeVersion = nativeVersion; this.manifest = manifest;
        this.publicKey = Ed25519Verify.parseSpkiPublicKeyPem(pem); this.fetch = fetch; this.reload = reload;
        File root = new File(files, "hot-update");
        slots = new File(root, "slots"); dataDir = new File(root, "data"); stateFile = new File(root, "state.json");
        saved = read(stateFile);
        if (saved == null) saved = new JSONObject();
        try {
            JSONObject next = copySaved();
            for (String name : Arrays.asList("pendingUi", "activeUi", "previousUi")) {
                if (next.has(name) && slot(next.optJSONObject(name)) == null) next.remove(name);
            }
            JSONObject pending = next.optJSONObject("pendingUi");
            if (pending != null && pending.optInt("failures") >= 2) {
                next.remove("pendingUi");
                next.put("lastRollbackReason", "startup-failure-limit");
            }
            if (!next.toString().equals(saved.toString())) save(next);
            selectStable();
            if (saved.has("pendingUi")) activatePending();
            cleanSlots();
            JSONObject entry = saved.optJSONObject("activeData");
            if (entry != null && product.equals(entry.optString("product")) && compatible(entry)
                && VERSION.matcher(entry.optString("version")).matches())
                data = read(new File(dataDir, entry.getString("version") + ".json"));
        } catch (Exception e) { fail(e); }
    }

    static int compareVersions(String a, String b) {
        Matcher l = VERSION.matcher(a), r = VERSION.matcher(b);
        if (!l.matches() || !r.matches()) throw new IllegalArgumentException("无效的版本号");
        for (int i = 1; i <= 4; i++) {
            BigInteger left = new BigInteger(l.group(i) == null ? "-1" : l.group(i));
            BigInteger right = new BigInteger(r.group(i) == null ? "-1" : r.group(i));
            int c = left.compareTo(right);
            if (c != 0) return c;
        }
        return 0;
    }
    private static String optStr(JSONObject o, String key, String fallback) {
        return o == null || o.isNull(key) ? fallback : o.optString(key, fallback);
    }
    private boolean compatible(JSONObject entry) {
        String maxVersion = optStr(entry, "maxNativeVersion", "");
        return compareVersions(nativeVersion, optStr(entry, "minNativeVersion", "")) >= 0
            && (maxVersion.isEmpty() || compareVersions(nativeVersion, maxVersion) <= 0);
    }
    private static JSONObject read(File file) {
        try { return json(Files.readAllBytes(file.toPath())); } catch (Exception e) { return null; }
    }
    private static JSONObject json(byte[] bytes) throws JSONException {
        return new JSONObject(new String(bytes, StandardCharsets.UTF_8));
    }
    private JSONObject copySaved() throws JSONException { return new JSONObject(saved.toString()); }
    private void save(JSONObject next) throws IOException {
        HotUpdateFiles.atomicWrite(stateFile, next.toString().getBytes(StandardCharsets.UTF_8));
        saved = next;
    }
    private boolean matchesProduct(File root) {
        JSONObject metadata = read(new File(root, "product.json"));
        return new File(root, "index.html").isFile() && metadata != null && product.equals(metadata.opt("id"));
    }
    private File slot(JSONObject entry) {
        if (entry == null || !nativeVersion.equals(entry.optString("nativeVersion"))) return null;
        String version = entry.optString("version"), name = entry.optString("slotDir");
        if (!VERSION.matcher(version).matches() || !name.startsWith("ui-" + version + "-") || name.contains("/")) return null;
        try {
            File file = HotUpdateFiles.child(slots, name);
            return matchesProduct(file) ? file : null;
        } catch (IOException ignored) { return null; }
    }
    void extractSafeZip(byte[] bytes, File dest) throws IOException {
        HotUpdateFiles.extract(bytes, dest);
        if (!matchesProduct(dest)) throw new IOException("补丁产品或入口不匹配");
    }

    private void cleanSlots() {
        Set<String> keep = new HashSet<>();
        for (String key : Arrays.asList("pendingUi", "activeUi", "previousUi")) {
            JSONObject entry = saved.optJSONObject(key);
            if (entry != null) keep.add(entry.optString("slotDir"));
        }
        File[] files = slots.listFiles();
        if (files != null) for (File f : files)
            if (f.getName().startsWith("ui-") && !keep.contains(f.getName())) HotUpdateFiles.removeSlot(f);
    }
    private void selectStable() {
        uiRoot = slot(saved.optJSONObject("activeUi"));
        kind = uiRoot == null ? "builtin" : "stable";
    }
    private String uiVersion() {
        if (uiRoot == null) return nativeVersion;
        return saved.optJSONObject("pending".equals(kind) ? "pendingUi" : "activeUi").optString("version");
    }
    private void activatePending() throws Exception {
        JSONObject next = copySaved(), entry = next.getJSONObject("pendingUi");
        File root = slot(entry);
        if (root == null) throw new IOException("暂存补丁已失效");
        entry.put("failures", entry.optInt("failures") + 1);
        save(next);
        kind = "pending"; uiRoot = root; status = "idle";
        watchdog = timer.schedule(() -> rollbackPending("watchdog-timeout"), 15, TimeUnit.SECONDS);
    }
    synchronized void applyPendingAndReload() {
        if (busy || "pending".equals(kind) || !saved.has("pendingUi")) return;
        try { activatePending(); reload.run(); } catch (Exception e) { fail(e); }
    }
    synchronized void confirmHealthy() {
        if (!"pending".equals(kind)) return;
        try {
            JSONObject next = copySaved(), entry = next.getJSONObject("pendingUi");
            next.put("previousUi", next.optJSONObject("activeUi"));
            next.put("activeUi", entry.put("failures", 0).put("status", "stable"));
            next.remove("pendingUi");
            save(next); watchdog.cancel(false); kind = "stable"; cleanSlots();
        } catch (Exception e) { fail(e); }
    }
    synchronized File currentSlot() { return uiRoot; }
    synchronized void confirmHealthy(File documentSlot) {
        if (uiRoot != null && uiRoot.equals(documentSlot)) confirmHealthy();
    }
    synchronized void handleRendererCrash() { rollbackPending("renderer-gone"); }
    private synchronized void rollbackPending(String reason) {
        if ("pending".equals(kind)) rollback(reason, false);
    }
    synchronized void rollbackToPrevious() {
        JSONObject prev = saved.optJSONObject("previousUi");
        if (slot(prev) == null) {
            rollbackToBuiltin();
            return;
        }
        try {
            JSONObject next = copySaved();
            next.remove("pendingUi");
            JSONObject restored = new JSONObject(prev.toString()).put("failures", 0).put("status", "stable");
            next.put("activeUi", restored);
            next.remove("previousUi");
            save(next.put("lastRollbackReason", "manual-rollback-previous"));
            generation++;
            if (watchdog != null) watchdog.cancel(false);
            selectStable(); status = "idle"; error = null; cleanSlots(); reload.run();
        } catch (Exception e) { fail(e); }
    }
    synchronized void rollbackToBuiltin() { rollback("manual-rollback", true); }
    private void rollback(String reason, boolean builtin) {
        try {
            JSONObject next = copySaved();
            next.remove("pendingUi");
            if (builtin) { next.remove("activeUi"); next.remove("previousUi"); }
            save(next.put("lastRollbackReason", reason));
            generation++;
            if (watchdog != null) watchdog.cancel(false);
            selectStable(); status = "idle"; error = null; cleanSlots(); reload.run();
        } catch (Exception e) { fail(e); }
    }

    InputStream openUiAsset(Context ctx, String name) throws IOException {
        return openUiAsset(name, ctx.getAssets()::open);
    }
    synchronized InputStream openUiAsset(String name, Assets builtin) throws IOException {
        if (uiRoot == null) return builtin.open(name);
        File file = HotUpdateFiles.child(uiRoot, name);
        if (file.isFile()) return new FileInputStream(file);
        return builtin.open(name);
    }

    synchronized String getStateJson() {
        try {
            JSONObject o = new JSONObject();
            o.put("nativeVersion", nativeVersion).put("uiVersion", uiVersion()).put("activeKind", kind)
                .put("status", status).put("downloadProgress", progress);
            nullable(o, "error", error); nullable(o, "lastCheckedAt", lastChecked);
            nullable(o, "availableUi", availableUi); nullable(o, "nativeUpdate", nativeUpdate);
            nullable(o, "lastRollbackReason", saved.opt("lastRollbackReason"));
            JSONObject pending = saved.optJSONObject("pendingUi");
            nullable(o, "stagedUiVersion", pending == null ? null : pending.opt("version"));
            JSONObject prev = saved.optJSONObject("previousUi");
            nullable(o, "previousUiVersion", slot(prev) == null ? null : prev.opt("version"));
            nullable(o, "activeData", data); nullable(o, "announcement", data == null ? null : data.opt("announcement"));
            return o.toString();
        } catch (JSONException impossible) { throw new IllegalStateException(impossible); }
    }
    private static void nullable(JSONObject obj, String key, Object value) throws JSONException {
        obj.put(key, value == null ? JSONObject.NULL : value);
    }
    private void fail(Exception e) { error = e.getMessage() == null ? e.toString() : e.getMessage(); status = "error"; }

    private boolean valid(JSONObject e, String type) {
        try {
            if (e == null || !product.equals(e.opt("product")) || !type.equals(optStr(e, "kind", type))
                || !KEY_ID.equals(optStr(e, "keyId", KEY_ID)) || !compatible(e)
                || !VERSION.matcher(e.getString("version")).matches() || !HotUpdateFiles.allowed(e.getString("url"))) return false;
            if (e.has("mirrorUrls") && !e.isNull("mirrorUrls")) {
                Object rawMirrors = e.get("mirrorUrls");
                if (!(rawMirrors instanceof JSONArray)) return false;
                JSONArray mirrors = (JSONArray) rawMirrors;
                if (mirrors.length() == 0 || mirrors.length() > 4) return false;
                for (int i = 0; i < mirrors.length(); i++) {
                    Object item = mirrors.get(i);
                    if (!(item instanceof String) || ((String) item).isEmpty() || !HotUpdateFiles.allowed((String) item)) {
                        return false;
                    }
                }
            }
            Object rawSize = e.get("size");
            long size = e.getLong("size");
            String hash = e.getString("sha256").toLowerCase(Locale.ROOT);
            if (!(rawSize instanceof Number) || ((Number)rawSize).doubleValue() != size || size <= 0
                || size > HotUpdateFiles.LIMIT || !hash.matches("[0-9a-f]{64}")) return false;
            String payload = String.join("\n", "prts-hot-update-v1", type, product, e.getString("version"),
                e.getString("minNativeVersion"), hash, Long.toString(size));
            String encoded = e.getString("signature");
            byte[] signature = Base64.getDecoder().decode(encoded);
            return Base64.getEncoder().encodeToString(signature).equals(encoded)
                && Ed25519Verify.verify(payload.getBytes(StandardCharsets.UTF_8), signature, publicKey);
        } catch (Exception invalid) { return false; }
    }
    private static boolean shouldFallbackCandidate(IOException error) {
        if (Thread.currentThread().isInterrupted()) return false;
        String message = error.getMessage();
        return message == null || (!message.contains("下载超过大小限制") && !message.contains("下载已中断"));
    }
    private byte[] payload(JSONObject entry, HotUpdateFiles.Progress onProgress) throws Exception {
        int size = entry.getInt("size");
        Set<String> seen = new LinkedHashSet<>();
        JSONArray mirrors = entry.optJSONArray("mirrorUrls");
        if (mirrors != null) {
            for (int i = 0; i < mirrors.length(); i++) {
                Object item = mirrors.opt(i);
                if (item instanceof String) {
                    String candidate = (String) item;
                    if (!candidate.isEmpty() && HotUpdateFiles.allowed(candidate)) seen.add(candidate);
                }
            }
        }
        seen.add(entry.getString("url"));
        List<String> candidates = new ArrayList<>(seen);
        byte[] bytes = null;
        IOException lastError = null;
        for (int i = 0; i < candidates.size(); i++) {
            if (i > 0 && onProgress != null) onProgress.bytes(0);
            try {
                bytes = fetch.get(candidates.get(i), size, onProgress);
                break;
            } catch (IOException e) {
                lastError = e;
                if (i + 1 >= candidates.size() || !shouldFallbackCandidate(e)) throw e;
            }
        }
        if (bytes == null) throw lastError != null ? lastError : new IOException("下载失败");
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
        String hex = String.format(Locale.ROOT, "%064x", new BigInteger(1, digest));
        if (bytes.length != size || !hex.equalsIgnoreCase(entry.getString("sha256"))) throw new IOException("补丁大小或 SHA-256 不匹配");
        return bytes;
    }
    private interface Operation { void run(int ticket) throws Exception; }
    private synchronized void start(String state, Operation operation) {
        if (busy) return;
        busy = true; status = state; error = null; progress = 0;
        int ticket = generation;
        new Thread(() -> {
            try { operation.run(ticket); }
            catch (Exception e) { synchronized (this) { if (ticket == generation) fail(e); } }
            finally { synchronized (this) { busy = false; } }
        }, "hot-update").start();
    }
    void checkForUpdates() { checkForUpdates(false); }
    void checkForUpdates(boolean manual) { start("checking", ticket -> check(ticket, manual)); }

    private void check(int ticket, boolean manual) throws Exception {
        String url = manifest + "?product=" + URLEncoder.encode(product, "UTF-8") + "&platform=android&native=" + URLEncoder.encode(nativeVersion, "UTF-8")
            + (manual ? "&_t=" + System.currentTimeMillis() : "");
        JSONObject m = json(fetch.get(url, 1024 * 1024, null));
        if (m.optInt("schemaVersion") != 1 || !product.equals(m.opt("product")) || !"android".equals(m.opt("platform")))
            throw new IOException("更新清单与当前产品不匹配");
        JSONObject ui = m.optJSONObject("ui"), apk = m.optJSONObject("native"), info = m.optJSONObject("data");
        boolean hasUi = valid(ui, "ui"), hasData = valid(info, "data");
        synchronized (this) {
            if (generation != ticket) return;
            JSONObject staged = saved.optJSONObject("pendingUi");
            String version = uiVersion();
            if (staged != null && compareVersions(staged.getString("version"), version) > 0) version = staged.getString("version");
            availableUi = hasUi && compareVersions(ui.getString("version"), version) > 0 ? ui : null;
            nativeUpdate = null;
            String apkVersion = optStr(apk, "version", "");
            String minUiNative = optStr(ui, "minNativeVersion", "");
            if (apk != null && product.equals(optStr(apk, "product", product)) && HotUpdateFiles.allowed(optStr(apk, "downloadUrl", ""))
                && VERSION.matcher(apkVersion).matches() && (compareVersions(apkVersion, nativeVersion) > 0
                || (VERSION.matcher(minUiNative).matches() && compareVersions(nativeVersion, minUiNative) < 0))) nativeUpdate = apk;
            lastChecked = Instant.now().toString();
            JSONObject activeData = saved.optJSONObject("activeData");
            hasData = hasData && (data == null || activeData == null || compareVersions(info.getString("version"), activeData.getString("version")) > 0);
        }
        JSONObject value = hasData ? json(payload(info, null)) : null;
        synchronized (this) {
            if (generation != ticket) return;
            if (value != null) {
                value.put("version", info.getString("version"));
                HotUpdateFiles.atomicWrite(new File(dataDir, info.getString("version") + ".json"), value.toString().getBytes(StandardCharsets.UTF_8));
                save(copySaved().put("activeData", info)); data = value;
            }
            status = saved.has("pendingUi") && !"pending".equals(kind) ? "ready-to-restart"
                : availableUi != null || nativeUpdate != null ? "available" : "up-to-date";
        }
    }

    synchronized void downloadAndStageUi() {
        final JSONObject entry = availableUi;
        if (entry == null || "pending".equals(kind)) return;
        start("downloading", ticket -> {
            int size = entry.getInt("size");
            byte[] bytes = payload(entry, count -> progress = (int)(100L * count / size));
            Files.createDirectories(slots.toPath());
            String version = entry.getString("version");
            File dir = Files.createTempDirectory(slots.toPath(), "ui-" + version + "-" + System.currentTimeMillis() + "-").toFile();
            boolean kept = false;
            try {
                extractSafeZip(bytes, dir);
                synchronized (this) {
                    if (generation != ticket) return;
                    JSONObject pending = new JSONObject().put("version", version).put("nativeVersion", nativeVersion)
                        .put("slotDir", dir.getName()).put("failures", 0);
                    save(copySaved().put("pendingUi", pending)); kept = true;
                    availableUi = null; status = "ready-to-restart"; cleanSlots();
                }
            } finally { if (!kept) HotUpdateFiles.removeSlot(dir); }
        });
    }

    synchronized void openNativeUpdate(Context ctx) {
        if (nativeUpdate == null) return;
        String url = nativeUpdate.optString("downloadUrl");
        if (HotUpdateFiles.allowed(url)) {
            try { ctx.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
            catch (RuntimeException e) { fail(e); }
        }
    }
}
