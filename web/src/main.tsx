import '@fontsource-variable/google-sans-flex';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { EventLayout } from './EventLayout';
import './index.css';
import { Dashboard } from './pages/Dashboard';
import { Events } from './pages/Events';
import { Guests } from './pages/Guests';
import { Join } from './pages/Join';
import { Messages } from './pages/Messages';
import { Rsvp } from './pages/Rsvp';
import { SettingsPage } from './pages/Settings';
import { Tables } from './pages/Tables';
import { Team } from './pages/Team';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Events />} />
        <Route path="/i/:token" element={<Rsvp />} />
        <Route path="/unirse/:token" element={<Join />} />
        <Route path="/e/:eventId" element={<EventLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="invitados" element={<Guests />} />
          <Route path="whatsapp" element={<Messages />} />
          <Route path="mesas" element={<Tables />} />
          <Route path="ajustes" element={<SettingsPage />} />
          <Route path="equipo" element={<Team />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
