package com.prts.stronghold.mobile;

import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.util.*;
import java.util.zip.*;
import java.util.regex.Pattern;

final class HotUpdateFiles {
    static final int LIMIT = 30 * 1024 * 1024;
    private static final Set<String> HOSTS = new HashSet<>(Arrays.asList(
        "api.prts325.top", "cdn.prts325.top",
        "cdn.arknightsprts.ggff.net", "api.arknightsprts.ggff.net",
        "prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com",
        "github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"
    ));
    private static final Pattern BAD_PART = Pattern.compile("[\\p{Cntrl}:<>\"|?*]|[. ]$|^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\\.|$)", Pattern.CASE_INSENSITIVE);

    interface Progress { void bytes(int count); }
    @FunctionalInterface
    interface Attempt { byte[] run() throws IOException; }
    static final class NonRetryableException extends IOException {
        NonRetryableException(String message) { super(message); }
    }
    static boolean allowed(String raw) {
        try {
            URI uri = new URI(raw);
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getRawUserInfo() == null && uri.getHost() != null
                && HOSTS.contains(uri.getHost().toLowerCase(Locale.ROOT));
        } catch (Exception invalid) { return false; }
    }

    static byte[] downloadWithRetry(Attempt op, int maxAttempts, long backoffMs, Progress progress) throws IOException {
        int total = Math.max(1, maxAttempts);
        for (int attempt = 1; ; attempt++) {
            try {
                return op.run();
            } catch (NonRetryableException e) {
                throw e;
            } catch (IOException e) {
                if (attempt >= total) throw e;
                if (progress != null) progress.bytes(0);
                if (backoffMs > 0) {
                    try {
                        Thread.sleep(backoffMs);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        throw new IOException("下载已中断", ie);
                    }
                }
            }
        }
    }

    static List<String> buildCandidateUrls(String raw) {
        List<String> candidates = new ArrayList<>();
        try {
            URI uri = new URI(raw);
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
            List<String> orderedHosts = new ArrayList<>();
            // 存量 v3.0.0 清单兼容 ggff.net，新版底壳优先直连 api.prts325.top 避免国内首跳重置
            if ("cdn.arknightsprts.ggff.net".equals(host)) {
                orderedHosts.add("api.prts325.top");
                orderedHosts.add("api.arknightsprts.ggff.net");
                orderedHosts.add("cdn.arknightsprts.ggff.net");
            } else if ("api.arknightsprts.ggff.net".equals(host)) {
                orderedHosts.add("api.prts325.top");
                orderedHosts.add("api.arknightsprts.ggff.net");
            } else if ("cdn.prts325.top".equals(host)) {
                orderedHosts.add("cdn.prts325.top");
                orderedHosts.add("api.prts325.top");
                orderedHosts.add("api.arknightsprts.ggff.net");
            } else if ("api.prts325.top".equals(host)) {
                orderedHosts.add("api.prts325.top");
                orderedHosts.add("api.arknightsprts.ggff.net");
            }
            if (orderedHosts.isEmpty()) {
                candidates.add(raw);
            } else {
                for (String altHost : orderedHosts) {
                    URI alt = new URI(uri.getScheme(), uri.getRawUserInfo(), altHost, uri.getPort(),
                        uri.getRawPath(), uri.getRawQuery(), uri.getRawFragment());
                    String altStr = alt.toString();
                    if (!candidates.contains(altStr)) candidates.add(altStr);
                }
            }
        } catch (Exception ignored) {
            candidates.add(raw);
        }
        return candidates;
    }

    static byte[] download(String raw, int limit, Progress progress) throws IOException {
        List<String> candidates = buildCandidateUrls(raw);
        long totalBudgetNs = limit <= 256 * 1024 ? 25_000_000_000L : 90_000_000_000L;
        long totalDeadline = System.nanoTime() + totalBudgetNs;
        int attemptsPerHost = candidates.size() > 1 ? 1 : 2;
        IOException lastError = null;
        for (String candidate : candidates) {
            if (System.nanoTime() >= totalDeadline) break;
            try {
                return downloadWithRetry(() -> downloadOnce(candidate, limit, progress, totalDeadline), attemptsPerHost, 800L, progress);
            } catch (NonRetryableException e) {
                throw e;
            } catch (IOException e) {
                lastError = e;
            }
        }
        throw lastError != null ? lastError : new IOException("下载超时，请重试");
    }

