import { useEffect, useMemo, useState } from "react";
import { BarChart3, Download, FileSpreadsheet, Printer } from "lucide-react";
import { useAuth } from "../context/useAuth";
import { fetchCollection } from "../services/firestoreService";
import {
  ACCOUNT_STATUS,
  calcPercentage,
  ROLES,
  teacherMatchesClass,
} from "../utils/academicUtils";
import { exportToExcel, exportToPdf, printCurrentReport } from "../utils/exportUtils";
import { AlertBanner, EmptyState, LoadingSpinner } from "../components/UI";

const REPORT_TYPES = [
  { id: "students", label: "Student Directory & Strength" },
  { id: "attendance", label: "Student-wise Attendance Report" },
  { id: "marks", label: "Examination Marks Report" },
  { id: "submissions", label: "Assignment Submissions Report" },
  { id: "teachers", label: "Teacher Summary (Admin)", adminOnly: true },
];

export default function ReportsPage() {
  const { userProfile } = useAuth();
  const isAdmin = userProfile?.role === ROLES.ADMIN;

  const [reportType, setReportType] = useState("students");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [sectionFilter, setSectionFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [data, setData] = useState({
    users: [],
    attendance: [],
    marks: [],
    submissions: [],
    departments: [],
    sections: [],
  });

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [users, attendance, marks, departments, sections] = await Promise.all([
          isAdmin
            ? fetchCollection("users")
            : fetchCollection("users", [
                { field: "role", value: ROLES.STUDENT },
                { field: "department", value: userProfile.department },
              ]),
          isAdmin
            ? fetchCollection("attendance")
            : fetchCollection("attendance", [{ field: "teacherId", value: userProfile.uid }]).catch(() => []),
          isAdmin
            ? fetchCollection("marks")
            : fetchCollection("marks", [{ field: "teacherId", value: userProfile.uid }]),
          fetchCollection("departments"),
          fetchCollection("sections"),
        ]);

        let submissions = [];
        if (isAdmin) {
          submissions = await fetchCollection("submissions");
        } else {
          const mySecs = sections.filter((s) =>
            teacherMatchesClass(userProfile, {
              sectionId: s.id,
              department: s.department,
              semester: s.semester,
              section: s.name,
            })
          );
          if (mySecs.length > 0) {
            const perSec = await Promise.all(
              mySecs.map((sec) =>
                fetchCollection("submissions", [{ field: "sectionId", value: sec.id }]).catch(() => [])
              )
            );
            submissions = perSec.flat();
          }
        }
        if (!active) return;
        setData({ users, attendance, marks, submissions, departments, sections });
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    if (userProfile?.uid) load();
    return () => {
      active = false;
    };
  }, [userProfile, isAdmin]);

  const authorizedStudents = useMemo(() => {
    return data.users.filter((u) => {
      if (u.role !== ROLES.STUDENT || u.status !== ACCOUNT_STATUS.APPROVED) return false;
      if (!isAdmin && !teacherMatchesClass(userProfile, u)) return false;
      if (departmentFilter && u.department !== departmentFilter) return false;
      if (sectionFilter && u.section !== sectionFilter) return false;
      return true;
    });
  }, [data.users, isAdmin, userProfile, departmentFilter, sectionFilter]);

  const reportPayload = useMemo(() => {
    if (reportType === "students") {
      return {
        title: "Student Directory & Section Strength",
        columns: [
          { key: "rollNumber", label: "Roll Number" },
          { key: "fullName", label: "Full Name" },
          { key: "department", label: "Department" },
          { key: "semester", label: "Semester" },
          { key: "section", label: "Section" },
          { key: "email", label: "Email" },
        ],
        rows: authorizedStudents.map((s) => ({
          rollNumber: s.rollNumber || "—",
          fullName: s.fullName,
          department: s.department,
          semester: `Sem ${s.semester}`,
          section: s.section,
          email: s.email,
        })),
      };
    }

    if (reportType === "attendance") {
      return {
        title: "Student-wise Attendance Summary",
        columns: [
          { key: "rollNumber", label: "Roll No" },
          { key: "fullName", label: "Student Name" },
          { key: "section", label: "Class" },
          { key: "present", label: "Present" },
          { key: "total", label: "Total Lectures" },
          { key: "percentage", label: "Attendance %" },
        ],
        rows: authorizedStudents.map((stu) => {
          const recs = data.attendance.filter((r) => r.studentId === stu.id);
          const present = recs.filter((r) => r.status === "present").length;
          return {
            rollNumber: stu.rollNumber || "—",
            fullName: stu.fullName,
            section: `${stu.department} S${stu.semester}-${stu.section}`,
            present,
            total: recs.length,
            percentage: `${calcPercentage(present, recs.length)}%`,
          };
        }),
      };
    }

    if (reportType === "marks") {
      const filteredMarks = data.marks.filter((m) => {
        if (departmentFilter && m.department !== departmentFilter) return false;
        if (sectionFilter && m.section !== sectionFilter) return false;
        return true;
      });
      return {
        title: "Examination Marks Report",
        columns: [
          { key: "examType", label: "Exam" },
          { key: "subjectName", label: "Subject" },
          { key: "rollNumber", label: "Roll No" },
          { key: "studentName", label: "Student" },
          { key: "obtainedMarks", label: "Obtained" },
          { key: "maxMarks", label: "Max" },
          { key: "percentage", label: "%" },
        ],
        rows: filteredMarks.map((m) => ({
          examType: m.examType,
          subjectName: m.subjectName || m.subjectCode,
          rollNumber: m.rollNumber || "—",
          studentName: m.studentName,
          obtainedMarks: m.obtainedMarks,
          maxMarks: m.maxMarks,
          percentage: `${m.percentage}%`,
        })),
      };
    }

    if (reportType === "submissions") {
      const filteredSubs = data.submissions.filter((s) => {
        if (!isAdmin && !teacherMatchesClass(userProfile, s)) return false;
        if (departmentFilter && s.department !== departmentFilter) return false;
        if (sectionFilter && s.section !== sectionFilter) return false;
        return true;
      });
      return {
        title: "Assignment Submissions Report",
        columns: [
          { key: "assignmentTitle", label: "Assignment" },
          { key: "rollNumber", label: "Roll No" },
          { key: "studentName", label: "Student" },
          { key: "section", label: "Section" },
          { key: "status", label: "Status" },
          { key: "marksAwarded", label: "Marks" },
        ],
        rows: filteredSubs.map((s) => ({
          assignmentTitle: s.assignmentTitle,
          rollNumber: s.rollNumber || "—",
          studentName: s.studentName,
          section: `${s.department} S${s.semester}-${s.section}`,
          status: String(s.status || "").toUpperCase(),
          marksAwarded: s.marksAwarded ?? "—",
        })),
      };
    }

    const teachers = data.users.filter((u) => u.role === ROLES.TEACHER);
    return {
      title: "Teacher-wise Academic Assignment Summary",
      columns: [
        { key: "employeeId", label: "Employee ID" },
        { key: "fullName", label: "Name" },
        { key: "department", label: "Department" },
        { key: "specialization", label: "Specialization" },
        { key: "sections", label: "Assigned Sections" },
        { key: "status", label: "Status" },
      ],
      rows: teachers.map((t) => ({
        employeeId: t.employeeId || "—",
        fullName: t.fullName,
        department: t.department,
        specialization: t.specialization || "—",
        sections: (t.assignedSections || []).map((s) => `S${s.semester}-${s.section}`).join(", ") || "None",
        status: String(t.status || "").toUpperCase(),
      })),
    };
  }, [reportType, authorizedStudents, data, departmentFilter, sectionFilter, isAdmin, userProfile]);

  if (loading) return <LoadingSpinner label="Preparing academic reports..." />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {error && <AlertBanner type="danger" message={error} />}

      <div className="card no-print">
        <div className="toolbar">
          <div className="form-grid" style={{ flex: 1 }}>
            <div className="form-field">
              <label>Report Category</label>
              <select
                className="select"
                value={reportType}
                onChange={(e) => setReportType(e.target.value)}
              >
                {REPORT_TYPES.filter((r) => !r.adminOnly || isAdmin).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label>Department</label>
              <select
                className="select"
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
              >
                <option value="">All Departments</option>
                {data.departments.map((d) => (
                  <option key={d.id} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label>Section</label>
              <select
                className="select"
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
              >
                <option value="">All Sections</option>
                {[...new Set(data.sections.map((s) => s.name))].map((name) => (
                  <option key={name} value={name}>
                    Section {name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="toolbar-group" style={{ marginTop: 18 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                exportToExcel({
                  fileName: `campusiq-${reportType}-report.xlsx`,
                  sheetName: reportType,
                  columns: reportPayload.columns,
                  rows: reportPayload.rows,
                })
              }
            >
              <FileSpreadsheet size={15} /> Export Excel
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                exportToPdf({
                  fileName: `campusiq-${reportType}-report.pdf`,
                  title: reportPayload.title,
                  subtitle: `Department: ${departmentFilter || "All"} | Section: ${sectionFilter || "All"}`,
                  columns: reportPayload.columns,
                  rows: reportPayload.rows,
                })
              }
            >
              <Download size={15} /> Export PDF
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={printCurrentReport}>
              <Printer size={15} /> Print
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">{reportPayload.title}</h2>
            <p className="card-subtitle">Total Rows: {reportPayload.rows.length}</p>
          </div>
        </div>

        {reportPayload.rows.length === 0 ? (
          <EmptyState
            icon={BarChart3}
            title="No data available for selected filters"
            description="Adjust filters or record academic data first."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {reportPayload.columns.map((c) => (
                    <th key={c.key}>{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {reportPayload.rows.map((row, idx) => (
                  <tr key={idx}>
                    {reportPayload.columns.map((c) => (
                      <td key={c.key} className="tabular">
                        {row[c.key]}
                      </td>
                    ))}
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
