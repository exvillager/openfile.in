import { z } from "zod";
import { MAX_UPLOAD_FILE_SIZE } from "../../constant";

// OAuth schema (disabled)
// export const authSchema = z.object({
//     token: z.string().min(1, 'Access token is required'),
// });

export const registerSchema = z.object({
  username: z
    .string()
    .min(3, "Username must be at least 3 characters")
    .max(50, "Username is too long"),
  password: z
    .string()
    .min(4, "Password must be at least 4 characters")
    .max(100, "Password is too long"),
});

export const loginSchema = z.object({
  username: z.string().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});

const pin = z.string().regex(/^\d{4,6}$/, "PIN must be 4 to 6 digits");

export const setPinSchema = z.object({
  pin,
  // Required when a PIN already exists (changing it).
  currentPin: pin.optional(),
});

export const verifyPinSchema = z.object({ pin });

export const setLockEnabledSchema = z.object({
  pin,
  shouldLock: z.boolean(),
});

export const createLinkSchema = z.object({
  maxUploads: z.number().min(1),
  allowedFileType: z.array(z.string()).optional(),
  expiresAt: z.string().datetime(),
  name: z.string().optional(),
  expireAfterFirstUpload: z.boolean().optional().default(false),
});

export type CreateLinkBody = z.infer<typeof createLinkSchema>;

export const updateLinkSchema = z
  .object({
    name: z.string().max(255, "Name is too long").optional(),
    expiresAt: z.string().datetime().optional(),
    maxUploads: z.number().int().min(1).optional(),
  })
  .refine((d) => d.name !== undefined || d.expiresAt !== undefined || d.maxUploads !== undefined, {
    message: "Provide at least one field to update",
  });

export type UpdateLinkBody = z.infer<typeof updateLinkSchema>;

export const bulkDeleteLinkSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, "Provide at least one link id").max(100),
});

export type BulkDeleteLinkBody = z.infer<typeof bulkDeleteLinkSchema>;

export const secretKeySchema = z.object({
  secretKey: z.string().min(4, "Secret key is required"),
});

export const fileSchema = z
  .custom<File>((file) => file instanceof File)
  .refine(
    (file) => {
      const mime = file.type;
      return mime.startsWith("image/") || mime.startsWith("video/");
    },
    {
      message: "Only image and video files are allowed.",
    },
  );

export const uploadRequestSchema = z.object({
  mimeType: z.string().optional().default("application/octet-stream"),
  fileSize: z
    .number({
      error: (issue) =>
        issue.input === undefined ? "File size is required." : "File size must be a number.",
    })
    .int("File size must be a whole number of bytes.")
    .positive("File size must be greater than zero.")
    .max(MAX_UPLOAD_FILE_SIZE, "File size exceeds the maximum allowed limit."),
});

export const notifyUploadSchema = z.object({
  s3Key: z.string().min(1, "s3Key required"),
  fileSize: z
    .number({
      error: (issue) =>
        issue.input === undefined ? "File size is required." : "File size must be a number.",
    })
    .positive("File size must be greater than zero.")
    .max(MAX_UPLOAD_FILE_SIZE, "File size exceeds the maximum allowed limit."),
  name: z.string().optional(),
});

export const uuidSchema = z.string().uuid("Invalid ID format");

export const updateFileFilterSchema = z.object({
  filter: z.enum(["HIDE", "STAR"]).nullable(),
});

export const bulkUpdateFileFilterSchema = z.object({
  fileIds: z.array(uuidSchema).min(1, "Provide at least one file id").max(100),
  filter: z.enum(["HIDE", "STAR"]).nullable(),
});

export const bulkDeleteFileSchema = z.object({
  fileIds: z.array(uuidSchema).min(1, "Provide at least one file id").max(100),
});

// export const downloadPreSignedRequestSchema = z.object({
//     token: z.string(),
//     s3key: z.string(),
//     fileId: z.coerce.number()
// })
