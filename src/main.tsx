import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { setupAutoUpdate, setupKeyboardScroll } from "./lib/native";

// Application Android : recharge la nouvelle version du site après un déploiement
setupAutoUpdate();
setupKeyboardScroll();

createRoot(document.getElementById("root")!).render(
  <App />
);
