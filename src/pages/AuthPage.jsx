import { useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { Eye, EyeOff, GraduationCap, ShieldCheck, UserPlus } from "lucide-react";
import { useAuth } from "../context/useAuth";
import { fetchCollection } from "../services/firestoreService";
import { ACCOUNT_STATUS, getRoleHomePath, ROLES } from "../utils/academicUtils";
import { AlertBanner } from "../components/UI";

export default function AuthPage({ portal = ROLES.STUDENT }) {
  const {
    isAuthenticated,
    userProfile,
    isFirebaseConfigured,
    login,
    registerStudent,
    registerTeacher,
  } = useAuth();

  const [mode, setMode] = useState("login"); // login | student | teacher
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // Academic lookup data for registration
  const [departments, setDepartments] = useState([]);
  const [courses, setCourses] = useState([]);
  const [sections, setSections] = useState([]);

  // Login form
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // Student form
  const [studentForm, setStudentForm] = useState({
    fullName: "",
    email: "",
    rollNumber: "",
    department: "",
    course: "",
    semester: "",
    year: "",
    sectionId: "",
    phone: "",
    password: "",
  });

  // Teacher form
  const [teacherForm, setTeacherForm] = useState({
    fullName: "",
    email: "",
    employeeId: "",
    department: "",
    specialization: "",
    phone: "",
    password: "",
  });

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    let active = true;
    async function loadRegistrationOptions() {
      try {
        const [deptList, courseList, sectionList] = await Promise.all([
          fetchCollection("departments"),
          fetchCollection("courses"),
          fetchCollection("sections"),
        ]);
        if (!active) return;
        setDepartments(deptList.filter((d) => d.active !== false));
        setCourses(courseList.filter((c) => c.active !== false));
        setSections(sectionList.filter((s) => s.active !== false));
      } catch {
        // Non-blocking if public read is restricted on some collections before setup
      }
    }
    loadRegistrationOptions();
    return () => {
      active = false;
    };
  }, [isFirebaseConfigured]);

  const filteredCourses = useMemo(() => {
    if (!studentForm.department) return courses;
    return courses.filter((c) => c.department === studentForm.department);
  }, [courses, studentForm.department]);

  const availableSections = useMemo(() => {
    return sections.filter((s) => {
      if (studentForm.department && s.department !== studentForm.department) return false;
      if (studentForm.course && s.course && s.course !== studentForm.course) return false;
      if (studentForm.semester && String(s.semester) !== String(studentForm.semester)) return false;
      return true;
    });
  }, [sections, studentForm.department, studentForm.course, studentForm.semester]);

  const selectedSectionObj = useMemo(
    () => sections.find((s) => s.id === studentForm.sectionId) || null,
    [sections, studentForm.sectionId]
  );

  if (isAuthenticated && userProfile) {
    if (userProfile.status === ACCOUNT_STATUS.APPROVED) {
      return <Navigate to={getRoleHomePath(userProfile.role)} replace />;
    }
    return <Navigate to="/status" replace />;
  }

  async function handleLogin(e) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await login(loginEmail, loginPassword, portal);
    } catch (err) {
      setError(err.message || "Failed to login.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStudentRegister(e) {
    e.preventDefault();
    setError("");
    if (!selectedSectionObj) {
      setError("Please select an active existing section before registering.");
      return;
    }
    if (studentForm.password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    setSubmitting(true);
    try {
      await registerStudent({
        ...studentForm,
        department: selectedSectionObj.department || studentForm.department,
        course: selectedSectionObj.course || studentForm.course,
        semester: selectedSectionObj.semester || studentForm.semester,
        year: selectedSectionObj.year || studentForm.year,
        section: selectedSectionObj.name,
        sectionId: selectedSectionObj.id,
        assignedTeacherId: selectedSectionObj.assignedTeacherId || "",
        assignedTeacherName: selectedSectionObj.assignedTeacherName || "",
      });
    } catch (err) {
      setError(err.message || "Student registration failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTeacherRegister(e) {
    e.preventDefault();
    setError("");
    if (!teacherForm.department) {
      setError("Please select a department.");
      return;
    }
    if (teacherForm.password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    setSubmitting(true);
    try {
      await registerTeacher(teacherForm);
    } catch (err) {
      setError(err.message || "Teacher registration failed.");
    } finally {
      setSubmitting(false);
    }
  }

  const portalTitle =
    portal === ROLES.ADMIN
      ? "Administrator Portal"
      : portal === ROLES.TEACHER
      ? "Teacher Portal"
      : "Student Portal";

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div className="brand-mark">
              <GraduationCap size={22} />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: "1.35rem" }}>CampusIQ</h1>
              <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-muted)" }}>
                {portalTitle}
              </p>
            </div>
          </div>
          <span className="badge badge-info" style={{ textTransform: "uppercase" }}>
            {portal}
          </span>
        </div>

        {!isFirebaseConfigured && (
          <div style={{ marginBottom: 16 }}>
            <AlertBanner
              type="warning"
              title="Firebase Configuration Required"
              message="Add your VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID, and VITE_FIREBASE_APP_ID keys to .env (see .env.example) and restart the dev server."
            />
          </div>
        )}

        {portal !== ROLES.ADMIN && (
          <div className="tabs" style={{ marginBottom: 18 }}>
            <button
              type="button"
              className={`tab-btn ${mode === "login" ? "active" : ""}`}
              onClick={() => {
                setMode("login");
                setError("");
              }}
            >
              {portal === ROLES.TEACHER ? "Teacher Login" : "Student Login"}
            </button>
            {portal === ROLES.STUDENT && (
              <button
                type="button"
                className={`tab-btn ${mode === "student" ? "active" : ""}`}
                onClick={() => {
                  setMode("student");
                  setError("");
                }}
              >
                Student Register
              </button>
            )}
              {portal === ROLES.TEACHER && (
              <button
                type="button"
                className={`tab-btn ${mode === "teacher" ? "active" : ""}`}
                onClick={() => {
                  setMode("teacher");
                  setError("");
                }}
              >
                Teacher Register
              </button>
            )}
          </div>
        )}

        {error && (
          <div style={{ marginBottom: 14 }}>
            <AlertBanner type="danger" message={error} onClose={() => setError("")} />
          </div>
        )}

        {mode === "login" && (
          <form onSubmit={handleLogin} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="form-field">
              <label htmlFor="login-email">Email Address</label>
              <input
                id="login-email"
                type="email"
                className="input"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="you@college.edu"
              />
            </div>

            <div className="form-field">
              <label htmlFor="login-password">Password</label>
              <div style={{ position: "relative" }}>
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  className="input"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter your password"
                  style={{ paddingRight: 40 }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  style={{
                    position: "absolute",
                    right: 8,
                    top: "50%",
                    transform: "translateY(-50%)",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    color: "var(--text-muted)",
                  }}
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || !isFirebaseConfigured}
              style={{ marginTop: 4 }}
            >
              <ShieldCheck size={17} />
              {submitting
                ? "Logging in..."
                : portal === ROLES.ADMIN
                ? "Login as Admin"
                : portal === ROLES.TEACHER
                ? "Login as Teacher"
                : "Login as Student"}
            </button>
          </form>
        )}

        {portal === ROLES.STUDENT && mode === "student" && (
          <form onSubmit={handleStudentRegister} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {sections.length === 0 && (
              <AlertBanner
                type="info"
                message="No active sections found yet. An Admin must create departments, semesters, and sections before students can register."
              />
            )}

            <div className="form-grid">
              <div className="form-field">
                <label>Full Name</label>
                <input
                  className="input"
                  required
                  value={studentForm.fullName}
                  onChange={(e) => setStudentForm({ ...studentForm, fullName: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>Student ID / Roll Number</label>
                <input
                  className="input"
                  required
                  value={studentForm.rollNumber}
                  onChange={(e) => setStudentForm({ ...studentForm, rollNumber: e.target.value })}
                />
              </div>
            </div>

            <div className="form-grid">
              <div className="form-field">
                <label>Email</label>
                <input
                  type="email"
                  className="input"
                  required
                  value={studentForm.email}
                  onChange={(e) => setStudentForm({ ...studentForm, email: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>Contact Phone</label>
                <input
                  className="input"
                  required
                  value={studentForm.phone}
                  onChange={(e) => setStudentForm({ ...studentForm, phone: e.target.value })}
                />
              </div>
            </div>

            <div className="form-grid">
              <div className="form-field">
                <label>Department</label>
                <select
                  className="select"
                  required
                  value={studentForm.department}
                  onChange={(e) =>
                    setStudentForm({
                      ...studentForm,
                      department: e.target.value,
                      course: "",
                      sectionId: "",
                    })
                  }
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
                <label>Course / Programme</label>
                <select
                  className="select"
                  value={studentForm.course}
                  onChange={(e) =>
                    setStudentForm({ ...studentForm, course: e.target.value, sectionId: "" })
                  }
                >
                  <option value="">All / Select course</option>
                  {filteredCourses.map((c) => (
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
                  required
                  value={studentForm.semester}
                  onChange={(e) =>
                    setStudentForm({ ...studentForm, semester: e.target.value, sectionId: "" })
                  }
                >
                  <option value="">Select semester</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
                    <option key={sem} value={String(sem)}>
                      Semester {sem}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label>Year</label>
                <select
                  className="select"
                  required
                  value={studentForm.year}
                  onChange={(e) => setStudentForm({ ...studentForm, year: e.target.value })}
                >
                  <option value="">Select year</option>
                  {["1", "2", "3", "4"].map((yr) => (
                    <option key={yr} value={yr}>
                      Year {yr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-field">
              <label>Active Section</label>
              <select
                className="select"
                required
                value={studentForm.sectionId}
                onChange={(e) => setStudentForm({ ...studentForm, sectionId: e.target.value })}
              >
                <option value="">Select active section</option>
                {availableSections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.department} · Sem {sec.semester} · Section {sec.name}
                    {sec.course ? ` (${sec.course})` : ""}
                  </option>
                ))}
              </select>
            </div>

            {selectedSectionObj && (
              <AlertBanner
                type="info"
                message={
                  selectedSectionObj.assignedTeacherName
                    ? `Approval request will be sent to Section Teacher: ${selectedSectionObj.assignedTeacherName} (Admin can also review/override).`
                    : "No section teacher is assigned yet; Admin will review your registration request."
                }
              />
            )}

            <div className="form-field">
              <label>Password (min 6 characters)</label>
              <input
                type="password"
                className="input"
                required
                minLength={6}
                value={studentForm.password}
                onChange={(e) => setStudentForm({ ...studentForm, password: e.target.value })}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || !isFirebaseConfigured || sections.length === 0}
            >
              <UserPlus size={17} />
              {submitting ? "Submitting Request..." : "Register as Student"}
            </button>
          </form>
        )}

        {portal === ROLES.TEACHER && mode === "teacher" && (
          <form onSubmit={handleTeacherRegister} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <AlertBanner
              type="info"
              message="Teacher accounts require Admin approval and section/subject assignment before dashboard access is granted."
            />

            <div className="form-grid">
              <div className="form-field">
                <label>Full Name</label>
                <input
                  className="input"
                  required
                  value={teacherForm.fullName}
                  onChange={(e) => setTeacherForm({ ...teacherForm, fullName: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>Employee ID</label>
                <input
                  className="input"
                  required
                  value={teacherForm.employeeId}
                  onChange={(e) => setTeacherForm({ ...teacherForm, employeeId: e.target.value })}
                />
              </div>
            </div>

            <div className="form-grid">
              <div className="form-field">
                <label>Email</label>
                <input
                  type="email"
                  className="input"
                  required
                  value={teacherForm.email}
                  onChange={(e) => setTeacherForm({ ...teacherForm, email: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>Contact Phone</label>
                <input
                  className="input"
                  required
                  value={teacherForm.phone}
                  onChange={(e) => setTeacherForm({ ...teacherForm, phone: e.target.value })}
                />
              </div>
            </div>

            <div className="form-grid">
              <div className="form-field">
                <label>Department</label>
                <select
                  className="select"
                  required
                  value={teacherForm.department}
                  onChange={(e) => setTeacherForm({ ...teacherForm, department: e.target.value })}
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
                <label>Subject Specialization</label>
                <input
                  className="input"
                  required
                  placeholder="e.g. Data Structures, DBMS"
                  value={teacherForm.specialization}
                  onChange={(e) => setTeacherForm({ ...teacherForm, specialization: e.target.value })}
                />
              </div>
            </div>

            <div className="form-field">
              <label>Password (min 6 characters)</label>
              <input
                type="password"
                className="input"
                required
                minLength={6}
                value={teacherForm.password}
                onChange={(e) => setTeacherForm({ ...teacherForm, password: e.target.value })}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || !isFirebaseConfigured}
            >
              <UserPlus size={17} />
              {submitting ? "Submitting Request..." : "Submit Teacher Registration"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
