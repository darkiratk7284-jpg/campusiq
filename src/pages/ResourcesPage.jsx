import { useEffect, useMemo, useState } from "react";
import { BookOpen, FileText, Plus, Search, Trash2 } from "lucide-react";
import { useAuth } from "../context/useAuth";
import { uploadToCloudinary } from "../services/cloudinary";
import {
  createRecord,
  deleteRecord,
  fetchCollection,
  logActivity,
} from "../services/firestoreService";
import { formatDate, formatFileSize, ROLES } from "../utils/academicUtils";
import {
  AlertBanner,
  EmptyState,
  FileActionButtons,
  FilePreviewModal,
  FileUploadField,
  LoadingSpinner,
  Modal,
} from "../components/UI";

export default function ResourcesPage() {
  const { userProfile } = useAuth();
  const isAdmin = userProfile?.role === ROLES.ADMIN;
  const isTeacher = userProfile?.role === ROLES.TEACHER;
  const isStudent = userProfile?.role === ROLES.STUDENT;

  const [tab, setTab] = useState("materials"); // materials | pyq
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: "", message: "" });
  const [materials, setMaterials] = useState([]);
  const [papers, setPapers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [courses, setCourses] = useState([]);
  const [subjects, setSubjects] = useState([]);

  const [search, setSearch] = useState("");
  const [yearFilter, setYearFilter] = useState("");

  const [uploadOpen, setUploadOpen] = useState(false);
  const [previewFile, setPreviewFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [file, setFile] = useState(null);
  const [form, setForm] = useState({
    title: "",
    department: userProfile?.department || "",
    course: "",
    semester: "1",
    section: "",
    subjectName: "",
    examYear: String(new Date().getFullYear() - 1),
    paperType: "FINAL EXAMINATION",
    description: "",
  });

  const [refreshTick, setRefreshTick] = useState(0);
  const loadAll = () => setRefreshTick((t) => t + 1);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [mats, pyqs, depts, crs, subs] = await Promise.all([
          fetchCollection("studyMaterials"),
          fetchCollection("questionPapers"),
          fetchCollection("departments"),
          fetchCollection("courses"),
          fetchCollection("subjects"),
        ]);
        if (!active) return;
        setMaterials(mats);
        setPapers(pyqs);
        setDepartments(depts);
        setCourses(crs);
        setSubjects(subs);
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
  }, [refreshTick]);

  const visibleItems = useMemo(() => {
    const source = tab === "materials" ? materials : papers;
    const q = search.trim().toLowerCase();
    return source.filter((item) => {
      if (isStudent) {
        if (item.department && item.department !== userProfile.department) return false;
        if (item.section && item.section !== userProfile.section) return false;
      }
      if (tab === "pyq" && yearFilter && String(item.examYear) !== String(yearFilter)) return false;
      if (!q) return true;
      return (
        item.title?.toLowerCase().includes(q) ||
        item.subjectName?.toLowerCase().includes(q) ||
        item.department?.toLowerCase().includes(q) ||
        item.paperType?.toLowerCase().includes(q)
      );
    });
  }, [tab, materials, papers, search, yearFilter, isStudent, userProfile]);

  async function handleUpload(e) {
    e.preventDefault();
    if (!file) {
      setFeedback({ type: "danger", message: "Please attach a file." });
      return;
    }

    setUploading(true);
    setProgress(0);
    try {
      const folder = tab === "materials" ? "campusiq/materials" : "campusiq/question-papers";
      const uploaded = await uploadToCloudinary(file, { folder, onProgress: setProgress });
      const col = tab === "materials" ? "studyMaterials" : "questionPapers";

      const id = await createRecord(
        col,
        {
          title: form.title.trim(),
          department: form.department,
          course: form.course,
          semester: String(form.semester),
          section: form.section,
          subjectName: form.subjectName.trim(),
          description: form.description.trim(),
          ...(tab === "pyq"
            ? { examYear: String(form.examYear), paperType: form.paperType }
            : {}),
          fileUrl: uploaded.fileUrl,
          fileName: uploaded.fileName,
          fileSize: uploaded.fileSize,
          teacherId: userProfile.uid,
          authorName: userProfile.fullName,
        },
        userProfile
      );

      await logActivity({
        action: tab === "materials" ? "Upload Study Material" : "Upload PYQ Paper",
        category: "Resources",
        targetId: id,
        summary: `Uploaded "${form.title}" (${form.subjectName})`,
        actor: userProfile,
      });

      setUploadOpen(false);
      setFile(null);
      setForm({
        ...form,
        title: "",
        description: "",
      });
      setFeedback({
        type: "success",
        message: tab === "materials" ? "Study material uploaded." : "Question paper uploaded.",
      });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(item) {
    if (!window.confirm(`Delete "${item.title}"?`)) return;
    const col = tab === "materials" ? "studyMaterials" : "questionPapers";
    try {
      await deleteRecord(col, item.id);
      setFeedback({ type: "success", message: "Resource deleted." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  if (loading) return <LoadingSpinner label="Loading study resources & question papers..." />;

  const availableYears = [...new Set(papers.map((p) => p.examYear).filter(Boolean))].sort(
    (a, b) => Number(b) - Number(a)
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <AlertBanner
        type={feedback.type || "info"}
        message={feedback.message}
        onClose={() => setFeedback({ type: "", message: "" })}
      />

      <div className="toolbar">
        <div className="tabs" style={{ borderBottom: "none", paddingBottom: 0 }}>
          <button
            type="button"
            className={`tab-btn ${tab === "materials" ? "active" : ""}`}
            onClick={() => setTab("materials")}
          >
            Study Materials &amp; Notes ({materials.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "pyq" ? "active" : ""}`}
            onClick={() => setTab("pyq")}
          >
            Previous Year Question Papers ({papers.length})
          </button>
        </div>

        <div className="toolbar-group">
          <div style={{ position: "relative" }}>
            <Search
              size={15}
              style={{
                position: "absolute",
                left: 10,
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--text-subtle)",
              }}
            />
            <input
              className="input"
              placeholder="Search subject or title..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ paddingLeft: 32, minWidth: 210 }}
            />
          </div>

          {tab === "pyq" && (
            <select
              className="select"
              style={{ width: 140 }}
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
            >
              <option value="">All Years</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          )}

          {(isAdmin || isTeacher) && (
            <button type="button" className="btn btn-primary" onClick={() => setUploadOpen(true)}>
              <Plus size={16} /> Upload {tab === "materials" ? "Material" : "Question Paper"}
            </button>
          )}
        </div>
      </div>

      <div className="card">
        {visibleItems.length === 0 ? (
          <EmptyState
            icon={tab === "materials" ? BookOpen : FileText}
            title={tab === "materials" ? "No study materials found" : "No question papers found"}
            description="Uploaded notes and previous-year question papers will appear here."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Subject</th>
                  <th>Department / Sem</th>
                  {tab === "pyq" && <th>Year &amp; Type</th>}
                  <th>Uploaded By</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{item.title}</div>
                      {item.description && (
                        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                          {item.description}
                        </div>
                      )}
                    </td>
                    <td>{item.subjectName || "—"}</td>
                    <td>
                      {item.department} · Sem {item.semester}
                      {item.section ? ` · Sec ${item.section}` : ""}
                    </td>
                    {tab === "pyq" && (
                      <td>
                        <span className="badge badge-info">
                          {item.examYear} · {item.paperType}
                        </span>
                      </td>
                    )}
                    <td>
                      <div>{item.authorName || "Faculty"}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-subtle)" }}>
                        {formatDate(item.createdAt)} · {formatFileSize(item.fileSize)}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <FileActionButtons
                          fileUrl={item.fileUrl}
                          fileName={item.fileName || item.title}
                          onPreview={setPreviewFile}
                        />
                        {(isAdmin || (isTeacher && item.teacherId === userProfile.uid)) && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDelete(item)}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={uploadOpen}
        title={tab === "materials" ? "Upload Study Material" : "Upload Previous Year Question Paper"}
        onClose={() => setUploadOpen(false)}
      >
        <form onSubmit={handleUpload} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="form-field">
            <label>Title</label>
            <input
              className="input"
              required
              placeholder={tab === "materials" ? "e.g. Unit 3 Lecture Notes" : "e.g. DBMS End Sem Paper 2025"}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </div>

          <div className="form-grid">
            <div className="form-field">
              <label>Department</label>
              <select
                className="select"
                required
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
              >
                <option value="">Select department</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Course</label>
              <select
                className="select"
                value={form.course}
                onChange={(e) => setForm({ ...form, course: e.target.value })}
              >
                <option value="">All courses</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-grid">
            <div className="form-field">
              <label>Semester</label>
              <select
                className="select"
                value={form.semester}
                onChange={(e) => setForm({ ...form, semester: e.target.value })}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                  <option key={s} value={String(s)}>
                    Semester {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Subject</label>
              <input
                className="input"
                list="subject-suggestions"
                required
                value={form.subjectName}
                onChange={(e) => setForm({ ...form, subjectName: e.target.value })}
              />
              <datalist id="subject-suggestions">
                {subjects.map((sub) => (
                  <option key={sub.id} value={sub.name} />
                ))}
              </datalist>
            </div>
          </div>

          {tab === "pyq" && (
            <div className="form-grid">
              <div className="form-field">
                <label>Examination Year</label>
                <input
                  type="number"
                  className="input"
                  required
                  value={form.examYear}
                  onChange={(e) => setForm({ ...form, examYear: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>Paper Type</label>
                <select
                  className="select"
                  value={form.paperType}
                  onChange={(e) => setForm({ ...form, paperType: e.target.value })}
                >
                  <option value="MST-1">MST-1</option>
                  <option value="MST-2">MST-2</option>
                  <option value="FINAL EXAMINATION">FINAL EXAMINATION</option>
                  <option value="MODEL PAPER">MODEL PAPER</option>
                </select>
              </div>
            </div>
          )}

          {tab === "materials" && (
            <div className="form-field">
              <label>Target Section (leave empty for all sections in semester)</label>
              <input
                className="input"
                placeholder="e.g. A"
                value={form.section}
                onChange={(e) => setForm({ ...form, section: e.target.value.toUpperCase() })}
              />
            </div>
          )}

          <div className="form-field">
            <label>Description (Optional)</label>
            <textarea
              className="textarea"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>

          <FileUploadField
            label="Resource File (PDF recommended)"
            file={file}
            onChange={setFile}
            progress={progress}
            uploading={uploading}
          />

          <button type="submit" className="btn btn-primary" disabled={uploading}>
            {uploading ? "Uploading..." : "Upload Resource"}
          </button>
        </form>
      </Modal>

      <FilePreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />
    </div>
  );
}
