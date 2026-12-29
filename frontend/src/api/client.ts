export type ReadyResponse = {
  status: string;
  database: string;
};

export type Project = {
  id: string;
  name: string;
  address: string | null;
  created_at: string;
};

export type ProjectInput = {
  name: string;
  address?: string;
};

export type ComponentType =
  | "wall"
  | "window"
  | "door"
  | "balcony"
  | "pillar"
  | "parapet"
  | "gate"
  | "roof_edge"
  | "railing";

export type Component = {
  id: string;
  type: ComponentType;
  label: string;
  polygon: [number, number][];
  depth_ft: number | null;
};

export type Facade = {
  /** Top left, top right, bottom right, bottom left, as fractions of the photo. */
  corners: [number, number][];
  width_ft: number;
  height_ft: number;
};

export type Photo = {
  id: string;
  project_id: string;
  width: number;
  height: number;
  status: "pending" | "processing" | "done" | "failed";
  error: string | null;
  model: string | null;
  result: { usable: boolean; issues: string | null; components: Component[]; suggestion: Facade | null } | null;
  measurement: Measurement | null;
  created_at: string;
};

export type Size = { width_ft: number; height_ft: number; depth_ft: number; area_sqft: number };

export type PartSize = {
  component_id: string;
  label: string;
  type: ComponentType;
  /** From the photo and the suggestions. */
  computed: Size;
  /** With the saved edits applied. */
  current: Size;
};

/** `length_ft` was saved by earlier versions; it means the width. */
export type Override = Partial<Size> & { length_ft?: number };

export type Measurement = Facade & { overrides: Record<string, Override> };

export type RateOverride = { material_rate?: number | null; labor_rate?: number | null; wastage_percent?: number | null };

/** Keyed by material id; only what differs from the catalog. */
export type Rates = Record<string, RateOverride>;

export type Estimate = {
  surfaces: {
    component_id: string;
    label: string;
    type: ComponentType;
    material_id: string;
    measure: "area" | "length";
    computed: number;
    value: number;
    overridden: boolean;
    cost: number;
  }[];
  lines: {
    material_id: string;
    option_id: string;
    material: string;
    option: string;
    category: string;
    unit: string;
    measure: "area" | "length";
    net: number;
    wastage_percent: number;
    quantity: number;
    material_rate: number;
    labor_rate: number;
    material_cost: number;
    labor_cost: number;
    total: number;
  }[];
  categories: { category: string; material_cost: number; labor_cost: number; total: number }[];
  material_total: number;
  labor_total: number;
  total: number;
};

export type Material = {
  id: string;
  name: string;
  category: string;
  description: string;
  durability: string;
  maintenance: string;
  measure: "area" | "length";
  unit: string;
  wastage_percent: number;
  material_rate: number;
  labor_rate: number;
  surfaces: ComponentType[];
  options: { id: string; name: string; color: string }[];
};

/** Keyed by component id. */
export type Selections = Record<string, { material_id: string; option_id: string }>;

export type DesignInput = { name: string; selections: Selections };

