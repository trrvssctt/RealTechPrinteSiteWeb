import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useParams, useLocation } from "react-router-dom";
import { CartProvider } from "@/contexts/CartContext";
import { Analytics } from "@/components/Analytics";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import Home from "./pages/Home";
import Category from "./pages/Category";
import ProductDetail from "./pages/ProductDetail";
import Cart from "./pages/Cart";
import Contact from "./pages/Contact";
import NotFound from "./pages/NotFound";
import Auth from "./pages/Auth";
import CustomFlocage from "./pages/CustomFlocage";
import MentionsLegales from "./pages/MentionsLegales";
import Confidentialite from "./pages/Confidentialite";
import ConditionsGenerales from "./pages/ConditionsGenerales";
import Cookies from "./pages/Cookies";
import AdminLayout from "./components/admin/AdminLayout";
import AdminOnly from "./components/admin/AdminOnly";
import Dashboard from "./pages/admin/Dashboard";
import Products from "./pages/admin/Products";
import Categories from "./pages/admin/Categories";
import Orders from "./pages/admin/Orders";
import Testimonials from "./pages/admin/Testimonials";
import ContactInfo from "./pages/admin/ContactInfo";
import Contacts from "./pages/admin/Contacts";
import AbandonedCarts from "./pages/admin/AbandonedCarts";
import AdminUsers from "./pages/admin/Users";
import Roles from "./pages/admin/Roles";
import AdminLogin from "./pages/admin/AdminLogin";
import EmployeeLogin from "./pages/admin/EmployeeLogin";
import AccesReserve from "./pages/admin/AccesReserve";
import AppDownload from "./pages/AppDownload";
import Clients from "./pages/admin/Clients";
import UserDetail from "./pages/admin/UserDetail";
import ClientDetail from "./pages/admin/ClientDetail";
import Stock from "./pages/admin/Stock";
import Reports from "./pages/admin/Reports";
import ServicesPage from "./pages/admin/Services";
import ServiceDetails from "./pages/admin/ServiceDetails";
import DepensesPage from "./pages/admin/Depenses";
import AgentIA from "./pages/admin/AgentIA";
import WhatsAppNotifs from "./pages/admin/WhatsAppNotifs";
import Invoices from "./pages/admin/Invoices";
import Funnels from "./pages/admin/Funnels";
import FunnelEditor from "./pages/admin/FunnelEditor";
import FunnelOrders from "./pages/admin/FunnelOrders";
import FunnelPayments from "./pages/admin/FunnelPayments";
import Fournisseurs from "./pages/admin/achats/Fournisseurs";
import FournisseurDetail from "./pages/admin/achats/FournisseurDetail";
import Achats from "./pages/admin/achats/Achats";
import BonForm from "./pages/admin/achats/BonForm";
import BonDetail from "./pages/admin/achats/BonDetail";
import Reappro from "./pages/admin/achats/Reappro";
import ReceptionDirecte from "./pages/admin/achats/ReceptionDirecte";
import InventaireOuverture from "./pages/admin/achats/InventaireOuverture";
import ProduitFiche from "./pages/admin/achats/ProduitFiche";
import ImmoDashboard from "./pages/admin/immo/ImmoDashboard";
import ImmoBiens from "./pages/admin/immo/ImmoBiens";
import ImmoLocataires from "./pages/admin/immo/ImmoLocataires";
import ImmoBaux from "./pages/admin/immo/ImmoBaux";
import ImmoBailDetail from "./pages/admin/immo/ImmoBailDetail";
import ImmoFactures from "./pages/admin/immo/ImmoFactures";
import ImmoImpayes from "./pages/admin/immo/ImmoImpayes";
import ImmoParametres from "./pages/admin/immo/ImmoParametres";
import ImmoCharges from "./pages/admin/immo/ImmoCharges";
import RhDashboard from "./pages/admin/rh/RhDashboard";
import RhEmployes from "./pages/admin/rh/RhEmployes";
import RhEmployeDetail from "./pages/admin/rh/RhEmployeDetail";
import RhPointage from "./pages/admin/rh/RhPointage";
import RhValidations from "./pages/admin/rh/RhValidations";
import RhPaie from "./pages/admin/rh/RhPaie";
import RhAvances from "./pages/admin/rh/RhAvances";
import RhParametres from "./pages/admin/rh/RhParametres";
import PortailConges from "./pages/portail/PortailConges";
import PortailJustifier from "./pages/portail/PortailJustifier";
import PortailHeuresSup from "./pages/portail/PortailHeuresSup";
import PortailAvance from "./pages/portail/PortailAvance";
import PortailBulletins from "./pages/portail/PortailBulletins";
import PortailDocuments from "./pages/portail/PortailDocuments";
import PortailProfil from "./pages/portail/PortailProfil";
import PortailDemandes from "./pages/portail/PortailDemandes";
import EquipeLayout from "./pages/equipe/EquipeLayout";
import EquipeLogin, { EquipeCode } from "./pages/equipe/EquipeLogin";
import EquipeAccueil from "./pages/equipe/EquipeAccueil";
import EquipeMoi, { EquipeNotifications, MoiPage } from "./pages/equipe/EquipeMoi";
import EquipeVentes from "./pages/equipe/ventes/EquipeVentes";
import EquipeNouvelleVente from "./pages/equipe/ventes/EquipeNouvelleVente";
import EquipeCommande, { EquipeAnnuler, EquipeLivrer } from "./pages/equipe/ventes/EquipeCommande";
import EquipeFacture from "./pages/equipe/ventes/EquipeFacture";
import EquipeClient from "./pages/equipe/ventes/EquipeClient";
import EquipeStock from "./pages/equipe/stock/EquipeStock";
import EquipeProduit from "./pages/equipe/stock/EquipeProduit";
import EquipeNouveauProduit from "./pages/equipe/stock/EquipeNouveauProduit";
import EquipeInventaire from "./pages/equipe/stock/EquipeInventaire";
import EquipeDepenses from "./pages/equipe/depenses/EquipeDepenses";
import EquipeRapports from "./pages/equipe/EquipeRapports";
import EquipeNouvelleDepense from "./pages/equipe/depenses/EquipeNouvelleDepense";
import PatronLayout from "./pages/patron/PatronLayout";
import PatronAccueil from "./pages/patron/PatronAccueil";
import PatronVentes from "./pages/patron/PatronVentes";
import PatronImmo from "./pages/patron/PatronImmo";
import PatronBail from "./pages/patron/PatronBail";
import PatronActivite from "./pages/patron/PatronActivite";
import PatronPlus from "./pages/patron/PatronPlus";
import PatronRh from "./pages/patron/PatronRh";
import PatronPointage from "./pages/patron/PatronPointage";
import PatronEmploye from "./pages/patron/PatronEmploye";
import PatronPaie from "./pages/patron/PatronPaie";
import PatronAvances from "./pages/patron/PatronAvances";
import PatronValider from "./pages/patron/PatronValider";
import PatronEquipe, { PatronEmployeActivite } from "./pages/patron/supervision/PatronEquipe";
import PatronJournal, { PatronSurveiller } from "./pages/patron/supervision/PatronJournal";
import PatronDepenses, { PatronDepensesParEmploye } from "./pages/patron/supervision/PatronDepenses";
import PatronDepense from "./pages/patron/supervision/PatronDepense";
import PatronCaisse, { PatronLivraison } from "./pages/patron/supervision/PatronCaisse";
import PatronCharges, { PatronChargeDetail, PatronChargeNew } from "./pages/patron/PatronCharges";
import PatronFactures, { PatronProforma } from "./pages/patron/PatronFactures";
import PatronAchats, { PatronFournisseur } from "./pages/patron/PatronAchats";
import { PatronBon, PatronBonNew, PatronReception } from "./pages/patron/PatronBon";
import FunnelPromo from "./pages/promo/FunnelPromo";
import FunnelOrder from "./pages/promo/FunnelOrder";


