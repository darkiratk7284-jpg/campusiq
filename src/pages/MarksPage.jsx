import { useEffect, useMemo, useState } from "react";
import { Award, Download, FileSpreadsheet, Plus, Printer, Save } from "lucide-react";
import { useAuth } from "../context/useAuth";
import {
  createNotification,
  createRecord,
  fetchCollection,
  logActivity,
  saveMarksBatch,
} from "../services/firestoreService";
import {
  ACCOUNT_STATUS,
  calcGrade,
  calcPercentage,
  DEFAULT_EXAM_TYPES,
  ROLES,
  teacherMatchesClass,
} from "../utils/academicUtils";
import { exportToExcel, exportToPdf, printCurrentReport } from "../utils/exportUtils";
import { AlertBanner, EmptyState, LoadingSpinner, StatusBadge } from "../components/UI";

export default function MarksPage() {
  const { userProfile } = useAuth();
  const isAdmin = userProfile?.role === ROLES.ADMIN;
  const isStudent = userProfile?.role === ROLES.STUDENT;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ type: "", message: "" });

  const [sections, setSections] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [students, setStudents] = useState([]);
  const [examTypes, setExamTypes] = useState(DEFAULT_EXAM_TYPES);
  const [newExamType, setNewExamType] = useState("");
  const [allMarks, setAllMarks] = useState([]);

  const [selectedSectionId, setSelectedSectionId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [selectedExamType, setSelectedExamType] = useState("MST-1");

  // User edits keyed by examKey so switching filters never requires setState in useEffect
  const [draftByExamKey, setDraftByExamKey] = useState({});

  const [refreshTick, setRefreshTick] = useState(0);
  const loadAll = () => setRefreshTick((t) => t + 1);

  useEffect(() => {
    if (!userProfile?.uid) return undefined;
    let active = true;
    async function load() {
      try {
        const customExams = await fetchCollection("examTypes").catch(() => []);
        if (!active) return;
        const mergedExamTypes = [
          ...DEFAULT_EXAM_TYPES,
          ...customExams.map((e) => e.name).filter((n) => n && !DEFAULT_EXAM_TYPES.includes(n)),
        ];
        setExamTypes(mergedExamTypes);

        if (isStudent) {
          const stuMarks = await fetchCollection("marks", [
            { field: "studentId", value: userProfile.uid },
            { field: "published", value: true },
          ]);
          if (active) setAllMarks(stuMarks);
        } else {
          const [secs, subs, users, mList] = await Promise.all([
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
              ? fetchCollection("marks")
              : fetchCollection("marks", [{ field: "teacherId", value: userProfile.uid }]),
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
          setAllMarks(mList);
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

  const examKey = useMemo(() => {
    if (!activeSection || !effectiveSubjectId || !selectedExamType) return "";
    const safeType = selectedExamType.replace(/[^a-zA-Z0-9_-]/g, "_");
    return `${activeSection.id}__${effectiveSubjectId}__${safeType}`;
  }, [activeSection, effectiveSubjectId, selectedExamType]);

  const savedExamRecords = useMemo(
    () => (examKey ? allMarks.filter((m) => m.examKey === examKey) : []),
    [allMarks, examKey]
  );

  const currentDraft = draftByExamKey[examKey] || {};
  const maxMarks =
    currentDraft.maxMarks ??
    (savedExamRecords[0]?.maxMarks ? String(savedExamRecords[0].maxMarks) : "30");
  const publishOnSave =
    currentDraft.publishOnSave ??
    (savedExamRecords[0]?.published !== undefined ? Boolean(savedExamRecords[0].published) : true);

  const marksDraft = useMemo(() => {
    const map = {};
    classStudents.forEach((stu) => {
      const override = currentDraft.entries?.[stu.id];
      if (override) {
        map[stu.id] = override;
      } else {
        const found = savedExamRecords.find((m) => m.studentId === stu.id);
        map[stu.id] = {
          obtainedMarks: found ? String(found.obtainedMarks) : "",
          remarks: found?.remarks || "",
        };
      }
    });
    return map;
  }, [classStudents, currentDraft.entries, savedExamRecords]);

  function updateExamDraft(updater) {
    if (!examKey) return;
    setDraftByExamKey((prev) => {
      const prevExam = prev[examKey] || {};
      return {
        ...prev,
        [examKey]: updater(prevExam),
      };
    });
  }

  async function handleAddExamType(e) {
    e.preventDefault();
    const cleaned = newExamType.trim().toUpperCase();
    if (!cleaned || examTypes.includes(cleaned)) return;
    try {
      await createRecord("examTypes", { name: cleaned }, userProfile);
      setExamTypes((prev) => [...prev, cleaned]);
      setSelectedExamType(cleaned);
      setNewExamType("");
      setFeedback({ type: "success", message: `Added examination type "${cleaned}".` });
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  async function handleSaveMarks(e) {
    e.preventDefault();
    if (!activeSection || !effectiveSubjectId || !examKey) return;
    const maxVal = Number(maxMarks);
    if (!Number.isFinite(maxVal) || maxVal <= 0) {
      setFeedback({ type: "danger", message: "Maximum marks must be greater than 0." });
      return;
    }

    const entries = [];
    for (const stu of classStudents) {
      const raw = marksDraft[stu.id]?.obtainedMarks;
      if (raw === "" || raw === undefined) continue;
      const val = Number(raw);
      if (!Number.isFinite(val) || val < 0 || val > maxVal) {
        setFeedback({
          type: "danger",
          message: `Invalid marks for ${stu.fullName}: must be between 0 and ${maxVal}.`,
        });
        return;
      }
      entries.push({
        studentId: stu.id,
        studentName: stu.fullName,
        rollNumber: stu.rollNumber || "",
        obtainedMarks: val,
        percentage: calcPercentage(val, maxVal),
        remarks: (marksDraft[stu.id]?.remarks || "").trim(),
      });
    }

    if (entries.length === 0) {
      setFeedback({ type: "warning", message: "Enter marks for at least one student before saving." });
      return;
    }

    const subject = subjects.find((s) => s.id === effectiveSubjectId);
    setSaving(true);
    try {
      await saveMarksBatch({
        examKey,
        examMeta: {
          examKey,
          examType: selectedExamType,
          department: activeSection.department,
          course: activeSection.course || "",
          semester: String(activeSection.semester),
          section: activeSection.name,
          sectionId: activeSection.id,
          subjectId: effectiveSubjectId,
          subjectName: subject?.name || "",
          subjectCode: subject?.code || "",
          maxMarks: maxVal,
          published: publishOnSave,
          teacherId: subject?.teacherId || userProfile.uid,
        },
        entries,
        actor: userProfile,
      });

      if (publishOnSave) {
        await createNotification({
          targetRole: ROLES.STUDENT,
          department: activeSection.department,
          section: activeSection.name,
          title: `${selectedExamType} Results Published`,
          message: `${subject?.name || "Subject"} marks are now available on your Results page.`,
        });
      }

      await logActivity({
        action: "Save Exam Marks",
        category: "Examinations",
        targetId: examKey,
        summary: `Saved ${entries.length} ${selectedExamType} marks for ${subject?.name || "Subject"} (Sec ${
          activeSection.name
        })`,
        actor: userProfile,
      });

      setFeedback({
        type: "success",
        message: `Saved ${entries.length} ${selectedExamType} record(s) ${
          publishOnSave ? "(Published)" : "(Draft)"
        }.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    } finally {
      setSaving(false);
    }
  }

  const classStats = useMemo(() => {
    const valid = classStudents
      .map((s) => {
        const val = Number(marksDraft[s.id]?.obtainedMarks);
        return Number.isFinite(val) && marksDraft[s.id]?.obtainedMarks !== "" ? val : null;
      })
      .filter((v) => v !== null);
    if (!valid.length) return { count: 0, avgPct: 0, highest: 0 };
    const maxVal = Number(maxMarks) || 100;
    const sum = valid.reduce((a, b) => a + b, 0);
    return {
      count: valid.length,
      avgPct: calcPercentage(sum / valid.length, maxVal),
      highest: Math.max(...valid),
    };
  }, [classStudents, marksDraft, maxMarks]);

  function handleExport(type) {
    const subject = subjects.find((s) => s.id === effectiveSubjectId);
    const maxVal = Number(maxMarks) || 100;
    const columns = [
      { key: "rollNumber", label: "Roll Number" },
      { key: "studentName", label: "Student Name" },
      { key: "obtainedMarks", label: "Obtained Marks" },
      { key: "maxMarks", label: "Maximum Marks" },
      { key: "percentage", label: "Percentage" },
      { key: "grade", label: "Grade" },
    ];
    const rows = classStudents.map((stu) => {
      const obt = marksDraft[stu.id]?.obtainedMarks;
      const pct = obt !== "" && obt !== undefined ? calcPercentage(obt, maxVal) : 0;
      return {
        rollNumber: stu.rollNumber || "—",
        studentName: stu.fullName,
        obtainedMarks: obt !== "" && obt !== undefined ? Number(obt) : "—",
        maxMarks: maxVal,
        percentage: obt !== "" && obt !== undefined ? `${pct}%` : "—",
        grade: obt !== "" && obt !== undefined ? calcGrade(pct) : "—",
      };
    });

    const title = `${selectedExamType} Marks — ${subject?.name || "Subject"} (Sem ${
      activeSection?.semester || ""
    } Sec ${activeSection?.name || ""})`;

    if (type === "excel") {
      exportToExcel({ fileName: `marks-${selectedExamType}.xlsx`, sheetName: selectedExamType, columns, rows });
    } else {
      exportToPdf({ fileName: `marks-${selectedExamType}.pdf`, title, columns, rows });
    }
  }

  const studentTotals = useMemo(() => {
    if (!allMarks.length) return { obt: 0, max: 0, pct: 0 };
    const obt = allMarks.reduce((s, m) => s + Number(m.obtainedMarks || 0), 0);
    const max = allMarks.reduce((s, m) => s + Number(m.maxMarks || 0), 0);
    return { obt, max, pct: calcPercentage(obt, max) };
  }, [allMarks]);

  if (loading) return <LoadingSpinner label="Loading examination & marks..." />;

  if (isStudent) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">My Examination Results</h2>
              <p className="card-subtitle">
                Aggregate: <strong>{studentTotals.obt}</strong> / {studentTotals.max} (
                <strong>{studentTotals.pct}%</strong> · Grade {calcGrade(studentTotals.pct)})
              </p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm no-print" onClick={printCurrentReport}>
              <Printer size={15} /> Print Result Card
            </button>
          </div>

          {allMarks.length === 0 ? (
            <EmptyState
              icon={Award}
              title="No published results yet"
              description="Your MST-1, MST-2, and Final Examination marks will appear here once published."
            />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Examination</th>
                    <th>Subject</th>
                    <th>Obtained</th>
                    <th>Maximum</th>
                    <th>Percentage</th>
                    <th>Grade</th>
                    <th>Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {allMarks.map((m) => (
                    <tr key={m.id}>
                      <td style={{ fontWeight: 700 }}>{m.examType}</td>
                      <td>{m.subjectName || m.subjectCode}</td>
                      <td className="tabular">{m.obtainedMarks}</td>
                      <td className="tabular">{m.maxMarks}</td>
                      <td className="tabular" style={{ fontWeight: 700 }}>
                        {m.percentage}%
                      </td>
                      <td>
                        <span className="badge badge-info">{calcGrade(m.percentage)}</span>
                      </td>
                      <td>{m.remarks || "—"}</td>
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

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <AlertBanner
        type={feedback.type || "info"}
        message={feedback.message}
        onClose={() => setFeedback({ type: "", message: "" })}
      />

      {isAdmin && (
        <div className="card no-print">
          <form onSubmit={handleAddExamType} style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div className="form-field" style={{ minWidth: 240 }}>
              <label>Add Custom Examination Category (Admin)</label>
              <input
                className="input"
                placeholder="e.g. PRACTICAL-1 or QUIZ-1"
                value={newExamType}
                onChange={(e) => setNewExamType(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-secondary">
              <Plus size={15} /> Add Exam Type
            </button>
          </form>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Examination Marks Entry &amp; Publication</h2>
            <p className="card-subtitle">
              Entered: {classStats.count}/{classStudents.length} · Average: {classStats.avgPct}% · Highest:{" "}
              {classStats.highest}/{maxMarks}
            </p>
          </div>
          <div className="toolbar-group no-print">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExport("excel")}>
              <FileSpreadsheet size={15} /> Excel
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExport("pdf")}>
              <Download size={15} /> PDF
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={printCurrentReport}>
              <Printer size={15} /> Print
            </button>
          </div>
        </div>

        <form onSubmit={handleSaveMarks} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="form-grid no-print">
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
              <label>Examination Category</label>
              <select
                className="select"
                value={selectedExamType}
                onChange={(e) => setSelectedExamType(e.target.value)}
              >
                {examTypes.map((et) => (
                  <option key={et} value={et}>
                    {et}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Maximum Marks</label>
              <input
                type="number"
                className="input"
                min={1}
                required
                value={maxMarks}
                onChange={(e) =>
                  updateExamDraft((prev) => ({ ...prev, maxMarks: e.target.value }))
                }
              />
            </div>
          </div>

          {classStudents.length === 0 ? (
            <EmptyState
              icon={Award}
              title="No approved students in selected section"
              description="Select an assigned section with approved students to enter marks."
            />
          ) : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Roll Number</th>
                      <th>Student Name</th>
                      <th>Obtained Marks</th>
                      <th>Maximum Marks</th>
                      <th>Percentage</th>
                      <th>Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {classStudents.map((stu) => {
                      const draft = marksDraft[stu.id] || { obtainedMarks: "", remarks: "" };
                      const pct =
                        draft.obtainedMarks !== ""
                          ? calcPercentage(draft.obtainedMarks, maxMarks)
                          : null;
                      return (
                        <tr key={stu.id}>
                          <td className="tabular" style={{ fontWeight: 700 }}>
                            {stu.rollNumber || "—"}
                          </td>
                          <td>{stu.fullName}</td>
                          <td style={{ maxWidth: 130 }}>
                            <input
                              type="number"
                              step="0.5"
                              min={0}
                              max={Number(maxMarks) || 100}
                              className="input tabular"
                              value={draft.obtainedMarks}
                              onChange={(e) =>
                                updateExamDraft((prev) => ({
                                  ...prev,
                                  entries: {
                                    ...(prev.entries || {}),
                                    [stu.id]: { ...draft, obtainedMarks: e.target.value },
                                  },
                                }))
                              }
                            />
                          </td>
                          <td className="tabular">{maxMarks}</td>
                          <td className="tabular" style={{ fontWeight: 700 }}>
                            {pct !== null ? `${pct}%` : "—"}
                          </td>
                          <td>
                            <input
                              className="input"
                              placeholder="Optional remark"
                              value={draft.remarks}
                              onChange={(e) =>
                                updateExamDraft((prev) => ({
                                  ...prev,
                                  entries: {
                                    ...(prev.entries || {}),
                                    [stu.id]: { ...draft, remarks: e.target.value },
                                  },
                                }))
                              }
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="toolbar no-print">
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.9rem" }}>
                  <input
                    type="checkbox"
                    checked={publishOnSave}
                    onChange={(e) =>
                      updateExamDraft((prev) => ({ ...prev, publishOnSave: e.target.checked }))
                    }
                  />
                  Publish results to students immediately
                  <StatusBadge status={publishOnSave ? "published" : "draft"} />
                </label>

                <button type="submit" className="btn btn-primary" disabled={saving}>
                  <Save size={16} /> {saving ? "Saving..." : "Save Marks List"}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
