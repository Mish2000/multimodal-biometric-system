import { motion } from 'motion/react'
import { ViewTransition } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { aimTabs, TABS } from '../admin/tabs'
import { spring } from '../motion/time'
import { useSession } from '../session'

// The administration area (H12): its sections as tabs under the bar (H61), each on one screen that keeps the page
// still; every change asks for the administrator's own password again and enters the audit log. In Light Table 3
// (H22, 2026-11-28) the tabs' underline slides to the chosen one, and the sections change as one view transition:
// the old one leaves toward its own side, the new one arrives from its side (aimTabs). The sections are
// admin/Accounts.tsx, admin/History.tsx, admin/Reports.tsx and admin/Audit.tsx.
export function Admin() {
  const { t } = useSession()
  const location = useLocation()
  const labels = [t.accounts, t.history.title, t.reports.tab, t.auditLog]
  return (
    <div className="admin">
      <nav className="admin-tabs" aria-label={t.administration}>
        {TABS.map((to, index) => (
          <NavLink key={to} to={to} end onClick={() => aimTabs(location.pathname, to)}>
            {({ isActive }) => (
              <>
                <span>{labels[index]}</span>
                {isActive && <motion.span className="admin-tabs__line" layoutId="admin-tab-line" transition={spring('slide')} />}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <ViewTransition key={location.pathname} enter="vt-tab-in" exit="vt-tab-out" default="none">
        <div className="admin-pane">
          <Outlet />
        </div>
      </ViewTransition>
    </div>
  )
}
