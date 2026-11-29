import { Navigate, Route, Routes } from 'react-router-dom';

import HomePage from './pages/home.jsx';
import SignInPage from './pages/sign-in.jsx';

// Add your own pages here. Because the client owns routing, src/server.js sends
// every non-file, non-API GET to index.html and the path is handled below.
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<SignInPage />} />
      <Route path="/app" element={<HomePage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