// /portail/conges → /equipe/moi/conges, etc. (pages identiques dans l'application)
const PORTAIL_PAGES = ['conges', 'justifier', 'heures-sup', 'avance', 'bulletins', 'documents', 'profil', 'demandes'];
const PortailVersEquipe = () => {
  const { page = '' } = useParams();
  const { search } = useLocation();
  return <Navigate to={PORTAIL_PAGES.includes(page) ? `/equipe/moi/${page}${search}` : '/equipe'} replace />;
};

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <BrowserRouter>
        <CartProvider>
          <Analytics />
          <Toaster />
          <Sonner />
          <Routes>
            {/* Public routes with Header/Footer */}
            <Route path="/" element={
              <div className="flex flex-col min-h-screen">
                <Header />
                <main className="flex-1">
                  <Home />
                </main>
                <Footer />
              </div>
            } />
            <Route path="/produits" element={
              <div className="flex flex-col min-h-screen">
                <Header />
                <main className="flex-1">
                  <Category />
                </main>
                <Footer />
              </div>
            } />
            <Route path="/serigraphie" element={
              <div className="flex flex-col min-h-screen">
                <Header />
                <main className="flex-1">
                  <Category />
                </main>
                <Footer />
              </div>
            } />
            <Route path="/flocage" element={
              <div className="flex flex-col min-h-screen">
                <Header />
                <main className="flex-1">
                  <Category />
                </main>
                <Footer />
              </div>
            } />
            <Route path="/imprimantes" element={
              <div className="flex flex-col min-h-screen">
                <Header />
                <main className="flex-1">
                  <Category />
                </main>
                <Footer />
              </div>
            } />
            <Route path="/produit/:id" element={
              <div className="flex flex-col min-h-screen">
                <Header />
                <main className="flex-1">
                  <ProductDetail />
                </main>
                <Footer />
              </div>
            } />
            {/* Funnels promo : pages autonomes (sans en-tête ni pied du site) */}
            <Route path="/promo/commande/:token" element={<FunnelOrder />} />
            <Route path="/promo/:slug" element={<FunnelPromo />} />
            <Route path="/panier" element={
              <div className="flex flex-col min-h-screen">
                <Header />
                <main className="flex-1">
                  <Cart />
                </main>
                <Footer />
              </div>
            } />
            <Route path="/contact" element={
              <div className="flex flex-col min-h-screen">
                <Header />
                <main className="flex-1">
                  <Contact />
                </main>
                <Footer />
              </div>
            } />
            <Route path="/flocage-personnalise" element={
              <div className="flex flex-col min-h-screen">
                <Header />
                <main className="flex-1">
                  <CustomFlocage />
                </main>
                <Footer />
              </div>
            } />

            <Route path="/mentions-legales" element={
              <div className="flex flex-col min-h-screen">
                <Header />
                <main className="flex-1">
                  <MentionsLegales />
                </main>
                <Footer />
              </div>
            } />

            <Route path="/confidentialite" element={
              <div className="flex flex-col min-h-screen">
                <Header />
                <main className="flex-1">
                  <Confidentialite />
                </main>
                <Footer />
              </div>
            } />

            <Route path="/conditions-generales" element={
              <div className="flex flex-col min-h-screen">
                <Header />
                <main className="flex-1">
                  <ConditionsGenerales />
                </main>
                <Footer />
              </div>
            } />

            <Route path="/cookies" element={
              <div className="flex flex-col min-h-screen">
                <Header />
                <main className="flex-1">
                  <Cookies />
                </main>
                <Footer />
              </div>
            } />

            {/* Auth route (no header/footer) 
            <Route path="/ne_ka_connection_page" element={<AdminLogin />} />*/}

            {/* Admin login (public) */}
            <Route path="/admin/sama_page_de_connection" element={<AdminLogin />} />
            <Route path="/admin/employe_login" element={<EmployeeLogin />} />
            {/* W12 : l'administration web est réservée au gestionnaire */}
            <Route path="/admin/employe" element={<AccesReserve />} />
            <Route path="/application" element={<AppDownload />} />
            


            {/* Admin routes */}
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<AdminOnly><Dashboard /></AdminOnly>} />
              <Route path="products" element={<Products />} />
              <Route path="services" element={<ServicesPage />} />
              <Route path="services/:id" element={<ServiceDetails />} />
              <Route path="stock" element={<Stock />} />
              <Route path="categories" element={<Categories />} />
              <Route path="fournisseurs" element={<Fournisseurs />} />
              <Route path="fournisseurs/:id" element={<FournisseurDetail />} />
              <Route path="achats" element={<Achats />} />
              <Route path="achats/nouveau" element={<BonForm />} />
              <Route path="achats/reception" element={<ReceptionDirecte />} />
              <Route path="stock/inventaire-ouverture" element={<AdminOnly><InventaireOuverture /></AdminOnly>} />
              <Route path="achats/:id/modifier" element={<BonForm />} />
              <Route path="achats/:id" element={<BonDetail />} />
              <Route path="reapprovisionnement" element={<Reappro />} />
              <Route path="produits/:id" element={<ProduitFiche />} />
              <Route path="orders" element={<Orders />} />
              <Route path="invoices" element={<Invoices />} />
              <Route path="funnels" element={<AdminOnly><Funnels /></AdminOnly>} />
              <Route path="funnels/paiement" element={<AdminOnly><FunnelPayments /></AdminOnly>} />
              <Route path="funnels/nouveau" element={<AdminOnly><FunnelEditor /></AdminOnly>} />
              <Route path="funnels/:id" element={<AdminOnly><FunnelEditor /></AdminOnly>} />
              <Route path="funnels/:id/commandes" element={<AdminOnly><FunnelOrders /></AdminOnly>} />
              <Route path="carts" element={<AbandonedCarts />} />
              <Route path="clients" element={<Clients />} />
              <Route path="clients/:id" element={<ClientDetail />} />
              <Route path="users" element={<AdminOnly><AdminUsers /></AdminOnly>} />
              <Route path="users/:id" element={<UserDetail />} />
              <Route path="roles" element={<Roles />} />
              <Route path="depenses" element={<DepensesPage />} />
              <Route path="rapports" element={<Reports />} />
              <Route path="agent-ia" element={<AdminOnly><AgentIA /></AdminOnly>} />
              <Route path="whatsapp-notifs" element={<AdminOnly><WhatsAppNotifs /></AdminOnly>} />
              <Route path="immobilier" element={<AdminOnly><ImmoDashboard /></AdminOnly>} />
              <Route path="immobilier/biens" element={<AdminOnly><ImmoBiens /></AdminOnly>} />
              <Route path="immobilier/locataires" element={<AdminOnly><ImmoLocataires /></AdminOnly>} />
              <Route path="immobilier/baux" element={<AdminOnly><ImmoBaux /></AdminOnly>} />
              <Route path="immobilier/baux/:id" element={<AdminOnly><ImmoBailDetail /></AdminOnly>} />
              <Route path="immobilier/factures" element={<AdminOnly><ImmoFactures /></AdminOnly>} />
              <Route path="immobilier/impayes" element={<AdminOnly><ImmoImpayes /></AdminOnly>} />
              <Route path="immobilier/charges" element={<AdminOnly><ImmoCharges /></AdminOnly>} />
              <Route path="immobilier/parametres" element={<AdminOnly><ImmoParametres /></AdminOnly>} />
              <Route path="rh" element={<AdminOnly><RhDashboard /></AdminOnly>} />
              <Route path="rh/employes" element={<AdminOnly><RhEmployes /></AdminOnly>} />
              <Route path="rh/employes/:id" element={<AdminOnly><RhEmployeDetail /></AdminOnly>} />
              <Route path="rh/pointage" element={<AdminOnly><RhPointage /></AdminOnly>} />
              <Route path="rh/validations" element={<AdminOnly><RhValidations /></AdminOnly>} />
              <Route path="rh/paie" element={<AdminOnly><RhPaie /></AdminOnly>} />
              <Route path="rh/avances" element={<AdminOnly><RhAvances /></AdminOnly>} />
              <Route path="rh/parametres" element={<AdminOnly><RhParametres /></AdminOnly>} />
              <Route path="testimonials" element={<Testimonials />} />
              <Route path="contact" element={<ContactInfo />} />
              <Route path="messages" element={<AdminOnly><Contacts /></AdminOnly>} />
            </Route>

            {/* Portail employé : connexion par téléphone + code personnel */}
            {/* Ancien portail employé : tout est dans l'application (/equipe), les anciens liens y mènent */}
            <Route path="/portail/connexion" element={<Navigate to="/equipe/connexion" replace />} />
            <Route path="/portail" element={<Navigate to="/equipe" replace />} />
            <Route path="/portail/:page" element={<PortailVersEquipe />} />

            {/* Application des employés : connexion par téléphone + code, puis code de déverrouillage */}
            <Route path="/equipe/connexion" element={<EquipeLogin />} />
            <Route path="/equipe/code" element={<EquipeCode />} />
            <Route path="/equipe" element={<EquipeLayout />}>
              <Route index element={<EquipeAccueil />} />
              <Route path="notifications" element={<EquipeNotifications />} />
              <Route path="ventes" element={<EquipeVentes />} />
              <Route path="ventes/nouvelle" element={<EquipeNouvelleVente />} />
              <Route path="ventes/commande/:id" element={<EquipeCommande />} />
              <Route path="ventes/commande/:id/livrer" element={<EquipeLivrer />} />
              <Route path="ventes/commande/:id/annuler" element={<EquipeAnnuler />} />
              <Route path="ventes/facture/:id" element={<EquipeFacture />} />
              <Route path="ventes/client/:id" element={<EquipeClient />} />
              <Route path="stock" element={<EquipeStock />} />
              <Route path="stock/nouveau" element={<EquipeNouveauProduit />} />
              <Route path="stock/produit/:id" element={<EquipeProduit />} />
              <Route path="stock/inventaire/:id" element={<EquipeInventaire />} />
              <Route path="moi" element={<EquipeMoi />} />
              <Route path="moi/depenses" element={<EquipeDepenses />} />
              <Route path="moi/rapports" element={<EquipeRapports />} />
              <Route path="depenses/nouvelle" element={<EquipeNouvelleDepense />} />
              <Route path="moi/conges" element={<MoiPage title="Mes congés"><PortailConges /></MoiPage>} />
              <Route path="moi/demandes" element={<MoiPage title="Mes demandes"><PortailDemandes /></MoiPage>} />
              <Route path="moi/heures-sup" element={<MoiPage title="Heures sup"><PortailHeuresSup /></MoiPage>} />
              <Route path="moi/avance" element={<MoiPage title="Avance sur salaire"><PortailAvance /></MoiPage>} />
              <Route path="moi/justifier" element={<MoiPage title="Justifier une absence"><PortailJustifier /></MoiPage>} />
              <Route path="moi/bulletins" element={<MoiPage title="Mes bulletins"><PortailBulletins /></MoiPage>} />
              <Route path="moi/documents" element={<MoiPage title="Documents et contrat"><PortailDocuments /></MoiPage>} />
              <Route path="moi/profil" element={<MoiPage title="Mon profil"><PortailProfil /></MoiPage>} />
            </Route>

            {/* Application mobile du patron (chargée dans l'app Android) */}
            <Route path="/patron" element={<PatronLayout />}>
              <Route index element={<PatronAccueil />} />
              <Route path="ventes" element={<PatronVentes />} />
              <Route path="immobilier" element={<PatronImmo />} />
              <Route path="immobilier/bail/:id" element={<PatronBail />} />
              <Route path="immobilier/charges" element={<PatronCharges />} />
              <Route path="immobilier/charges/nouvelle" element={<PatronChargeNew />} />
              <Route path="immobilier/charges/:id" element={<PatronChargeDetail />} />
              <Route path="factures" element={<PatronFactures />} />
              <Route path="factures/proforma" element={<PatronProforma />} />
              <Route path="activite" element={<PatronActivite />} />
              <Route path="plus" element={<PatronPlus />} />
              <Route path="rh" element={<PatronRh />} />
              <Route path="rh/pointage" element={<PatronPointage />} />
              <Route path="rh/employe/:id" element={<PatronEmploye />} />
              <Route path="rh/paie" element={<PatronPaie />} />
              <Route path="rh/avances" element={<PatronAvances />} />
              <Route path="valider" element={<PatronValider />} />
              <Route path="equipe" element={<PatronEquipe />} />
              <Route path="equipe/journal" element={<PatronJournal />} />
              <Route path="equipe/surveiller" element={<PatronSurveiller />} />
              <Route path="equipe/:uid" element={<PatronEmployeActivite />} />
              <Route path="equipe/:uid/caisse" element={<PatronCaisse />} />
              <Route path="depenses" element={<PatronDepenses />} />
              <Route path="depenses/par-employe" element={<PatronDepensesParEmploye />} />
              <Route path="depenses/:id" element={<PatronDepense />} />
              <Route path="livraison/:id" element={<PatronLivraison />} />
              <Route path="achats" element={<PatronAchats />} />
              <Route path="achats/bon/nouveau" element={<PatronBonNew />} />
              <Route path="achats/bon/:id" element={<PatronBon />} />
              <Route path="achats/bon/:id/reception" element={<PatronReception />} />
              <Route path="achats/fournisseur/:id" element={<PatronFournisseur />} />
            </Route>

            {/* 404 */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </CartProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;