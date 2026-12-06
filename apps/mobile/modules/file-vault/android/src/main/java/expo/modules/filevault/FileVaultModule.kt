package expo.modules.filevault

import android.net.Uri
import android.os.Build
import android.util.Base64
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.FilterInputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/**
 * Private on-disk vault of downloaded files, encrypted at rest.
 *
 * Layout (app-internal storage: not visible to file managers, the gallery or other apps):
 * - `filesDir/vault/<id>/data.enc` — the server ciphertext, exactly as downloaded.
 * - `filesDir/vault/<id>/meta` — {name, mode, key, iv}, wrapped with a non-exportable Android
 *   Keystore key ([VaultKeys]). Written last, so it doubles as the "entry complete" marker.
 * - `cacheDir/vault-view/<id>/<name>` — short-lived plaintext copy for the viewer / share sheet.
 *   Deleted by [clearViews] (viewer closed), on every module start, and with its entry.
 *
 * A file is downloaded once; later opens only decrypt locally (no network).
 */
class FileVaultModule : Module() {
  private val locks = ConcurrentHashMap<String, Mutex>()

  // Thumbnail decodes are memory-heavy; a long list asks for many at once.
  private val thumbSlots = Semaphore(2)

  private val context
    get() = appContext.reactContext ?: throw VaultException("No app context")

  private val vaultDir: File
    get() = File(context.filesDir, "vault")

  private val tmpDir: File
    get() = File(vaultDir, ".tmp")

  private val viewDir: File
    get() = File(context.cacheDir, "vault-view")

  override fun definition() = ModuleDefinition {
    Name("FileVault")

    Events("onProgress")

    OnCreate {
      runCatching {
        // Leftovers from a download that was killed mid-way, and plaintext views.
        tmpDir.deleteRecursively()
        viewDir.deleteRecursively()
        // Entries without meta: incomplete, or plaintext files from vault v1 (app < 2.1.0).
        vaultDir.listFiles()?.filter { it.isDirectory && !File(it, META).isFile }?.forEach { it.deleteRecursively() }
      }
    }

    AsyncFunction("has") Coroutine { fileId: String ->
      withContext(Dispatchers.IO) { entryFiles(safeId(fileId)) != null }
    }

    AsyncFunction("getCachedUri") Coroutine { fileId: String ->
      withContext(Dispatchers.IO) {
        val id = safeId(fileId)
        lockFor(id).withLock { openView(id)?.let { uriOf(it) } }
      }
    }

    // content:// URI that decrypts on demand as the player reads/seeks (no plaintext on disk).
    // Null if the file is not in the vault or the device is older than Android 8.
    AsyncFunction("getStreamUri") Coroutine { fileId: String ->
      withContext(Dispatchers.IO) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@withContext null
        val id = safeId(fileId)
        lockFor(id).withLock {
          val (data, meta) = entryFiles(id) ?: return@withLock null
          val m = readMeta(id, meta) ?: return@withLock null
          touch(data)
          val token = VaultStreams.register(id, VaultStreams.Entry(data, m))
          Uri.Builder()
            .scheme("content")
            .authority("${context.packageName}.filevault")
            .appendPath(token)
            .appendPath(id)
            .appendPath(safeName(m.name))
            .build()
            .toString()
        }
      }
    }

