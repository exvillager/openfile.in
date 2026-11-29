package expo.modules.filevault

import android.net.Uri
import android.util.Base64
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/**
 * Private on-disk vault of decrypted files.
 *
 * Files live in `filesDir/vault/<fileId>/<name>`: app-internal storage, which is not visible
 * to file managers, the gallery or other apps, and is not purged by the OS under storage
 * pressure (unlike cacheDir). A file is downloaded + decrypted once, natively and streamed,
 * then reused on every later open.
 */
class FileVaultModule : Module() {
  private val locks = ConcurrentHashMap<String, Mutex>()

  private val vaultDir: File
    get() = File(appContext.reactContext?.filesDir ?: throw VaultException("No app context"), "vault")

  private val tmpDir: File
    get() = File(vaultDir, ".tmp")

  override fun definition() = ModuleDefinition {
    Name("FileVault")

    Events("onProgress")

    OnCreate {
      // Leftovers from a download that was killed mid-way.
      runCatching { tmpDir.deleteRecursively() }
    }

    AsyncFunction("getCachedUri") Coroutine { fileId: String ->
      withContext(Dispatchers.IO) { cachedFile(fileId)?.let { touch(it); uriOf(it) } }
    }

    AsyncFunction("downloadAndDecrypt") Coroutine { fileId: String, fileName: String, url: String, key: String, iv: String ->
      withContext(Dispatchers.IO) {
        val id = safeId(fileId)
        locks.getOrPut(id) { Mutex() }.withLock {
          // Another call for the same file may have finished while we waited on the lock.
          cachedFile(fileId)?.let {
            touch(it)
            return@withLock uriOf(it)
          }
          uriOf(fetchAndDecrypt(fileId, id, fileName, url, decodeB64Url(key), decodeB64Url(iv)))
        }
      }
    }

    AsyncFunction("remove") Coroutine { fileId: String ->
      withContext(Dispatchers.IO) { File(vaultDir, safeId(fileId)).deleteRecursively() }
    }

    AsyncFunction("clear") Coroutine { ->
      withContext(Dispatchers.IO) { vaultDir.deleteRecursively() }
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
          f.parentFile?.deleteRecursively()
        }
        total.toDouble()
      }
    }
  }

  /**
   * 12-byte IV: always AES-GCM, streamed straight from the network into the decrypted file.
   * 16-byte IV: may be AES-GCM (web always encrypts GCM, whatever the IV) or legacy AES-CBC,
   * so the ciphertext is saved to private tmp first, then GCM is tried (its tag is definitive)
   * and CBC is the fallback — mirroring the web client's decrypt fallback, without re-downloading.
   */
  private fun fetchAndDecrypt(fileId: String, id: String, fileName: String, url: String, key: ByteArray, iv: ByteArray): File {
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
          decryptFile(cipherFile, plain, key, iv, VaultCipher.Mode.GCM)
        } catch (e: javax.crypto.AEADBadTagException) {
          decryptFile(cipherFile, plain, key, iv, VaultCipher.Mode.CBC)
        }
      } else {
        conn.inputStream.buffered(BUF).use { input ->
          BufferedOutputStream(FileOutputStream(plain), BUF).use { out ->
            VaultCipher.decrypt(input, out, key, iv, VaultCipher.Mode.GCM, progress)
          }
        }
      }

      val dir = File(vaultDir, id)
      dir.deleteRecursively()
      dir.mkdirs()
      val dest = File(dir, safeName(fileName))
      if (!plain.renameTo(dest)) throw VaultException("Could not move decrypted file into vault")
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

  private fun cachedFile(fileId: String): File? =
    File(vaultDir, safeId(fileId)).listFiles()?.firstOrNull { it.isFile }

  private fun entries(): List<File> =
    vaultDir.listFiles()
      ?.filter { it.isDirectory && it.name != ".tmp" }
      ?.flatMap { d -> d.listFiles()?.filter { it.isFile } ?: emptyList() }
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
    val ID_RE = Regex("^[A-Za-z0-9_-]{1,128}$")
    val NAME_RE = Regex("[^A-Za-z0-9._-]")
  }
}

class VaultException(message: String, cause: Throwable? = null) :
  CodedException("ERR_FILE_VAULT", message, cause)
