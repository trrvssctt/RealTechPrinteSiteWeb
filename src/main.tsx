import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { setupAutoUpdate } from "./lib/native";

// Application Android : recharge la nouvelle version du site après un déploiement
setupAutoUpdate();

createRoot(document.getElementById("root")!).render(
  <App />
);
