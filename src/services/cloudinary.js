const DEFAULT_ALLOWED_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/zip",
];

const DEFAULT_ALLOWED_EXTENSIONS = [
  "pdf",
  "doc",
  "docx",
  "ppt",
  "pptx",
  "xls",
  "xlsx",
  "txt",
  "jpg",
  "jpeg",
  "png",
  "webp",
  "zip",
];

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Validate a file's extension, MIME type, and size before uploading.
 */
export function validateUploadFile(file, options = {}) {
  const maxBytes = options.maxBytes || MAX_FILE_SIZE_BYTES;
  const allowedTypes = options.allowedTypes || DEFAULT_ALLOWED_TYPES;
  const allowedExtensions = options.allowedExtensions || DEFAULT_ALLOWED_EXTENSIONS;

  if (!file) {
    return { valid: false, error: "Please select a file to upload." };
  }

  if (file.size <= 0) {
    return { valid: false, error: "Selected file is empty." };
  }

  if (file.size > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(1);
    return { valid: false, error: `File size exceeds the ${maxMb} MB limit.` };
  }

  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  const typeMatch = file.type ? allowedTypes.includes(file.type) : true;
  const extMatch = allowedExtensions.includes(ext);

  if (!extMatch || !typeMatch) {
    return {
      valid: false,
      error: `Unsupported file type (.${ext || "unknown"}). Allowed: ${allowedExtensions.join(", ")}`,
    };
  }

  return { valid: true, error: null };
}

/**
 * Upload a file to Cloudinary using the configured unsigned upload preset.
 * Never resolves unless Cloudinary confirms a valid secure_url.
 */
export function uploadToCloudinary(file, options = {}) {
  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim();
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET?.trim();

  if (!cloudName || !uploadPreset) {
    return Promise.reject(
      new Error("Cloudinary is not configured. Check VITE_CLOUDINARY_CLOUD_NAME and VITE_CLOUDINARY_UPLOAD_PRESET in .env.")
    );
  }

  const validation = validateUploadFile(file, options);
  if (!validation.valid) {
    return Promise.reject(new Error(validation.error));
  }

  const folder = options.folder || "campusiq";
  const onProgress = options.onProgress;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/auto/upload`;

    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", uploadPreset);
    formData.append("folder", folder);

    xhr.open("POST", endpoint, true);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && typeof onProgress === "function") {
        const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 200 && xhr.status < 300 && data.secure_url) {
          if (typeof onProgress === "function") onProgress(100);
          resolve({
            fileUrl: data.secure_url,
            publicId: data.public_id || "",
            fileName: file.name,
            fileSize: file.size,
            fileType: file.type || data.format || "",
            resourceType: data.resource_type || "raw",
          });
        } else {
          const msg = data?.error?.message || `Upload failed with status ${xhr.status}`;
          reject(new Error(msg));
        }
      } catch {
        reject(new Error("Invalid response received from Cloudinary."));
      }
    };

    xhr.onerror = () => {
      reject(new Error("Network error while uploading file to Cloudinary."));
    };

    xhr.onabort = () => {
      reject(new Error("File upload was cancelled."));
    };

    xhr.send(formData);
  });
}
