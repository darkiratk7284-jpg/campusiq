import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { ACCOUNT_STATUS, getRoleHomePath } from "../utils/academicUtils";
import { LoadingSpinner } from "./UI";

export default function ProtectedRoute({ allowedRoles, children }) {
  const { loading, isAuthenticated, userProfile } = useAuth();
  const location = useLocation();

  if (loading) {
    return <LoadingSpinner label="Verifying CampusIQ session..." />;
  }

  if (!isAuthenticated) {
    const path = location.pathname.toLowerCase();
    if (path === "/admin" || path.startsWith("/admin/") || path.endsWith("/admin")) {
      return <Navigate to="/auth/admin" replace />;
    }
    if (path === "/teacher" || path.startsWith("/teacher/") || path.endsWith("/teacher")) {
      return <Navigate to="/auth/teacher" replace />;
    }
    return <Navigate to="/auth" replace />;
  }

  if (!userProfile || userProfile.status !== ACCOUNT_STATUS.APPROVED) {
    return <Navigate to="/status" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(userProfile.role)) {
    return <Navigate to={getRoleHomePath(userProfile.role)} replace />;
  }

  return children;
}
