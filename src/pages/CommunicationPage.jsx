import { useEffect, useState } from "react";
import { Bell, Megaphone, Plus, Trash2 } from "lucide-react";
import { useAuth } from "../context/useAuth";
import { uploadToCloudinary } from "../services/cloudinary";
import {
  createNotification,
  createRecord,
  deleteRecord,
  fetchCollection,
  logActivity,
} from "../services/firestoreService";
import { formatDateTime, ROLES, toDate } from "../utils/academicUtils";
import {
  AlertBanner,
  EmptyState,
  FileActionButtons,
  FilePreviewModal,
  FileUploadField,
  LoadingSpinner,
} from "../components/UI";

export default function CommunicationPage() {
  const { userProfile } = useAuth();
  const isAdmin = userProfile?.role === ROLES.ADMIN;
  const isTeacher = userProfile?.role === ROLES.TEACHER;
  const isStudent = userProfile?.role === ROLES.STUDENT;

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: "", message: "" });
  const [notices, setNotices] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [browserPerm, setBrowserPerm] = useState(
    typeof Notification !== "undefined" ? Notification.permission : "unsupported"
  );

  const [postForm, setPostForm] = useState({
    kind: "announcement",
    title: "",
    message: "",
    department: "",
    section: "",
  });
  const [attachment, setAttachment] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [previewFile, setPreviewFile] = useState(null);

  const [refreshTick, setRefreshTick] = useState(0);
  const loadAll = () => setRefreshTick((t) => t + 1);

  useEffect(() => {
    if (!userProfile?.uid) return undefined;
    let active = true;
    async function load() {
      try {
        const [nList, aList, notifList, depts] = await Promise.all([
          fetchCollection("notices"),
          fetchCollection("announcements"),
          fetchCollection("notifications"),
          fetchCollection("departments"),
        ]);
        if (!active) return;
        const sortDesc = (x, y) => (toDate(y.createdAt)?.getTime() || 0) - (toDate(x.createdAt)?.getTime() || 0);
        const filterVisible = (item) => {
          if (isAdmin) return true;
          if (item.department && userProfile.department && item.department !== userProfile.department) return false;
          if (item.section && isStudent && item.section !== userProfile.section) return false;
          return true;
        };

        setNotices(nList.filter(filterVisible).sort(sortDesc));
        setAnnouncements(aList.filter(filterVisible).sort(sortDesc));
        setNotifications(
          notifList
            .filter((n) => {
              if (n.targetUserId) return n.targetUserId === userProfile.uid;
              if (n.targetRole && n.targetRole !== "all" && n.targetRole !== userProfile.role) return false;
              return filterVisible(n);
            })
            .sort(sortDesc)
        );
        setDepartments(depts);
      } catch (err) {
        if (active) setFeedback({ type: "danger", message: err.message });
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [userProfile, isAdmin, isStudent, refreshTick]);

  async function requestBrowserAlerts() {
    if (typeof Notification === "undefined") return;
    const perm = await Notification.requestPermission();
    setBrowserPerm(perm);
    if (perm === "granted") {
      new Notification("CampusIQ Smart Alerts Enabled", {
        body: "You will receive browser reminders for schedule updates and deadlines.",
      });
    }
  }

  async function handlePublish(e) {
    e.preventDefault();
    const col = postForm.kind === "notice" ? "notices" : "announcements";
    setUploading(true);
    setUploadProgress(0);
    try {
      let fileMeta = { fileUrl: "", fileName: "", fileSize: 0 };
      if (attachment) {
        fileMeta = await uploadToCloudinary(attachment, {
          folder: "campusiq/notices",
          onProgress: setUploadProgress,
        });
      }

      const id = await createRecord(
        col,
        {
          title: postForm.title.trim(),
          message: postForm.message.trim(),
          department: postForm.department,
          section: postForm.section.trim().toUpperCase(),
          authorId: userProfile.uid,
          authorName: userProfile.fullName,
          authorRole: userProfile.role,
          fileUrl: fileMeta.fileUrl,
          fileName: fileMeta.fileName,
          fileSize: fileMeta.fileSize,
        },
        userProfile
      );

      await createNotification({
        targetRole: "all",
        department: postForm.department,
        section: postForm.section.trim().toUpperCase(),
        title: `${postForm.kind === "notice" ? "Notice" : "Announcement"}: ${postForm.title.trim()}`,
        message: postForm.message.trim().slice(0, 120),
      });

      await logActivity({
        action: `Post ${postForm.kind}`,
        category: "Communication",
        targetId: id,
        summary: postForm.title.trim(),
        actor: userProfile,
      });

      setPostForm({ ...postForm, title: "", message: "" });
      setAttachment(null);
      setFeedback({ type: "success", message: "Published successfully." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    } finally {
      setUploading(false);
    }
  }

  if (loading) return <LoadingSpinner label="Loading notices & smart alerts..." />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <AlertBanner
        type={feedback.type || "info"}
        message={feedback.message}
        onClose={() => setFeedback({ type: "", message: "" })}
      />

      {browserPerm !== "unsupported" && browserPerm !== "granted" && (
        <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Bell size={18} color="var(--primary)" />
            <span style={{ fontSize: "0.9rem" }}>
              Enable browser notifications for lecture reminders, extra classes, and deadline alerts.
            </span>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={requestBrowserAlerts}>
            Enable Browser Alerts
          </button>
        </div>
      )}

      {(isAdmin || isTeacher) && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Publish Notice or Announcement</h2>
          </div>
          <form onSubmit={handlePublish} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="form-grid">
              <div className="form-field">
                <label>Type</label>
                <select
                  className="select"
                  value={postForm.kind}
                  onChange={(e) => setPostForm({ ...postForm, kind: e.target.value })}
                >
                  <option value="announcement">Announcement</option>
                  <option value="notice">Official Notice</option>
                </select>
              </div>
              <div className="form-field">
                <label>Department (Optional)</label>
                <select
                  className="select"
                  value={postForm.department}
                  onChange={(e) => setPostForm({ ...postForm, department: e.target.value })}
                >
                  <option value="">All Departments</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label>Section (Optional)</label>
                <input
                  className="input"
                  placeholder="All Sections or e.g. A"
                  value={postForm.section}
                  onChange={(e) => setPostForm({ ...postForm, section: e.target.value })}
                />
              </div>
            </div>
            <div className="form-field">
              <label>Title</label>
              <input
                className="input"
                required
                value={postForm.title}
                onChange={(e) => setPostForm({ ...postForm, title: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Message</label>
              <textarea
                className="textarea"
                required
                value={postForm.message}
                onChange={(e) => setPostForm({ ...postForm, message: e.target.value })}
              />
            </div>
            <FileUploadField
              label="Attachment (Optional Circular / PDF / Image via Cloudinary)"
              file={attachment}
              onChange={setAttachment}
              progress={uploadProgress}
              uploading={uploading}
            />
            <button type="submit" className="btn btn-primary" style={{ alignSelf: "flex-start" }} disabled={uploading}>
              <Plus size={16} /> {uploading ? "Uploading..." : "Publish"}
            </button>
          </form>
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Official Notices &amp; Announcements</h2>
          </div>
          {notices.length === 0 && announcements.length === 0 ? (
            <EmptyState icon={Megaphone} title="No notices yet" description="Posted announcements will appear here." />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {[
                ...notices.map((n) => ({ ...n, _col: "notices", _badge: "Notice" })),
                ...announcements.map((a) => ({ ...a, _col: "announcements", _badge: "Announcement" })),
              ]
                .sort((a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0))
                .map((item) => (
                  <div
                    key={item.id}
                    style={{
                      padding: 12,
                      border: "1px solid var(--border)",
                      borderRadius: "var(--radius-sm)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <span className="badge badge-info">{item._badge}</span>
                        <strong>{item.title}</strong>
                      </div>
                      {(isAdmin || item.authorId === userProfile.uid) && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => deleteRecord(item._col, item.id).then(loadAll)}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                    <p style={{ margin: "6px 0", fontSize: "0.9rem" }}>{item.message}</p>
                    {item.fileUrl && (
                      <div style={{ marginBottom: 6 }}>
                        <FileActionButtons
                          fileUrl={item.fileUrl}
                          fileName={item.fileName || item.title}
                          onPreview={setPreviewFile}
                        />
                      </div>
                    )}
                    <div style={{ fontSize: "0.75rem", color: "var(--text-subtle)" }}>
                      {item.authorName} · {formatDateTime(item.createdAt)}
                      {item.department ? ` · ${item.department}` : ""}
                      {item.section ? ` Sec ${item.section}` : ""}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">In-App Smart Alerts Feed</h2>
          </div>
          {notifications.length === 0 ? (
            <EmptyState icon={Bell} title="No alerts yet" description="Academic reminders and alerts appear here." />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {notifications.map((n) => (
                <div
                  key={n.id}
                  style={{
                    padding: 12,
                    border: "1px solid var(--border)",
                    borderRadius: "var(--radius-sm)",
                    background: "var(--surface-muted)",
                  }}
                >
                  <div style={{ fontWeight: 600 }}>{n.title}</div>
                  <div style={{ fontSize: "0.86rem", color: "var(--text-muted)", marginTop: 2 }}>
                    {n.message}
                  </div>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-subtle)", marginTop: 4 }}>
                    {formatDateTime(n.createdAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <FilePreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />
    </div>
  );
}
