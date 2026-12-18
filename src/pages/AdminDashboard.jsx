import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  BookOpen,
  Building2,
  CalendarCheck,
  Clock,
  GraduationCap,
  Layers,
  UserCheck,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchCollection, fetchRecentActivities } from "../services/firestoreService";
import { ACCOUNT_STATUS, formatDateTime, ROLES } from "../utils/academicUtils";
import { AlertBanner, LoadingSpinner, StatCard } from "../components/UI";

export default function AdminDashboard() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState({
    users: [],
    departments: [],
    sessions: [],
    sections: [],
    subjects: [],
    attendance: [],
    marks: [],
    activities: [],
  });

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [users, departments, sessions, sections, subjects, attendance, marks, activities] =
          await Promise.all([
            fetchCollection("users"),
            fetchCollection("departments"),
            fetchCollection("academicSessions"),
            fetchCollection("sections"),
            fetchCollection("subjects"),
            fetchCollection("attendance"),
            fetchCollection("marks"),
            fetchRecentActivities(12).catch(() => []),
          ]);
        if (!active) return;
        setData({ users, departments, sessions, sections, subjects, attendance, marks, activities });
      } catch (err) {
        if (active) setError(err.message || "Failed to load admin overview.");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const stats = useMemo(() => {
    const students = data.users.filter((u) => u.role === ROLES.STUDENT);
    const teachers = data.users.filter((u) => u.role === ROLES.TEACHER);
    return {
      totalStudents: students.filter((s) => s.status === ACCOUNT_STATUS.APPROVED).length,
      totalTeachers: teachers.filter((t) => t.status === ACCOUNT_STATUS.APPROVED).length,
      pendingTeachers: teachers.filter((t) => t.status === ACCOUNT_STATUS.PENDING).length,
      pendingStudents: students.filter((s) => s.status === ACCOUNT_STATUS.PENDING).length,
      totalDepartments: data.departments.length,
      totalSections: data.sections.length,
      totalSubjects: data.subjects.length,
      activeSessions: data.sessions.filter((s) => s.active).length,
    };
  }, [data]);

  const attendanceChartData = useMemo(() => {
    const map = {};
    for (const rec of data.attendance) {
      const key = rec.department || "General";
      if (!map[key]) map[key] = { department: key, present: 0, absent: 0 };
      if (String(rec.status).toLowerCase() === "present") map[key].present += 1;
      else map[key].absent += 1;
    }
    return Object.values(map);
  }, [data.attendance]);

  const performanceChartData = useMemo(() => {
    const map = {};
    for (const m of data.marks) {
      const key = m.examType || "Exam";
      if (!map[key]) map[key] = { examType: key, sum: 0, count: 0 };
      map[key].sum += Number(m.percentage || 0);
      map[key].count += 1;
    }
    return Object.values(map).map((item) => ({
      examType: item.examType,
      avgPercentage: item.count ? Math.round((item.sum / item.count) * 10) / 10 : 0,
    }));
  }, [data.marks]);

  if (loading) return <LoadingSpinner label="Loading college analytics..." />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {error && <AlertBanner type="danger" message={error} />}

      {(stats.pendingTeachers > 0 || stats.pendingStudents > 0) && (
        <AlertBanner
          type="warning"
          title="Pending Account Approvals"
          message={
            <span>
              You have <strong>{stats.pendingTeachers}</strong> pending teacher request(s) and{" "}
              <strong>{stats.pendingStudents}</strong> pending student request(s).{" "}
              <Link to="/admin/users" style={{ fontWeight: 700, textDecoration: "underline" }}>
                Review Approvals →
              </Link>
            </span>
          }
        />
      )}

      <div className="stats-grid">
        <StatCard
          label="Approved Students"
          value={stats.totalStudents}
          icon={GraduationCap}
          color="#2563eb"
          bg="#eff6ff"
        />
        <StatCard
          label="Approved Teachers"
          value={stats.totalTeachers}
          icon={UserCheck}
          color="#16a34a"
          bg="#dcfce7"
        />
        <StatCard
          label="Departments"
          value={stats.totalDepartments}
          icon={Building2}
          color="#7c3aed"
          bg="#f3e8ff"
        />
        <StatCard
          label="Sections"
          value={stats.totalSections}
          icon={Layers}
          color="#0284c7"
          bg="#e0f2fe"
        />
        <StatCard
          label="Subjects"
          value={stats.totalSubjects}
          icon={BookOpen}
          color="#ea580c"
          bg="#ffedd5"
        />
        <StatCard
          label="Active Sessions"
          value={stats.activeSessions}
          icon={CalendarCheck}
          color="#0d9488"
          bg="#ccfbf1"
        />
        <StatCard
          label="Pending Teachers"
          value={stats.pendingTeachers}
          icon={Clock}
          color="#d97706"
          bg="#fef3c7"
        />
        <StatCard
          label="Pending Students"
          value={stats.pendingStudents}
          icon={Users}
          color="#dc2626"
          bg="#fee2e2"
        />
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Attendance Overview by Department</h2>
              <p className="card-subtitle">Real-time Present vs Absent record counts</p>
            </div>
          </div>
          {attendanceChartData.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: "var(--text-muted)" }}>
              No attendance records recorded yet.
            </div>
          ) : (
            <div style={{ width: "100%", height: 270 }}>
              <ResponsiveContainer>
                <BarChart data={attendanceChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="department" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="present" name="Present" fill="#16a34a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="absent" name="Absent" fill="#dc2626" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Academic Performance Overview</h2>
              <p className="card-subtitle">Average percentage across examination categories</p>
            </div>
          </div>
          {performanceChartData.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: "var(--text-muted)" }}>
              No examination marks recorded yet.
            </div>
          ) : (
            <div style={{ width: "100%", height: 270 }}>
              <ResponsiveContainer>
                <BarChart data={performanceChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="examType" />
                  <YAxis domain={[0, 100]} />
                  <Tooltip />
                  <Bar dataKey="avgPercentage" name="Average %" fill="#2563eb" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Recent College Activities</h2>
        </div>
        {data.activities.length === 0 ? (
          <div style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>
            No activity logs recorded yet. Administrative actions will appear here.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Category</th>
                  <th>Summary</th>
                  <th>By</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {data.activities.map((act) => (
                  <tr key={act.id}>
                    <td style={{ fontWeight: 600 }}>{act.action}</td>
                    <td>
                      <span className="badge badge-neutral">{act.category}</span>
                    </td>
                    <td>{act.summary}</td>
                    <td>{act.actorName || "Admin"}</td>
                    <td>{formatDateTime(act.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
