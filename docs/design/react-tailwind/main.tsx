import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { PreviewApp } from "./PreviewApp";
import "./preview.css";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Preview root element is missing");
}
createRoot(rootElement).render(
  <StrictMode>
    <PreviewApp />
  </StrictMode>,
);
