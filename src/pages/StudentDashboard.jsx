import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Award,
  Bell,
  BookOpen,
  CalendarDays,
  CheckSquare,
  ClipboardList,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "../context/useAuth";
import { fetchCollection } from "../services/firestoreService";
import {
  calcPercentage,
  formatDate,
  formatDateTime,
  getLocalDateString,
  getTodayDayName,
  toDate,
} from "../utils/academicUtils";
import { AlertBanner, LoadingSpinner, StatCard, StatusBadge } from "../components/UI";

export default function StudentDashboard() {
  const { userProfile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState({
    timetable: [],
    extraClasses: [],
    assignments: [],
    submissions: [],
    attendance: [],
    marks: [],
    notices: [],
    announcements: [],
  });

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const classFilters = [
          { field: "department", value: userProfile.department },
          { field: "semester", value: String(userProfile.semester) },
          { field: "section", value: userProfile.section },
        ];
        const [tt, events, assignments, submissions, attendance, marks, notices, announcements] =
          await Promise.all([
            fetchCollection("timetables", classFilters),
            fetchCollection("scheduleEvents", classFilters),
            fetchCollection("assignments", classFilters),
            fetchCollection("submissions", [{ field: "studentId", value: userProfile.uid }]),
            fetchCollection("attendance", [{ field: "studentId", value: userProfile.uid }]),
            fetchCollection("marks", [
              { field: "studentId", value: userProfile.uid },
              { field: "published", value: true },
            ]),
            fetchCollection("notices"),
            fetchCollection("announcements"),
          ]);

        if (!active) return;

        const filterAudience = (item) =>
          (!item.department || item.department === userProfile.department) &&
          (!item.section || item.section === userProfile.section);

        setData({
          timetable: tt,
          extraClasses: events,
          assignments,
          submissions,
          attendance,
          marks: marks.filter((m) => m.published !== false),
          notices: notices
            .filter(filterAudience)
            .sort((a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0)),
          announcements: announcements
            .filter(filterAudience)
            .sort((a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0)),
        });
      } catch (err) {
        if (active) setError(err.message || "Failed to load student dashboard.");
      } finally {
        if (active) setLoading(false);
      }
    }
    if (userProfile?.uid) load();
    return () => {
      active = false;
    };
  }, [userProfile]);

  const attendancePct = useMemo(() => {
    if (data.attendance.length === 0) return 0;
    const present = data.attendance.filter((r) => String(r.status).toLowerCase() === "present").length;
    return calcPercentage(present, data.attendance.length);
  }, [data.attendance]);

  const todayLectures = useMemo(() => {
    const today = getTodayDayName();
    return data.timetable
      .filter((t) => t.day === today)
      .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));
  }, [data.timetable]);

  const upcomingExtraClasses = useMemo(() => {
    const today = getLocalDateString();
    return data.extraClasses
      .filter((e) => !e.date || e.date >= today)
      .sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  }, [data.extraClasses]);

  const submissionByAssignment = useMemo(() => {
    const map = {};
    for (const s of data.submissions) {
      map[s.assignmentId] = s;
    }
    return map;
  }, [data.submissions]);

  const examSummary = useMemo(() => {
    const findAvg = (type) => {
      const list = data.marks.filter((m) => String(m.examType).toUpperCase() === type);
      if (!list.length) return "—";
      const totalObt = list.reduce((s, m) => s + Number(m.obtainedMarks || 0), 0);
      const totalMax = list.reduce((s, m) => s + Number(m.maxMarks || 0), 0);
      return `${calcPercentage(totalObt, totalMax)}%`;
    };
    return {
      mst1: findAvg("MST-1"),
      mst2: findAvg("MST-2"),
      final: findAvg("FINAL EXAMINATION"),
    };
  }, [data.marks]);

  const subjectAttendanceChart = useMemo(() => {
    const map = {};
    for (const rec of data.attendance) {
      const key = rec.subjectName || rec.subjectId || "Subject";
      if (!map[key]) map[key] = { subject: key, present: 0, total: 0 };
      map[key].total += 1;
      if (String(rec.status).toLowerCase() === "present") map[key].present += 1;
    }
    return Object.values(map).map((x) => ({
      subject: x.subject,
      present: x.present,
      total: x.total,
      percentage: calcPercentage(x.present, x.total),
      neededFor75: Math.max(0, 3 * x.total - 4 * x.present),
    }));
  }, [data.attendance]);

  const lowAttendanceSubjects = useMemo(
    () => subjectAttendanceChart.filter((s) => s.total > 0 && s.percentage < 75),
    [subjectAttendanceChart]
  );

  if (loading) return <LoadingSpinner label="Loading your academic dashboard..." />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {error && <AlertBanner type="danger" message={error} />}

      {lowAttendanceSubjects.length > 0 && (
        <AlertBanner
          type="warning"
          title="Low Attendance Alert (< 75%)"
          message={
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              {lowAttendanceSubjects.map((s) => (
                <div key={s.subject}>
                  <strong>{s.subject}</strong>: {s.percentage}% — attend{" "}
                  <strong>{s.neededFor75}</strong> more consecutive lecture
                  {s.neededFor75 === 1 ? "" : "s"} to reach 75%.
                </div>
              ))}
            </div>
          }
        />
      )}

      <div className="card">
        <div className="card-header" style={{ marginBottom: 8 }}>
          <div>
            <h2 className="card-title">{userProfile.fullName}</h2>
            <p className="card-subtitle">
              Roll No: <strong>{userProfile.rollNumber}</strong> · {userProfile.department}
              {userProfile.course ? ` · ${userProfile.course}` : ""} · Semester {userProfile.semester} · Section{" "}
              {userProfile.section}
            </p>
          </div>
          <StatusBadge status={userProfile.status} />
        </div>
      </div>

      <div className="stats-grid">
        <StatCard
          label="Overall Attendance"
          value={`${attendancePct}%`}
          hint={`${data.attendance.length} recorded lectures`}
          icon={CheckSquare}
          color={attendancePct >= 75 ? "#16a34a" : "#d97706"}
          bg={attendancePct >= 75 ? "#dcfce7" : "#fef3c7"}
        />
        <StatCard
          label="Today's Lectures"
          value={todayLectures.length}
          hint={`${upcomingExtraClasses.length} extra class(es)`}
          icon={CalendarDays}
          color="#2563eb"
          bg="#eff6ff"
        />
        <StatCard
          label="Active Assignments"
          value={data.assignments.length}
          hint={`${data.submissions.length} submitted`}
          icon={ClipboardList}
          color="#7c3aed"
          bg="#f3e8ff"
        />
        <StatCard
          label="MST-1 / MST-2 / Final"
          value={`${examSummary.mst1} · ${examSummary.mst2}`}
          hint={`Final Exam: ${examSummary.final}`}
          icon={Award}
          color="#0284c7"
          bg="#e0f2fe"
        />
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Today&apos;s &amp; Extra Classes ({getTodayDayName()})</h2>
            <Link to="/timetable" className="btn btn-secondary btn-sm">
              Full Timetable
            </Link>
          </div>
          {todayLectures.length === 0 && upcomingExtraClasses.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>
              No lectures or extra classes scheduled today.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {todayLectures.map((lec) => (
                <div
                  key={lec.id}
                  style={{
                    padding: "10px 12px",
                    border: "1px solid var(--border)",
                    borderRadius: "var(--radius-sm)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>{lec.subjectName}</div>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                      {lec.teacherName || "Faculty"} · Room {lec.classroom || "TBA"}
                    </div>
                  </div>
                  <span className="badge badge-info tabular">
                    {lec.startTime} - {lec.endTime}
                  </span>
                </div>
              ))}
              {upcomingExtraClasses.slice(0, 3).map((ex) => (
                <div
                  key={ex.id}
                  style={{
                    padding: "10px 12px",
                    border: "1px solid #bae6fd",
                    background: "var(--info-soft)",
                    borderRadius: "var(--radius-sm)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>
                      [EXTRA CLASS] {ex.subjectName || ex.title}
                    </div>
                    <div style={{ fontSize: "0.8rem" }}>
                      {ex.date} · {ex.startTime} - {ex.endTime} · Room {ex.classroom || "TBA"}
                    </div>
                  </div>
                  <span className="badge badge-info">Extra</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Subject-wise Attendance (%)</h2>
            <Link to="/attendance" className="btn btn-secondary btn-sm">
              History
            </Link>
          </div>
          {subjectAttendanceChart.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>
              No attendance data recorded yet.
            </div>
          ) : (
            <div style={{ width: "100%", height: 220 }}>
              <ResponsiveContainer>
                <BarChart data={subjectAttendanceChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="subject" />
                  <YAxis domain={[0, 100]} />
                  <Tooltip />
                  <Bar dataKey="percentage" name="Attendance %" fill="#16a34a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Assignments &amp; Teacher Feedback</h2>
            <Link to="/assignments" className="btn btn-secondary btn-sm">
              Open Assignments
            </Link>
          </div>
          {data.assignments.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>
              No assignments posted for Section {userProfile.section} yet.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {data.assignments.slice(0, 5).map((a) => {
                const sub = submissionByAssignment[a.id];
                return (
                  <div
                    key={a.id}
                    style={{
                      padding: "10px 12px",
                      border: "1px solid var(--border)",
                      borderRadius: "var(--radius-sm)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <strong>{a.title}</strong>
                      <StatusBadge status={sub ? sub.status : "pending"} />
                    </div>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 2 }}>
                      {a.subjectName} · Due: {formatDateTime(a.deadline)}
                    </div>
                    {sub?.status === "checked" && (
                      <div style={{ fontSize: "0.82rem", marginTop: 6, color: "var(--success)" }}>
                        Marks: <strong>{sub.marksAwarded ?? 0}/{a.maxMarks || 100}</strong>
                        {sub.feedback ? ` · Feedback: "${sub.feedback}"` : ""}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Notices &amp; Announcements</h2>
            <div style={{ display: "flex", gap: 8 }}>
              <Link to="/resources" className="btn btn-secondary btn-sm">
                <BookOpen size={14} /> PYQs &amp; Notes
              </Link>
              <Link to="/communication" className="btn btn-secondary btn-sm">
                <Bell size={14} /> All Notices
              </Link>
            </div>
          </div>
          {data.notices.length === 0 && data.announcements.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>
              No notices or announcements posted yet.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {[...data.notices, ...data.announcements].slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  style={{
                    padding: "10px 12px",
                    border: "1px solid var(--border)",
                    borderRadius: "var(--radius-sm)",
                  }}
                >
                  <div style={{ fontWeight: 600 }}>{item.title}</div>
                  <div style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginTop: 2 }}>
                    {item.message || item.content}
                  </div>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-subtle)", marginTop: 4 }}>
                    {formatDate(item.createdAt)} · {item.authorName || "Administration"}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
