package expo.modules.filevault;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;

import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Streaming decryption of files produced by the web client's WebCrypto encrypt.
 *
 * <p>The web client always encrypts with AES-GCM (128-bit tag appended), using whatever IV the
 * link has: 12 bytes for links created on the web, 16 bytes for older/mobile-created links.
 * Files uploaded before the GCM migration are AES-CBC (PKCS7) with a 16-byte IV. So a 12-byte
 * IV is always GCM; a 16-byte IV may be either, and the caller tries GCM first (its tag gives a
 * definitive answer) and falls back to CBC.
 *
 * <p>GCM is not decrypted with the platform's "AES/GCM/NoPadding" because the Android provider
 * buffers the whole ciphertext until doFinal, which blows up memory for large files. Instead the
 * GCM keystream (AES in counter mode with a 32-bit counter, inc32) is generated here from
 * AES/ECB, GHASH is computed alongside, and the tag is checked at the end; the caller discards
 * the output on mismatch. Memory stays O(buffer).
 *
 * <p>Plain Java on purpose: no Android deps, so it can be tested on a desktop JVM.
 */
public final class VaultCipher {
  public enum Mode { GCM, CBC }

  private static final int BUF = 64 * 1024;
  private static final int TAG_LEN = 16;

  public interface Progress {
    void onBytes(long processed);
  }

  private VaultCipher() {}

  public static void decrypt(InputStream in, OutputStream out, byte[] key, byte[] iv, Mode mode, Progress progress)
      throws IOException, GeneralSecurityException {
    if (key.length != 16 && key.length != 24 && key.length != 32) {
      throw new GeneralSecurityException("Invalid AES key length: " + key.length);
    }
    if (mode == Mode.CBC) {
      if (iv.length != 16) throw new GeneralSecurityException("AES-CBC needs a 16-byte IV, got " + iv.length);
      decryptCbc(in, out, key, iv, progress);
    } else {
      if (iv.length == 0) throw new GeneralSecurityException("Empty IV");
      decryptGcm(in, out, key, iv, progress);
    }
  }

