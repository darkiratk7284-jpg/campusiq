import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, CalendarDays, ClipboardList, Clock, Users } from "lucide-react";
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
  ACCOUNT_STATUS,
  getTodayDayName,
  ROLES,
  teacherMatchesClass,
} from "../utils/academicUtils";
import { AlertBanner, LoadingSpinner, StatCard, StatusBadge } from "../components/UI";

export default function TeacherDashboard() {
  const { userProfile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [state, setState] = useState({
    students: [],
    subjects: [],
    timetables: [],
    extraClasses: [],
    assignments: [],
    attendance: [],
  });

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [users, subjects, timetables, events, assignments, attendance] = await Promise.all([
          fetchCollection("users", [
            { field: "role", value: ROLES.STUDENT },
            { field: "department", value: userProfile.department },
          ]),
          fetchCollection("subjects", [{ field: "teacherId", value: userProfile.uid }]),
          fetchCollection("timetables", [{ field: "teacherId", value: userProfile.uid }]),
          fetchCollection("scheduleEvents", [{ field: "teacherId", value: userProfile.uid }]),
          fetchCollection("assignments", [{ field: "teacherId", value: userProfile.uid }]),
          fetchCollection("attendance", [{ field: "teacherId", value: userProfile.uid }]).catch(() => []),
        ]);
        if (!active) return;
        const myStudents = users.filter((stu) => teacherMatchesClass(userProfile, stu));
        setState({
          students: myStudents,
          subjects,
          timetables,
          extraClasses: events,
          assignments,
          attendance,
        });
      } catch (err) {
        if (active) setError(err.message || "Failed to load teacher dashboard.");
      } finally {
        if (active) setLoading(false);
      }
    }
    if (userProfile?.uid) load();
    return () => {
      active = false;
    };
  }, [userProfile]);

  const approvedStudents = useMemo(
    () => state.students.filter((s) => s.status === ACCOUNT_STATUS.APPROVED),
    [state.students]
  );

  const pendingStudents = useMemo(
    () => state.students.filter((s) => s.status === ACCOUNT_STATUS.PENDING),
    [state.students]
  );

  const todayLectures = useMemo(() => {
    const today = getTodayDayName();
    return state.timetables
      .filter((t) => t.day === today)
      .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));
  }, [state.timetables]);

  const subjectAttendanceChart = useMemo(() => {
    const map = {};
    for (const rec of state.attendance) {
      const key = rec.subjectName || rec.subjectId || "Subject";
      if (!map[key]) map[key] = { subject: key, present: 0, total: 0 };
      map[key].total += 1;
      if (String(rec.status).toLowerCase() === "present") map[key].present += 1;
    }
    return Object.values(map).map((m) => ({
      subject: m.subject,
      attendancePct: m.total ? Math.round((m.present / m.total) * 100) : 0,
    }));
  }, [state.attendance]);

  if (loading) return <LoadingSpinner label="Loading teacher workspace..." />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {error && <AlertBanner type="danger" message={error} />}

      {pendingStudents.length > 0 && (
        <AlertBanner
          type="warning"
          title="Student Registration Approvals Waiting"
          message={
            <span>
              You have <strong>{pendingStudents.length}</strong> pending student approval request(s) in your assigned section(s).{" "}
              <Link to="/teacher/students" style={{ fontWeight: 700, textDecoration: "underline" }}>
                Review Student Requests →
              </Link>
            </span>
          }
        />
      )}

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">{userProfile.fullName}</h2>
            <p className="card-subtitle">
              Employee ID: {userProfile.employeeId || "—"} · Department: {userProfile.department} ·{" "}
              Specialization: {userProfile.specialization || "Faculty"}
            </p>
          </div>
          <StatusBadge status={userProfile.status} />
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {(userProfile.assignedSections || []).length > 0 ? (
            userProfile.assignedSections.map((sec, idx) => (
              <span key={idx} className="badge badge-info">
                {sec.department} · Sem {sec.semester} · Sec {sec.section}
              </span>
            ))
          ) : userProfile.assignedSection ? (
            <span className="badge badge-info">
              {userProfile.department} · Sem {userProfile.assignedSemester} · Sec {userProfile.assignedSection}
            </span>
          ) : (
            <span className="badge badge-warning">No section assigned yet — contact Admin</span>
          )}
        </div>
      </div>

      <div className="stats-grid">
        <StatCard label="Assigned Students" value={approvedStudents.length} icon={Users} color="#2563eb" bg="#eff6ff" />
        <StatCard label="Pending Approvals" value={pendingStudents.length} icon={Clock} color="#d97706" bg="#fef3c7" />
        <StatCard label="Assigned Subjects" value={state.subjects.length} icon={BookOpen} color="#16a34a" bg="#dcfce7" />
        <StatCard label="Today's Lectures" value={todayLectures.length} icon={CalendarDays} color="#7c3aed" bg="#f3e8ff" />
        <StatCard label="Assignments Created" value={state.assignments.length} icon={ClipboardList} color="#0284c7" bg="#e0f2fe" />
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Today&apos;s Teaching Schedule ({getTodayDayName()})</h2>
            <Link to="/timetable" className="btn btn-secondary btn-sm">
              Manage Schedule
            </Link>
          </div>
          {todayLectures.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>
              No regular lectures scheduled for today.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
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
                    gap: 10,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>{lec.subjectName}</div>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                      Sem {lec.semester} · Sec {lec.section} · Room {lec.classroom || "TBA"}
                    </div>
                  </div>
                  <span className="badge badge-info tabular">
                    {lec.startTime} - {lec.endTime}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Subject Attendance Rate (%)</h2>
          </div>
          {subjectAttendanceChart.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>
              Mark attendance to view subject-wise attendance analytics.
            </div>
          ) : (
            <div style={{ width: "100%", height: 240 }}>
              <ResponsiveContainer>
                <BarChart data={subjectAttendanceChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="subject" />
                  <YAxis domain={[0, 100]} />
                  <Tooltip />
                  <Bar dataKey="attendancePct" name="Attendance %" fill="#2563eb" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
