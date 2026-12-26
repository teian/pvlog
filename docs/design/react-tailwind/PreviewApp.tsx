import { BrowserRouter } from "react-router";
import { DemoApp } from "./demo/DemoApp";

/** Hosts the complete React/Tailwind port of the plant-data-viewer demo with URL routing. */
export function PreviewApp() {
  return (
    <BrowserRouter>
      <DemoApp />
    </BrowserRouter>
  );
}
