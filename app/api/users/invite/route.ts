import { createClient } from '@supabase/supabase-js'
import { createClient as createServerClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import { formatSender, sendEmail, sesAvailable } from '@/lib/email/ses'
import { VERIFIED_EMAIL_DOMAINS_LABEL, isVerifiedDomainEmail } from '@/lib/config/email-domain'

/**
 * Email the new team member their password-setup link through SES.
 *
 * The admin still gets the shareable link in the modal (single source of
 * truth, works even if email fails), but we also send it directly so the
 * recruiter can set their password without the admin having to forward
 * anything. Best-effort: a send failure must NOT fail the invite — the link
 * is already created and returned to the admin.
 */
async function sendInviteEmail(opts: {
  to: string
  fullName: string
  role: string
  inviteLink: string
}): Promise<{ sent: boolean; error?: string }> {
  if (!sesAvailable()) return { sent: false, error: 'SES is not configured' }

  const fromEmail = process.env.FROM_EMAIL || 'admin@theinternationalfootballgroup.com'
  const roleLabel = opts.role === 'super_admin' ? 'Super Admin' : opts.role === 'admin' ? 'Admin' : 'Recruiter'
  const firstName = opts.fullName.trim().split(/\s+/)[0] || 'there'

  const html = `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0a0f0e;">
    <h1 style="font-size:20px;margin:0 0 16px;">You're invited to the IFG CRM</h1>
    <p style="font-size:15px;line-height:1.6;margin:0 0 12px;">Hi ${firstName},</p>
    <p style="font-size:15px;line-height:1.6;margin:0 0 20px;">
      You've been added to the International Football Group CRM as a <strong>${roleLabel}</strong>.
      Click the button below to set your password and activate your account.
    </p>
    <p style="margin:0 0 24px;">
      <a href="${opts.inviteLink}" style="display:inline-block;background:#0a0f0e;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:15px;font-weight:bold;">
        Set your password
      </a>
    </p>
    <p style="font-size:13px;line-height:1.6;color:#666;margin:0 0 8px;">
      If the button doesn't work, copy and paste this link into your browser:
    </p>
    <p style="font-size:12px;line-height:1.5;color:#888;word-break:break-all;margin:0 0 24px;">
      ${opts.inviteLink}
    </p>
    <p style="font-size:12px;color:#999;margin:0;">This link is single-use. If you didn't expect this invite, you can ignore this email.</p>
  </div>`

  try {
    await sendEmail({
      from: formatSender(fromEmail, 'International Football Group'),
      to: opts.to,
      subject: 'Set up your IFG CRM account',
      html,
    })
    return { sent: true }
  } catch (err) {
    // sendEmail throws on every failure, so one catch covers what used to
    // need a thrown-error path AND a returned-error path.
    return { sent: false, error: err instanceof Error ? err.message : 'Email failed' }
  }
}

// Create admin client lazily to avoid issues with env vars at module load
function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL')
  }

  // Service role key is optional - if not present, we'll skip the auth invite
  if (!serviceRoleKey) {
    console.warn('SUPABASE_SERVICE_ROLE_KEY not set - auth invite will be skipped')
  }

  return createClient(url, serviceRoleKey || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })
}

function hasServiceRoleKey() {
  return !!process.env.SUPABASE_SERVICE_ROLE_KEY
}

