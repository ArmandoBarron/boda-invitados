import '@fontsource-variable/google-sans-flex';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AdminLayout } from './AdminLayout';
import './index.css';
import { Dashboard } from './pages/Dashboard';
import { Guests } from './pages/Guests';
import { Messages } from './pages/Messages';
import { Rsvp } from './pages/Rsvp';
import { SettingsPage } from './pages/Settings';
import { Tables } from './pages/Tables';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/i/:token" element={<Rsvp />} />
        <Route element={<AdminLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="invitados" element={<Guests />} />
          <Route path="whatsapp" element={<Messages />} />
          <Route path="mesas" element={<Tables />} />
          <Route path="ajustes" element={<SettingsPage />} />
          <Route path="*" element={<Dashboard />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
