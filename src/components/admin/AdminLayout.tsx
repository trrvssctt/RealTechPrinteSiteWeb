import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import AccesReserve from "@/pages/admin/AccesReserve";
import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  LayoutDashboard,
  Package,
  FolderTree,
  ShoppingCart,
  MessageSquare,
  Phone,
  Users,
  LogOut,
  Loader2,
  Home,
  Bell,
  Settings,
  ChartAreaIcon,
  TrendingDown,
  Bot,
  Smartphone,
  FileText,
  Megaphone,
  Building2,
  UserCog,
  Truck,
  ClipboardList,
  RefreshCw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import logo_realtech from '../../../assets/logo_realtech.png';


const AdminLayout = ({ children }: { children?: any }) => {
  const [isAdmin, setIsAdmin] = useState(false);
  const [isEmployee, setIsEmployee] = useState(false);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const [funnelsToProcess, setFunnelsToProcess] = useState(0);
  const [achatsToValidate, setAchatsToValidate] = useState(0);
  const [reorderCount, setReorderCount] = useState(0);

  const fetchStats = async () => {
    try {
      const [ordersResp, messagesResp] = await Promise.all([
        apiFetch('/api/admin/orders'),
        apiFetch('/api/contacts?handled=false'),
      ]);
      if (ordersResp.ok) {
        const ordersData = await ordersResp.json().catch(() => ({}));
        const pending = (ordersData.data || []).filter((o: any) => o.status === 'pending').length;
        setPendingOrdersCount(pending);
      }
      if (messagesResp.ok) {
        const messagesData = await messagesResp.json().catch(() => ({}));
        setUnreadMessagesCount((messagesData.results || []).length);
      }
      // Achats : bons à valider et produits sous le seuil (503 tant que la migration n'est pas passée)
      const achatsResp = await apiFetch('/api/admin/achats/summary').catch(() => null);
      if (achatsResp?.ok) {
        const a = await achatsResp.json().catch(() => ({}));
        setAchatsToValidate(a.data?.orders?.to_validate || 0);
        setReorderCount((a.data?.stock?.out_of_stock || 0) + (a.data?.stock?.low || 0));
      }
      // Funnels promo : paiements déclarés / livraisons à encaisser (admins seulement, 403 sinon)
      const funnelsResp = await apiFetch('/api/admin/funnels/summary').catch(() => null);
      if (funnelsResp?.ok) {
        const f = await funnelsResp.json().catch(() => ({}));
        setFunnelsToProcess(f.data?.to_process || 0);
      }
    } catch (err) {
      console.error('fetchStats error', err);
    }
  };

  useEffect(() => {
    let mounted = true;
    const fetchMe = async () => {
      try {
        const token = localStorage.getItem('sessionToken');
        if (!token) {
          if (mounted) setLoading(false);
          return;
        }
        const resp = await apiFetch('/api/users/me', { headers: { Authorization: `Bearer ${token}` } });
        if (!resp.ok) {
          if (mounted) setLoading(false);
          return;
        }
        const payload = await resp.json().catch(() => ({}));
        if (!mounted) return;
        const u = payload.user;
        setUser(u);
        const rawRoles = u?.roles || [];
        const roles: string[] = Array.isArray(rawRoles) ? rawRoles.map((r:any) => (r||'').toString().toLowerCase()) : [];
        setIsAdmin(roles.includes('admin'));
        setIsEmployee(roles.includes('employee') || roles.includes('employe') || roles.includes('employé') || roles.includes('staff'));
      } catch (err) {
        console.error('fetchMe error', err);
      } finally {
        if (mounted) setLoading(false);
      }
    };
    fetchMe();
    fetchStats();
    const interval = setInterval(() => { if (!document.hidden) fetchStats(); }, 30000);
    return () => { mounted = false; clearInterval(interval); };
  }, []);
  const location = useLocation();

  const handleLogout = async () => {
    try {
      // Invalider la session côté serveur
      await apiFetch('/api/users/logout', { method: 'POST' }).catch(() => {});
    } finally {
      localStorage.removeItem('sessionToken');
      toast.success("Déconnexion réussie");
      window.location.href = '/admin/sama_page_de_connection';
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-gray-50 to-gray-100">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-lg font-medium text-gray-600">Chargement...</p>
        </div>
      </div>
    );
  }

  // allow admins and employees to view the admin layout (employees have restricted actions elsewhere)
  if (!isAdmin && !isEmployee) {
    // if not authorized, redirect to login
    window.location.href = '/admin/sama_page_de_connection';
    return null;
  }

  // W12 : l'administration web est réservée au gestionnaire (super admin).
  // Le patron a son application (/patron), les employés l'application RealTech.
  if (!isAdmin && isEmployee) return <AccesReserve user={user} />;
  if (user?.web_admin === false) return <Navigate to="/patron" replace />;

  const navItems = [
    { path: "/admin", icon: LayoutDashboard, label: "Tableau de bord", badge: null },
    { path: "/admin/products", icon: Package, label: "Produits", badge: null },
    { path: "/admin/services", icon: Package, label: "Services", badge: null },
    { path: "/admin/stock", icon: Package, label: "Stock", badge: null },
    { path: "/admin/fournisseurs", icon: Truck, label: "Fournisseurs", badge: null },
    { path: "/admin/achats", icon: ClipboardList, label: "Achats", badge: "achats" },
    { path: "/admin/reapprovisionnement", icon: RefreshCw, label: "Réapprovisionnement", badge: "reorder" },
    { path: "/admin/users", icon: Users, label: "Utilisateurs", badge: null },
    { path: "/admin/clients", icon: Users, label: "Clients", badge: null },
    { path: "/admin/categories", icon: FolderTree, label: "Catégories", badge: null },
    { path: "/admin/orders", icon: ShoppingCart, label: "Commandes", badge: "pending" },
    { path: "/admin/invoices", icon: FileText, label: "Factures", badge: null },
    { path: "/admin/carts", icon: ShoppingCart, label: "Paniers", badge: null },
    { path: "/admin/rh", icon: UserCog, label: "RH et paie", badge: null, adminOnly: true },
    { path: "/admin/immobilier", icon: Building2, label: "Immobilier", badge: null, adminOnly: true },
    { path: "/admin/funnels", icon: Megaphone, label: "Funnels promo", badge: "funnels", adminOnly: true },
    { path: "/admin/messages", icon: MessageSquare, label: "Messages", badge: "unread" },
    //{ path: "/admin/testimonials", icon: MessageSquare, label: "Témoignages", badge: null },
    { path: "/admin/depenses", icon: TrendingDown, label: "Dépenses", badge: null },
    { path: "/admin/rapports", icon: ChartAreaIcon, label: "Rapports", badge: null },
    { path: "/admin/agent-ia", icon: Bot, label: "Agent IA", badge: null, adminOnly: true },
    { path: "/admin/whatsapp-notifs", icon: Smartphone, label: "WhatsApp", badge: null, adminOnly: true },
    //{ path: "/admin/contact", icon: Phone, label: "Contacts", badge: null },
  ];

  const filteredNavItems = navItems.filter((item: any) => {
    if (isEmployee) {
      if (item.path === '/admin/users' || item.path === '/admin/messages') return false;
      if (item.adminOnly) return false;
    }
    return true;
  });

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100">
      {/* Top Navigation */}
      <header className="sticky top-0 z-50 w-full border-b bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/60">
        <div className="flex h-16 items-center px-6">
          {/* Logo Section */}
          <div className="flex items-center gap-3">
            <Link to={isAdmin ? "/admin" : "/admin/employe"} className="flex items-center gap-3">
              <div className="w-25 h-15-lg bg-gradient-to-br from-blue-600 to-indigo-700 flex items-center justify-center shadow-sm">
          <img 
            src={logo_realtech} 
            alt="RealTech Holding" 
            className="w-25 h-17 "
          />
        </div>
            
            </Link>
          </div>

          {/* Spacer */}
          <div className="flex-1" />

          {/* User & Notifications */}
          <div className="flex items-center gap-4">
            <Link to="/admin/messages">
              <Button variant="ghost" size="icon" className="relative">
                <Bell className="h-5 w-5" />
                {unreadMessagesCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-[10px] font-medium text-white">
                    {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                  </span>
                )}
              </Button>
            </Link>
            
            <Link to="/">
              <Button variant="ghost" size="icon">
                <Home className="h-5 w-5" />
              </Button>
            </Link>

            <div className="h-8 w-px bg-gray-200" />

            <div className="flex items-center gap-3">
              <div className="text-right">
                <p className="text-sm font-medium text-gray-900">{user?.name || 'Administrateur'}</p>
                <p className="text-xs text-gray-500">{user?.email}</p>
              </div>
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white font-semibold text-sm">
                {user?.name?.[0]?.toUpperCase() || 'A'}
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="flex">
        {/* Sidebar */}
        <aside className="hidden lg:block w-64 min-h-[calc(100vh-4rem)] border-r bg-white">
          <nav className="p-4 space-y-1">
            {filteredNavItems.map((item) => {
              const Icon = item.icon;
              const targetPath = (item.path === '/admin' && isEmployee) ? '/admin/employe' : item.path;
              // Sous-pages (ex. /admin/funnels/:id) : l'entrée parente reste active
              const isActive = location.pathname === targetPath || (targetPath !== '/admin' && location.pathname.startsWith(`${targetPath}/`));
              
              return (
                <Link key={targetPath} to={targetPath} className="no-underline">
                  <div
                    className={cn(
                      "flex items-center gap-3 px-3 py-3 rounded-lg transition-all",
                      isActive 
                        ? "bg-gradient-to-r from-blue-50 to-indigo-50 text-blue-700 border-l-4 border-blue-600" 
                        : "text-gray-700 hover:bg-gray-50 hover:text-gray-900"
                    )}
                  >
                    <Icon className={cn("h-5 w-5", isActive ? "text-blue-600" : "text-gray-400")} />
                    <span className="font-medium flex-1">{item.label}</span>
                    {item.badge === "unread" && unreadMessagesCount > 0 && (
                      <Badge variant="destructive" className="h-5 px-1.5 text-xs">
                        {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                      </Badge>
                    )}
                    {item.badge === "pending" && pendingOrdersCount > 0 && (
                      <Badge variant="secondary" className="h-5 px-1.5 text-xs">
                        {pendingOrdersCount > 99 ? '99+' : pendingOrdersCount}
                      </Badge>
                    )}
                    {item.badge === "achats" && achatsToValidate > 0 && (
                      <Badge className="h-5 px-1.5 text-xs bg-orange-500 hover:bg-orange-500">{achatsToValidate}</Badge>
                    )}
                    {item.badge === "reorder" && reorderCount > 0 && (
                      <Badge variant="destructive" className="h-5 px-1.5 text-xs">{reorderCount > 99 ? '99+' : reorderCount}</Badge>
                    )}
                    {item.badge === "funnels" && funnelsToProcess > 0 && (
                      <Badge className="h-5 px-1.5 text-xs bg-orange-500 hover:bg-orange-500">
                        {funnelsToProcess > 99 ? '99+' : funnelsToProcess}
                      </Badge>
                    )}
                  </div>
                </Link>
              );
            })}
          </nav>

          <div className="lg:fixed lg:bottom-0 lg:left-0 lg:w-64 p-4 border-t border-gray-200 bg-white">
            <Button 
              variant="ghost" 
              className="w-full justify-start text-gray-700 hover:text-rose-600 hover:bg-rose-50" 
              onClick={handleLogout}
            >
              <LogOut className="mr-2 h-4 w-4" />
              Déconnexion
            </Button>
          </div>
        </aside>

        {/* Mobile Bottom Navigation */}
          <div className="lg:hidden fixed bottom-0 left-0 right-0 bg-white border-t flex justify-around p-2 z-40">
          {filteredNavItems.slice(0, 4).map((item) => {
            const Icon = item.icon;
            const targetPath = (item.path === '/admin' && isEmployee) ? '/admin/employe' : item.path;
            const isActive = location.pathname === targetPath;
            
            return (
              <Link key={targetPath} to={targetPath} className="flex-1">
                <div className={cn(
                  "flex flex-col items-center p-2 rounded-lg",
                  isActive ? "text-blue-600 bg-blue-50" : "text-gray-500"
                )}>
                  <Icon className="h-5 w-5 mb-1" />
                  <span className="text-xs">{item.label.split(' ')[0]}</span>
                </div>
              </Link>
            );
          })}
          <Link to="/admin/messages" className="flex-1">
            <div className={cn(
              "flex flex-col items-center p-2 rounded-lg relative",
              location.pathname === "/admin/messages" ? "text-blue-600 bg-blue-50" : "text-gray-500"
            )}>
              <Bell className="h-5 w-5 mb-1" />
              <span className="text-xs">Messages</span>
              {unreadMessagesCount > 0 && (
                <span className="absolute top-1 right-4 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[8px] font-medium text-white">
                  {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                </span>
              )}
            </div>
          </Link>
        </div>

        {/* Main Content */}
        <main className="flex-1 p-4 lg:p-6 pb-20 lg:pb-6">
          {children ?? <Outlet />}
        </main>
      </div>
    </div>
  );
};

export default AdminLayout;