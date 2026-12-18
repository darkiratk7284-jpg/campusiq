import { useEffect, useMemo, useState } from "react";
import { Check, Eye, Search, Users, X } from "lucide-react";
import { serverTimestamp } from "firebase/firestore";
import { useAuth } from "../context/useAuth";
import {
  createNotification,
  fetchCollection,
  logActivity,
  updateRecord,
} from "../services/firestoreService";
import { ACCOUNT_STATUS, ROLES, teacherMatchesClass } from "../utils/academicUtils";
import { AlertBanner, EmptyState, LoadingSpinner, Modal, StatusBadge } from "../components/UI";

export default function TeacherStudentsPage() {
  const { userProfile } = useAuth();
  const [tab, setTab] = useState("pending");
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [students, setStudents] = useState([]);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [feedback, setFeedback] = useState({ type: "", message: "" });

  const [refreshTick, setRefreshTick] = useState(0);
  const loadStudents = () => setRefreshTick((t) => t + 1);

  useEffect(() => {
    if (!userProfile?.uid) return undefined;
    let active = true;
    async function load() {
      try {
        const list = await fetchCollection("users", [
          { field: "role", value: ROLES.STUDENT },
          { field: "department", value: userProfile.department },
        ]);
        if (active) setStudents(list.filter((stu) => teacherMatchesClass(userProfile, stu)));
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
  }, [userProfile, refreshTick]);

  const pendingList = useMemo(
    () => students.filter((s) => s.status === ACCOUNT_STATUS.PENDING),
    [students]
  );

  const approvedList = useMemo(
    () => students.filter((s) => s.status === ACCOUNT_STATUS.APPROVED),
    [students]
  );

  const visibleList = useMemo(() => {
    const base = tab === "pending" ? pendingList : approvedList;
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (s) =>
        s.fullName?.toLowerCase().includes(q) ||
        s.rollNumber?.toLowerCase().includes(q) ||
        s.email?.toLowerCase().includes(q)
    );
  }, [tab, pendingList, approvedList, search]);

  async function handleDecision(student, decision) {
    if (!teacherMatchesClass(userProfile, student)) {
      setFeedback({
        type: "danger",
        message: "Unauthorized: You can only approve or reject students in your assigned sections.",
      });
      return;
    }

    let reason = "";
    if (decision === ACCOUNT_STATUS.REJECTED) {
      const input = window.prompt("Optional rejection reason:");
      if (input === null) return;
      reason = input;
    }

    try {
      await updateRecord(
        "users",
        student.id,
        {
          status: decision,
          ...(decision === ACCOUNT_STATUS.APPROVED
            ? { approvedBy: userProfile.uid, approvedAt: serverTimestamp(), rejectionReason: "" }
            : { rejectedBy: userProfile.uid, rejectedAt: serverTimestamp(), rejectionReason: reason }),
        },
        userProfile
      );
      await createNotification({
        targetUserId: student.id,
        title: `Registration ${decision.toUpperCase()}`,
        message: `Your registration for Section ${student.section} was ${decision} by ${userProfile.fullName}.`,
      });
      await logActivity({
        action: `Student ${decision}`,
        category: "Student Approval",
        targetId: student.id,
        summary: `${userProfile.fullName} ${decision} student ${student.fullName} (Sem ${student.semester} Sec ${student.section})`,
        actor: userProfile,
      });
      setFeedback({
        type: "success",
        message: `${student.fullName} has been ${decision}.`,
      });
      await loadStudents();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  if (loading) return <LoadingSpinner label="Loading assigned section students..." />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <AlertBanner
        type={feedback.type || "info"}
        message={feedback.message}
        onClose={() => setFeedback({ type: "", message: "" })}
      />

      <div className="toolbar">
        <div className="tabs" style={{ borderBottom: "none", paddingBottom: 0 }}>
          <button
            type="button"
            className={`tab-btn ${tab === "pending" ? "active" : ""}`}
            onClick={() => setTab("pending")}
          >
            Pending Approvals ({pendingList.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "approved" ? "active" : ""}`}
            onClick={() => setTab("approved")}
          >
            Assigned Class Roster ({approvedList.length})
          </button>
        </div>

        <div style={{ position: "relative", minWidth: 240 }}>
          <Search
            size={16}
            style={{
              position: "absolute",
              left: 10,
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--text-subtle)",
            }}
          />
          <input
            className="input"
            placeholder="Search roll no. or name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ paddingLeft: 34 }}
          />
        </div>
      </div>

      <div className="card">
        {visibleList.length === 0 ? (
          <EmptyState
            icon={Users}
            title={tab === "pending" ? "No pending student requests" : "No approved students in your sections"}
            description="Students registering into your assigned section(s) will appear here for review."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Roll Number</th>
                  <th>Student Name</th>
                  <th>Email / Contact</th>
                  <th>Section</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleList.map((stu) => (
                  <tr key={stu.id}>
                    <td className="tabular" style={{ fontWeight: 700 }}>{stu.rollNumber}</td>
                    <td>{stu.fullName}</td>
                    <td>
                      <div>{stu.email}</div>
                      <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{stu.phone || "—"}</div>
                    </td>
                    <td>
                      {stu.department} · Sem {stu.semester} · Sec {stu.section}
                    </td>
                    <td>
                      <StatusBadge status={stu.status} />
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setSelectedStudent(stu)}
                        >
                          <Eye size={14} /> Profile
                        </button>
                        {stu.status === ACCOUNT_STATUS.PENDING && (
                          <>
                            <button
                              type="button"
                              className="btn btn-success btn-sm"
                              onClick={() => handleDecision(stu, ACCOUNT_STATUS.APPROVED)}
                            >
                              <Check size={14} /> Approve
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => handleDecision(stu, ACCOUNT_STATUS.REJECTED)}
                            >
                              <X size={14} /> Reject
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={Boolean(selectedStudent)}
        title="Student Academic Profile"
        onClose={() => setSelectedStudent(null)}
      >
        {selectedStudent && (
          <div style={{ display: "grid", gap: 10, fontSize: "0.92rem" }}>
            <div><strong>Full Name:</strong> {selectedStudent.fullName}</div>
            <div><strong>Roll Number:</strong> {selectedStudent.rollNumber}</div>
            <div><strong>Email:</strong> {selectedStudent.email}</div>
            <div><strong>Phone:</strong> {selectedStudent.phone || "—"}</div>
            <div><strong>Department:</strong> {selectedStudent.department}</div>
            <div><strong>Course:</strong> {selectedStudent.course || "—"}</div>
            <div>
              <strong>Semester / Section:</strong> Sem {selectedStudent.semester} · Section{" "}
              {selectedStudent.section}
            </div>
            <div><strong>Status:</strong> <StatusBadge status={selectedStudent.status} /></div>
          </div>
        )}
      </Modal>
    </div>
  );
}
