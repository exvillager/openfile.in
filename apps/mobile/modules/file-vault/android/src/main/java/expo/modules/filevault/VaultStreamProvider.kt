package expo.modules.filevault

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.ParcelFileDescriptor
import android.os.ProxyFileDescriptorCallback
import android.os.storage.StorageManager
import android.system.ErrnoException
import android.system.OsConstants
import android.webkit.MimeTypeMap
import java.io.File
import java.io.FileNotFoundException
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap

/**
 * Registry of vault entries the viewer may stream, keyed by entry id. A random per-session token
 * is part of every URI; [clear] (viewer closed) rotates it, so old URIs stop working.
 */
internal object VaultStreams {
  class Entry(val data: File, val meta: Meta)

  private val entries = ConcurrentHashMap<String, Entry>()

  @Volatile
  var token: String = newToken()
    private set

  fun register(id: String, entry: Entry): String {
    entries[id] = entry
    return token
  }

  fun remove(id: String) {
    entries.remove(id)
  }

  fun get(token: String, id: String): Entry? = if (token == this.token) entries[id] else null

  fun clear() {
    entries.clear()
    token = newToken()
  }

  private fun newToken(): String {
    val b = ByteArray(16)
    SecureRandom().nextBytes(b)
    return b.joinToString("") { "%02x".format(it) }
  }
}

/**
 * Serves `content://<app>.filevault/<token>/<id>/<name>` as a seekable, read-only file whose
 * bytes are decrypted on demand from the vault entry ([VaultCipher.RangeDecryptor]), via
 * [StorageManager.openProxyFileDescriptor] (API 26+). Plaintext never touches the disk and the
 * player can start and seek immediately, whatever the file size.
 */
/** Seekable read-only file descriptors whose reads decrypt on demand (API 26+). */
internal object VaultFds {
  // Proxy callbacks must run on a thread other than the one reading the fd.
  private val handler by lazy { Handler(HandlerThread("vault-stream").apply { start() }.looper) }

  fun open(context: Context, data: File, meta: Meta): ParcelFileDescriptor {
    val dec = VaultCipher.RangeDecryptor(data, meta.key, meta.iv, meta.mode)
    val sm = context.getSystemService(StorageManager::class.java)
    return sm.openProxyFileDescriptor(ParcelFileDescriptor.MODE_READ_ONLY, Callback(dec), handler)
  }

  private class Callback(private val dec: VaultCipher.RangeDecryptor) : ProxyFileDescriptorCallback() {
    override fun onGetSize(): Long = dec.length()

    override fun onRead(offset: Long, size: Int, data: ByteArray): Int =
      try {
        dec.read(offset, data, 0, size)
      } catch (e: Exception) {
        throw ErrnoException("onRead", OsConstants.EIO)
      }

    override fun onRelease() {
      runCatching { dec.close() }
    }
  }
}

class VaultStreamProvider : ContentProvider() {
  override fun onCreate() = true

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    if (mode != "r") throw SecurityException("Read-only")
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) throw FileNotFoundException("Streaming needs Android 8+")
    val seg = uri.pathSegments
    if (seg.size < 2) throw FileNotFoundException("Bad vault URI")
    val entry = VaultStreams.get(seg[0], seg[1]) ?: throw FileNotFoundException("Not available")
    return VaultFds.open(context!!, entry.data, entry.meta)
  }

  override fun getType(uri: Uri): String? {
    val ext = uri.lastPathSegment?.substringAfterLast('.', "")?.lowercase() ?: return null
    return MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
  }

  override fun query(uri: Uri, p: Array<out String>?, s: String?, a: Array<out String>?, o: String?): Cursor? = null

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun delete(uri: Uri, s: String?, a: Array<out String>?): Int = 0

  override fun update(uri: Uri, v: ContentValues?, s: String?, a: Array<out String>?): Int = 0
}
