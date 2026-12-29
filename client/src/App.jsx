import React, { useEffect, useState } from 'react';
import { useAuth } from './context/AuthContext.jsx';
import { Layout } from './components/Layout.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { DashboardPage } from './pages/DashboardPage.jsx';
import { TicketsPage } from './pages/TicketsPage.jsx';
import { TicketDetailPage } from './pages/TicketDetailPage.jsx';
import { KnowledgeBasePage } from './pages/KnowledgeBasePage.jsx';
import { MacrosPage } from './pages/MacrosPage.jsx';
import { AdminPage } from './pages/AdminPage.jsx';
import { ProfilePage } from './pages/ProfilePage.jsx';

export default function App() {
  const { user, loading } = useAuth();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [openNewTicketModal, setOpenNewTicketModal] = useState(false);

  // Another account may not have access to the previously opened view
  useEffect(() => {
    setActiveTab('dashboard');
    setSelectedTicketId(null);
    setOpenNewTicketModal(false);
  }, [user?.id]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Weryfikacja sesji...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const isStaff = user.role === 'agent' || user.role === 'admin';

  const handleNavigate = (tab) => {
    setSelectedTicketId(null);
    setActiveTab(tab);
  };

  const handleOpenTicket = (id) => {
    setSelectedTicketId(id);
    setActiveTab('tickets');
  };

  const handleGoToTickets = (openModal = false) => {
    setSelectedTicketId(null);
    setOpenNewTicketModal(openModal);
    setActiveTab('tickets');
  };

  return (
    <Layout activeTab={activeTab} onNavigate={handleNavigate} onOpenTicket={handleOpenTicket}>
      {activeTab === 'dashboard' && (
        <DashboardPage onOpenTicket={handleOpenTicket} onGoToTickets={handleGoToTickets} />
      )}
      {activeTab === 'tickets' &&
        (selectedTicketId ? (
          <TicketDetailPage key={selectedTicketId} ticketId={selectedTicketId} onBack={() => setSelectedTicketId(null)} />
        ) : (
          <TicketsPage
            onOpenTicket={handleOpenTicket}
            openNewModalInitially={openNewTicketModal}
            onConsumedNewModal={() => setOpenNewTicketModal(false)}
          />
        ))}
      {activeTab === 'kb' && <KnowledgeBasePage />}
      {activeTab === 'macros' && isStaff && <MacrosPage />}
      {activeTab === 'admin' && user.role === 'admin' && <AdminPage />}
      {activeTab === 'profile' && <ProfilePage />}
    </Layout>
  );
}