  private static void decryptCbc(InputStream in, OutputStream out, byte[] key, byte[] iv, Progress progress)
      throws IOException, GeneralSecurityException {
    Cipher c = Cipher.getInstance("AES/CBC/PKCS5Padding");
    c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new IvParameterSpec(iv));
    byte[] buf = new byte[BUF];
    byte[] outBuf = new byte[BUF + 16];
    long total = 0;
    int n;
    while ((n = in.read(buf)) != -1) {
      if (n == 0) continue;
      int w = c.update(buf, 0, n, outBuf);
      if (w > 0) out.write(outBuf, 0, w);
      total += n;
      if (progress != null) progress.onBytes(total);
    }
    out.write(c.doFinal());
  }

  private static void decryptGcm(InputStream in, OutputStream out, byte[] key, byte[] iv, Progress progress)
      throws IOException, GeneralSecurityException {
    Cipher ecb = Cipher.getInstance("AES/ECB/NoPadding");
    ecb.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"));
    byte[] h = ecb.doFinal(new byte[16]);

    // Pre-counter block J0 (NIST SP 800-38D): IV || 0^31 || 1 for 96-bit IVs,
    // otherwise GHASH(IV || pad || 0^64 || [len(IV) in bits]).
    byte[] j0;
    if (iv.length == 12) {
      j0 = new byte[16];
      System.arraycopy(iv, 0, j0, 0, 12);
      j0[15] = 1;
    } else {
      Ghash g = new Ghash(h);
      g.update(iv, 0, iv.length);
      j0 = g.finish(iv.length);
    }
    byte[] tagMask = ecb.doFinal(j0);
    Ctr32 ctr = new Ctr32(ecb, j0);
    Ghash ghash = new Ghash(h);

    // The last 16 bytes of the stream are the tag, but the length may be unknown up front,
    // so always hold back the trailing 16 bytes and only process what precedes them.
    byte[] win = new byte[BUF + TAG_LEN];
    byte[] outBuf = new byte[BUF + TAG_LEN];
    int held = 0;
    long total = 0;
    int n;
    while ((n = in.read(win, held, win.length - held)) != -1) {
      if (n == 0) continue;
      total += n;
      int avail = held + n;
      if (avail > TAG_LEN) {
        int proc = avail - TAG_LEN;
        ghash.update(win, 0, proc);
        ctr.xor(win, 0, proc, outBuf);
        out.write(outBuf, 0, proc);
        System.arraycopy(win, proc, win, 0, TAG_LEN);
        held = TAG_LEN;
      } else {
        held = avail;
      }
      if (progress != null) progress.onBytes(total);
    }
    if (held < TAG_LEN) {
      throw new AEADBadTagException("Ciphertext shorter than GCM tag");
    }

    byte[] expected = ghash.finish(total - TAG_LEN);
    for (int i = 0; i < 16; i++) expected[i] ^= tagMask[i];
    byte[] actual = new byte[TAG_LEN];
    System.arraycopy(win, 0, actual, 0, TAG_LEN);
    if (!MessageDigest.isEqual(expected, actual)) {
      throw new AEADBadTagException("GCM tag mismatch (wrong key/IV or corrupted file)");
    }
  }

  /** GCM counter-mode keystream: E(K, inc32^i(J0)) for i = 1, 2, ... (only the low 32 bits wrap). */
  static final class Ctr32 {
    private final Cipher ecb;
    private final byte[] counter;
    private final byte[] counters = new byte[BUF];
    private final byte[] ks = new byte[BUF];
    private int ksPos = BUF;

    Ctr32(Cipher ecb, byte[] j0) {
      this.ecb = ecb;
      this.counter = j0.clone();
    }

    void xor(byte[] in, int off, int len, byte[] out) throws GeneralSecurityException {
      int o = 0;
      while (len > 0) {
        if (ksPos == BUF) refill();
        int take = Math.min(len, BUF - ksPos);
        for (int i = 0; i < take; i++) out[o + i] = (byte) (in[off + i] ^ ks[ksPos + i]);
        ksPos += take;
        off += take;
        o += take;
        len -= take;
      }
    }

    private void refill() throws GeneralSecurityException {
      for (int b = 0; b < BUF; b += 16) {
        inc32(counter);
        System.arraycopy(counter, 0, counters, b, 16);
      }
      ecb.update(counters, 0, BUF, ks, 0);
      ksPos = 0;
    }

    private static void inc32(byte[] c) {
      for (int i = 15; i >= 12; i--) {
        if (++c[i] != 0) return;
      }
    }
  }

  /** GHASH with no AAD, 4-bit table multiplication (Shoup's method). */
  static final class Ghash {
    private static final long[] LAST4 = {
      0x0000L, 0x1c20L, 0x3840L, 0x2460L, 0x7080L, 0x6ca0L, 0x48c0L, 0x54e0L,
      0xe100L, 0xfd20L, 0xd940L, 0xc560L, 0x9180L, 0x8da0L, 0xa9c0L, 0xb5e0L,
    };

    private final long[] hh = new long[16];
    private final long[] hl = new long[16];
    private long xh;
    private long xl;
    private final byte[] partial = new byte[16];
    private int partialLen;

    Ghash(byte[] h) {
      long vh = beLong(h, 0);
      long vl = beLong(h, 8);
      hh[8] = vh;
      hl[8] = vl;
      for (int i = 4; i > 0; i >>= 1) {
        long t = (vl & 1L) * 0xe1000000L;
        vl = (vh << 63) | (vl >>> 1);
        vh = (vh >>> 1) ^ (t << 32);
        hh[i] = vh;
        hl[i] = vl;
      }
      for (int i = 2; i <= 8; i <<= 1) {
        long ih = hh[i];
        long il = hl[i];
        for (int j = 1; j < i; j++) {
          hh[i + j] = ih ^ hh[j];
          hl[i + j] = il ^ hl[j];
        }
      }
    }

    void update(byte[] b, int off, int len) {
      if (partialLen > 0) {
        int take = Math.min(16 - partialLen, len);
        System.arraycopy(b, off, partial, partialLen, take);
        partialLen += take;
        off += take;
        len -= take;
        if (partialLen < 16) return;
        block(partial, 0);
        partialLen = 0;
      }
      while (len >= 16) {
        block(b, off);
        off += 16;
        len -= 16;
      }
      if (len > 0) {
        System.arraycopy(b, off, partial, 0, len);
        partialLen = len;
      }
    }

    /** Pads the trailing partial block, then hashes the length block [0^64][dataLen in bits]. */
    byte[] finish(long dataLen) {
      if (partialLen > 0) {
        for (int i = partialLen; i < 16; i++) partial[i] = 0;
        block(partial, 0);
        partialLen = 0;
      }
      xl ^= dataLen * 8L;
      mult();
      byte[] outBytes = new byte[16];
      putBeLong(outBytes, 0, xh);
      putBeLong(outBytes, 8, xl);
      return outBytes;
    }

    private void block(byte[] b, int off) {
      xh ^= beLong(b, off);
      xl ^= beLong(b, off + 8);
      mult();
    }

    private int byteAt(int i) {
      return (int) ((i < 8 ? (xh >>> (56 - 8 * i)) : (xl >>> (56 - 8 * (i - 8)))) & 0xff);
    }

    private void mult() {
      int lo = byteAt(15) & 0xf;
      long zh = hh[lo];
      long zl = hl[lo];
      for (int i = 15; i >= 0; i--) {
        int x = byteAt(i);
        lo = x & 0xf;
        int hi = (x >>> 4) & 0xf;
        int rem;
        if (i != 15) {
          rem = (int) (zl & 0xf);
          zl = (zh << 60) | (zl >>> 4);
          zh = (zh >>> 4) ^ (LAST4[rem] << 48);
          zh ^= hh[lo];
          zl ^= hl[lo];
        }
        rem = (int) (zl & 0xf);
        zl = (zh << 60) | (zl >>> 4);
        zh = (zh >>> 4) ^ (LAST4[rem] << 48);
        zh ^= hh[hi];
        zl ^= hl[hi];
      }
      xh = zh;
      xl = zl;
    }

    private static long beLong(byte[] b, int off) {
      long v = 0;
      for (int i = 0; i < 8; i++) v = (v << 8) | (b[off + i] & 0xffL);
      return v;
    }

    private static void putBeLong(byte[] b, int off, long v) {
      for (int i = 7; i >= 0; i--) {
        b[off + i] = (byte) v;
        v >>>= 8;
      }
    }
  }
}
