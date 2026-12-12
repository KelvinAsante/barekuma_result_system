import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthProvider";
import { RequireAuth } from "./auth/RequireAuth";
import { AppLayout, ModulePage } from "./components/AppLayout";
import { DashboardPage } from "./pages/DashboardPage";
import { LoginPage, ResetPasswordPage } from "./pages/LoginPage";
import { StudentsPage } from "./pages/StudentsPage";
import { AcademicYearsPage } from "./pages/AcademicYearsPage";
import { ClassesSubjectsPage } from "./pages/ClassesSubjectsPage";
import { ExaminationsPage } from "./pages/ExaminationsPage";
import { MarksEntryPage } from "./pages/MarksEntryPage";
import { ResultsPage } from "./pages/ResultsPage";
import { TeachersPage } from "./pages/TeachersPage";
import { ReportsPage } from "./pages/ReportsPage";
import { ChangePasswordPage } from "./pages/ChangePasswordPage";
import { ProfilePage } from "./pages/ProfilePage";
import { TeacherSignupPage } from "./pages/TeacherSignupPage";
import { SchoolSettingsPage } from "./pages/SchoolSettingsPage";

export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/teacher-signup" element={<TeacherSignupPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route element={<RequireAuth />}>
          <Route path="change-password" element={<ChangePasswordPage />} />
          <Route element={<AppLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="students" element={<StudentsPage />} />
            <Route path="classes" element={<ClassesSubjectsPage />} />
            <Route path="academic-years" element={<AcademicYearsPage />} />
            <Route path="examinations" element={<ExaminationsPage />} />
            <Route path="examinations/:examId/marks" element={<MarksEntryPage />} />
            <Route path="results" element={<ResultsPage />} />
            <Route path="submissions" element={<ResultsPage />} />
            <Route path="teachers" element={<TeachersPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="settings" element={<SchoolSettingsPage />} />
            <Route path="*" element={<ModulePage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
