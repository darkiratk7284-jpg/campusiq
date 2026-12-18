import { useEffect, useMemo, useState } from "react";
import { CalendarDays, Plus, Trash2 } from "lucide-react";
import { useAuth } from "../context/useAuth";
import {
  createNotification,
  createRecord,
  deleteRecord,
  fetchCollection,
  logActivity,
} from "../services/firestoreService";
import {
  ACCOUNT_STATUS,
  DAYS_OF_WEEK,
  getLocalDateString,
  ROLES,
  teacherMatchesClass,
} from "../utils/academicUtils";
import { AlertBanner, EmptyState, LoadingSpinner } from "../components/UI";

export default function TimetablePage() {
  const { userProfile } = useAuth();
  const isAdmin = userProfile?.role === ROLES.ADMIN;
  const isTeacher = userProfile?.role === ROLES.TEACHER;
  const isStudent = userProfile?.role === ROLES.STUDENT;

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: "", message: "" });
  const [timetables, setTimetables] = useState([]);
  const [extraEvents, setExtraEvents] = useState([]);
  const [sections, setSections] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [sectionFilter, setSectionFilter] = useState("");

  const [ttForm, setTtForm] = useState({
    sectionId: "",
    subjectId: "",
    teacherId: "",
    day: "Monday",
    startTime: "09:00",
    endTime: "10:00",
    classroom: "",
    lectureType: "Theory",
  });

  const [extraForm, setExtraForm] = useState({
    sectionId: "",
    subjectId: "",
    date: getLocalDateString(),
    startTime: "15:00",
    endTime: "16:00",
    classroom: "",
    title: "Extra / Doubt Clearing Class",
  });

  const [refreshTick, setRefreshTick] = useState(0);
  const loadAll = () => setRefreshTick((t) => t + 1);

  useEffect(() => {
    if (!userProfile?.uid) return undefined;
    let active = true;
    async function load() {
      try {
        if (isStudent) {
          const filters = [
            { field: "department", value: userProfile.department },
            { field: "semester", value: String(userProfile.semester) },
            { field: "section", value: userProfile.section },
          ];
          const [tt, ev] = await Promise.all([
            fetchCollection("timetables", filters),
            fetchCollection("scheduleEvents", filters),
          ]);
          if (!active) return;
          setTimetables(tt);
          setExtraEvents(ev);
        } else {
          const [secs, subs, users, tt, ev] = await Promise.all([
            fetchCollection("sections"),
            fetchCollection("subjects"),
            isAdmin
              ? fetchCollection("users", [{ field: "role", value: ROLES.TEACHER }])
              : Promise.resolve([]),
            isAdmin
              ? fetchCollection("timetables")
              : fetchCollection("timetables", [{ field: "teacherId", value: userProfile.uid }]),
            isAdmin
              ? fetchCollection("scheduleEvents")
              : fetchCollection("scheduleEvents", [{ field: "teacherId", value: userProfile.uid }]),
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
          setSections(allowedSections);
          setSubjects(subs);
          setTeachers(users.filter((u) => u.status === ACCOUNT_STATUS.APPROVED));
          setTimetables(tt);
          setExtraEvents(ev);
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

  async function handleAddTimetable(e) {
    e.preventDefault();
    const sec = sections.find((s) => s.id === ttForm.sectionId);
    const sub = subjects.find((s) => s.id === ttForm.subjectId);
    const teacher = teachers.find((t) => t.id === (ttForm.teacherId || sub?.teacherId));
    if (!sec || !sub) return;

    try {
      const id = await createRecord(
        "timetables",
        {
          department: sec.department,
          course: sec.course || "",
          semester: String(sec.semester),
          section: sec.name,
          sectionId: sec.id,
          subjectId: sub.id,
          subjectName: sub.name,
          teacherId: teacher ? teacher.id : "",
          teacherName: teacher ? teacher.fullName : sub.teacherName || "",
          day: ttForm.day,
          startTime: ttForm.startTime,
          endTime: ttForm.endTime,
          classroom: ttForm.classroom.trim(),
          lectureType: ttForm.lectureType,
        },
        userProfile
      );

      await createNotification({
        targetRole: ROLES.STUDENT,
        department: sec.department,
        section: sec.name,
        title: "Timetable Updated",
        message: `${sub.name} added on ${ttForm.day} (${ttForm.startTime}-${ttForm.endTime}).`,
      });

      await logActivity({
        action: "Add Timetable Slot",
        category: "Timetable",
        targetId: id,
        summary: `${ttForm.day} ${ttForm.startTime}: ${sub.name} (Sec ${sec.name})`,
        actor: userProfile,
      });

      setFeedback({ type: "success", message: "Timetable slot added and students notified." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  async function handleAddExtraClass(e) {
    e.preventDefault();
    const sec = sections.find((s) => s.id === extraForm.sectionId);
    const sub = subjects.find((s) => s.id === extraForm.subjectId);
    if (!sec || !sub) return;

    try {
      const id = await createRecord(
        "scheduleEvents",
        {
          type: "extra_class",
          title: extraForm.title.trim(),
          department: sec.department,
          semester: String(sec.semester),
          section: sec.name,
          sectionId: sec.id,
          subjectId: sub.id,
          subjectName: sub.name,
          teacherId: userProfile.uid,
          teacherName: userProfile.fullName,
          date: extraForm.date,
          startTime: extraForm.startTime,
          endTime: extraForm.endTime,
          classroom: extraForm.classroom.trim(),
        },
        userProfile
      );

      await createNotification({
        targetRole: ROLES.STUDENT,
        department: sec.department,
        section: sec.name,
        title: `Extra Class Scheduled: ${sub.name}`,
        message: `${extraForm.date} · ${extraForm.startTime}-${extraForm.endTime} (Room ${
          extraForm.classroom || "TBA"
        })`,
      });

      await logActivity({
        action: "Schedule Extra Class",
        category: "Timetable",
        targetId: id,
        summary: `Extra class for ${sub.name} on ${extraForm.date} (${sec.department} Sec ${sec.name})`,
        actor: userProfile,
      });

      setFeedback({ type: "success", message: "Extra class scheduled and students alerted." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  const visibleTimetable = useMemo(() => {
    return timetables
      .filter((t) => !sectionFilter || t.sectionId === sectionFilter)
      .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));
  }, [timetables, sectionFilter]);

  if (loading) return <LoadingSpinner label="Loading timetable..." />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <AlertBanner
        type={feedback.type || "info"}
        message={feedback.message}
        onClose={() => setFeedback({ type: "", message: "" })}
      />

      {isAdmin && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Add Official Timetable Lecture</h2>
          </div>
          <form onSubmit={handleAddTimetable} className="form-grid">
            <div className="form-field">
              <label>Section</label>
              <select
                className="select"
                required
                value={ttForm.sectionId}
                onChange={(e) => setTtForm({ ...ttForm, sectionId: e.target.value })}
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
                value={ttForm.subjectId}
                onChange={(e) => setTtForm({ ...ttForm, subjectId: e.target.value })}
              >
                <option value="">Select subject</option>
                {subjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.code} - {sub.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Teacher</label>
              <select
                className="select"
                value={ttForm.teacherId}
                onChange={(e) => setTtForm({ ...ttForm, teacherId: e.target.value })}
              >
                <option value="">Subject default teacher</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Day</label>
              <select
                className="select"
                value={ttForm.day}
                onChange={(e) => setTtForm({ ...ttForm, day: e.target.value })}
              >
                {DAYS_OF_WEEK.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Start Time</label>
              <input
                type="time"
                className="input"
                required
                value={ttForm.startTime}
                onChange={(e) => setTtForm({ ...ttForm, startTime: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>End Time</label>
              <input
                type="time"
                className="input"
                required
                value={ttForm.endTime}
                onChange={(e) => setTtForm({ ...ttForm, endTime: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Classroom</label>
              <input
                className="input"
                placeholder="e.g. Room 304 / Lab 2"
                value={ttForm.classroom}
                onChange={(e) => setTtForm({ ...ttForm, classroom: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Lecture Type</label>
              <select
                className="select"
                value={ttForm.lectureType}
                onChange={(e) => setTtForm({ ...ttForm, lectureType: e.target.value })}
              >
                <option value="Theory">Theory</option>
                <option value="Lab">Lab</option>
                <option value="Tutorial">Tutorial</option>
              </select>
            </div>
            <div className="form-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="btn btn-primary">
                <Plus size={16} /> Add Lecture
              </button>
            </div>
          </form>
        </div>
      )}

      {(isTeacher || isAdmin) && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Schedule Extra Class (Sends Student Alert)</h2>
          </div>
          <form onSubmit={handleAddExtraClass} className="form-grid">
            <div className="form-field">
              <label>Section</label>
              <select
                className="select"
                required
                value={extraForm.sectionId}
                onChange={(e) => setExtraForm({ ...extraForm, sectionId: e.target.value })}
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
                value={extraForm.subjectId}
                onChange={(e) => setExtraForm({ ...extraForm, subjectId: e.target.value })}
              >
                <option value="">Select subject</option>
                {subjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.code} - {sub.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Date</label>
              <input
                type="date"
                className="input"
                required
                value={extraForm.date}
                onChange={(e) => setExtraForm({ ...extraForm, date: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Start - End Time</label>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  type="time"
                  className="input"
                  required
                  value={extraForm.startTime}
                  onChange={(e) => setExtraForm({ ...extraForm, startTime: e.target.value })}
                />
                <input
                  type="time"
                  className="input"
                  required
                  value={extraForm.endTime}
                  onChange={(e) => setExtraForm({ ...extraForm, endTime: e.target.value })}
                />
              </div>
            </div>
            <div className="form-field">
              <label>Classroom</label>
              <input
                className="input"
                value={extraForm.classroom}
                onChange={(e) => setExtraForm({ ...extraForm, classroom: e.target.value })}
              />
            </div>
            <div className="form-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="btn btn-primary">
                <Plus size={16} /> Schedule Extra Class
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Weekly Academic Timetable</h2>
          {!isStudent && sections.length > 0 && (
            <select
              className="select"
              style={{ maxWidth: 260 }}
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
            >
              <option value="">All Assigned Sections</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.department} · Sem {s.semester} · Sec {s.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {visibleTimetable.length === 0 ? (
          <EmptyState icon={CalendarDays} title="No timetable entries" description="No lectures scheduled yet." />
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            {DAYS_OF_WEEK.map((day) => {
              const slots = visibleTimetable.filter((t) => t.day === day);
              if (slots.length === 0) return null;
              return (
                <div key={day}>
                  <h3 style={{ margin: "0 0 8px", fontSize: "0.95rem", color: "var(--primary)" }}>{day}</h3>
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Time</th>
                          <th>Subject</th>
                          <th>Type</th>
                          <th>Section</th>
                          <th>Teacher</th>
                          <th>Room</th>
                          {isAdmin && <th>Action</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {slots.map((slot) => (
                          <tr key={slot.id}>
                            <td className="tabular" style={{ fontWeight: 600 }}>
                              {slot.startTime} - {slot.endTime}
                            </td>
                            <td style={{ fontWeight: 600 }}>{slot.subjectName}</td>
                            <td>
                              <span className="badge badge-neutral">{slot.lectureType || "Theory"}</span>
                            </td>
                            <td>
                              Sem {slot.semester} · Sec {slot.section}
                            </td>
                            <td>{slot.teacherName || "—"}</td>
                            <td>{slot.classroom || "TBA"}</td>
                            {isAdmin && (
                              <td>
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  onClick={() => deleteRecord("timetables", slot.id).then(loadAll)}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Extra Classes &amp; Schedule Events</h2>
        </div>
        {extraEvents.length === 0 ? (
          <EmptyState title="No extra classes scheduled" description="Extra classes added by faculty will appear here." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Time</th>
                  <th>Subject / Event</th>
                  <th>Section</th>
                  <th>Room</th>
                  <th>Faculty</th>
                  {(isAdmin || isTeacher) && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {extraEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="tabular">{ev.date}</td>
                    <td className="tabular">
                      {ev.startTime} - {ev.endTime}
                    </td>
                    <td>
                      <span className="badge badge-info" style={{ marginRight: 6 }}>
                        EXTRA CLASS
                      </span>
                      <strong>{ev.subjectName || ev.title}</strong>
                    </td>
                    <td>
                      Sem {ev.semester} · Sec {ev.section}
                    </td>
                    <td>{ev.classroom || "TBA"}</td>
                    <td>{ev.teacherName || "—"}</td>
                    {(isAdmin || isTeacher) && (
                      <td>
                        {(isAdmin || ev.teacherId === userProfile.uid) && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => deleteRecord("scheduleEvents", ev.id).then(loadAll)}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </td>
                    )}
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
