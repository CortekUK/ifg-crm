'use client'

import { useState, useEffect } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { Loader2, Send, Briefcase, GitBranch, Copy, Check, Shuffle } from 'lucide-react'
import { useInviteUser } from '@/lib/hooks/useUsers'
import { usePipelines } from '@/lib/hooks/usePipelines'
import { toast } from '@/lib/hooks/use-toast'
import { VERIFIED_EMAIL_DOMAIN, VERIFIED_EMAIL_DOMAINS_LABEL, isVerifiedDomainEmail } from '@/lib/config/email-domain'

interface InviteUserModalProps {
  isOpen: boolean
  onClose: () => void
}

export function InviteUserModal({ isOpen, onClose }: InviteUserModalProps) {
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    role: 'recruiter',
    title: '',
    pipelineIds: [] as string[],
    // Off unless the admin turns it on: being added to the CRM must not, on
    // its own, start handing someone leads.
    inRecruiterPool: false,
  })

  // After a successful invite, the API returns an action link the admin can
  // share manually. We surface it here instead of closing the modal so the
  // admin has a chance to copy it.
  const [inviteLink, setInviteLink] = useState<string | null>(null)
  const [linkCopied, setLinkCopied] = useState(false)
  // Whether the invite email was actually delivered via Resend. Drives the
  // post-invite copy ("emailed + backup link" vs "share this link").
  const [emailSent, setEmailSent] = useState(false)

  const inviteUser = useInviteUser()
  const { data: pipelines = [] } = usePipelines()

  // Reset form (and any previously shown link) when modal opens
  useEffect(() => {
    if (isOpen) {
      setFormData({
        fullName: '',
        email: '',
        role: 'recruiter',
        title: '',
        pipelineIds: [],
        inRecruiterPool: false,
      })
      setInviteLink(null)
      setLinkCopied(false)
      setEmailSent(false)
    }
  }, [isOpen])

  const copyLink = async () => {
    if (!inviteLink) return
    try {
      await navigator.clipboard.writeText(inviteLink)
      setLinkCopied(true)
      setTimeout(() => setLinkCopied(false), 2000)
    } catch {
      // Clipboard access can fail (e.g. insecure context) — fall back silently.
    }
  }

  const handleChange = (field: string, value: string | string[] | boolean) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
  }

  const handlePipelineToggle = (pipelineId: string) => {
    setFormData((prev) => ({
      ...prev,
      pipelineIds: prev.pipelineIds.includes(pipelineId)
        ? prev.pipelineIds.filter((id) => id !== pipelineId)
        : [...prev.pipelineIds, pipelineId],
    }))
  }

  const handleSubmit = async () => {
    if (!formData.fullName || !formData.email) return

    try {
      const result = await inviteUser.mutateAsync({
        email: formData.email,
        fullName: formData.fullName,
        role: formData.role,
        title: formData.title || undefined,
        pipelineIds: formData.pipelineIds.length > 0 ? formData.pipelineIds : undefined,
        inRecruiterPool: formData.inRecruiterPool,
      })

      const link = (result as { invite_link?: string | null })?.invite_link ?? null
      const emailSent = (result as { email_sent?: boolean })?.email_sent ?? false
      setEmailSent(emailSent)
      if (link) {
        // Show link in the modal for the admin to copy. No auto-close.
        setInviteLink(link)
        toast({
          title: emailSent ? 'Invite emailed' : 'Invite created',
          description: emailSent
            ? `An email was sent to ${formData.email}. You can also copy the backup link below.`
            : `Copy the link below and share it with ${formData.email}.`,
        })
      } else {
        // Fallback: link generation failed or env not configured. Close modal.
        toast({
          title: 'Invite recorded',
          description: 'The invite was created but no shareable link was returned. Check server config.',
        })
        onClose()
      }
    } catch (error) {
      console.error('Failed to invite user:', error)
      toast({
        title: 'Failed to create invite',
        description: error instanceof Error ? error.message : 'An unexpected error occurred',
        variant: 'destructive',
      })
    }
  }

  const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)
  // Team members must be on the verified sending domain (see lib/config/email-domain).
  const isVerifiedDomain = isVerifiedDomainEmail(formData.email)
  const wrongDomain = !!formData.email && isValidEmail && !isVerifiedDomain
  const isValid = !!formData.fullName && !!formData.email && isValidEmail && isVerifiedDomain

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="font-oswald text-xl font-bold uppercase text-gray-900 dark:text-white">
            {inviteLink ? 'Invite Created' : 'Invite User'}
          </DialogTitle>
          <DialogDescription>
            {inviteLink
              ? emailSent
                ? 'We emailed the setup link to the new team member. The link below is a backup you can share too.'
                : 'Share the link below with the new team member to finish setup.'
              : 'Create an invite for a new team member. We’ll email them a setup link and show you a backup link to share.'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto max-h-[calc(90vh-200px)] pr-2">
          {/* Post-invite: show the action link the admin needs to share. */}
          {inviteLink && (
            <div className="space-y-3 py-4">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40 p-4 space-y-3">
                <p className="text-sm font-medium text-emerald-900 dark:text-emerald-200">
                  {emailSent
                    ? 'Invite emailed to the user. This is a backup link — copy it if you also want to share it directly.'
                    : 'Invite ready. Copy this link and send it to the user — they’ll set their password and join.'}
                </p>
                <div className="flex items-stretch gap-2">
                  <Input
                    readOnly
                    value={inviteLink}
                    onFocus={(e) => e.currentTarget.select()}
                    className="font-mono text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={copyLink}
                    className="shrink-0"
                  >
                    {linkCopied ? (
                      <>
                        <Check className="h-4 w-4 mr-1" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 mr-1" /> Copy
                      </>
                    )}
                  </Button>
                </div>
                <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
                  {emailSent
                    ? 'This link is single-use. You can also share it via WhatsApp, Slack, or any channel.'
                    : 'This link is single-use. The email could not be sent automatically — share it via WhatsApp, Slack, or whichever channel works.'}
                </p>
              </div>
            </div>
          )}

          <div className={`space-y-6 py-4 ${inviteLink ? 'hidden' : ''}`}>
            {/* Basic Details */}
            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase border-b border-slate-200 dark:border-slate-700 pb-2">
                User Details
              </h3>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Full Name <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    value={formData.fullName}
                    onChange={(e) => handleChange('fullName', e.target.value)}
                    placeholder="John Smith"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Email <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    type="email"
                    value={formData.email}
                    onChange={(e) => handleChange('email', e.target.value)}
                    placeholder={`john@${VERIFIED_EMAIL_DOMAIN}`}
                    className={wrongDomain ? 'border-red-500 focus-visible:ring-red-500' : ''}
                  />
                  {formData.email && !isValidEmail ? (
                    <p className="text-xs text-red-500">Please enter a valid email address.</p>
                  ) : wrongDomain ? (
                    <p className="text-xs text-red-500">
                      Must be a <span className="font-semibold">{VERIFIED_EMAIL_DOMAINS_LABEL}</span> address.
                      Team emails are sent from these domains, so other addresses can&apos;t send.
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Must be a company <span className="font-medium">{VERIFIED_EMAIL_DOMAINS_LABEL}</span> address.
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-slate-700 dark:text-slate-300">Role</Label>
                <Select value={formData.role} onValueChange={(v) => handleChange('role', v)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="super_admin">Super Admin</SelectItem>
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="recruiter">Recruiter</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-slate-700 dark:text-slate-300 flex items-center gap-2">
                  <Briefcase className="h-4 w-4" />
                  Job Title
                </Label>
                <Input
                  value={formData.title}
                  onChange={(e) => handleChange('title', e.target.value)}
                  placeholder="e.g. Senior Recruiter"
                />
                <p className="text-xs text-muted-foreground">
                  Used in email signatures and profile display
                </p>
              </div>
            </div>

            {/* Recruiter Pool */}
            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase border-b border-slate-200 dark:border-slate-700 pb-2 flex items-center gap-2">
                <Shuffle className="h-4 w-4" />
                Deal Assignment
              </h3>

              <div className="flex items-start justify-between gap-4 p-4 border rounded-lg bg-slate-50 dark:bg-slate-800/50">
                <div>
                  <Label htmlFor="inRecruiterPool-invite" className="cursor-pointer font-medium">
                    Add to recruiter pool
                  </Label>
                  <p className="text-xs text-muted-foreground mt-1">
                    On: they are given new deals automatically from website forms and
                    round-robin, starting once they accept the invite. Off: deals
                    only reach them when someone assigns one by hand.
                  </p>
                </div>
                <Switch
                  id="inRecruiterPool-invite"
                  checked={formData.inRecruiterPool}
                  onCheckedChange={(checked) => handleChange('inRecruiterPool', checked)}
                />
              </div>
            </div>

            {/* Pipeline Assignment */}
            {pipelines.length > 0 && (
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase border-b border-slate-200 dark:border-slate-700 pb-2 flex items-center gap-2">
                  <GitBranch className="h-4 w-4" />
                  Pipeline Assignment
                </h3>
                <p className="text-sm text-muted-foreground">
                  Select pipelines this user will be assigned to. Round-robin only
                  uses them if the user is in the recruiter pool.
                </p>

                <div className="space-y-2 max-h-40 overflow-y-auto border rounded-lg p-3 bg-slate-50 dark:bg-slate-800/50">
                  {pipelines.map((pipeline) => (
                    <div key={pipeline.id} className="flex items-center space-x-3">
                      <Checkbox
                        id={`pipeline-${pipeline.id}`}
                        checked={formData.pipelineIds.includes(pipeline.id)}
                        onCheckedChange={() => handlePipelineToggle(pipeline.id)}
                      />
                      <Label
                        htmlFor={`pipeline-${pipeline.id}`}
                        className="text-sm font-normal cursor-pointer flex-1"
                      >
                        {pipeline.name}
                        {pipeline.programme && (
                          <span className="text-muted-foreground ml-1">
                            ({pipeline.programme.name})
                          </span>
                        )}
                      </Label>
                    </div>
                  ))}
                </div>

                {formData.pipelineIds.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {formData.pipelineIds.map((id) => {
                      const pipeline = pipelines.find((p) => p.id === id)
                      return pipeline ? (
                        <Badge key={id} variant="secondary" className="text-xs">
                          {pipeline.name}
                        </Badge>
                      ) : null
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="gap-3 pt-4 border-t">
          {inviteLink ? (
            <Button onClick={onClose} className="bg-blue-600 hover:bg-blue-700 text-white">
              Done
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button
                onClick={handleSubmit}
                disabled={!isValid || inviteUser.isPending}
                className="bg-blue-600 hover:bg-blue-700 text-white"
              >
                {inviteUser.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Creating...
                  </>
                ) : (
                  <>
                    <Send className="mr-2 h-4 w-4" />
                    Create Invite
                  </>
                )}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
