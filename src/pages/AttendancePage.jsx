import { useEffect, useMemo, useState } from "react";
import { CheckSquare, Save } from "lucide-react";
import { useAuth } from "../context/useAuth";
import {
  fetchCollection,
  getRecord,
  logActivity,
  saveAttendanceBatch,
} from "../services/firestoreService";
import {
  ACCOUNT_STATUS,
  calcPercentage,
  getLocalDateString,
  ROLES,
  teacherMatchesClass,
} from "../utils/academicUtils";
import { AlertBanner, EmptyState, LoadingSpinner, StatusBadge } from "../components/UI";

export default function AttendancePage() {
  const { userProfile } = useAuth();
  const isAdmin = userProfile?.role === ROLES.ADMIN;
  const isTeacher = userProfile?.role === ROLES.TEACHER;
  const isStudent = userProfile?.role === ROLES.STUDENT;

  const [tab, setTab] = useState(isStudent ? "history" : "mark");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ type: "", message: "" });

  const [sections, setSections] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [students, setStudents] = useState([]);
  const [attendanceRecords, setAttendanceRecords] = useState([]);

  const [selectedSectionId, setSelectedSectionId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [selectedDate, setSelectedDate] = useState(getLocalDateString());
  const [lectureTopic, setLectureTopic] = useState("");
  const [statusMap, setStatusMap] = useState({});
  const [existingSession, setExistingSession] = useState(null);
  const [monthFilter, setMonthFilter] = useState(getLocalDateString().slice(0, 7));

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        if (isStudent) {
          const recs = await fetchCollection("attendance", [
            { field: "studentId", value: userProfile.uid },
          ]);
          if (active) setAttendanceRecords(recs);
        } else {
          const [secs, subs, users, recs] = await Promise.all([
            fetchCollection("sections"),
            fetchCollection("subjects"),
            fetchCollection(
              "users",
              isAdmin
                ? [{ field: "role", value: ROLES.STUDENT }]
                : [
                    { field: "role", value: ROLES.STUDENT },
                    { field: "department", value: userProfile.department },
                  ]
            ),
            isAdmin
              ? fetchCollection("attendance")
              : fetchCollection("attendance", [{ field: "teacherId", value: userProfile.uid }]).catch(() => []),
          ]);
          if (!active) return;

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

          const allowedSubjects = isAdmin
            ? subs
            : subs.filter(
                (sub) =>
                  sub.teacherId === userProfile.uid ||
                  teacherMatchesClass(userProfile, {
                    department: sub.department,
                    semester: sub.semester,
                    section: sub.section,
                  })
              );

          setSections(allowedSections);
          setSubjects(allowedSubjects);
          setStudents(
            users.filter(
              (u) =>
                u.status === ACCOUNT_STATUS.APPROVED &&
                (isAdmin || teacherMatchesClass(userProfile, u))
            )
          );
          setAttendanceRecords(recs);
        }
      } catch (err) {
        if (active) setFeedback({ type: "danger", message: err.message });
      } finally {
        if (active) setLoading(false);
      }
    }
    if (userProfile?.uid) load();
    return () => {
      active = false;
    };
  }, [userProfile, isAdmin, isStudent]);

  const effectiveSectionId = useMemo(() => {
    if (sections.some((s) => s.id === selectedSectionId)) return selectedSectionId;
    return sections[0]?.id || "";
  }, [sections, selectedSectionId]);

  const activeSection = useMemo(
    () => sections.find((s) => s.id === effectiveSectionId) || null,
    [sections, effectiveSectionId]
  );

  const sectionSubjects = useMemo(() => {
    if (!activeSection) return subjects;
    const exact = subjects.filter(
      (sub) =>
        (!sub.department || sub.department === activeSection.department) &&
        (!sub.semester || String(sub.semester) === String(activeSection.semester)) &&
        (!sub.section || sub.section === activeSection.name)
    );
    if (exact.length > 0) return exact;
    return subjects.filter(
      (sub) => !sub.department || sub.department === activeSection.department
    );
  }, [subjects, activeSection]);

  const effectiveSubjectId = useMemo(() => {
    if (sectionSubjects.some((s) => s.id === selectedSubjectId)) return selectedSubjectId;
    return sectionSubjects[0]?.id || "";
  }, [sectionSubjects, selectedSubjectId]);

  const classStudents = useMemo(() => {
    if (!activeSection) return [];
    return students
      .filter(
        (stu) =>
          stu.department === activeSection.department &&
          String(stu.semester) === String(activeSection.semester) &&
          stu.section === activeSection.name
      )
      .sort((a, b) => String(a.rollNumber || "").localeCompare(String(b.rollNumber || "")));
  }, [students, activeSection]);

  // Load existing session when date + section + subject changes to prevent duplicates & allow authorized edits
  useEffect(() => {
    if (isStudent || !activeSection || !effectiveSubjectId || !selectedDate) return;
    let active = true;
    async function loadSession() {
      const sessionId = `${selectedDate}__${activeSection.id}__${effectiveSubjectId}`;
      try {
        const sess = await getRecord("attendanceSessions", sessionId).catch(() => null);
        if (!active) return;
        setExistingSession(sess);
        setLectureTopic(sess?.topic || "");

        const existingRecs = await fetchCollection("attendance", [
          { field: "sessionId", value: sessionId },
          { field: "sectionId", value: activeSection.id },
        ]).catch(() => []);
        if (!active) return;
        const map = {};
        classStudents.forEach((stu) => {
          const found = existingRecs.find((r) => r.studentId === stu.id);
          map[stu.id] = found ? found.status : "present";
        });
        setStatusMap(map);
      } catch {
        // ignore
      }
    }
    loadSession();
    return () => {
      active = false;
    };
  }, [isStudent, activeSection, effectiveSubjectId, selectedDate, classStudents]);

  async function handleSaveAttendance(e) {
    e.preventDefault();
    if (!activeSection || !effectiveSubjectId || classStudents.length === 0) return;

    const subject = subjects.find((s) => s.id === effectiveSubjectId);
    const sessionId = `${selectedDate}__${activeSection.id}__${effectiveSubjectId}`;

    setSaving(true);
    setFeedback({ type: "", message: "" });
    try {
      const records = classStudents.map((stu) => ({
        studentId: stu.id,
        studentName: stu.fullName,
        rollNumber: stu.rollNumber || "",
        status: statusMap[stu.id] || "present",
      }));

      const presentCount = records.filter((r) => r.status === "present").length;
      await saveAttendanceBatch({
        sessionId,
        sessionData: {
          sectionId: activeSection.id,
          department: activeSection.department,
          course: activeSection.course || "",
          semester: String(activeSection.semester),
          section: activeSection.name,
          subjectId: effectiveSubjectId,
          subjectName: subject?.name || "",
          date: selectedDate,
          topic: lectureTopic.trim(),
          totalStudents: records.length,
          presentCount,
          absentCount: records.length - presentCount,
          createdAt: existingSession?.createdAt || null,
        },
        records,
        actor: userProfile,
      });

      await logActivity({
        action: existingSession ? "Update Attendance" : "Mark Attendance",
        category: "Attendance",
        targetId: sessionId,
        summary: `${subject?.name || "Subject"} (${activeSection.department} Sem ${
          activeSection.semester
        } Sec ${activeSection.name}) on ${selectedDate}: ${presentCount}/${records.length} present`,
        actor: userProfile,
      });

      const refreshed = isAdmin
        ? await fetchCollection("attendance")
        : await fetchCollection("attendance", [{ field: "teacherId", value: userProfile.uid }]);
      setAttendanceRecords(refreshed);
      setExistingSession({ id: sessionId });
      setFeedback({
        type: "success",
        message: `Attendance saved for ${selectedDate} (${presentCount}/${records.length} Present).`,
      });
    } catch (err) {
      setFeedback({ type: "danger", message: err.message || "Failed to save attendance." });
    } finally {
      setSaving(false);
    }
  }

  const filteredRecords = useMemo(() => {
    return attendanceRecords
      .filter((r) => !monthFilter || (r.date || "").startsWith(monthFilter))
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }, [attendanceRecords, monthFilter]);

  const subjectSummary = useMemo(() => {
    const map = {};
    for (const r of filteredRecords) {
      const key = r.subjectName || r.subjectId || "General";
      if (!map[key]) map[key] = { subject: key, present: 0, total: 0 };
      map[key].total += 1;
      if (String(r.status).toLowerCase() === "present") map[key].present += 1;
    }
    return Object.values(map).map((x) => {
      const percentage = calcPercentage(x.present, x.total);
      const neededFor75 = Math.max(0, 3 * x.total - 4 * x.present);
      const canMiss = Math.max(0, Math.floor((4 * x.present - 3 * x.total) / 3));
      return {
        ...x,
        absent: x.total - x.present,
        percentage,
        neededFor75,
        canMiss,
      };
    });
  }, [filteredRecords]);

  const lowAttendanceSubjects = useMemo(
    () => subjectSummary.filter((s) => s.total > 0 && s.percentage < 75),
    [subjectSummary]
  );

  const overallStats = useMemo(() => {
    const total = filteredRecords.length;
    const present = filteredRecords.filter((r) => r.status === "present").length;
    return {
      present,
      total,
      pct: total ? calcPercentage(present, total) : 0,
      neededFor75: Math.max(0, 3 * total - 4 * present),
    };
  }, [filteredRecords]);

  if (loading) return <LoadingSpinner label="Loading attendance module..." />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <AlertBanner
        type={feedback.type || "info"}
        message={feedback.message}
        onClose={() => setFeedback({ type: "", message: "" })}
      />

      {!isStudent && (
        <div className="tabs">
          <button
            type="button"
            className={`tab-btn ${tab === "mark" ? "active" : ""}`}
            onClick={() => setTab("mark")}
          >
            Mark / Edit Attendance
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "history" ? "active" : ""}`}
            onClick={() => setTab("history")}
          >
            Attendance History &amp; Reports
          </button>
        </div>
      )}

      {tab === "mark" && (isTeacher || isAdmin) && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Lecture Attendance Register</h2>
              <p className="card-subtitle">
                {existingSession
                  ? "Existing session loaded — saving will update this session without duplicating records."
                  : "Select section, subject, and date to mark Present / Absent."}
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveAttendance} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div className="form-grid">
              <div className="form-field">
                <label>Section</label>
                <select
                  className="select"
                  required
                  value={effectiveSectionId}
                  onChange={(e) => setSelectedSectionId(e.target.value)}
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
                  value={effectiveSubjectId}
                  onChange={(e) => setSelectedSubjectId(e.target.value)}
                >
                  <option value="">Select subject</option>
                  {sectionSubjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.code} - {sub.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label>Lecture Date</label>
                <input
                  type="date"
                  className="input"
                  required
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label>Lecture Topic (Optional)</label>
                <input
                  className="input"
                  placeholder="e.g. Unit 2: Scheduling"
                  value={lectureTopic}
                  onChange={(e) => setLectureTopic(e.target.value)}
                />
              </div>
            </div>

            {classStudents.length === 0 ? (
              <EmptyState
                icon={CheckSquare}
                title="No approved students in this section"
                description="Once students are approved in this section, they will load automatically."
              />
            ) : (
              <>
                <div className="toolbar">
                  <div style={{ fontSize: "0.88rem", color: "var(--text-muted)" }}>
                    Class Strength: <strong>{classStudents.length}</strong> · Present:{" "}
                    <strong>
                      {Object.values(statusMap).filter((v) => v === "present").length}
                    </strong>
                  </div>
                  <div className="toolbar-group">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        const next = {};
                        classStudents.forEach((s) => {
                          next[s.id] = "present";
                        });
                        setStatusMap(next);
                      }}
                    >
                      Mark All Present
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        const next = {};
                        classStudents.forEach((s) => {
                          next[s.id] = "absent";
                        });
                        setStatusMap(next);
                      }}
                    >
                      Mark All Absent
                    </button>
                  </div>
                </div>

                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Roll No</th>
                        <th>Student Name</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {classStudents.map((stu) => {
                        const current = statusMap[stu.id] || "present";
                        return (
                          <tr key={stu.id}>
                            <td className="tabular" style={{ fontWeight: 700 }}>
                              {stu.rollNumber || "—"}
                            </td>
                            <td>{stu.fullName}</td>
                            <td>
                              <div style={{ display: "flex", gap: 8 }}>
                                <button
                                  type="button"
                                  className={`btn btn-sm ${
                                    current === "present" ? "btn-success" : "btn-secondary"
                                  }`}
                                  onClick={() =>
                                    setStatusMap((prev) => ({ ...prev, [stu.id]: "present" }))
                                  }
                                >
                                  Present
                                </button>
                                <button
                                  type="button"
                                  className={`btn btn-sm ${
                                    current === "absent" ? "btn-danger" : "btn-secondary"
                                  }`}
                                  onClick={() =>
                                    setStatusMap((prev) => ({ ...prev, [stu.id]: "absent" }))
                                  }
                                >
                                  Absent
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    <Save size={16} />
                    {saving ? "Saving..." : existingSession ? "Update Attendance" : "Save Attendance"}
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}

      {(tab === "history" || isStudent) && (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          {isStudent && lowAttendanceSubjects.length > 0 && (
            <AlertBanner
              type="warning"
              title="Attendance Below 75% Alert"
              message={
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {lowAttendanceSubjects.map((s) => (
                    <div key={s.subject}>
                      <strong>{s.subject}</strong>: {s.percentage}% ({s.present}/{s.total}) — Attend{" "}
                      <strong>{s.neededFor75}</strong> more consecutive lecture
                      {s.neededFor75 === 1 ? "" : "s"} to reach 75%.
                    </div>
                  ))}
                </div>
              }
            />
          )}

          <div className="card">
            <div className="toolbar">
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div className="form-field">
                  <label>Filter by Month</label>
                  <input
                    type="month"
                    className="input"
                    value={monthFilter}
                    onChange={(e) => setMonthFilter(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: 22 }}
                  onClick={() => setMonthFilter("")}
                >
                  All Time
                </button>
              </div>
            </div>

            <div style={{ marginTop: 14, fontSize: "0.95rem" }}>
              Overall Attendance Percentage: <strong className="tabular">{overallStats.pct}%</strong> (
              {overallStats.present} / {overallStats.total} lectures)
              {isStudent && overallStats.total > 0 && overallStats.pct < 75 && (
                <span style={{ marginLeft: 10, color: "var(--danger)", fontWeight: 600 }}>
                  · Attend {overallStats.neededFor75} consecutive lecture
                  {overallStats.neededFor75 === 1 ? "" : "s"} overall to reach 75%
                </span>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Subject-wise Summary</h2>
            </div>
            {subjectSummary.length === 0 ? (
              <EmptyState title="No attendance records" description="No attendance records found for this filter." />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th>Present</th>
                      <th>Absent</th>
                      <th>Total</th>
                      <th>Percentage</th>
                      <th>75% Attendance Target</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subjectSummary.map((row) => (
                      <tr key={row.subject}>
                        <td style={{ fontWeight: 600 }}>{row.subject}</td>
                        <td className="tabular">{row.present}</td>
                        <td className="tabular">{row.absent}</td>
                        <td className="tabular">{row.total}</td>
                        <td
                          className="tabular"
                          style={{
                            fontWeight: 700,
                            color: row.percentage < 75 ? "var(--danger)" : "var(--success)",
                          }}
                        >
                          {row.percentage}%
                        </td>
                        <td>
                          {row.percentage < 75 ? (
                            <span className="badge badge-danger">
                              Attend {row.neededFor75} more lecture{row.neededFor75 === 1 ? "" : "s"}
                            </span>
                          ) : (
                            <span className="badge badge-success">
                              On Track (≥ 75%{row.canMiss > 0 ? ` · buffer ${row.canMiss}` : ""})
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Detailed Attendance Log</h2>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    {!isStudent && <th>Roll No</th>}
                    {!isStudent && <th>Student</th>}
                    <th>Subject</th>
                    <th>Section</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRecords.slice(0, 100).map((r) => (
                    <tr key={r.id}>
                      <td className="tabular">{r.date}</td>
                      {!isStudent && <td className="tabular">{r.rollNumber || "—"}</td>}
                      {!isStudent && <td>{r.studentName}</td>}
                      <td>{r.subjectName || r.subjectId}</td>
                      <td>
                        Sem {r.semester} · Sec {r.section}
                      </td>
                      <td>
                        <StatusBadge status={r.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