export type Design = DesignInput & {
  id: string;
  image_id: string;
  created_at: string;
  updated_at: string;
};

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function detailMessage(body: unknown): string | null {
  if (!body || typeof body !== "object" || !("detail" in body)) {
    return null;
  }
  const detail = (body as { detail: unknown }).detail;
  if (typeof detail === "string") {
    return detail;
  }
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (item && typeof item === "object" && "msg" in item) {
          return String((item as { msg: unknown }).msg);
        }
        return String(item);
      })
      .join(" ");
  }
  return null;
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set("Accept", "application/json");
  // The browser sets the multipart boundary itself for FormData.
  if (init?.body && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch {
    throw new ApiError(0, "Cannot reach the API. Check that it is running.");
  }
  if (!response.ok) {
    // A proxy answers 5xx with no JSON body when the API itself is down.
    let message =
      response.status >= 500
        ? "Cannot reach the API. Check that it is running."
        : `API returned ${response.status}`;
    try {
      message = detailMessage(await response.json()) ?? message;
    } catch {
      // Keep the status message when the body is not JSON.
    }
    // A wrong password is also a 401, and is not the end of a session.
    if (response.status === 401 && !path.startsWith("/api/auth/")) {
      window.dispatchEvent(new Event(SIGNED_OUT));
    }
    throw new ApiError(response.status, message);
  }
  return response;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await send(path, init);
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export type User = { id: string; email: string };

export type Credentials = { email: string; password: string };

/** Sent on the window when the API no longer accepts the login. */
export const SIGNED_OUT = "signed-out";

export function getMe(): Promise<User> {
  return request<User>("/api/auth/me");
}

export function signUp(input: Credentials): Promise<User> {
  return request<User>("/api/auth/signup", { method: "POST", body: JSON.stringify(input) });
}

export function logIn(input: Credentials): Promise<User> {
  return request<User>("/api/auth/login", { method: "POST", body: JSON.stringify(input) });
}

export function logOut(): Promise<void> {
  return request<void>("/api/auth/logout", { method: "POST" });
}

export function getReady(): Promise<ReadyResponse> {
  return request<ReadyResponse>("/api/ready");
}

export function listProjects(): Promise<Project[]> {
  return request<Project[]>("/api/projects");
}

export function deleteProject(projectId: string): Promise<void> {
  return request<void>(`/api/projects/${projectId}`, { method: "DELETE" });
}

export function createProject(input: ProjectInput): Promise<Project> {
  return request<Project>("/api/projects", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function listImages(projectId: string): Promise<Photo[]> {
  return request<Photo[]>(`/api/projects/${projectId}/images`);
}

export function uploadImage(projectId: string, file: File): Promise<Photo> {
  const body = new FormData();
  body.append("file", file);
  return request<Photo>(`/api/projects/${projectId}/images`, { method: "POST", body });
}

export function retryAnalysis(imageId: string): Promise<Photo> {
  return request<Photo>(`/api/images/${imageId}/analyze`, { method: "POST" });
}

export function deleteImage(imageId: string): Promise<void> {
  return request<void>(`/api/images/${imageId}`, { method: "DELETE" });
}

export function imageFileUrl(imageId: string): string {
  return `/api/images/${imageId}/file`;
}

export function listMaterials(): Promise<{ materials: Material[] }> {
  return request<{ materials: Material[] }>("/api/materials");
}

export function listDesigns(imageId: string): Promise<Design[]> {
  return request<Design[]>(`/api/images/${imageId}/designs`);
}

export function createDesign(imageId: string, input: DesignInput): Promise<Design> {
  return request<Design>(`/api/images/${imageId}/designs`, { method: "POST", body: JSON.stringify(input) });
}

export function updateDesign(designId: string, input: DesignInput): Promise<Design> {
  return request<Design>(`/api/designs/${designId}`, { method: "PUT", body: JSON.stringify(input) });
}

export function deleteDesign(designId: string): Promise<void> {
  return request<void>(`/api/designs/${designId}`, { method: "DELETE" });
}

/** The version changes the URL after a save, so the browser fetches the new picture. */
export function designRenderUrl(designId: string, version: string): string {
  return `/api/designs/${designId}/render?v=${encodeURIComponent(version)}`;
}

export async function enhanceDesign(designId: string): Promise<Blob> {
  const response = await send(`/api/designs/${designId}/enhance`, { method: "POST" });
  return response.blob();
}

export function saveMeasurement(imageId: string, input: Measurement): Promise<Photo> {
  return request<Photo>(`/api/images/${imageId}/measurement`, { method: "PUT", body: JSON.stringify(input) });
}

export function getSizes(imageId: string): Promise<PartSize[]> {
  return request<PartSize[]>(`/api/images/${imageId}/sizes`);
}

export function getRates(projectId: string): Promise<{ rates: Rates }> {
  return request<{ rates: Rates }>(`/api/projects/${projectId}/rates`);
}

export function saveRates(projectId: string, rates: Rates): Promise<{ rates: Rates }> {
  return request<{ rates: Rates }>(`/api/projects/${projectId}/rates`, {
    method: "PUT",
    body: JSON.stringify({ rates }),
  });
}

export function getEstimate(designId: string): Promise<Estimate> {
  return request<Estimate>(`/api/designs/${designId}/estimate`);
}

export type ProjectSummary = Project & {
  cover_image_id: string | null;
  photos: number;
  analyzed: number;
  measured: number;
  designs: number;
  /** Designs with at least one material. */
  designed: number;
  latest: { design_id: string; design_name: string; total: number; updated_at: string } | null;
};

export function getDashboard(): Promise<ProjectSummary[]> {
  return request<ProjectSummary[]>("/api/dashboard");
}

export function reportUrl(designId: string): string {
  return `/api/designs/${designId}/report`;
}
