package expo.modules.filevault

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Wraps small secrets (a vault entry's link key/IV/name) with an AES-256-GCM key that lives in
 * Android Keystore: generated on the device, never exportable, backed by TEE/StrongBox where
 * the hardware has one. The vault entry id is bound as AAD, so a meta file can't be swapped
 * onto another entry. Bulk file data is not run through Keystore (slow); only these ~100 bytes.
 */
internal object VaultKeys {
  private const val PROVIDER = "AndroidKeyStore"
  private const val ALIAS = "openfile_vault_v1"
  private const val TRANSFORM = "AES/GCM/NoPadding"
  private const val IV_LEN = 12

  @Synchronized
  private fun key(): SecretKey {
    val ks = KeyStore.getInstance(PROVIDER).apply { load(null) }
    (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER)
    gen.init(
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build()
    )
    return gen.generateKey()
  }

  /** Returns iv(12) || ciphertext+tag. Keystore picks the IV. */
  fun wrap(plain: ByteArray, id: String): ByteArray {
    val c = Cipher.getInstance(TRANSFORM)
    c.init(Cipher.ENCRYPT_MODE, key())
    c.updateAAD(id.toByteArray())
    val iv = c.iv
    check(iv.size == IV_LEN) { "Unexpected Keystore IV length ${iv.size}" }
    return iv + c.doFinal(plain)
  }

  fun unwrap(blob: ByteArray, id: String): ByteArray {
    require(blob.size > IV_LEN) { "Vault meta too short" }
    val c = Cipher.getInstance(TRANSFORM)
    c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, blob, 0, IV_LEN))
    c.updateAAD(id.toByteArray())
    return c.doFinal(blob, IV_LEN, blob.size - IV_LEN)
  }
}

/** What is needed to decrypt a vault entry's data.enc. */
internal class Meta(val name: String, val mode: VaultCipher.Mode, val key: ByteArray, val iv: ByteArray) {
  fun toBytes(): ByteArray =
    JSONObject()
      .put("v", 1)
      .put("name", name)
      .put("mode", mode.name)
      .put("key", b64(key))
      .put("iv", b64(iv))
      .toString()
      .toByteArray()

  companion object {
    fun parse(bytes: ByteArray): Meta {
      val o = JSONObject(String(bytes))
      return Meta(o.getString("name"), VaultCipher.Mode.valueOf(o.getString("mode")), unb64(o.getString("key")), unb64(o.getString("iv")))
    }

    private fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.NO_WRAP)

    private fun unb64(s: String) = Base64.decode(s, Base64.NO_WRAP)
  }
}
