import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { useAuth } from "./context/useAuth";
import { getRoleHomePath, ROLES } from "./utils/academicUtils";
import ProtectedRoute from "./components/ProtectedRoute";
import Layout from "./components/Layout";

import AuthPage from "./pages/AuthPage";
import AccountStatusPage from "./pages/AccountStatusPage";
import AdminDashboard from "./pages/AdminDashboard";
import AdminCollegePage from "./pages/AdminCollegePage";
import AdminUsersPage from "./pages/AdminUsersPage";
import TeacherDashboard from "./pages/TeacherDashboard";
import TeacherStudentsPage from "./pages/TeacherStudentsPage";
import StudentDashboard from "./pages/StudentDashboard";
import AttendancePage from "./pages/AttendancePage";
import AssignmentsPage from "./pages/AssignmentsPage";
import MarksPage from "./pages/MarksPage";
import TimetablePage from "./pages/TimetablePage";
import ResourcesPage from "./pages/ResourcesPage";
import CommunicationPage from "./pages/CommunicationPage";
import ReportsPage from "./pages/ReportsPage";
import AiAssistantPage from "./pages/AiAssistantPage";

function RoleHomeRedirect() {
  const { userProfile } = useAuth();
  return <Navigate to={getRoleHomePath(userProfile?.role)} replace />;
}

function CatchAllRedirect() {
  const location = useLocation();
  const path = location.pathname.toLowerCase();
  if (path.endsWith("/admin")) {
    return <Navigate to="/admin" replace />;
  }
  if (path.endsWith("/teacher")) {
    return <Navigate to="/teacher" replace />;
  }
  return <Navigate to="/" replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/auth" element={<AuthPage key="student" portal={ROLES.STUDENT} />} />
          <Route path="/auth/teacher" element={<AuthPage key="teacher" portal={ROLES.TEACHER} />} />
          <Route path="/auth/admin" element={<AuthPage key="admin" portal={ROLES.ADMIN} />} />
          <Route path="/status" element={<AccountStatusPage />} />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<RoleHomeRedirect />} />

            {/* Admin Routes */}
            <Route
              path="admin"
              element={
                <ProtectedRoute allowedRoles={[ROLES.ADMIN]}>
                  <AdminDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="admin/college"
              element={
                <ProtectedRoute allowedRoles={[ROLES.ADMIN]}>
                  <AdminCollegePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="admin/users"
              element={
                <ProtectedRoute allowedRoles={[ROLES.ADMIN]}>
                  <AdminUsersPage />
                </ProtectedRoute>
              }
            />

            {/* Teacher Routes */}
            <Route
              path="teacher"
              element={
                <ProtectedRoute allowedRoles={[ROLES.TEACHER]}>
                  <TeacherDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="teacher/students"
              element={
                <ProtectedRoute allowedRoles={[ROLES.TEACHER]}>
                  <TeacherStudentsPage />
                </ProtectedRoute>
              }
            />

            {/* Student Routes */}
            <Route
              path="student"
              element={
                <ProtectedRoute allowedRoles={[ROLES.STUDENT]}>
                  <StudentDashboard />
                </ProtectedRoute>
              }
            />

            {/* Shared Role-Aware Academic Routes */}
            <Route path="attendance" element={<AttendancePage />} />
            <Route path="assignments" element={<AssignmentsPage />} />
            <Route path="marks" element={<MarksPage />} />
            <Route path="timetable" element={<TimetablePage />} />
            <Route path="resources" element={<ResourcesPage />} />
            <Route path="communication" element={<CommunicationPage />} />
            <Route path="assistant" element={<AiAssistantPage />} />
            <Route
              path="reports"
              element={
                <ProtectedRoute allowedRoles={[ROLES.ADMIN, ROLES.TEACHER]}>
                  <ReportsPage />
                </ProtectedRoute>
              }
            />
          </Route>

          <Route path="*" element={<CatchAllRedirect />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
