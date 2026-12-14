import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate, Outlet } from 'react-router-dom'
import { ThemeProvider } from '@/context/ThemeProvider'
import { AmountVisibilityProvider } from '@/context/AmountVisibilityProvider'
import { AuthProvider } from '@/context/AuthProvider'
import { useAuth, type Module } from '@/context/auth'
import { can, isAdmin } from '@/lib/access'
import { Layout } from '@/components/layout/Layout'
import { PrivateRoute } from '@/components/PrivateRoute'
import { PageLoading } from '@/components/PageLoading'
import { ToastContainer } from '@/components/ui/Toast'
import { Dashboard } from '@/pages/Dashboard'
import { Transactions } from '@/pages/Transactions'
import { Categories } from '@/pages/Categories'
import { Budgets } from '@/pages/Budgets'

// Daily Expenses pages load up front (every user starts there); the rest load on first visit
const Login               = lazy(() => import('@/pages/Login'))
const MasterDashboard     = lazy(() => import('@/pages/master/MasterDashboard'))
const Balance             = lazy(() => import('@/pages/master/Balance'))
const RucoySummary        = lazy(() => import('@/pages/rucoy/Summary'))
const Trades              = lazy(() => import('@/pages/rucoy/Trades'))
const GoldCalculator      = lazy(() => import('@/pages/rucoy/GoldCalculator'))
const BusinessDashboard   = lazy(() => import('@/pages/business/BusinessDashboard'))
const Sales               = lazy(() => import('@/pages/business/Sales'))
const ListingKit          = lazy(() => import('@/pages/business/ListingKit'))
const Leads               = lazy(() => import('@/pages/business/Leads'))
const Buyers              = lazy(() => import('@/pages/business/Buyers'))
const DiscordPosts        = lazy(() => import('@/pages/business/DiscordPosts'))
const Reviews             = lazy(() => import('@/pages/business/Reviews'))
const ProofTrades         = lazy(() => import('@/pages/business/ProofTrades'))
const DailyExpensesReport = lazy(() => import('@/pages/reports/DailyExpensesReport'))
const BusinessReport      = lazy(() => import('@/pages/reports/BusinessReport'))
const Logs                = lazy(() => import('@/pages/Logs'))
const UndoHistory         = lazy(() => import('@/pages/master/UndoHistory'))
const DatabaseBackup      = lazy(() => import('@/pages/master/Backup'))
const Profile             = lazy(() => import('@/pages/account/Profile'))
const Users               = lazy(() => import('@/pages/account/Users'))
const UserDetail          = lazy(() => import('@/pages/account/UserDetail'))

/**
 * Pages of one module (or admins only); anyone else is sent to their dashboard. The server refuses
 * them too: this only keeps people off pages that would just show "not allowed".
 */
function Guard({ module, admin = false }: { module?: Module; admin?: boolean }) {
  const { user } = useAuth()
  const allowed = admin ? isAdmin(user) : module ? can(user, module) : true
  if (!allowed) return <Navigate to="/" replace />
  return <Outlet />
}

export default function App() {
  return (
    <ThemeProvider>
      <AmountVisibilityProvider>
        <AuthProvider>
          <BrowserRouter basename={import.meta.env.VITE_BASE_URL ?? '/'}>
            <Routes>

              {/* Public */}
              <Route path="/login" element={<Suspense fallback={<PageLoading />}><Login /></Suspense>} />

              {/* Protected */}
              <Route element={<PrivateRoute />}>
                <Route element={<Layout />}>
                  <Route path="/"             element={<Dashboard />} />
                  <Route path="/transactions" element={<Transactions />} />
                  <Route path="/categories"   element={<Categories />} />
                  <Route path="/budgets"      element={<Budgets />} />

                  <Route path="/reports/daily-expenses" element={<DailyExpensesReport />} />
                  <Route path="/profile" element={<Profile />} />

                  <Route element={<Guard module="wallets" />}>
                    <Route path="/master/balance" element={<Balance />} />
                  </Route>

                  <Route element={<Guard module="master" />}>
                    <Route path="/master" element={<MasterDashboard />} />
                    <Route path="/logs" element={<Logs />} />
                    <Route path="/master/undo" element={<UndoHistory />} />
                  </Route>

                  <Route element={<Guard admin />}>
                    <Route path="/users" element={<Users />} />
                    <Route path="/users/:id" element={<UserDetail />} />
                    <Route path="/master/backup" element={<DatabaseBackup />} />
                  </Route>

                  <Route element={<Guard module="trading" />}>
                    <Route path="/rucoy"            element={<RucoySummary />} />
                    <Route path="/rucoy/golds"      element={<Navigate to="/rucoy" replace />} />
                    <Route path="/rucoy/trades"     element={<Trades />} />
                    <Route path="/rucoy/accounts"   element={<Navigate to="/business/transactions" replace />} />
                    <Route path="/rucoy/calculator" element={<GoldCalculator />} />

                    <Route path="/business"              element={<BusinessDashboard />} />
                    <Route path="/business/transactions" element={<Sales />} />
                    <Route path="/business/buyers"       element={<Buyers />} />

                    <Route path="/reports/business" element={<BusinessReport />} />
                  </Route>

                  <Route element={<Guard module="storefront" />}>
                    <Route path="/business/listing" element={<ListingKit />} />
                    <Route path="/business/leads"   element={<Leads />} />
                    <Route path="/business/discord" element={<DiscordPosts />} />
                    <Route path="/business/reviews" element={<Reviews />} />
                    <Route path="/business/proofs" element={<ProofTrades />} />
                  </Route>
                </Route>
              </Route>

            </Routes>
            <ToastContainer />
          </BrowserRouter>
        </AuthProvider>
      </AmountVisibilityProvider>
    </ThemeProvider>
  )
}
