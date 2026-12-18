import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useAuth } from "../context/useAuth";
import {
  createRecord,
  deleteRecord,
  fetchCollection,
  logActivity,
  syncTeacherAssignments,
  updateRecord,
} from "../services/firestoreService";
import { ACCOUNT_STATUS, ROLES } from "../utils/academicUtils";
import { AlertBanner, EmptyState, LoadingSpinner, StatusBadge } from "../components/UI";

const TABS = [
  { id: "departments", label: "Departments" },
  { id: "sessions", label: "Academic Sessions" },
  { id: "courses", label: "Courses & Programmes" },
  { id: "sections", label: "Sections & Teacher Mapping" },
  { id: "subjects", label: "Subjects" },
];

export default function AdminCollegePage() {
  const { userProfile } = useAuth();
  const [tab, setTab] = useState("departments");
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: "", message: "" });

  const [departments, setDepartments] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [courses, setCourses] = useState([]);
  const [sections, setSections] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [teachers, setTeachers] = useState([]);

  // Forms
  const [deptForm, setDeptForm] = useState({ name: "", code: "", hod: "" });
  const [sessionForm, setSessionForm] = useState({
    name: "",
    startDate: "",
    endDate: "",
    active: true,
  });
  const [courseForm, setCourseForm] = useState({
    name: "",
    code: "",
    department: "",
    durationYears: "4",
    totalSemesters: "8",
  });
  const [sectionForm, setSectionForm] = useState({
    name: "A",
    department: "",
    course: "",
    semester: "1",
    year: "1",
    capacity: "60",
    assignedTeacherId: "",
  });
  const [subjectForm, setSubjectForm] = useState({
    code: "",
    name: "",
    department: "",
    course: "",
    semester: "1",
    section: "",
    credits: "4",
    maxMarks: "100",
    teacherId: "",
  });

  const [refreshTick, setRefreshTick] = useState(0);
  const loadAll = () => setRefreshTick((t) => t + 1);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [depts, sess, crs, secs, subs, users] = await Promise.all([
          fetchCollection("departments"),
          fetchCollection("academicSessions"),
          fetchCollection("courses"),
          fetchCollection("sections"),
          fetchCollection("subjects"),
          fetchCollection("users", [{ field: "role", value: ROLES.TEACHER }]),
        ]);
        if (!active) return;
        setDepartments(depts);
        setSessions(sess);
        setCourses(crs);
        setSections(secs);
        setSubjects(subs);
        setTeachers(users.filter((u) => u.status === ACCOUNT_STATUS.APPROVED));
      } catch (err) {
        if (active) setFeedback({ type: "danger", message: err.message || "Failed to load college structure." });
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [refreshTick]);

  async function handleCreateDepartment(e) {
    e.preventDefault();
    try {
      const id = await createRecord(
        "departments",
        { ...deptForm, name: deptForm.name.trim(), code: deptForm.code.trim().toUpperCase(), active: true },
        userProfile
      );
      await logActivity({
        action: "Create Department",
        category: "College Structure",
        targetId: id,
        summary: `Created department ${deptForm.name} (${deptForm.code})`,
        actor: userProfile,
      });
      setDeptForm({ name: "", code: "", hod: "" });
      setFeedback({ type: "success", message: "Department created successfully." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  async function handleCreateSession(e) {
    e.preventDefault();
    try {
      const id = await createRecord("academicSessions", sessionForm, userProfile);
      await logActivity({
        action: "Create Academic Session",
        category: "College Structure",
        targetId: id,
        summary: `Created academic session ${sessionForm.name}`,
        actor: userProfile,
      });
      setSessionForm({ name: "", startDate: "", endDate: "", active: true });
      setFeedback({ type: "success", message: "Academic session added." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  async function handleCreateCourse(e) {
    e.preventDefault();
    try {
      await createRecord(
        "courses",
        {
          ...courseForm,
          name: courseForm.name.trim(),
          code: courseForm.code.trim().toUpperCase(),
          durationYears: Number(courseForm.durationYears),
          totalSemesters: Number(courseForm.totalSemesters),
          active: true,
        },
        userProfile
      );
      setCourseForm({ name: "", code: "", department: "", durationYears: "4", totalSemesters: "8" });
      setFeedback({ type: "success", message: "Course / programme created." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  async function handleCreateSection(e) {
    e.preventDefault();
    try {
      const teacher = teachers.find((t) => t.id === sectionForm.assignedTeacherId);
      const payload = {
        name: sectionForm.name.trim().toUpperCase(),
        department: sectionForm.department,
        course: sectionForm.course,
        semester: String(sectionForm.semester),
        year: String(sectionForm.year),
        capacity: Number(sectionForm.capacity) || 60,
        assignedTeacherId: teacher ? teacher.id : "",
        assignedTeacherName: teacher ? teacher.fullName : "",
        active: true,
      };
      const id = await createRecord("sections", payload, userProfile);
      const nextSections = [...sections, { id, ...payload }];
      if (teacher) {
        await syncTeacherAssignments(
          teacher.id,
          nextSections.filter((s) => s.assignedTeacherId === teacher.id),
          userProfile
        );
      }
      await logActivity({
        action: "Create Section",
        category: "College Structure",
        targetId: id,
        summary: `Created section ${payload.department} Sem ${payload.semester} - ${payload.name}`,
        actor: userProfile,
      });
      setFeedback({ type: "success", message: "Section created and teacher mapping saved." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  async function handleReassignSectionTeacher(sec, newTeacherId) {
    const teacher = teachers.find((t) => t.id === newTeacherId);
    const updated = sections.map((s) =>
      s.id === sec.id
        ? {
            ...s,
            assignedTeacherId: teacher ? teacher.id : "",
            assignedTeacherName: teacher ? teacher.fullName : "",
          }
        : s
    );
    setSections(updated);
    try {
      await updateRecord(
        "sections",
        sec.id,
        {
          assignedTeacherId: teacher ? teacher.id : "",
          assignedTeacherName: teacher ? teacher.fullName : "",
        },
        userProfile
      );
      if (sec.assignedTeacherId && sec.assignedTeacherId !== newTeacherId) {
        await syncTeacherAssignments(
          sec.assignedTeacherId,
          updated.filter((s) => s.assignedTeacherId === sec.assignedTeacherId),
          userProfile
        );
      }
      if (teacher) {
        await syncTeacherAssignments(
          teacher.id,
          updated.filter((s) => s.assignedTeacherId === teacher.id),
          userProfile
        );
      }
      setFeedback({ type: "success", message: `Updated teacher assignment for Section ${sec.name}.` });
      loadAll();
    } catch (err) {
      setSections(sections);
      setFeedback({ type: "danger", message: err.message });
    }
  }

  async function handleCreateSubject(e) {
    e.preventDefault();
    try {
      const teacher = teachers.find((t) => t.id === subjectForm.teacherId);
      const id = await createRecord(
        "subjects",
        {
          code: subjectForm.code.trim().toUpperCase(),
          name: subjectForm.name.trim(),
          department: subjectForm.department,
          course: subjectForm.course,
          semester: String(subjectForm.semester),
          section: subjectForm.section,
          credits: Number(subjectForm.credits) || 4,
          maxMarks: Number(subjectForm.maxMarks) || 100,
          teacherId: teacher ? teacher.id : "",
          teacherName: teacher ? teacher.fullName : "",
        },
        userProfile
      );
      await logActivity({
        action: "Create Subject",
        category: "College Structure",
        targetId: id,
        summary: `Added subject ${subjectForm.code} - ${subjectForm.name}`,
        actor: userProfile,
      });
      setSubjectForm({
        code: "",
        name: "",
        department: "",
        course: "",
        semester: "1",
        section: "",
        credits: "4",
        maxMarks: "100",
        teacherId: "",
      });
      setFeedback({ type: "success", message: "Subject created successfully." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  async function handleDelete(col, id, label) {
    if (!window.confirm(`Delete ${label}? This cannot be undone.`)) return;
    try {
      await deleteRecord(col, id);
      setFeedback({ type: "success", message: `${label} deleted.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  if (loading) return <LoadingSpinner label="Loading college structure..." />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <AlertBanner
        type={feedback.type || "info"}
        message={feedback.message}
        onClose={() => setFeedback({ type: "", message: "" })}
      />

      <div className="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tab-btn ${tab === t.id ? "active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "departments" && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Manage Departments</h2>
          </div>
          <form onSubmit={handleCreateDepartment} className="form-grid" style={{ marginBottom: 18 }}>
            <div className="form-field">
              <label>Department Name</label>
              <input
                className="input"
                required
                placeholder="e.g. Computer Science"
                value={deptForm.name}
                onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Code</label>
              <input
                className="input"
                required
                placeholder="e.g. CSE"
                value={deptForm.code}
                onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>HOD Name</label>
              <input
                className="input"
                placeholder="Optional"
                value={deptForm.hod}
                onChange={(e) => setDeptForm({ ...deptForm, hod: e.target.value })}
              />
            </div>
            <div className="form-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="btn btn-primary">
                <Plus size={16} /> Add Department
              </button>
            </div>
          </form>

          {departments.length === 0 ? (
            <EmptyState title="No departments yet" description="Create your first department above." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Name</th>
                    <th>HOD</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {departments.map((d) => (
                    <tr key={d.id}>
                      <td style={{ fontWeight: 700 }}>{d.code}</td>
                      <td>{d.name}</td>
                      <td>{d.hod || "—"}</td>
                      <td>
                        <StatusBadge status={d.active !== false ? "active" : "suspended"} />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDelete("departments", d.id, d.name)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === "sessions" && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Academic Sessions</h2>
          </div>
          <form onSubmit={handleCreateSession} className="form-grid" style={{ marginBottom: 18 }}>
            <div className="form-field">
              <label>Session Name</label>
              <input
                className="input"
                required
                placeholder="e.g. 2026-2027"
                value={sessionForm.name}
                onChange={(e) => setSessionForm({ ...sessionForm, name: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Start Date</label>
              <input
                type="date"
                className="input"
                required
                value={sessionForm.startDate}
                onChange={(e) => setSessionForm({ ...sessionForm, startDate: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>End Date</label>
              <input
                type="date"
                className="input"
                required
                value={sessionForm.endDate}
                onChange={(e) => setSessionForm({ ...sessionForm, endDate: e.target.value })}
              />
            </div>
            <div className="form-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="btn btn-primary">
                <Plus size={16} /> Add Session
              </button>
            </div>
          </form>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Session</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td style={{ fontWeight: 600 }}>{s.name}</td>
                    <td>{s.startDate}</td>
                    <td>{s.endDate}</td>
                    <td>
                      <StatusBadge status={s.active ? "active" : "draft"} />
                    </td>
                    <td style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          updateRecord("academicSessions", s.id, { active: !s.active }, userProfile).then(loadAll)
                        }
                      >
                        {s.active ? "Deactivate" : "Activate"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDelete("academicSessions", s.id, s.name)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "courses" && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Courses & Programmes</h2>
          </div>
          <form onSubmit={handleCreateCourse} className="form-grid" style={{ marginBottom: 18 }}>
            <div className="form-field">
              <label>Programme Name</label>
              <input
                className="input"
                required
                placeholder="e.g. B.Tech CSE"
                value={courseForm.name}
                onChange={(e) => setCourseForm({ ...courseForm, name: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Code</label>
              <input
                className="input"
                required
                placeholder="e.g. BTECH-CSE"
                value={courseForm.code}
                onChange={(e) => setCourseForm({ ...courseForm, code: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Department</label>
              <select
                className="select"
                required
                value={courseForm.department}
                onChange={(e) => setCourseForm({ ...courseForm, department: e.target.value })}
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
              <label>Semesters</label>
              <input
                type="number"
                className="input"
                min={1}
                max={12}
                value={courseForm.totalSemesters}
                onChange={(e) => setCourseForm({ ...courseForm, totalSemesters: e.target.value })}
              />
            </div>
            <div className="form-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="btn btn-primary">
                <Plus size={16} /> Add Course
              </button>
            </div>
          </form>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Course</th>
                  <th>Department</th>
                  <th>Semesters</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {courses.map((c) => (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 700 }}>{c.code}</td>
                    <td>{c.name}</td>
                    <td>{c.department}</td>
                    <td>{c.totalSemesters}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDelete("courses", c.id, c.name)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "sections" && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Sections & Class Teacher Mapping</h2>
          </div>
          <form onSubmit={handleCreateSection} className="form-grid" style={{ marginBottom: 18 }}>
            <div className="form-field">
              <label>Department</label>
              <select
                className="select"
                required
                value={sectionForm.department}
                onChange={(e) => setSectionForm({ ...sectionForm, department: e.target.value })}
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
                value={sectionForm.course}
                onChange={(e) => setSectionForm({ ...sectionForm, course: e.target.value })}
              >
                <option value="">Optional</option>
                {courses
                  .filter((c) => !sectionForm.department || c.department === sectionForm.department)
                  .map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>
            <div className="form-field">
              <label>Semester</label>
              <select
                className="select"
                value={sectionForm.semester}
                onChange={(e) => setSectionForm({ ...sectionForm, semester: e.target.value })}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                  <option key={s} value={String(s)}>
                    Semester {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Section Name (e.g. A, B, C)</label>
              <input
                className="input"
                required
                value={sectionForm.name}
                onChange={(e) => setSectionForm({ ...sectionForm, name: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Capacity</label>
              <input
                type="number"
                className="input"
                min={1}
                value={sectionForm.capacity}
                onChange={(e) => setSectionForm({ ...sectionForm, capacity: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Assigned Class Teacher</label>
              <select
                className="select"
                value={sectionForm.assignedTeacherId}
                onChange={(e) =>
                  setSectionForm({ ...sectionForm, assignedTeacherId: e.target.value })
                }
              >
                <option value="">Assign later</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName} ({t.department})
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="btn btn-primary">
                <Plus size={16} /> Create Section
              </button>
            </div>
          </form>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Department</th>
                  <th>Course</th>
                  <th>Sem</th>
                  <th>Section</th>
                  <th>Capacity</th>
                  <th>Assigned Section Teacher</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {sections.map((sec) => (
                  <tr key={sec.id}>
                    <td>{sec.department}</td>
                    <td>{sec.course || "—"}</td>
                    <td>Sem {sec.semester}</td>
                    <td style={{ fontWeight: 700 }}>{sec.name}</td>
                    <td className="tabular">{sec.capacity || 60}</td>
                    <td>
                      <select
                        className="select"
                        value={sec.assignedTeacherId || ""}
                        onChange={(e) => handleReassignSectionTeacher(sec, e.target.value)}
                      >
                        <option value="">Unassigned</option>
                        {teachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.fullName}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDelete("sections", sec.id, `Section ${sec.name}`)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "subjects" && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Manage Subjects & Teacher Assignment</h2>
          </div>
          <form onSubmit={handleCreateSubject} className="form-grid" style={{ marginBottom: 18 }}>
            <div className="form-field">
              <label>Subject Code</label>
              <input
                className="input"
                required
                placeholder="e.g. CS301"
                value={subjectForm.code}
                onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Subject Name</label>
              <input
                className="input"
                required
                placeholder="e.g. Operating Systems"
                value={subjectForm.name}
                onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Department</label>
              <select
                className="select"
                required
                value={subjectForm.department}
                onChange={(e) => setSubjectForm({ ...subjectForm, department: e.target.value })}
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
              <label>Semester</label>
              <select
                className="select"
                value={subjectForm.semester}
                onChange={(e) => setSubjectForm({ ...subjectForm, semester: e.target.value })}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                  <option key={s} value={String(s)}>
                    Semester {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Target Section (Optional)</label>
              <select
                className="select"
                value={subjectForm.section}
                onChange={(e) => setSubjectForm({ ...subjectForm, section: e.target.value })}
              >
                <option value="">All Sections in Semester</option>
                {[...new Set(sections.map((s) => s.name))].map((name) => (
                  <option key={name} value={name}>
                    Section {name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Assigned Teacher</label>
              <select
                className="select"
                required
                value={subjectForm.teacherId}
                onChange={(e) => setSubjectForm({ ...subjectForm, teacherId: e.target.value })}
              >
                <option value="">Select teacher</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName} ({t.department})
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="btn btn-primary">
                <Plus size={16} /> Add Subject
              </button>
            </div>
          </form>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Subject</th>
                  <th>Department</th>
                  <th>Sem · Sec</th>
                  <th>Assigned Teacher</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {subjects.map((sub) => (
                  <tr key={sub.id}>
                    <td style={{ fontWeight: 700 }}>{sub.code}</td>
                    <td>{sub.name}</td>
                    <td>{sub.department}</td>
                    <td>
                      Sem {sub.semester} · {sub.section || "All"}
                    </td>
                    <td>{sub.teacherName || "Unassigned"}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDelete("subjects", sub.id, sub.name)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
