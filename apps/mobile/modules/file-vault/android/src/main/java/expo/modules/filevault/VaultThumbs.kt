package expo.modules.filevault

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.os.Build
import android.content.res.AssetFileDescriptor
import android.media.ThumbnailUtils
import androidx.annotation.RequiresApi
import java.io.ByteArrayOutputStream
import java.io.File

/**
 * Square JPEG thumbnails of vault entries, made straight from the encrypted data through a
 * decrypt-on-read file descriptor ([VaultFds]): images decode at a reduced size, videos read one
 * frame, and no plaintext file is written. API 26+.
 */
@RequiresApi(Build.VERSION_CODES.O)
internal object VaultThumbs {
  const val SIZE = 192
  private const val QUALITY = 75

  /** JPEG bytes, or null if this file can't produce one (unsupported/corrupt format). */
  fun make(context: Context, data: File, meta: Meta, kind: String): ByteArray? {
    val bitmap = when (kind) {
      "image" -> decodeImage(context, data, meta)
      "video" -> videoFrame(context, data, meta)
      else -> null
    } ?: return null
    val square = ThumbnailUtils.extractThumbnail(bitmap, SIZE, SIZE, ThumbnailUtils.OPTIONS_RECYCLE_INPUT)
    return ByteArrayOutputStream().use { out ->
      square.compress(Bitmap.CompressFormat.JPEG, QUALITY, out)
      square.recycle()
      out.toByteArray()
    }
  }

  private fun decodeImage(context: Context, data: File, meta: Meta): Bitmap? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) decodeWithImageDecoder(context, data, meta)
    else decodeWithBitmapFactory(context, data, meta)

  // ImageDecoder: handles HEIC and EXIF rotation itself, and decodes at the target size.
  @RequiresApi(Build.VERSION_CODES.Q)
  private fun decodeWithImageDecoder(context: Context, data: File, meta: Meta): Bitmap? = runCatching {
    val source = ImageDecoder.createSource {
      AssetFileDescriptor(VaultFds.open(context, data, meta), 0, AssetFileDescriptor.UNKNOWN_LENGTH)
    }
    ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
      val (w, h) = info.size.width to info.size.height
      val scale = (SIZE * 2).toFloat() / minOf(w, h)
      if (scale < 1f) decoder.setTargetSize((w * scale).toInt().coerceAtLeast(1), (h * scale).toInt().coerceAtLeast(1))
      decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
    }
  }.getOrNull()

  private fun decodeWithBitmapFactory(context: Context, data: File, meta: Meta): Bitmap? = runCatching {
    VaultFds.open(context, data, meta).use { pfd ->
      val fd = pfd.fileDescriptor
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFileDescriptor(fd, null, bounds)
      if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@use null
      var sample = 1
      while (minOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= SIZE * 2) sample *= 2
      val bmp = BitmapFactory.decodeFileDescriptor(fd, null, BitmapFactory.Options().apply { inSampleSize = sample })
        ?: return@use null
      val degrees = VaultFds.open(context, data, meta).use { exifFd ->
        when (ExifInterface(exifFd.fileDescriptor).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)) {
          ExifInterface.ORIENTATION_ROTATE_90 -> 90f
          ExifInterface.ORIENTATION_ROTATE_180 -> 180f
          ExifInterface.ORIENTATION_ROTATE_270 -> 270f
          else -> 0f
        }
      }
      if (degrees == 0f) bmp
      else Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, Matrix().apply { postRotate(degrees) }, true)
    }
  }.getOrNull()

  private fun videoFrame(context: Context, data: File, meta: Meta): Bitmap? = runCatching {
    VaultFds.open(context, data, meta).use { pfd ->
      val r = MediaMetadataRetriever()
      try {
        r.setDataSource(pfd.fileDescriptor)
        val at = 1_000_000L // 1s in: skips black first frames
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
          r.getScaledFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, SIZE * 2, SIZE * 2)
            ?: r.getScaledFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, SIZE * 2, SIZE * 2)
        } else {
          r.getFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC) ?: r.frameAtTime
        }
      } finally {
        r.release()
      }
    }
  }.getOrNull()
}
