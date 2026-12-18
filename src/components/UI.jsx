import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  Info,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { ACCOUNT_STATUS } from "../utils/academicUtils";

export function LoadingSpinner({ label = "Loading..." }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, padding: 36, color: "var(--text-muted)" }}>
      <Loader2 size={20} className="spin-icon" style={{ animation: "spin 1s linear infinite" }} />
      <span>{label}</span>
      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

export function AlertBanner({ type = "info", title, message, onClose }) {
  if (!message) return null;
  const Icon = type === "success" ? CheckCircle2 : type === "danger" || type === "warning" ? AlertCircle : Info;
  return (
    <div className={`alert alert-${type}`} role="status">
      <Icon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
      <div style={{ flex: 1 }}>
        {title && <div style={{ fontWeight: 700, marginBottom: 2 }}>{title}</div>}
        <div>{message}</div>
      </div>
      {onClose && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Dismiss">
          <X size={15} />
        </button>
      )}
    </div>
  );
}

export function StatusBadge({ status }) {
  const s = String(status || "").toLowerCase();
  let variant = "neutral";
  if (["approved", "present", "checked", "published", "active"].includes(s)) variant = "success";
  else if (["pending", "submitted", "draft", "upcoming"].includes(s)) variant = "warning";
  else if (["rejected", "absent", "suspended", "overdue"].includes(s)) variant = "danger";
  else if (["extra", "resubmitted"].includes(s)) variant = "info";

  const label =
    s === ACCOUNT_STATUS.PENDING
      ? "PENDING APPROVAL"
      : s === ACCOUNT_STATUS.APPROVED
      ? "APPROVED"
      : s === ACCOUNT_STATUS.REJECTED
      ? "REJECTED"
      : status || "—";

  return <span className={`badge badge-${variant}`}>{label}</span>;
}

export function StatCard({ label, value, hint, icon: Icon, color = "#2563eb", bg = "#eff6ff" }) {
  return (
    <div className="stat-card">
      <div>
        <div className="stat-label">{label}</div>
        <div className="stat-value">{value}</div>
        {hint && <div className="stat-hint">{hint}</div>}
      </div>
      {Icon && (
        <div className="stat-icon" style={{ background: bg, color }}>
          <Icon size={20} />
        </div>
      )}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="empty-state">
      {Icon && <Icon size={36} style={{ opacity: 0.45, marginBottom: 10 }} />}
      <div style={{ fontWeight: 600, color: "var(--text)", marginBottom: 4 }}>{title}</div>
      {description && <div style={{ fontSize: "0.875rem", marginBottom: 14 }}>{description}</div>}
      {action}
    </div>
  );
}

export function Modal({ open, title, onClose, children, maxWidth = 640 }) {
  if (!open) return null;
  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3 style={{ margin: 0, fontSize: "1.05rem" }}>{title}</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function FileUploadField({
  label = "Attach File",
  accept = ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.jpg,.jpeg,.png,.webp,.zip",
  file,
  onChange,
  progress = 0,
  uploading = false,
  existingUrl = "",
  existingName = "",
}) {
  return (
    <div className="form-field">
      <label>{label}</label>
      <label
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 12px",
          border: "1px dashed var(--border-strong)",
          borderRadius: "var(--radius-sm)",
          cursor: uploading ? "not-allowed" : "pointer",
          background: "var(--surface-muted)",
        }}
      >
        <Upload size={16} />
        <span style={{ fontSize: "0.85rem", color: "var(--text-muted)", flex: 1 }}>
          {file ? `${file.name} (${(file.size / 1024).toFixed(1)} KB)` : existingName || "Choose file (max 10 MB)..."}
        </span>
        <input
          type="file"
          accept={accept}
          disabled={uploading}
          onChange={(e) => onChange(e.target.files?.[0] || null)}
          style={{ display: "none" }}
        />
      </label>
      {existingUrl && !file && (
        <a href={existingUrl} target="_blank" rel="noreferrer" style={{ fontSize: "0.8rem" }}>
          View current file ({existingName || "Download"})
        </a>
      )}
      {uploading && (
        <div style={{ marginTop: 4 }}>
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${progress}%` }} />
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 3 }}>
            Uploading... {progress}%
          </div>
        </div>
      )}
    </div>
  );
}

function getFileExt(fileName = "", fileUrl = "") {
  const fromName = String(fileName).split(".").pop()?.toLowerCase() || "";
  if (fromName && fromName.length <= 5) return fromName;
  const cleanUrl = String(fileUrl).split("?")[0];
  return cleanUrl.split(".").pop()?.toLowerCase() || "";
}

async function downloadFileFromUrl(fileUrl, fileName = "document") {
  if (!fileUrl) return;
  try {
    const resp = await fetch(fileUrl);
    if (!resp.ok) throw new Error("Fetch failed");
    const blob = await resp.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = fileName || "document";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
  } catch {
    window.open(fileUrl, "_blank", "noopener,noreferrer");
  }
}

export function FilePreviewModal({ file, onClose }) {
  if (!file?.fileUrl) return null;
  const ext = getFileExt(file.fileName, file.fileUrl);
  const isPdf = ext === "pdf";
  const isImage = ["jpg", "jpeg", "png", "webp", "gif"].includes(ext);
  const isOffice = ["doc", "docx", "ppt", "pptx", "xls", "xlsx", "txt"].includes(ext);

  return (
    <Modal
      open={Boolean(file)}
      title={file.fileName || "Document Preview"}
      onClose={onClose}
      maxWidth={920}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
            Viewing inside CampusIQ ({ext ? ext.toUpperCase() : "FILE"})
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => downloadFileFromUrl(file.fileUrl, file.fileName)}
            >
              <Download size={14} /> Download
            </button>
            <a
              href={file.fileUrl}
              target="_blank"
              rel="noreferrer"
              className="btn btn-secondary btn-sm"
            >
              <ExternalLink size={14} /> Open Tab
            </a>
          </div>
        </div>

        {isPdf ? (
          <iframe
            src={file.fileUrl}
            title={file.fileName || "PDF Preview"}
            style={{
              width: "100%",
              height: "70vh",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-sm)",
              background: "#f8fafc",
            }}
          />
        ) : isImage ? (
          <div style={{ textAlign: "center", background: "#f8fafc", padding: 12, borderRadius: "var(--radius-sm)" }}>
            <img
              src={file.fileUrl}
              alt={file.fileName || "Preview"}
              style={{ maxWidth: "100%", maxHeight: "70vh", borderRadius: 6 }}
            />
          </div>
        ) : isOffice ? (
          <iframe
            src={`https://docs.google.com/gview?url=${encodeURIComponent(file.fileUrl)}&embedded=true`}
            title={file.fileName || "Document Preview"}
            style={{
              width: "100%",
              height: "70vh",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-sm)",
              background: "#f8fafc",
            }}
          />
        ) : (
          <div className="alert alert-info">
            Preview is not available for .{ext || "this"} file type. Click <strong>Download</strong> above to save it.
          </div>
        )}
      </div>
    </Modal>
  );
}

export function FileActionButtons({ fileUrl, fileName, onPreview, viewLabel = "View", downloadLabel = "Download" }) {
  if (!fileUrl) return null;
  return (
    <div style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
      {typeof onPreview === "function" && (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => onPreview({ fileUrl, fileName })}
        >
          <Eye size={14} /> {viewLabel}
        </button>
      )}
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() => downloadFileFromUrl(fileUrl, fileName)}
      >
        <Download size={14} /> {downloadLabel}
      </button>
    </div>
  );
}
