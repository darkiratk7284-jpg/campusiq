import { useEffect, useMemo, useState } from "react";
import { Check, Eye, Search, ShieldBan, ShieldCheck, X } from "lucide-react";
import { serverTimestamp } from "firebase/firestore";
import { useAuth } from "../context/useAuth";
import {
  createNotification,
  fetchCollection,
  logActivity,
  syncTeacherAssignments,
  updateRecord,
} from "../services/firestoreService";
import { ACCOUNT_STATUS, ROLES } from "../utils/academicUtils";
import { AlertBanner, EmptyState, LoadingSpinner, Modal, StatusBadge } from "../components/UI";

const TABS = [
  { id: "pending_teachers", label: "Pending Teachers" },
  { id: "pending_students", label: "Student Approvals" },
  { id: "teachers", label: "All Teachers" },
  { id: "students", label: "All Students" },
];

export default function AdminUsersPage() {
  const { userProfile } = useAuth();
  const [tab, setTab] = useState("pending_teachers");
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState({ type: "", message: "" });

  const [users, setUsers] = useState([]);
  const [sections, setSections] = useState([]);
  const [selectedUser, setSelectedUser] = useState(null);
  const [assignModalTeacher, setAssignModalTeacher] = useState(null);
  const [selectedSectionIds, setSelectedSectionIds] = useState([]);

  const [refreshTick, setRefreshTick] = useState(0);
  const loadAll = () => setRefreshTick((t) => t + 1);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [uList, sList] = await Promise.all([
          fetchCollection("users"),
          fetchCollection("sections"),
        ]);
        if (!active) return;
        setUsers(uList);
        setSections(sList);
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
  }, [refreshTick]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (tab === "pending_teachers") {
        return u.role === ROLES.TEACHER && u.status === ACCOUNT_STATUS.PENDING;
      }
      if (tab === "pending_students") {
        return u.role === ROLES.STUDENT && u.status !== ACCOUNT_STATUS.APPROVED;
      }
      if (tab === "teachers") {
        if (u.role !== ROLES.TEACHER) return false;
      }
      if (tab === "students") {
        if (u.role !== ROLES.STUDENT) return false;
      }
      if (!q) return true;
      return (
        u.fullName?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.rollNumber?.toLowerCase().includes(q) ||
        u.employeeId?.toLowerCase().includes(q) ||
        u.department?.toLowerCase().includes(q)
      );
    });
  }, [users, tab, search]);

  async function handleStatusChange(user, newStatus) {
    let reason = "";
    if (newStatus === ACCOUNT_STATUS.REJECTED) {
      const input = window.prompt("Enter rejection reason (optional):");
      if (input === null) return;
      reason = input;
    }
    try {
      const patch = {
        status: newStatus,
        ...(newStatus === ACCOUNT_STATUS.APPROVED
          ? { approvedBy: userProfile.uid, approvedAt: serverTimestamp(), rejectionReason: "" }
          : {}),
        ...(newStatus === ACCOUNT_STATUS.REJECTED
          ? { rejectedBy: userProfile.uid, rejectedAt: serverTimestamp(), rejectionReason: reason }
          : {}),
      };
      await updateRecord("users", user.id, patch, userProfile);
      await createNotification({
        targetUserId: user.id,
        title: `Account ${newStatus.toUpperCase()}`,
        message: `Your CampusIQ account status was updated to ${newStatus} by Admin.`,
      });
      await logActivity({
        action: `User ${newStatus}`,
        category: "Account Management",
        targetId: user.id,
        summary: `Set ${user.fullName} (${user.role}) to ${newStatus}`,
        actor: userProfile,
      });
      setFeedback({ type: "success", message: `${user.fullName} marked as ${newStatus}.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  async function handleRoleChange(user, newRole) {
    if (user.id === userProfile.uid) {
      setFeedback({ type: "warning", message: "You cannot downgrade your own active Admin account." });
      return;
    }
    if (!window.confirm(`Change ${user.fullName}'s role to ${newRole.toUpperCase()}?`)) return;
    try {
      await updateRecord("users", user.id, { role: newRole }, userProfile);
      await logActivity({
        action: "Change User Role",
        category: "Account Management",
        targetId: user.id,
        summary: `Changed ${user.fullName} role from ${user.role} to ${newRole}`,
        actor: userProfile,
      });
      setFeedback({ type: "success", message: `Updated role for ${user.fullName}.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  function openAssignSections(teacher) {
    const currentIds = sections
      .filter((s) => s.assignedTeacherId === teacher.id)
      .map((s) => s.id);
    setSelectedSectionIds(currentIds);
    setAssignModalTeacher(teacher);
  }

  async function saveTeacherSectionAssignments() {
    if (!assignModalTeacher) return;
    try {
      const assignedDocs = sections.filter((s) => selectedSectionIds.includes(s.id));
      for (const sec of sections) {
        const shouldAssign = selectedSectionIds.includes(sec.id);
        if (shouldAssign && sec.assignedTeacherId !== assignModalTeacher.id) {
          await updateRecord(
            "sections",
            sec.id,
            {
              assignedTeacherId: assignModalTeacher.id,
              assignedTeacherName: assignModalTeacher.fullName,
            },
            userProfile
          );
        } else if (!shouldAssign && sec.assignedTeacherId === assignModalTeacher.id) {
          await updateRecord(
            "sections",
            sec.id,
            { assignedTeacherId: "", assignedTeacherName: "" },
            userProfile
          );
        }
      }
      await syncTeacherAssignments(assignModalTeacher.id, assignedDocs, userProfile);
      await logActivity({
        action: "Assign Teacher Sections",
        category: "Teacher Assignment",
        targetId: assignModalTeacher.id,
        summary: `Assigned ${assignedDocs.length} section(s) to ${assignModalTeacher.fullName}`,
        actor: userProfile,
      });
      setAssignModalTeacher(null);
      setFeedback({ type: "success", message: "Teacher section assignments updated." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "danger", message: err.message });
    }
  }

  if (loading) return <LoadingSpinner label="Loading user directory..." />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <AlertBanner
        type={feedback.type || "info"}
        message={feedback.message}
        onClose={() => setFeedback({ type: "", message: "" })}
      />

      <div className="toolbar">
        <div className="tabs" style={{ borderBottom: "none", paddingBottom: 0 }}>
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

        <div style={{ position: "relative", minWidth: 260 }}>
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
            placeholder="Search name, email, roll/ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ paddingLeft: 34 }}
          />
        </div>
      </div>

      <div className="card">
        {filtered.length === 0 ? (
          <EmptyState title="No matching records" description="No users match the selected tab and filter." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>ID / Roll</th>
                  <th>Department</th>
                  <th>Class / Assignment</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{u.fullName}</div>
                      <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{u.email}</div>
                    </td>
                    <td className="tabular">{u.rollNumber || u.employeeId || "—"}</td>
                    <td>{u.department || "—"}</td>
                    <td>
                      {u.role === ROLES.STUDENT ? (
                        <span>
                          Sem {u.semester} · Sec {u.section}
                          {u.assignedTeacherName && (
                            <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                              Teacher: {u.assignedTeacherName}
                            </div>
                          )}
                        </span>
                      ) : (
                        <span>
                          {Array.isArray(u.assignedSections) && u.assignedSections.length > 0
                            ? u.assignedSections
                                .map((s) => `Sem ${s.semester}-${s.section}`)
                                .join(", ")
                            : u.specialization || "No section assigned"}
                        </span>
                      )}
                    </td>
                    <td>
                      <StatusBadge status={u.status} />
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setSelectedUser(u)}
                          title="View Profile"
                        >
                          <Eye size={14} />
                        </button>

                        {u.status !== ACCOUNT_STATUS.APPROVED && (
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            onClick={() => handleStatusChange(u, ACCOUNT_STATUS.APPROVED)}
                            title="Approve"
                          >
                            <Check size={14} /> Approve
                          </button>
                        )}

                        {u.status === ACCOUNT_STATUS.PENDING && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleStatusChange(u, ACCOUNT_STATUS.REJECTED)}
                            title="Reject"
                          >
                            <X size={14} /> Reject
                          </button>
                        )}

                        {u.status === ACCOUNT_STATUS.APPROVED && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleStatusChange(u, ACCOUNT_STATUS.SUSPENDED)}
                            title="Suspend Account"
                          >
                            <ShieldBan size={14} /> Suspend
                          </button>
                        )}

                        {u.status === ACCOUNT_STATUS.SUSPENDED && (
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            onClick={() => handleStatusChange(u, ACCOUNT_STATUS.APPROVED)}
                            title="Reactivate Account"
                          >
                            <ShieldCheck size={14} /> Reactivate
                          </button>
                        )}

                        {u.role === ROLES.TEACHER && u.status === ACCOUNT_STATUS.APPROVED && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => openAssignSections(u)}
                          >
                            Assign Sections
                          </button>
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
        open={Boolean(selectedUser)}
        title="User Profile & Role Control"
        onClose={() => setSelectedUser(null)}
      >
        {selectedUser && (
          <div style={{ display: "grid", gap: 10, fontSize: "0.9rem" }}>
            <div><strong>Full Name:</strong> {selectedUser.fullName}</div>
            <div><strong>Email:</strong> {selectedUser.email}</div>
            <div><strong>Phone:</strong> {selectedUser.phone || "—"}</div>
            <div><strong>Role:</strong> {selectedUser.role}</div>
            <div><strong>Status:</strong> <StatusBadge status={selectedUser.status} /></div>
            <div><strong>Department:</strong> {selectedUser.department || "—"}</div>
            {selectedUser.rollNumber && <div><strong>Roll Number:</strong> {selectedUser.rollNumber}</div>}
            {selectedUser.employeeId && <div><strong>Employee ID:</strong> {selectedUser.employeeId}</div>}
            {selectedUser.specialization && <div><strong>Specialization:</strong> {selectedUser.specialization}</div>}
            {selectedUser.role === ROLES.STUDENT && (
              <div>
                <strong>Enrollment:</strong> {selectedUser.course || ""} Sem {selectedUser.semester} · Section{" "}
                {selectedUser.section}
              </div>
            )}

            <div className="form-field" style={{ marginTop: 10 }}>
              <label>Authorized Role Assignment</label>
              <select
                className="select"
                value={selectedUser.role}
                onChange={(e) => {
                  handleRoleChange(selectedUser, e.target.value);
                  setSelectedUser(null);
                }}
              >
                <option value={ROLES.STUDENT}>Student</option>
                <option value={ROLES.TEACHER}>Teacher</option>
                <option value={ROLES.ADMIN}>Admin</option>
              </select>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(assignModalTeacher)}
        title={`Assign Sections — ${assignModalTeacher?.fullName || ""}`}
        onClose={() => setAssignModalTeacher(null)}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-muted)" }}>
            Select the sections this teacher manages (they will review student registrations, mark attendance, and manage assignments/marks for these sections).
          </p>

          {sections.length === 0 ? (
            <EmptyState title="No sections available" description="Create sections in College Structure first." />
          ) : (
            <div style={{ display: "grid", gap: 8, maxHeight: 300, overflowY: "auto" }}>
              {sections.map((sec) => {
                const checked = selectedSectionIds.includes(sec.id);
                return (
                  <label
                    key={sec.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      padding: "8px 10px",
                      border: "1px solid var(--border)",
                      borderRadius: "var(--radius-sm)",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedSectionIds([...selectedSectionIds, sec.id]);
                        } else {
                          setSelectedSectionIds(selectedSectionIds.filter((id) => id !== sec.id));
                        }
                      }}
                    />
                    <span>
                      <strong>{sec.department}</strong> · Sem {sec.semester} · Section {sec.name}
                      {sec.assignedTeacherName && sec.assignedTeacherId !== assignModalTeacher?.id && (
                        <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                          {" "}
                          (Currently: {sec.assignedTeacherName})
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setAssignModalTeacher(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={saveTeacherSectionAssignments}>
              Save Assignments
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
