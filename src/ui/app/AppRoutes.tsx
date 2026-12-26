import { AppErrorBoundary } from "@/app/AppErrorBoundary";
import { ProtectedRoute } from "@/features/auth";
import {
  ActivationPage,
  AccountPage,
  AuthCallbackPage,
  ForbiddenPage,
  HomePage,
  LoginPage,
  RecoveryPage,
  SystemInvertersPage,
  SystemLayoutPage,
} from "@/pages";
import { Alert, AlertDescription, AlertTitle } from "@/shared/components";
import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, Route, Routes } from "react-router";

// Route-level splitting keeps the chart, form, and API-reference code out of the
// entry chunk until the matching route is opened.
const ApiReferencePage = lazy(async () => {
  const page = await import("@/pages/ApiReferencePage");
  return { default: page.ApiReferencePage };
});
const AdministrationPage = lazy(async () => {
  const page = await import("@/pages/AdministrationPage");
  return { default: page.AdministrationPage };
});
const DataQualityPage = lazy(async () => {
  const page = await import("@/pages/DataQualityPage");
  return { default: page.DataQualityPage };
});
const SetupPage = lazy(async () => {
  const page = await import("@/pages/SetupPage");
  return { default: page.SetupPage };
});
const SystemSettingsPage = lazy(async () => {
  const page = await import("@/pages/SystemSettingsPage");
  return { default: page.SystemSettingsPage };
});
const SystemChartsPage = lazy(async () => {
  const page = await import("@/pages/SystemChartsPage");
  return { default: page.SystemChartsPage };
});
const SystemForecastPage = lazy(async () => {
  const page = await import("@/pages/SystemForecastPage");
  return { default: page.SystemForecastPage };
});
const SeasonalPage = lazy(async () => {
  const page = await import("@/pages/SeasonalPage");
  return { default: page.SeasonalPage };
});
const StatisticsPage = lazy(async () => {
  const page = await import("@/pages/StatisticsPage");
  return { default: page.StatisticsPage };
});
const SystemsPage = lazy(async () => {
  const page = await import("@/pages/SystemsPage");
  return { default: page.SystemsPage };
});
const WeatherPage = lazy(async () => {
  const page = await import("@/pages/WeatherPage");
  return { default: page.WeatherPage };
});

const accountElement = (
  <ProtectedRoute>
    <AccountPage />
  </ProtectedRoute>
);

/** Renders public and protected application routes with a localized error boundary. @returns The route tree. */
export function AppRoutes() {
  const { t } = useTranslation();
  const fallback = (
    <main className="mx-auto max-w-screen-xl px-6 py-6">
      <Alert variant="destructive">
        <AlertTitle>{t("errors.boundaryTitle")}</AlertTitle>
        <AlertDescription>{t("errors.boundaryDescription")}</AlertDescription>
      </Alert>
    </main>
  );
  return (
    <AppErrorBoundary fallback={fallback}>
      <Suspense fallback={null}>
        <Routes>
          <Route element={<ApiReferencePage />} path="/docs/api" />
          <Route element={<LoginPage />} path="/login" />
          <Route element={<RecoveryPage />} path="/recovery" />
          <Route element={<ActivationPage />} path="/activate" />
          <Route element={<AuthCallbackPage />} path="/auth/callback" />
          <Route element={<ForbiddenPage />} path="/forbidden" />
          <Route element={accountElement} path="/account" />
          <Route
            element={<Navigate replace to="/account?tab=api-keys" />}
            path="/account/api-keys"
          />
          <Route
            element={
              <ProtectedRoute destination="administration">
                <AdministrationPage />
              </ProtectedRoute>
            }
            path="/administration"
          />
          <Route
            element={
              <ProtectedRoute destination="setup">
                <SetupPage />
              </ProtectedRoute>
            }
            path="/setup"
          />
          <Route
            element={
              <ProtectedRoute destination="setup">
                <SetupPage />
              </ProtectedRoute>
            }
            path="/setup/:systemId"
          />
          <Route
            element={<Navigate replace to="/setup" />}
            path="/onboarding"
          />
          <Route
            element={<Navigate replace to="/systems" />}
            path="/systems/manage"
          />
          <Route
            element={
              <ProtectedRoute destination="systems">
                <SystemsPage />
              </ProtectedRoute>
            }
            path="/systems"
          />
          <Route
            element={
              <ProtectedRoute destination="reports">
                <StatisticsPage />
              </ProtectedRoute>
            }
            path="/statistics"
          />
          <Route
            element={
              <ProtectedRoute destination="reports">
                <SeasonalPage />
              </ProtectedRoute>
            }
            path="/seasonal"
          />
          <Route
            element={
              <ProtectedRoute destination="reports">
                <WeatherPage />
              </ProtectedRoute>
            }
            path="/weather"
          />
          <Route
            element={
              <ProtectedRoute destination="system">
                <SystemLayoutPage />
              </ProtectedRoute>
            }
            path="/systems/:systemId"
          >
            <Route element={<SystemChartsPage />} index />
            <Route element={<SystemInvertersPage />} path="inverters" />
            <Route element={<SystemForecastPage />} path="forecast" />
            <Route element={<DataQualityPage />} path="data-quality" />
            <Route element={<SystemSettingsPage />} path="settings/:section?" />
          </Route>
          <Route
            element={
              <ProtectedRoute>
                <HomePage />
              </ProtectedRoute>
            }
            path="*"
          />
        </Routes>
      </Suspense>
    </AppErrorBoundary>
  );
}