    // data: URI of a small square JPEG thumbnail of a saved image/video, or null (not saved,
    // unsupported format, Android < 8). Made once from the encrypted data, then kept sealed in
    // the entry; never written to disk in plaintext. kind: "image" | "video".
    AsyncFunction("getThumbnail") Coroutine { fileId: String, kind: String ->
      withContext(Dispatchers.IO) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@withContext null
        val id = safeId(fileId)
        thumbSlots.withPermit {
          lockFor(id).withLock { thumbnail(id, kind) }
        }?.let { "data:image/jpeg;base64," + Base64.encodeToString(it, Base64.NO_WRAP) }
      }
    }

    // Small secrets (e.g. remembered link keys) sealed with the Keystore key, as base64.
    AsyncFunction("seal") Coroutine { plain: String ->
      withContext(Dispatchers.IO) { Base64.encodeToString(VaultKeys.wrap(plain.toByteArray(), SEAL_AAD), Base64.NO_WRAP) }
    }

    // Null if the blob isn't a sealed value from this install (e.g. legacy plaintext).
    AsyncFunction("unseal") Coroutine { sealed: String ->
      withContext(Dispatchers.IO) {
        runCatching { String(VaultKeys.unwrap(Base64.decode(sealed, Base64.NO_WRAP), SEAL_AAD)) }.getOrNull()
      }
    }

    AsyncFunction("downloadAndDecrypt") Coroutine { fileId: String, fileName: String, url: String, key: String, iv: String ->
      withContext(Dispatchers.IO) {
        val id = safeId(fileId)
        lockFor(id).withLock {
          // Another call for the same file may have finished while we waited on the lock.
          openView(id)?.let { return@withLock uriOf(it) }
          uriOf(fetchAndDecrypt(fileId, id, fileName, url, decodeB64Url(key), decodeB64Url(iv)))
        }
      }
    }

    AsyncFunction("remove") Coroutine { fileId: String ->
      withContext(Dispatchers.IO) {
        val id = safeId(fileId)
        VaultStreams.remove(id)
        File(viewDir, id).deleteRecursively()
        File(vaultDir, id).deleteRecursively()
      }
    }

    AsyncFunction("clear") Coroutine { ->
      withContext(Dispatchers.IO) {
        VaultStreams.clear()
        viewDir.deleteRecursively() && vaultDir.deleteRecursively()
      }
    }

    // Deletes all plaintext view copies and revokes stream URIs; the encrypted entries stay.
    AsyncFunction("clearViews") Coroutine { ->
      withContext(Dispatchers.IO) {
        VaultStreams.clear()
        viewDir.deleteRecursively()
      }
    }

    AsyncFunction("getSize") Coroutine { ->
      withContext(Dispatchers.IO) { entries().sumOf { it.length().toDouble() } }
    }

    // Evict least-recently-used files until the vault is under maxBytes.
    // The most recently used file is always kept, even if it alone exceeds the cap.
    AsyncFunction("prune") Coroutine { maxBytes: Double ->
      withContext(Dispatchers.IO) {
        val files = entries().sortedBy { it.lastModified() }
        var total = files.sumOf { it.length() }
        for (f in files.dropLast(1)) {
          if (total <= maxBytes.toLong()) break
          total -= f.length()
          val dir = f.parentFile ?: continue
          VaultStreams.remove(dir.name)
          File(viewDir, dir.name).deleteRecursively()
          dir.deleteRecursively()
        }
        total.toDouble()
      }
    }
  }

  private fun lockFor(id: String) = locks.getOrPut(id) { Mutex() }

  @androidx.annotation.RequiresApi(Build.VERSION_CODES.O)
  private fun thumbnail(id: String, kind: String): ByteArray? {
    val (data, metaFile) = entryFiles(id) ?: return null
    val dir = data.parentFile ?: return null
    val sealed = File(dir, THUMB)
    val none = File(dir, THUMB_NONE)
    if (none.isFile) return null
    if (sealed.isFile) {
      runCatching { return VaultKeys.unwrap(sealed.readBytes(), "$id:thumb") }
      sealed.delete() // unreadable: make it again
    }
    val meta = readMeta(id, metaFile) ?: return null
    val jpeg = VaultThumbs.make(context, data, meta, kind)
    if (jpeg == null) {
      // Remember the failure so the list doesn't retry this file on every scroll.
      runCatching { none.createNewFile() }
      return null
    }
    runCatching {
      val tmp = File(dir, "$THUMB$PART")
      tmp.writeBytes(VaultKeys.wrap(jpeg, "$id:thumb"))
      tmp.renameTo(sealed)
    }
    return jpeg
  }

  /** Unwraps an entry's meta; an unreadable entry (Keystore key gone, tampered) is dropped. */
  private fun readMeta(id: String, meta: File): Meta? =
    try {
      Meta.parse(VaultKeys.unwrap(meta.readBytes(), id))
    } catch (e: Exception) {
      File(vaultDir, id).deleteRecursively()
      null
    }

  /** Plaintext copy of a vault entry for viewing: reused if present, else decrypted from disk. */
  private fun openView(id: String): File? {
    val (data, meta) = entryFiles(id) ?: return null
    File(viewDir, id).listFiles()?.firstOrNull { it.isFile && !it.name.endsWith(PART) }?.let {
      touch(data)
      return it
    }
    val m = readMeta(id, meta) ?: return null
    val dir = File(viewDir, id).apply { mkdirs() }
    val part = File(dir, "${System.nanoTime()}$PART")
    try {
      decryptFile(data, part, m.key, m.iv, m.mode)
      val dest = File(dir, safeName(m.name))
      if (!part.renameTo(dest)) throw VaultException("Could not prepare file for viewing")
      touch(data)
      return dest
    } catch (e: CodedException) {
      throw e
    } catch (e: java.security.GeneralSecurityException) {
      File(vaultDir, id).deleteRecursively()
      throw VaultException("Saved copy is corrupted; open the file again to re-download it", e)
    } finally {
      part.delete()
    }
  }

  /**
   * 12-byte IV: always AES-GCM, decrypted while streaming from the network (the ciphertext is
   * teed to tmp at the same time, since that is what the vault keeps).
   * 16-byte IV: may be AES-GCM (web always encrypts GCM, whatever the IV) or legacy AES-CBC,
   * so the ciphertext is saved to private tmp first, then GCM is tried (its tag is definitive)
   * and CBC is the fallback — mirroring the web client's decrypt fallback, without re-downloading.
   */
  private fun fetchAndDecrypt(fileId: String, id: String, fileName: String, url: String, key: ByteArray, iv: ByteArray): File {
    var mode = VaultCipher.Mode.GCM
    tmpDir.mkdirs()
    val stamp = System.nanoTime()
    val plain = File(tmpDir, "$id.$stamp.part")
    val cipherFile = File(tmpDir, "$id.$stamp.enc")
    val conn = (URL(url).openConnection() as HttpURLConnection).apply {
      connectTimeout = 15_000
      readTimeout = 30_000
    }
    try {
      val code = conn.responseCode
      if (code !in 200..299) throw VaultException("Download failed: HTTP $code")
      val total = conn.contentLengthLong
      var lastEmit = 0L
      val progress = VaultCipher.Progress { done ->
        val now = System.currentTimeMillis()
        if (now - lastEmit >= 200) {
          lastEmit = now
          sendEvent("onProgress", mapOf("fileId" to fileId, "bytes" to done.toDouble(), "total" to total.toDouble()))
        }
      }

      if (iv.size == 16) {
        conn.inputStream.use { input ->
          FileOutputStream(cipherFile).use { out ->
            val buf = ByteArray(BUF)
            var done = 0L
            while (true) {
              val n = input.read(buf)
              if (n == -1) break
              out.write(buf, 0, n)
              done += n
              progress.onBytes(done)
            }
          }
        }
        try {
          decryptFile(cipherFile, plain, key, iv, mode)
        } catch (e: javax.crypto.AEADBadTagException) {
          mode = VaultCipher.Mode.CBC
          decryptFile(cipherFile, plain, key, iv, mode)
        }
      } else {
        BufferedOutputStream(FileOutputStream(cipherFile), BUF).use { copy ->
          TeeInputStream(conn.inputStream.buffered(BUF), copy).use { input ->
            BufferedOutputStream(FileOutputStream(plain), BUF).use { out ->
              VaultCipher.decrypt(input, out, key, iv, mode, progress)
            }
          }
        }
      }

      // Store: ciphertext first, wrapped meta last (its presence marks the entry complete).
      val dir = File(vaultDir, id)
      dir.deleteRecursively()
      dir.mkdirs()
      if (!cipherFile.renameTo(File(dir, DATA))) throw VaultException("Could not move file into vault")
      val metaTmp = File(dir, "$META$PART")
      metaTmp.writeBytes(VaultKeys.wrap(Meta(fileName, mode, key, iv).toBytes(), id))
      if (!metaTmp.renameTo(File(dir, META))) throw VaultException("Could not write vault entry")

      // The plaintext we just produced becomes the first view copy (no second decrypt).
      val view = File(viewDir, id).apply { deleteRecursively(); mkdirs() }
      val dest = File(view, safeName(fileName))
      if (!plain.renameTo(dest)) throw VaultException("Could not prepare file for viewing")
      return dest
    } catch (e: CodedException) {
      throw e
    } catch (e: java.security.GeneralSecurityException) {
      throw VaultException("Decryption failed: wrong key/IV or corrupted file", e)
    } catch (e: Exception) {
      throw VaultException(e.message ?: e.javaClass.simpleName, e)
    } finally {
      conn.disconnect()
      plain.delete()
      cipherFile.delete()
    }
  }

  private fun decryptFile(src: File, dest: File, key: ByteArray, iv: ByteArray, mode: VaultCipher.Mode) {
    src.inputStream().buffered(BUF).use { input ->
      BufferedOutputStream(FileOutputStream(dest), BUF).use { out ->
        VaultCipher.decrypt(input, out, key, iv, mode, null)
      }
    }
  }

  /** (data.enc, meta) of a complete vault entry, or null. */
  private fun entryFiles(id: String): Pair<File, File>? {
    val dir = File(vaultDir, id)
    val data = File(dir, DATA)
    val meta = File(dir, META)
    return if (data.isFile && meta.isFile) data to meta else null
  }

  /** data.enc of every complete entry. */
  private fun entries(): List<File> =
    vaultDir.listFiles()
      ?.filter { it.isDirectory && it.name != ".tmp" }
      ?.mapNotNull { entryFiles(it.name)?.first }
      ?: emptyList()

  private fun touch(f: File) {
    f.setLastModified(System.currentTimeMillis())
  }

  private fun uriOf(f: File): String = Uri.fromFile(f).toString()

  private fun safeId(fileId: String): String =
    if (ID_RE.matches(fileId)) fileId
    else MessageDigest.getInstance("SHA-256").digest(fileId.toByteArray()).joinToString("") { "%02x".format(it) }

  private fun safeName(name: String): String {
    val cleaned = name.replace(NAME_RE, "_").trimStart('.').take(120)
    return cleaned.ifEmpty { "file" }
  }

  private fun decodeB64Url(s: String): ByteArray =
    try {
      Base64.decode(s.trim(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    } catch (e: IllegalArgumentException) {
      throw VaultException("Invalid key/IV encoding", e)
    }

  private companion object {
    const val BUF = 64 * 1024
    const val DATA = "data.enc"
    const val META = "meta"
    const val PART = ".part"
    const val SEAL_AAD = "openfile:sealed-secret"
    const val THUMB = "thumb"
    const val THUMB_NONE = "thumb.none"
    val ID_RE = Regex("^[A-Za-z0-9_-]{1,128}$")
    val NAME_RE = Regex("[^A-Za-z0-9._-]")
  }
}

class VaultException(message: String, cause: Throwable? = null) :
  CodedException("ERR_FILE_VAULT", message, cause)

/** Copies every byte read from [input] into [copy]. */
private class TeeInputStream(input: InputStream, private val copy: OutputStream) : FilterInputStream(input) {
  override fun read(): Int = super.read().also { if (it >= 0) copy.write(it) }

  override fun read(b: ByteArray, off: Int, len: Int): Int =
    super.read(b, off, len).also { if (it > 0) copy.write(b, off, it) }

  override fun skip(n: Long): Long = throw UnsupportedOperationException("skip would bypass the copy")

  override fun markSupported() = false
}
