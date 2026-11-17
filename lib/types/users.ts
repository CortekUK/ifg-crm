export type UserRole = 'super_admin' | 'admin' | 'recruiter' | 'player'
export type Sport = 'football' | 'basketball'
export type InviteStatus = 'pending' | 'accepted' | 'expired'

export interface User {
  id: string
  email: string
  full_name: string | null
  role: UserRole
  title: string | null
  calendly_url: string | null
  zoom_url: string | null
  avatar_url: string | null
  phone: string | null
  email_signature: string | null
  sport: Sport
  is_active: boolean
  created_at: string
  updated_at: string
  last_login_at?: string | null
  email_confirmed_at?: string | null
  password_set_at?: string | null
  contact_id?: string | null
  guardian_for_contact_id?: string | null
  pipeline_assignments?: string[] // IDs of pipelines the user is assigned to
  in_recruiter_pool?: boolean // receives deals automatically (form submissions, round-robin)
}

export interface UserInvite {
  id: string
  email: string
  full_name: string
  role: UserRole
  title: string | null
  sport: Sport
  calendly_url: string | null
  zoom_url: string | null
  phone: string | null
  pipeline_ids: string[] | null
  in_recruiter_pool?: boolean
  invited_by: string | null
  status: InviteStatus
  created_at: string
  expires_at: string
}

// Combined type for displaying in the users table
export interface UserOrInvite {
  id: string
  email: string
  full_name: string | null
  role: UserRole
  title?: string | null
  sport: Sport
  calendly_url: string | null
  zoom_url?: string | null
  phone?: string | null
  avatar_url?: string | null
  is_active?: boolean
  created_at: string
  last_login_at?: string | null
  email_confirmed_at?: string | null
  password_set_at?: string | null
  pipeline_assignments?: string[]
  in_recruiter_pool?: boolean
  contact_id?: string | null
  guardian_for_contact_id?: string | null
  // Invite-specific fields
  is_invite: boolean
  invite_status?: InviteStatus
  expires_at?: string
}

export interface CreateUserInput {
  email: string
  full_name: string
  role: UserRole
  title?: string
  sport: Sport
  calendly_url?: string
  zoom_url?: string
  phone?: string
  pipeline_ids?: string[]
}

export interface UpdateUserInput {
  full_name?: string
  role?: UserRole
  title?: string
  sport?: Sport
  calendly_url?: string
  zoom_url?: string
  phone?: string
  email_signature?: string
  is_active?: boolean
  pipeline_assignments?: string[]
  in_recruiter_pool?: boolean
}