export async function POST(request: NextRequest) {
  try {
    // Check if request is from authenticated admin/super_admin
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Get user's role
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    // Inviting is super-admin only.
    //
    // This used to accept any admin, and never looked at the role being handed
    // out — so an ordinary admin could invite someone as a Super Admin and
    // give them more access than the admin had themselves. That is privilege
    // escalation, and it is reachable by calling this route directly even if
    // the button is hidden in the UI.
    if (!profile || profile.role !== 'super_admin') {
      return NextResponse.json(
        { error: 'Only a super admin can invite people to the CRM.' },
        { status: 403 },
      )
    }

    const body = await request.json()
    const { email: rawEmail, fullName, role, title, sport, phone, calendlyUrl, zoomUrl, pipelineIds, inRecruiterPool } = body

    // Whatever arrives in `role` ends up on a real account, so it is checked
    // against the list rather than passed through. Anything unrecognised would
    // otherwise be written verbatim into profiles.role.
    const ASSIGNABLE_ROLES = ['recruiter', 'admin', 'super_admin'] as const
    const requestedRole = typeof role === 'string' && role ? role : 'recruiter'
    if (!ASSIGNABLE_ROLES.includes(requestedRole as (typeof ASSIGNABLE_ROLES)[number])) {
      return NextResponse.json(
        { error: `"${requestedRole}" is not a role that can be granted.` },
        { status: 400 },
      )
    }

    // Second layer, deliberately kept even though only super admins get this
    // far: nobody may create an account more powerful than their own. If the
    // gate above is ever relaxed to let admins invite recruiters, this still
    // stops an admin minting a super admin.
    const RANK: Record<string, number> = { recruiter: 1, admin: 2, super_admin: 3 }
    if ((RANK[requestedRole] ?? 0) > (RANK[profile.role] ?? 0)) {
      return NextResponse.json(
        { error: 'You cannot give someone a role higher than your own.' },
        { status: 403 },
      )
    }

    // Normalise before anything looks it up. Addresses are case-insensitive in
    // practice, but every comparison below (and the profiles/user_invites
    // rows) is plain text — so inviting "Dansoutar@…" when "dansoutar@…"
    // already existed slipped past the duplicate guard and created a second,
    // unusable invite against a live account.
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : rawEmail

    if (!email || !fullName) {
      return NextResponse.json({ error: 'Email and name are required' }, { status: 400 })
    }

    // Hard domain restriction: team members must be on the verified sending
    // domain, otherwise their outbound automation emails would be rejected by
    // Resend. Enforced server-side too (not just in the modal) so the rule
    // can't be bypassed via a direct API call.
    if (!isVerifiedDomainEmail(String(email))) {
      return NextResponse.json(
        {
          error: `Team members must use a ${VERIFIED_EMAIL_DOMAINS_LABEL} email address. The CRM sends emails from these domains, so other addresses can't send.`,
        },
        { status: 400 },
      )
    }

    // Get admin client
    const supabaseAdmin = getSupabaseAdmin()

    // Case-insensitive on purpose — see the normalisation note above.
    const { data: existingUser } = await supabaseAdmin
      .from('profiles')
      .select('id, password_set_at')
      .ilike('email', email)
      .maybeSingle()

    if (existingUser) {
      // Check if this is an unconfirmed user (from a previous failed invite)
      // by looking at their auth record
      // Someone who has set a password owns this account. Never delete and
      // re-create it — that would destroy a working user and everything
      // attributed to them.
      if (existingUser.password_set_at) {
        return NextResponse.json(
          { error: 'This person already has an active account. Use Edit user instead of inviting them again.' },
          { status: 400 },
        )
      }

      if (hasServiceRoleKey()) {
        const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(existingUser.id)
        const identities = authUser?.user?.identities
        const hasCompletedSetup = identities && identities.length > 0

        if (!hasCompletedSetup) {
          // User never signed in — clean up old auth user + profile for re-invite
          await supabaseAdmin.auth.admin.deleteUser(existingUser.id)
          // Explicitly delete the orphaned profile (no FK cascade from auth.users)
          await supabaseAdmin.from('profiles').delete().eq('id', existingUser.id)
        } else {
          return NextResponse.json({ error: 'A user with this email already exists' }, { status: 400 })
        }
      } else {
        return NextResponse.json({ error: 'A user with this email already exists' }, { status: 400 })
      }
    }

    // Clean up any old invites for this email (all statuses — user may have
    // been deleted and re-invited). ilike so differently-cased duplicates from
    // before the normalisation above are swept up too.
    await supabaseAdmin
      .from('user_invites')
      .delete()
      .ilike('email', email)

    // Create invite record
    const { data: invite, error: inviteError } = await supabaseAdmin
      .from('user_invites')
      .insert({
        email,
        full_name: fullName,
        role: requestedRole,
        title: title || null,
        sport: sport || 'football',
        phone: phone || null,
        calendly_url: calendlyUrl || null,
        zoom_url: zoomUrl || null,
        pipeline_ids: pipelineIds || null,
        // Only an explicit yes puts someone in the rotation. Applied to the
        // profile when they accept (app/api/auth/accept-invite), so nobody is
        // handed leads before their account is set up.
        in_recruiter_pool: inRecruiterPool === true,
        invited_by: user.id,
        status: 'pending',
      })
      .select()
      .single()

    if (inviteError) {
      console.error('Error creating invite:', inviteError)
      return NextResponse.json({ error: 'Failed to create invitation' }, { status: 500 })
    }

    // Generate the invite link without relying on email delivery. The link
    // is returned in the response so the admin can share it manually via
    // any channel (WhatsApp, Slack, in person, etc.). This is the right
    // mode while real recruiter mailboxes on the verified domain are not
    // yet provisioned — Supabase would otherwise try to send an email that
    // could not be delivered.
    let inviteLink: string | null = null
    let linkError: string | null = null
    if (hasServiceRoleKey()) {
      const { data: linkData, error: authError } = await supabaseAdmin.auth.admin.generateLink({
        type: 'invite',
        email,
        options: {
          data: {
            full_name: fullName,
            role: requestedRole,
            title: title || null,
            sport: sport || 'football',
            phone: phone || null,
            calendly_url: calendlyUrl || null,
            zoom_url: zoomUrl || null,
            pipeline_assignments: pipelineIds || null,
          },
          redirectTo: `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/auth/callback`,
        },
      })

      if (authError) {
        // Log but don't fail — the invite record is still created so the
        // admin can retry, and the user_invites row carries the metadata.
        console.error('Error generating invite link:', authError)
        linkError = authError.message
      } else {
        // Prefer an SSR-native token_hash link pointing at our own callback
        // (/auth/callback?token_hash=...&type=invite). It's verified via
        // verifyOtp, which writes the session through @supabase/ssr's cookie
        // adapter — reliable, unlike the default action_link's #access_token
        // implicit flow, which hangs/breaks under SSR. Fall back to the raw
        // action_link if the hashed token isn't present for some reason.
        const hashedToken = linkData?.properties?.hashed_token
        const appBase = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
        inviteLink = hashedToken
          ? `${appBase}/auth/callback?token_hash=${hashedToken}&type=invite`
          : (linkData?.properties?.action_link ?? null)
      }
    }

    // Also email the link directly to the new user via Resend so they can set
    // their password without the admin forwarding anything. Best-effort: the
    // admin still has the shareable link as a fallback if this fails.
    let emailSent = false
    let emailError: string | null = null
    if (inviteLink) {
      const sendResult = await sendInviteEmail({
        to: email,
        fullName,
        role: requestedRole,
        inviteLink,
      })
      emailSent = sendResult.sent
      emailError = sendResult.error ?? null
      if (!emailSent) {
        console.warn(`Invite email to ${email} not sent: ${emailError}`)
      }
    }

    return NextResponse.json({
      success: true,
      message: inviteLink
        ? emailSent
          ? `Invite created and emailed to ${email}. The link below is a backup you can share too.`
          : 'Invite created. Share the link below with the new user.'
        : 'Invite record created (link generation failed or service role key missing).',
      invite: {
        id: invite.id,
        email: invite.email,
        full_name: invite.full_name,
        role: invite.role,
        sport: invite.sport,
      },
      invite_link: inviteLink,
      link_error: linkError,
      email_sent: emailSent,
      email_error: emailError,
    })
  } catch (error) {
    console.error('Invite error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
