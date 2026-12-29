import { isUsable, useFlow } from "../../flow/FlowProvider";
import { EmptyState } from "../../ui/Status";
import { DesignEditor } from "./DesignEditor";

export function MaterialsStep() {
  const { photo } = useFlow();
  if (!photo || !isUsable(photo)) {
    return (
      <EmptyState step="photos" action="Go to Photos">
        Upload a photo and wait for its surfaces to be detected.
      </EmptyState>
    );
  }
  return <DesignEditor key={photo.id} photo={photo} />;
}
