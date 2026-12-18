import { Navigate, useNavigate } from "react-router-dom";
import { Clock, LogOut, RefreshCw, ShieldAlert, XCircle } from "lucide-react";
import { useAuth } from "../context/useAuth";
import { ACCOUNT_STATUS, getRoleHomePath, ROLES } from "../utils/academicUtils";
import { LoadingSpinner, StatusBadge } from "../components/UI";

export default function AccountStatusPage() {
  const { loading, isAuthenticated, userProfile, logout, refreshProfile } = useAuth();
  const navigate = useNavigate();

  if (loading) return <LoadingSpinner label="Checking account status..." />;
  if (!isAuthenticated) return <Navigate to="/auth" replace />;

  if (userProfile?.status === ACCOUNT_STATUS.APPROVED) {
    return <Navigate to={getRoleHomePath(userProfile.role)} replace />;
  }

  const status = userProfile?.status || ACCOUNT_STATUS.PENDING;
  const isRejected = status === ACCOUNT_STATUS.REJECTED;
  const isSuspended = status === ACCOUNT_STATUS.SUSPENDED;

  async function handleSignOut() {
    const prevRole = userProfile?.role;
    await logout();
    if (prevRole === ROLES.ADMIN) {
      navigate("/auth/admin", { replace: true });
    } else if (prevRole === ROLES.TEACHER) {
      navigate("/auth/teacher", { replace: true });
    } else {
      navigate("/auth", { replace: true });
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card" style={{ textAlign: "center" }}>
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
          {isRejected ? (
            <XCircle size={46} color="var(--danger)" />
          ) : isSuspended ? (
            <ShieldAlert size={46} color="var(--danger)" />
          ) : (
            <Clock size={46} color="var(--warning)" />
          )}
        </div>

        <div style={{ marginBottom: 10 }}>
          <StatusBadge status={status} />
        </div>

        <h2 style={{ margin: "8px 0 6px" }}>
          {isRejected
            ? "Registration Request Rejected"
            : isSuspended
            ? "Account Suspended"
            : !userProfile
            ? "Profile Not Provisioned"
            : "Account Pending Approval"}
        </h2>

        <p style={{ color: "var(--text-muted)", fontSize: "0.92rem", marginBottom: 18 }}>
          {isRejected
            ? userProfile?.rejectionReason ||
              "Your registration request was declined. Please contact your department or college administrator."
            : isSuspended
            ? "Your CampusIQ account has been temporarily suspended by an administrator."
            : !userProfile
            ? "Your authentication account exists, but no Firestore user profile was found."
            : userProfile.role === ROLES.TEACHER
            ? "Your teacher registration is awaiting Administrator review and section/subject assignment."
            : `Your student registration for ${userProfile.department || "your department"} (Sem ${
                userProfile.semester || "-"
              }, Section ${userProfile.section || "-"}) is awaiting approval${
                userProfile.assignedTeacherName
                  ? ` from ${userProfile.assignedTeacherName}`
                  : " from your section teacher"
              } or Admin.`}
        </p>

        {userProfile && (
          <div
            style={{
              background: "var(--surface-muted)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-md)",
              padding: 14,
              textAlign: "left",
              fontSize: "0.86rem",
              marginBottom: 18,
              display: "grid",
              gap: 6,
            }}
          >
            <div>
              <strong>Name:</strong> {userProfile.fullName}
            </div>
            <div>
              <strong>Email:</strong> {userProfile.email}
            </div>
            <div>
              <strong>Role:</strong> {userProfile.role}
            </div>
            {userProfile.rollNumber && (
              <div>
                <strong>Roll Number:</strong> {userProfile.rollNumber}
              </div>
            )}
            {userProfile.employeeId && (
              <div>
                <strong>Employee ID:</strong> {userProfile.employeeId}
              </div>
            )}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "center", gap: 10, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-secondary" onClick={refreshProfile}>
            <RefreshCw size={16} />
            Check Status
          </button>
          <button type="button" className="btn btn-danger" onClick={handleSignOut}>
            <LogOut size={16} />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
