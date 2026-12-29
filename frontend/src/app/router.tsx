import { Navigate, createBrowserRouter } from "react-router";
import { AuthGate } from "../auth/AuthGate";
import { FlowLayout } from "../flow/FlowLayout";
import { CompareStep } from "../steps/CompareStep";
import { ProjectsPage } from "../projects/ProjectsPage";
import { EstimateStep } from "../steps/estimate/EstimateStep";
import { MaterialsStep } from "../steps/materials/MaterialsStep";
import { PhotosStep } from "../steps/PhotosStep";
import { ReportStep } from "../steps/ReportStep";
import { SurfacesStep } from "../steps/SurfacesStep";
import { AppShell } from "./AppShell";
import { ProjectRoute } from "./ProjectRoute";

export const router = createBrowserRouter([
  {
    path: "/",
    element: (
      <AuthGate>
        <AppShell />
      </AuthGate>
    ),
    children: [
      { index: true, element: <ProjectsPage /> },
      {
        path: "projects/:projectId",
        element: <ProjectRoute />,
        children: [
          {
            element: <FlowLayout />,
            children: [
              { index: true, element: <Navigate to="photos" replace /> },
              { path: "photos", element: <PhotosStep /> },
              { path: "surfaces", element: <SurfacesStep /> },
              { path: "materials", element: <MaterialsStep /> },
              { path: "estimate", element: <EstimateStep /> },
              { path: "compare", element: <CompareStep /> },
              { path: "report", element: <ReportStep /> },
              { path: "*", element: <Navigate to="../photos" replace /> },
            ],
          },
        ],
      },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
]);