    private static byte[] downloadOnce(String raw, int limit, Progress progress, long totalDeadline) throws IOException {
        if (!allowed(raw)) throw new NonRetryableException("更新地址不受信任");
        URL url = new URL(raw);
        long deadline = Math.min(totalDeadline, System.nanoTime() + (limit <= 256 * 1024 ? 12_000_000_000L : 60_000_000_000L));
        for (int redirects = 0; redirects <= 5; redirects++) {
            long remainingMs = (deadline - System.nanoTime()) / 1_000_000L;
            if (remainingMs <= 0) throw new IOException("下载超时，请重试");
            if (!allowed(url.toString())) throw new NonRetryableException("更新地址不受信任");
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            try {
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout((int) Math.max(1500L, Math.min(8000L, remainingMs)));
                c.setReadTimeout((int) Math.max(2000L, Math.min(15000L, remainingMs)));
                c.setRequestProperty("Accept-Encoding", "identity");
                int status = c.getResponseCode();
                if (status >= 300 && status < 400) {
                    String location = c.getHeaderField("Location");
                    if (location == null) throw new NonRetryableException("重定向缺少地址");
                    url = new URL(url, location);
                    continue;
                }
                if (status != 200) {
                    String message = "更新请求失败 (HTTP " + status + ")";
                    if (status >= 400 && status < 500 && status != 408 && status != 429) {
                        throw new NonRetryableException(message);
                    }
                    throw new IOException(message);
                }
                if (c.getContentLengthLong() > limit) throw new NonRetryableException("下载超过大小限制");
                try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                    byte[] buffer = new byte[16384];
                    int n;
                    while ((n = in.read(buffer)) != -1) {
                        if ((long) out.size() + n > limit) throw new NonRetryableException("下载超过大小限制");
                        if (System.nanoTime() > deadline) throw new IOException("下载超时，请重试");
                        out.write(buffer, 0, n);
                        if (progress != null) progress.bytes(out.size());
                    }
                    return out.toByteArray();
                }
            } finally { c.disconnect(); }
        }
        throw new NonRetryableException("更新地址重定向过多");
    }

    static File child(File root, String name) throws IOException {
        if (name.contains("\\")) throw new IOException("非法资源路径");
        for (String part : name.split("/", -1)) {
            if (part.isEmpty() || part.contains("..") || BAD_PART.matcher(part).find()) throw new IOException("非法资源路径");
        }
        File path = new File(root, name);
        if (!path.getCanonicalFile().equals(new File(root.getCanonicalFile(), name))
            || !path.getCanonicalPath().startsWith(root.getCanonicalPath() + File.separator)) throw new IOException("非法资源路径");
        return path;
    }

    static void extract(byte[] bytes, File dest) throws IOException {
        if (bytes.length > LIMIT) throw new IOException("补丁超过大小限制");
        Files.createDirectories(dest.toPath());
        Path archive = Files.createTempFile(dest.toPath().getParent(), "patch-", ".zip");
        try {
            Files.write(archive, bytes);
            try (ZipFile zip = new ZipFile(archive.toFile())) {
                if (zip.size() > 500) throw new IOException("补丁文件过多");
                Set<String> seen = new HashSet<>();
                Map<String,String> spellings = new HashMap<>();
                int total = 0;
                byte[] buffer = new byte[16384];
                Enumeration<? extends ZipEntry> entries = zip.entries();
                while (entries.hasMoreElements()) {
                    ZipEntry entry = entries.nextElement();
                    String name = entry.getName();
                    if (entry.isDirectory()) name = name.substring(0, name.length() - 1);
                    File file = child(dest, name);
                    if (!seen.add(name.toLowerCase(Locale.ROOT))) throw new IOException("补丁存在重复路径");
                    for (String prefix = name;; prefix = prefix.substring(0, prefix.lastIndexOf('/'))) {
                        String previous = spellings.put(prefix.toLowerCase(Locale.ROOT), prefix);
                        if (previous != null && !previous.equals(prefix)) throw new IOException("补丁路径大小写冲突");
                        if (!prefix.contains("/")) break;
                    }
                    if (entry.getSize() > LIMIT - total) throw new IOException("补丁解压超过大小限制");
                    if (entry.isDirectory()) {
                        if (entry.getSize() != 0) throw new IOException("非法目录项");
                        Files.createDirectories(file.toPath());
                        continue;
                    }
                    Files.createDirectories(file.toPath().getParent());
                    CRC32 crc = new CRC32();
                    int size = 0;
                    try (InputStream in = zip.getInputStream(entry);
                         OutputStream out = Files.newOutputStream(file.toPath(), StandardOpenOption.CREATE_NEW)) {
                        int n;
                        while ((n = in.read(buffer)) != -1) {
                            total += n;
                            size += n;
                            if (total > LIMIT) throw new IOException("补丁解压超过大小限制");
                            crc.update(buffer, 0, n);
                            out.write(buffer, 0, n);
                        }
                    }
                    if (size != entry.getSize() || crc.getValue() != entry.getCrc()) throw new IOException("补丁文件损坏");
                }
            }
        } finally { Files.deleteIfExists(archive); }
    }

    static void atomicWrite(File file, byte[] data) throws IOException {
        Path dir = file.toPath().getParent();
        Files.createDirectories(dir);
        Path temp = Files.createTempFile(dir, "update-", ".tmp");
        try {
            Files.write(temp, data);
            try {
                Files.move(temp, file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException unsupported) {
                Files.move(temp, file.toPath(), StandardCopyOption.REPLACE_EXISTING);
            }
        } finally { Files.deleteIfExists(temp); }
    }
    static void removeSlot(File file) {
        File[] children = Files.isSymbolicLink(file.toPath()) ? null : file.listFiles();
        if (children != null) for (File child : children) removeSlot(child);
        file.delete();
    }
}
