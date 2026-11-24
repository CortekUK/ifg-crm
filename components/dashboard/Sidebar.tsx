'use client'

import { useTransition } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  LayoutDashboard,
  Users,
  GitBranch,
  Mail,
  Megaphone,
  Send,
  FileText,
  Zap,
  ReceiptPoundSterling,
  CreditCard,
  BarChart3,
  FileBarChart,
  UserCog,
  Inbox,
  Settings,
  LogOut,
  Loader2,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  MapPin,
  ListIcon,
  Tag,
  Sparkles,
  Globe,
  BookOpen,
} from 'lucide-react'
import { logout } from '@/app/(auth)/login/actions'
import { useSidebar } from '@/components/providers/SidebarProvider'

interface SidebarProps {
  user: {
    email: string
    full_name?: string | null
    avatar_url?: string | null
    role?: string
  } | null
}

const navSections = [
  {
    label: 'CRM',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { href: '/contacts', label: 'Contacts', icon: Users },
      { href: '/pipelines', label: 'Pipelines', icon: GitBranch },
      { href: '/outlook', label: 'Outlook', icon: Mail },
      // Recruiters see the lead list; the admin tabs inside are role-gated.
      { href: '/meta', label: 'Meta Leads', icon: Megaphone },
    ],
  },
  {
    // Not adminOnly as a section: recruiters need Lists and Tags. The three
    // items they should not have are marked individually instead.
    label: 'MARKETING',
    items: [
      { href: '/campaigns', label: 'Campaigns', icon: Send, adminOnly: true },
      { href: '/brochures', label: 'Brochures', icon: BookOpen, adminOnly: true },
      { href: '/lists', label: 'Lists', icon: ListIcon },
      { href: '/tags', label: 'Tags', icon: Tag },
      { href: '/templates', label: 'Templates', icon: FileText, ai: true, adminOnly: true },
    ],
  },
  {
    label: 'AUTOMATION',
    adminOnly: true,
    items: [
      { href: '/automations', label: 'Automations', icon: Zap },
    ],
  },
  {
    label: 'FINANCE',
    adminOnly: true,
    items: [
      { href: '/invoices', label: 'Invoices', icon: ReceiptPoundSterling },
      // { href: '/payments', label: 'Payments', icon: CreditCard },
    ],
  },
  {
    label: 'INSIGHTS',
    adminOnly: true,
    items: [
      { href: '/analytics', label: 'Analytics', icon: BarChart3 },
      { href: '/reports', label: 'Reports', icon: FileBarChart },
      // Super_admin-only operational tooling that lives under
      // INSIGHTS alongside Analytics / Reports. The route + API are
      // both gated server-side (RLS on openai_usage_logs + a
      // profile.role check on GET /api/admin/openai-usage) so the
      // superAdminOnly flag here just hides the menu entry point for
      // non-super_admins.
      {
        href: '/openai-usage',
        label: 'OpenAI Usage',
        icon: Sparkles,
        ai: true,
        superAdminOnly: true,
      },
    ],
  },
  {
    label: 'ADMIN',
    adminOnly: true,
    items: [
      { href: '/users', label: 'Users', icon: UserCog },
      { href: '/form-submissions', label: 'Form Submissions', icon: Inbox },
      { href: '/website-content', label: 'Website Content', icon: Globe },
      { href: '/settings', label: 'Settings', icon: Settings },
    ],
  },
  // Scout knowledge base — intentionally NOT exposed in the sidebar so the
  // client doesn't see an "AI training" UI and second-guess Scout. The page
  // is still reachable directly at /admin/scout-knowledge for when we need
  // to add or edit articles.
  // Scout AI lives in the header as a glowing premium button (super_admin
  // only) instead of a sidebar entry — see components/dashboard/Header.tsx.
]

