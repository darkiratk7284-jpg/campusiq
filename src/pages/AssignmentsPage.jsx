import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ClipboardList, Plus, Trash2, Upload } from "lucide-react";
import { serverTimestamp } from "firebase/firestore";
import { useAuth } from "../context/useAuth";
import { uploadToCloudinary } from "../services/cloudinary";
import {
  createNotification,
  createRecord,
  deleteRecord,
  fetchCollection,
  logActivity,
  setRecord,
  updateRecord,
} from "../services/firestoreService";
import {
  ACCOUNT_STATUS,
  formatDateTime,
  formatFileSize,
  isDeadlinePassed,
  ROLES,
  teacherMatchesClass,
} from "../utils/academicUtils";
import {
  AlertBanner,
  EmptyState,
  FileActionButtons,
  FilePreviewModal,
  FileUploadField,
  LoadingSpinner,
  Modal,
  StatusBadge,
} from "../components/UI";

export default function AssignmentsPage() {
  const { userProfile } = useAuth();
  const isAdmin = userProfile?.role === ROLES.ADMIN;
  const isTeacher = userProfile?.role === ROLES.TEACHER;
  const isStudent = userProfile?.role === ROLES.STUDENT;

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: "", message: "" });
  const [assignments, setAssignments] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [sections, setSections] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [students, setStudents] = useState([]);

  // Create Assignment Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [assignForm, setAssignForm] = useState({
    title: "",
    instructions: "",
    sectionId: "",
    subjectId: "",
    deadline: "",
    maxMarks: "20",
  });
  const [assignFile, setAssignFile] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploading, setUploading] = useState(false);

  // Student Submission Modal
  const [submitTarget, setSubmitTarget] = useState(null);
  const [subFile, setSubFile] = useState(null);
  const [subNotes, setSubNotes] = useState("");
  const [subProgress, setSubProgress] = useState(0);
  const [subUploading, setSubUploading] = useState(false);

  // Teacher Review Modal
  const [reviewAssignment, setReviewAssignment] = useState(null);
  const [gradeDrafts, setGradeDrafts] = useState({});
  const [previewFile, setPreviewFile] = useState(null);

  const [refreshTick, setRefreshTick] = useState(0);
  const loadAll = () => setRefreshTick((t) => t + 1);

  useEffect(() => {
    if (!userProfile?.uid) return undefined;
    let active = true;
    async function load() {
      try {
        if (isStudent) {
          const [aList, sList] = await Promise.all([
            fetchCollection("assignments", [
              { field: "department", value: userProfile.department },
              { field: "semester", value: String(userProfile.semester) },
              { field: "section", value: userProfile.section },
            ]),
            fetchCollection("submissions", [{ field: "studentId", value: userProfile.uid }]),
          ]);
          if (!active) return;
          setAssignments(aList);
          setSubmissions(sList);
        } else {
          const [secs, subs, aList, stuList] = await Promise.all([
            fetchCollection("sections"),
            fetchCollection("subjects"),
            isAdmin
              ? fetchCollection("assignments")
              : fetchCollection("assignments", [{ field: "teacherId", value: userProfile.uid }]),
            fetchCollection(
              "users",
              isAdmin
                ? [{ field: "role", value: ROLES.STUDENT }]
                : [
                    { field: "role", value: ROLES.STUDENT },
                    { field: "department", value: userProfile.department },
                  ]
            ),
          ]);

          const allowedSections = isAdmin
            ? secs
            : secs.filter((s) =>
                teacherMatchesClass(userProfile, {
                  sectionId: s.id,
                  department: s.department,
                  semester: s.semester,
                  section: s.name,
                })
              );

          let subList = [];
          if (isAdmin) {
            subList = await fetchCollection("submissions");
          } else if (allowedSections.length > 0) {
            const perSection = await Promise.all(
              allowedSections.map((sec) =>
                fetchCollection("submissions", [{ field: "sectionId", value: sec.id }]).catch(() => [])
              )
            );
            subList = perSection.flat();
          }

          if (!active) return;
          setSections(allowedSections);
          setSubjects(
            isAdmin
              ? subs
              : subs.filter(
                  (sub) =>
                    sub.teacherId === userProfile.uid ||
                    teacherMatchesClass(userProfile, {
                      department: sub.department,
                      semester: sub.semester,
                      section: sub.section,
                    })
                )
          );
          setAssignments(aList);
          setSubmissions(
            isAdmin ? subList : subList.filter((s) => teacherMatchesClass(userProfile, s))
          );
          setStudents(stuList.filter((u) => u.status === ACCOUNT_STATUS.APPROVED));
        }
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

  const submissionByAssignment = useMemo(() => {
    const map = {};
    for (const s of submissions) {
      if (!map[s.assignmentId]) map[s.assignmentId] = [];
      map[s.assignmentId].push(s);
    }
    return map;
  }, [submissions]);

  async function handleCreateAssignment(e) {
    e.preventDefault();
    const sec = sections.find((s) => s.id === assignForm.sectionId);
    const sub = subjects.find((s) => s.id === assignForm.subjectId);
    if (!sec || !sub) {
      setFeedback({ type: "danger", message: "Please select a valid section and subject." });
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    try {
      let fileMeta = { fileUrl: "", fileName: "", fileSize: 0 };
      if (assignFile) {
        fileMeta = await uploadToCloudinary(assignFile, {
          folder: "campusiq/assignments",
          onProgress: setUploadProgress,
        });
      }

      const id = await createRecord(
        "assignments",
        {
          title: assignForm.title.trim(),
          instructions: assignForm.instructions.trim(),
          department: sec.department,
          course: sec.course || "",
          semester: String(sec.semester),
          section: sec.name,
          sectionId: sec.id,
          subjectId: sub.id,
          subjectName: sub.name,
          teacherId: userProfile.uid,
          teacherName: userProfile.fullName,
          deadline: new Date(assignForm.deadline).toISOString(),
          maxMarks: Number(assignForm.maxMarks) || 20,
          fileUrl: fileMeta.fileUrl,
          fileName: fileMeta.fileName,
          fileSize: fileMeta.fileSize,
        },
        userProfile
      );

      await createNotification({
        targetRole: ROLES.STUDENT,
        department: sec.department,
        section: sec.name,
        title: `New Assignment: ${assignForm.title.trim()}`,
        message: `${sub.name} · Due ${formatDateTime(assignForm.deadline)}`,
      });

      await logActivity({
        action: "Create Assignment",
        category: "Assignments",
        targetId: id,
        summary: `Posted "${assignForm.title}" for ${sec.department} Sem ${sec.semester} Sec ${sec.name}`,
        actor: userProfile,
      });

      setCreateOpen(false);
      setAssignForm({
        title: "",
        instructions: "",
        sectionId: "",
        subjectId: "",
        deadline: "",
        maxMarks: "20",
      });
      setAssignFile(null);
      setFeedback({ type: "success", message: "Assignment published successfully." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message || "Assignment upload failed." });
    } finally {
      setUploading(false);
    }
  }

  async function handleStudentSubmit(e) {
    e.preventDefault();
    if (!submitTarget || !subFile) return;

    const existing = (submissionByAssignment[submitTarget.id] || [])[0];
    if (existing?.status === "checked") {
      setFeedback({ type: "warning", message: "Checked submissions cannot be overwritten." });
      return;
    }

    setSubUploading(true);
    setSubProgress(0);
    try {
      const uploaded = await uploadToCloudinary(subFile, {
        folder: `campusiq/submissions/${submitTarget.id}`,
        onProgress: setSubProgress,
      });

      // Deterministic ID prevents duplicate submissions for the same assignment + student
      const submissionDocId = `${submitTarget.id}__${userProfile.uid}`;
      await setRecord(
        "submissions",
        submissionDocId,
        {
          assignmentId: submitTarget.id,
          assignmentTitle: submitTarget.title,
          studentId: userProfile.uid,
          studentName: userProfile.fullName,
          rollNumber: userProfile.rollNumber || "",
          department: userProfile.department,
          semester: String(userProfile.semester),
          section: userProfile.section,
          sectionId: submitTarget.sectionId || userProfile.sectionId || "",
          teacherId: submitTarget.teacherId || "",
          subjectId: submitTarget.subjectId,
          subjectName: submitTarget.subjectName,
          fileUrl: uploaded.fileUrl,
          fileName: uploaded.fileName,
          fileSize: uploaded.fileSize,
          notes: subNotes.trim(),
          status: "submitted",
          submittedAt: serverTimestamp(),
          late: isDeadlinePassed(submitTarget.deadline),
        },
        userProfile
      );

      setSubmitTarget(null);
      setSubFile(null);
      setSubNotes("");
      setFeedback({ type: "success", message: "Assignment submitted successfully." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message || "Submission failed." });
    } finally {
      setSubUploading(false);
    }
  }

  function openReviewModal(assignment) {
    const subs = submissionByAssignment[assignment.id] || [];
    const drafts = {};
    subs.forEach((s) => {
      drafts[s.id] = {
        marksAwarded: s.marksAwarded ?? "",
        feedback: s.feedback || "",
      };
    });
    setGradeDrafts(drafts);
    setReviewAssignment(assignment);
  }

  async function handleGradeSubmission(submission) {
    const draft = gradeDrafts[submission.id] || {};
    const marks = Number(draft.marksAwarded);
    const max = Number(reviewAssignment?.maxMarks || 100);
    if (!Number.isFinite(marks) || marks < 0 || marks > max) {
      setFeedback({ type: "danger", message: `Marks must be between 0 and ${max}.` });
      return;
    }
    try {
      await updateRecord(
        "submissions",
        submission.id,
        {
          status: "checked",
          marksAwarded: marks,
          feedback: (draft.feedback || "").trim(),
          reviewedBy: userProfile.uid,
          reviewedAt: serverTimestamp(),
        },
        userProfile
      );
      await createNotification({
        targetUserId: submission.studentId,
        title: `Assignment Checked: ${reviewAssignment.title}`,
        message: `Marks: ${marks}/${max}${draft.feedback ? ` · "${draft.feedback}"` : ""}`,
      });
      setFeedback({ type: "success", message: `Checked submission for ${submission.studentName}.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  async function handleDeleteAssignment(assignment) {
    if (!window.confirm(`Delete assignment "${assignment.title}"?`)) return;
    try {
      await deleteRecord("assignments", assignment.id);
      setFeedback({ type: "success", message: "Assignment deleted." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  if (loading) return <LoadingSpinner label="Loading assignments..." />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <AlertBanner
        type={feedback.type || "info"}
        message={feedback.message}
        onClose={() => setFeedback({ type: "", message: "" })}
      />

      <div className="toolbar">
        <div>
          <h2 style={{ margin: 0, fontSize: "1.1rem" }}>
            {isStudent ? "My Section Assignments" : "Assignment & Submission Manager"}
          </h2>
        </div>
        {(isTeacher || isAdmin) && (
          <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
            <Plus size={16} /> Create Assignment
          </button>
        )}
      </div>

      {assignments.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={ClipboardList}
            title="No assignments yet"
            description={
              isStudent
                ? "Your teachers have not posted assignments for your section yet."
                : "Create an assignment for your assigned section to begin collecting submissions."
            }
          />
        </div>
      ) : (
        <div style={{ display: "grid", gap: 14 }}>
          {assignments.map((a) => {
            const subs = submissionByAssignment[a.id] || [];
            const mySub = isStudent ? subs[0] : null;
            const pastDue = isDeadlinePassed(a.deadline);
            const enrolledCount = !isStudent
              ? students.filter(
                  (stu) =>
                    stu.department === a.department &&
                    String(stu.semester) === String(a.semester) &&
                    stu.section === a.section
                ).length
              : 0;
            const checkedCount = subs.filter((s) => s.status === "checked").length;

            return (
              <div key={a.id} className="card">
                <div className="card-header">
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <h3 className="card-title">{a.title}</h3>
                      <span className="badge badge-info">{a.subjectName}</span>
                      <span className="badge badge-neutral">
                        Sem {a.semester} · Sec {a.section}
                      </span>
                      {pastDue && <span className="badge badge-danger">Deadline Passed</span>}
                    </div>
                    <p className="card-subtitle">
                      Due: {formatDateTime(a.deadline)} · Max Marks: {a.maxMarks || 20} · Faculty:{" "}
                      {a.teacherName || "Teacher"}
                    </p>
                  </div>

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {a.fileUrl && (
                      <FileActionButtons
                        fileUrl={a.fileUrl}
                        fileName={a.fileName || `${a.title}.pdf`}
                        onPreview={setPreviewFile}
                        viewLabel="View Brief"
                        downloadLabel="Download"
                      />
                    )}
                    {isStudent && mySub?.status !== "checked" && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          setSubmitTarget(a);
                          setSubNotes(mySub?.notes || "");
                          setSubFile(null);
                        }}
                      >
                        <Upload size={14} /> {mySub ? "Resubmit Copy" : "Submit Work"}
                      </button>
                    )}
                    {(isTeacher || isAdmin) && (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => openReviewModal(a)}
                        >
                          Submissions ({subs.length}/{enrolledCount || subs.length}) · Checked {checkedCount}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDeleteAssignment(a)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {a.instructions && (
                  <p style={{ margin: "0 0 10px", fontSize: "0.9rem", color: "var(--text-muted)" }}>
                    {a.instructions}
                  </p>
                )}

                {isStudent && (
                  <div
                    style={{
                      padding: "10px 12px",
                      background: "var(--surface-muted)",
                      borderRadius: "var(--radius-sm)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 10,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <StatusBadge status={mySub ? mySub.status : pastDue ? "overdue" : "pending"} />
                      {mySub && (
                        <>
                          <span style={{ fontSize: "0.84rem" }}>
                            Uploaded {mySub.fileName} ({formatFileSize(mySub.fileSize)}) ·{" "}
                            {formatDateTime(mySub.submittedAt)}
                          </span>
                          <FileActionButtons
                            fileUrl={mySub.fileUrl}
                            fileName={mySub.fileName}
                            onPreview={setPreviewFile}
                            viewLabel="View My Copy"
                            downloadLabel="Download"
                          />
                        </>
                      )}
                    </div>

                    {mySub?.status === "checked" && (
                      <div style={{ fontSize: "0.86rem", fontWeight: 600, color: "var(--success)" }}>
                        Score: {mySub.marksAwarded}/{a.maxMarks || 20}
                        {mySub.feedback ? ` · Feedback: "${mySub.feedback}"` : ""}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create Assignment Modal */}
      <Modal open={createOpen} title="Create New Assignment" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreateAssignment} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="form-field">
            <label>Title</label>
            <input
              className="input"
              required
              value={assignForm.title}
              onChange={(e) => setAssignForm({ ...assignForm, title: e.target.value })}
            />
          </div>
          <div className="form-grid">
            <div className="form-field">
              <label>Target Section</label>
              <select
                className="select"
                required
                value={assignForm.sectionId}
                onChange={(e) => setAssignForm({ ...assignForm, sectionId: e.target.value })}
              >
                <option value="">Select section</option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.department} · Sem {s.semester} · Sec {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Subject</label>
              <select
                className="select"
                required
                value={assignForm.subjectId}
                onChange={(e) => setAssignForm({ ...assignForm, subjectId: e.target.value })}
              >
                <option value="">Select subject</option>
                {subjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.code} - {sub.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="form-grid">
            <div className="form-field">
              <label>Submission Deadline</label>
              <input
                type="datetime-local"
                className="input"
                required
                value={assignForm.deadline}
                onChange={(e) => setAssignForm({ ...assignForm, deadline: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Max Marks</label>
              <input
                type="number"
                className="input"
                min={1}
                required
                value={assignForm.maxMarks}
                onChange={(e) => setAssignForm({ ...assignForm, maxMarks: e.target.value })}
              />
            </div>
          </div>
          <div className="form-field">
            <label>Instructions</label>
            <textarea
              className="textarea"
              value={assignForm.instructions}
              onChange={(e) => setAssignForm({ ...assignForm, instructions: e.target.value })}
            />
          </div>
          <FileUploadField
            label="Assignment File (PDF, DOC, ZIP, Images)"
            file={assignFile}
            onChange={setAssignFile}
            progress={uploadProgress}
            uploading={uploading}
          />
          <button type="submit" className="btn btn-primary" disabled={uploading}>
            {uploading ? "Uploading..." : "Publish Assignment"}
          </button>
        </form>
      </Modal>

      {/* Student Submission Modal */}
      <Modal
        open={Boolean(submitTarget)}
        title={`Submit Assignment — ${submitTarget?.title || ""}`}
        onClose={() => setSubmitTarget(null)}
      >
        <form onSubmit={handleStudentSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <FileUploadField
            label="Your Soft-Copy Submission (Required)"
            file={subFile}
            onChange={setSubFile}
            progress={subProgress}
            uploading={subUploading}
          />
          <div className="form-field">
            <label>Student Notes (Optional)</label>
            <textarea
              className="textarea"
              value={subNotes}
              onChange={(e) => setSubNotes(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={subUploading || !subFile}>
            {subUploading ? "Uploading..." : "Upload & Submit"}
          </button>
        </form>
      </Modal>

      {/* Teacher Review Modal */}
      <Modal
        open={Boolean(reviewAssignment)}
        title={`Submissions — ${reviewAssignment?.title || ""}`}
        onClose={() => setReviewAssignment(null)}
        maxWidth={820}
      >
        {reviewAssignment && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {(submissionByAssignment[reviewAssignment.id] || []).length === 0 ? (
              <EmptyState title="No submissions yet" description="Students have not uploaded copies yet." />
            ) : (
              (submissionByAssignment[reviewAssignment.id] || []).map((sub) => {
                const draft = gradeDrafts[sub.id] || { marksAwarded: "", feedback: "" };
                return (
                  <div
                    key={sub.id}
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: "var(--radius-md)",
                      padding: 14,
                      display: "flex",
                      flexDirection: "column",
                      gap: 10,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                      <div>
                        <strong>{sub.studentName}</strong> ({sub.rollNumber})
                        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                          Submitted {formatDateTime(sub.submittedAt)} {sub.late ? "· LATE" : ""}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <StatusBadge status={sub.status} />
                        {sub.fileUrl && (
                          <FileActionButtons
                            fileUrl={sub.fileUrl}
                            fileName={sub.fileName}
                            onPreview={setPreviewFile}
                            viewLabel="View Copy"
                            downloadLabel="Download"
                          />
                        )}
                      </div>
                    </div>

                    <div className="form-grid">
                      <div className="form-field">
                        <label>Marks (Max {reviewAssignment.maxMarks || 20})</label>
                        <input
                          type="number"
                          className="input"
                          min={0}
                          max={reviewAssignment.maxMarks || 20}
                          value={draft.marksAwarded}
                          onChange={(e) =>
                            setGradeDrafts((prev) => ({
                              ...prev,
                              [sub.id]: { ...draft, marksAwarded: e.target.value },
                            }))
                          }
                        />
                      </div>
                      <div className="form-field">
                        <label>Remarks / Feedback</label>
                        <input
                          className="input"
                          value={draft.feedback}
                          onChange={(e) =>
                            setGradeDrafts((prev) => ({
                              ...prev,
                              [sub.id]: { ...draft, feedback: e.target.value },
                            }))
                          }
                        />
                      </div>
                      <div className="form-field" style={{ justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          onClick={() => handleGradeSubmission(sub)}
                        >
                          <CheckCircle2 size={14} /> Mark Checked
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </Modal>

      <FilePreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />
    </div>
  );
}
