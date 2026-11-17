'use client'

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { MoreHorizontal, Pencil, UserX, Users, Clock, RotateCw, Trash2 } from 'lucide-react'
import { formatDate } from '@/lib/utils/format'
import type { User, UserRole, UserOrInvite } from '@/lib/types/users'

interface UsersTableProps {
  users: UserOrInvite[]
  isLoading: boolean
  hasActiveFilters?: boolean
  onEdit: (user: User) => void
  onDeactivate: (user: User) => void
  onDelete: (user: User) => void
  onResendInvite?: (invite: UserOrInvite) => void
  onCancelInvite?: (invite: UserOrInvite) => void
}

const roleConfig: Record<UserRole, { label: string; className: string }> = {
  super_admin: { label: 'Super Admin', className: 'bg-purple-100 dark:bg-purple-900/50 text-purple-700' },
  admin: { label: 'Admin', className: 'bg-blue-100 dark:bg-blue-900/50 text-blue-700' },
  recruiter: { label: 'Recruiter', className: 'bg-green-100 dark:bg-green-900/50 text-green-700' },
  player: { label: 'Player', className: 'bg-orange-100 dark:bg-orange-900/50 text-orange-700' },
}

export function UsersTable({
  users,
  isLoading,
  hasActiveFilters,
  onEdit,
  onDeactivate,
  onDelete,
  onResendInvite,
  onCancelInvite,
}: UsersTableProps) {
  const getInitials = (name: string | null, email: string) => {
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

  if (isLoading) {
    return (
      <div className="border rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>

              <TableHead>Status</TableHead>
              <TableHead>Last Login</TableHead>
              <TableHead className="w-[70px]"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 3 }).map((_, i) => (
              <TableRow key={i}>
                <TableCell><Skeleton className="h-10 w-36" /></TableCell>
                <TableCell><Skeleton className="h-5 w-40" /></TableCell>
                <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                <TableCell><Skeleton className="h-5 w-16" /></TableCell>
                <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                <TableCell><Skeleton className="h-8 w-8" /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    )
  }

  if (users.length === 0) {
    return (
      <div className="border rounded-lg p-12 text-center bg-white dark:bg-slate-900 dark:border-slate-700">
        <Users className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
        <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-1">
          {hasActiveFilters ? 'No users match your filters' : 'No users yet'}
        </h3>
        <p className="text-muted-foreground">
          {hasActiveFilters
            ? 'Try adjusting your search or filter criteria.'
            : 'Invite your first team member to get started.'}
        </p>
      </div>
    )
  }

  return (
    <div className="border rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>User</TableHead>
            <TableHead>Email</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Last Login</TableHead>
            <TableHead className="w-[70px]"></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {users.map((user) => {
            const role = roleConfig[user.role]
            const isPendingInvite = user.is_invite
            // An invite dies after 7 days, but the list only ever said
            // "Pending" — so a dead link looked identical to a live one and
            // new starters were told to "use the link in your email" when it
            // could no longer work. expires_at was already loaded and simply
            // never read.
            const isExpiredInvite =
              isPendingInvite &&
              !!user.expires_at &&
              new Date(user.expires_at).getTime() < Date.now()

            return (
              <TableRow
                key={user.id}
                className={`cursor-pointer hover:bg-muted/50 ${isPendingInvite ? 'bg-amber-50/50 dark:bg-amber-900/10' : ''}`}
                onClick={() => !isPendingInvite && onEdit(user as unknown as User)}
              >
                {/* User */}
                <TableCell>
                  <div className="flex items-center gap-3">
                    <Avatar className="h-8 w-8">
                      <AvatarImage src={user.avatar_url || undefined} />
                      <AvatarFallback className={isPendingInvite ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-600 text-xs' : 'bg-blue-100 dark:bg-blue-900/50 text-blue-600 text-xs'}>
                        {getInitials(user.full_name, user.email)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex flex-col">
                      <span className="font-medium">{user.full_name || 'Unnamed User'}</span>
                      {user.title && !isPendingInvite && (
                        <span className="text-xs text-muted-foreground">{user.title}</span>
                      )}
                      {isPendingInvite && (
                        <span
                          className={`text-xs flex items-center gap-1 ${
                            isExpiredInvite
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          <Clock className="h-3 w-3" />
                          {isExpiredInvite ? 'Invitation expired — resend it' : 'Invitation pending'}
                        </span>
                      )}
                    </div>
                  </div>
                </TableCell>

                {/* Email */}
                <TableCell className="text-sm text-muted-foreground">
                  {user.email}
                </TableCell>

                {/* Role */}
                <TableCell>
                  <div className="flex flex-wrap items-center gap-1">
                    <Badge className={role.className}>{role.label}</Badge>
                    {user.in_recruiter_pool && user.role !== 'player' && (
                      <Badge
                        variant="outline"
                        className="text-xs font-normal"
                        title="Given new deals automatically from website forms and round-robin"
                      >
                        Recruiter pool
                      </Badge>
                    )}
                  </div>
                </TableCell>

                {/* Status */}
                <TableCell>
                  {isPendingInvite ? (
                    <Badge
                      className={
                        isExpiredInvite
                          ? 'bg-red-100 dark:bg-red-900/50 text-red-700'
                          : 'bg-amber-100 dark:bg-amber-900/50 text-amber-700'
                      }
                    >
                      {isExpiredInvite ? 'Expired' : 'Pending'}
                    </Badge>
                  ) : (
                    <Badge
                      className={
                        user.is_active
                          ? 'bg-green-100 dark:bg-green-900/50 text-green-700'
                          : 'bg-gray-100 dark:bg-gray-800 text-gray-700'
                      }
                    >
                      {user.is_active ? 'Active' : 'Inactive'}
                    </Badge>
                  )}
                </TableCell>

                {/* Last Login */}
                <TableCell className="text-sm text-muted-foreground">
                  {isPendingInvite
                    ? isExpiredInvite
                      ? `Expired ${formatDate(user.expires_at!)}`
                      : `Invited ${formatDate(user.created_at)}`
                    : user.last_login_at ? formatDate(user.last_login_at) : 'Never'
                  }
                </TableCell>

                {/* Actions */}
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {isPendingInvite ? (
                        <>
                          {onResendInvite && (
                            <DropdownMenuItem onClick={() => onResendInvite(user)}>
                              <RotateCw className="h-4 w-4 mr-2" />
                              Resend Invite
                            </DropdownMenuItem>
                          )}
                          {onCancelInvite && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => onCancelInvite(user)}
                                className="text-red-600"
                              >
                                <UserX className="h-4 w-4 mr-2" />
                                Cancel Invite
                              </DropdownMenuItem>
                            </>
                          )}
                        </>
                      ) : (
                        <>
                          <DropdownMenuItem onClick={() => onEdit(user as unknown as User)}>
                            <Pencil className="h-4 w-4 mr-2" />
                            Edit
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => onDeactivate(user as unknown as User)}
                            className={user.is_active ? 'text-red-600' : ''}
                          >
                            <UserX className="h-4 w-4 mr-2" />
                            {user.is_active ? 'Deactivate' : 'Activate'}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => onDelete(user as unknown as User)}
                            className="text-red-600"
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Delete
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