export function Sidebar({ user }: SidebarProps) {
  const pathname = usePathname()
  const { collapsed, toggleCollapsed } = useSidebar()
  // useTransition tracks the in-flight server action. While `loggingOut` is
  // true the menu item swaps to a spinner so the user knows the click landed
  // and they're not staring at a frozen button while the redirect happens.
  const [loggingOut, startLogoutTransition] = useTransition()

  const getInitials = (name: string | null | undefined, email: string) => {
    if (name) {
      return name
        .split(' ')
        .map((n) => n[0])
        .join('')
        .toUpperCase()
        .slice(0, 2)
    }
    return email.slice(0, 2).toUpperCase()
  }

  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin'
  const isSuperAdmin = user?.role === 'super_admin'

  // Two-level filter: section-level (drops the whole group when the
  // role can't see ANY of its items) and item-level (drops one item
  // out of an otherwise-visible group — "OpenAI Usage" inside the shared
  // INSIGHTS section is super_admin-only, and MARKETING is visible to
  // recruiters for Lists and Tags while its other items are not).
  const visibleSections = navSections
    .filter((section) => {
      if ('superAdminOnly' in section && section.superAdminOnly && !isSuperAdmin) {
        return false
      }
      if (section.adminOnly && !isAdmin) return false
      return true
    })
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        if ('superAdminOnly' in item && item.superAdminOnly && !isSuperAdmin) {
          return false
        }
        if ('adminOnly' in item && item.adminOnly && !isAdmin) {
          return false
        }
        return true
      }),
    }))
    .filter((section) => section.items.length > 0)

  return (
    <aside
      className={cn(
        'fixed left-0 top-0 z-40 h-screen text-white flex flex-col transition-all duration-300 sidebar-gradient',
        collapsed ? 'w-16' : 'w-64'
      )}
    >
      {/* Logo - matches header height (h-16 = 64px) */}
      <div className={cn(
        'flex items-center gap-3 h-16 px-4 border-b border-white/10',
        collapsed ? 'justify-center' : ''
      )}>
        {/* Custom pin marker SVG with hole visible */}
        <svg
          className="h-7 w-7 shrink-0"
          viewBox="0 0 24 24"
          fill="white"
        >
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"
          />
        </svg>
        {!collapsed && (
          <div className="flex flex-col leading-tight">
            <span className="text-[10px] font-medium text-white/70">THE INTERNATIONAL</span>
            <span className="text-base font-extrabold text-white">FOOTBALL GROUP</span>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto p-3 space-y-5 scrollbar-hide">
        {visibleSections.map((section) => (
          <div key={section.label}>
            {!collapsed && (
              <h3 className="text-[10px] font-semibold text-white/50 uppercase mb-2 px-3">
                {section.label}
              </h3>
            )}
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const isActive = pathname === item.href
                const Icon = item.icon
                // AI-powered features carry an `ai: true` flag — we
                // render a small Sparkles glyph after the label so the
                // user knows the page has AI affordances inside.
                const hasAi = 'ai' in item && (item as { ai?: boolean }).ai
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      title={collapsed ? `${item.label}${hasAi ? ' · AI' : ''}` : undefined}
                      className={cn(
                        'flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors',
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'text-white/70 hover:bg-white/10 hover:text-white',
                        collapsed && 'justify-center px-2'
                      )}
                    >
                      <Icon className="h-5 w-5 shrink-0" />
                      {!collapsed && (
                        <>
                          <span className="flex-1">{item.label}</span>
                          {hasAi && (
                            <span
                              className="inline-flex items-center gap-0.5 rounded-md bg-gradient-to-br from-indigo-400 to-violet-500 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-white shadow-sm shadow-violet-500/30"
                              title="AI-powered"
                            >
                              <Sparkles className="h-2.5 w-2.5" />
                              AI
                            </span>
                          )}
                        </>
                      )}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Collapse Button */}
      <div className="px-3 py-2 border-t border-white/10">
        <Button
          variant="ghost"
          size="sm"
          onClick={toggleCollapsed}
          className={cn(
            'w-full text-white/70 hover:text-white hover:bg-white/10',
            collapsed ? 'justify-center px-2' : 'justify-start'
          )}
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <>
              <ChevronLeft className="h-4 w-4 mr-2" />
              Collapse
            </>
          )}
        </Button>
      </div>

      {/* User Menu */}
      <div className="p-3 border-t border-white/10">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              className={cn(
                'w-full gap-3 h-auto hover:bg-white/10',
                collapsed ? 'justify-center px-2 py-2' : 'justify-start px-3 py-3'
              )}
            >
              <Avatar className="h-8 w-8 shrink-0">
                <AvatarImage src={user?.avatar_url || undefined} />
                <AvatarFallback className="bg-white/20 text-white text-xs">
                  {getInitials(user?.full_name, user?.email || '')}
                </AvatarFallback>
              </Avatar>
              {!collapsed && (
                <>
                  <div className="flex flex-col items-start text-left flex-1 min-w-0">
                    <span className="text-sm font-medium text-white truncate w-full">
                      {user?.full_name || 'User'}
                    </span>
                    <span className="text-xs text-white/60 truncate w-full">
                      {user?.email}
                    </span>
                  </div>
                  <ChevronUp className="h-4 w-4 text-white/60 shrink-0" />
                </>
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align={collapsed ? 'center' : 'start'}
            className="w-56"
          >
            <DropdownMenuItem asChild>
              <Link href="/settings" className="cursor-pointer">
                <Settings className="mr-2 h-4 w-4" />
                Settings
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={loggingOut}
              onSelect={(e) => {
                // Prevent Radix from closing the menu mid-transition so the
                // spinner stays visible right up until the redirect.
                e.preventDefault()
                startLogoutTransition(async () => {
                  await logout()
                })
              }}
              className="text-red-600 cursor-pointer"
            >
              {loggingOut ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <LogOut className="mr-2 h-4 w-4" />
              )}
              {loggingOut ? 'Logging out…' : 'Log out'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  )
}
