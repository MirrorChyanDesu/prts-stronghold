package com.prts.stronghold.mobile;

import java.math.BigInteger;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.Base64;

final class Ed25519Verify {
    private static final BigInteger ONE = BigInteger.ONE;
    private static final BigInteger TWO = BigInteger.valueOf(2);
    private static final BigInteger P = TWO.pow(255).subtract(BigInteger.valueOf(19));
    private static final BigInteger L = TWO.pow(252).add(new BigInteger("27742317777372353535851937790883648493"));
    private static final BigInteger D = BigInteger.valueOf(-121665).multiply(BigInteger.valueOf(121666).modInverse(P)).mod(P);
    private static final BigInteger SQRT_MINUS_ONE = TWO.modPow(P.subtract(ONE).shiftRight(2), P);
    private static final byte[] PREFIX = {48, 42, 48, 5, 6, 3, 43, 101, 112, 3, 33, 0};
    private static final Point ID = new Point(BigInteger.ZERO, ONE, ONE, BigInteger.ZERO);
    private static final Point BASE = decode(Base64.getDecoder().decode("WGZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmY="));

    static byte[] parseSpkiPublicKeyPem(String pem) {
        String begin = "-----BEGIN PUBLIC KEY-----", end = "-----END PUBLIC KEY-----";
        String text = pem.trim();
        if (!text.startsWith(begin) || !text.endsWith(end)) throw new IllegalArgumentException("Invalid PEM");
        byte[] der = Base64.getDecoder().decode(text.substring(begin.length(), text.length() - end.length()).replaceAll("\\s", ""));
        if (der.length != 44 || !Arrays.equals(PREFIX, Arrays.copyOf(der, 12))) throw new IllegalArgumentException("Invalid Ed25519 SPKI");
        return Arrays.copyOfRange(der, 12, 44);
    }

    static boolean verify(byte[] message, byte[] signature, byte[] key) {
        if (message == null || signature == null || signature.length != 64 || key == null || key.length != 32) return false;
        BigInteger s = integer(Arrays.copyOfRange(signature, 32, 64));
        if (s.compareTo(L) >= 0) return false;
        byte[] encodedR = Arrays.copyOf(signature, 32);
        Point r = decode(encodedR), a = decode(key);
        if (r == null || a == null || a.times(BigInteger.valueOf(8)).same(ID)) return false;
        try {
            MessageDigest hash = MessageDigest.getInstance("SHA-512");
            hash.update(encodedR);
            hash.update(key);
            BigInteger k = integer(hash.digest(message)).mod(L);
            return BASE.times(s.shiftLeft(3)).same(r.times(BigInteger.valueOf(8)).add(a.times(k.shiftLeft(3))));
        } catch (NoSuchAlgorithmException impossible) {
            throw new AssertionError(impossible);
        }
    }

    private static BigInteger integer(byte[] little) {
        byte[] big = new byte[little.length];
        for (int i = 0; i < little.length; i++) big[big.length - 1 - i] = little[i];
        return new BigInteger(1, big);
    }

    private static Point decode(byte[] bytes) {
        BigInteger encoded = integer(bytes);
        boolean odd = encoded.testBit(255);
        BigInteger y = encoded.clearBit(255);
        if (y.compareTo(P) >= 0) return null;
        BigInteger yy = y.multiply(y).mod(P);
        BigInteger v = D.multiply(yy).add(ONE).mod(P);
        if (v.signum() == 0) return null;
        BigInteger xx = yy.subtract(ONE).multiply(v.modInverse(P)).mod(P);
        BigInteger x = xx.modPow(P.add(BigInteger.valueOf(3)).shiftRight(3), P);
        if (!x.multiply(x).mod(P).equals(xx)) x = x.multiply(SQRT_MINUS_ONE).mod(P);
        if (!x.multiply(x).mod(P).equals(xx) || (x.signum() == 0 && odd)) return null;
        if (x.testBit(0) != odd) x = P.subtract(x);
        return new Point(x, y, ONE, x.multiply(y).mod(P));
    }

    // Extended Edwards coordinates (RFC 8032 §5.1.4) avoid inversion in the scalar loop.
    private static final class Point {
        final BigInteger x, y, z, t;
        Point(BigInteger x, BigInteger y, BigInteger z, BigInteger t) {
            this.x = x; this.y = y; this.z = z; this.t = t;
        }
        Point add(Point q) {
            BigInteger a = y.subtract(x).multiply(q.y.subtract(q.x));
            BigInteger b = y.add(x).multiply(q.y.add(q.x));
            BigInteger c = D.multiply(t).multiply(q.t).shiftLeft(1);
            BigInteger d = z.multiply(q.z).shiftLeft(1);
            BigInteger e = b.subtract(a), f = d.subtract(c), g = d.add(c), h = b.add(a);
            return new Point(e.multiply(f).mod(P), g.multiply(h).mod(P), f.multiply(g).mod(P), e.multiply(h).mod(P));
        }
        Point times(BigInteger n) {
            Point result = ID, power = this;
            for (int i = 0; i < n.bitLength(); i++) {
                if (n.testBit(i)) result = result.add(power);
                power = power.add(power);
            }
            return result;
        }
        boolean same(Point q) {
            return x.multiply(q.z).subtract(q.x.multiply(z)).mod(P).signum() == 0
                && y.multiply(q.z).subtract(q.y.multiply(z)).mod(P).signum() == 0;
        }
    }
}
