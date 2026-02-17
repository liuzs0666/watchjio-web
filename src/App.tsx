import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ControllerFlowProvider } from "./context/ControllerFlowContext";
import { ControlPanelPage } from "./pages/ControlPanelPage";
import { SetupPage } from "./pages/SetupPage";

export default function App() {
  return (
    <ControllerFlowProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Navigate to="/setup" replace />} />
          <Route path="/setup" element={<SetupPage />} />
          <Route path="/party/join/:partyId" element={<SetupPage />} />
          <Route path="/control" element={<ControlPanelPage />} />
          <Route path="*" element={<Navigate to="/setup" replace />} />
        </Routes>
      </BrowserRouter>
    </ControllerFlowProvider>
  );
}
