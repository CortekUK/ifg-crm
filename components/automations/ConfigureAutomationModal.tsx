'use client'

import { useState, useEffect, useMemo } from 'react'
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
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { TemplateSearchSelect } from '@/components/ui/template-search-select'
import { Card, CardContent } from '@/components/ui/card'
import {
  Mail,
  Clock,
  GitBranch,
  Users,
  ArrowRight,
  Zap,
  Plus,
  ChevronRight,
  FileText,
  FileCheck,
  Video,
  MessageSquare,
  ReceiptPoundSterling,
  AlertTriangle,
  PartyPopper,
  Plane,
  Bell,
  CreditCard,
  UserPlus,
  ListPlus,
  Trash2,
  Copy,
  Check,
  CornerUpLeft,
  TrendingUp,
  CircleSlash,
  Repeat,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { FORM_LABELS } from '@/lib/forms/forms-config'
import { usePipelines } from '@/lib/hooks/usePipelines'
import { usePipelineStages } from '@/lib/hooks/usePipelineStages'
import { useTemplates } from '@/lib/hooks/useTemplates'
import { useUsers } from '@/lib/hooks/useUsers'
import { isExcludedDealOwnerEmail } from '@/lib/constants/deal-owners'
import { useLists } from '@/lib/hooks/useLists'
import { useAutomations } from '@/lib/hooks/useAutomations'
import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { usePackages, usePricingSettings } from '@/lib/hooks/useWebsitePricing'
import {
  programmeForPipeline,
  programmeForFormId,
  resolveProgrammePrice,
  withCardFee,
  formatGBP,
} from '@/lib/payments/programme-pricing'
import { ProgrammePriceSummary } from './ProgrammePriceSummary'
import { DynamicListRulesEditor } from './DynamicListRulesEditor'
import { ListMultiSelect } from './ListMultiSelect'
import { toast } from '@/lib/hooks/use-toast'
import {
  AUTOMATION_TEMPLATES,
  type AutomationType,
  type AutomationTemplate,
  type AutomationConfig,
} from '@/lib/types/automations'

interface ConfigureAutomationModalProps {
  isOpen: boolean
  onClose: () => void
  onSave: (data: AutomationFormData) => void
  editingAutomation?: {
    id: string
    name: string
    description: string | null
    automation_type: AutomationType
    pipeline_id: string | null
    trigger_stage_id: string | null
    stop_on_stage_ids: string[]
    config: AutomationConfig | null
  } | null
}

export interface AutomationFormData {
  name: string
  description: string
  automation_type: AutomationType
  pipeline_id: string
  trigger_stage_id: string
  stop_on_stage_ids: string[]
  config: AutomationConfig
}

type Step = 'select_template' | 'configure'

// Pinned to the top of the Create Automation dialog as a "Favorites" group.
// Order here drives display order within the section. These four cover the
// happy path for a new pipeline (form → deal → first-touch sequence →
// follow-up → invoice), so admins don't have to scroll through the
// trigger-specific automations to find them.
const FAVORITE_TEMPLATE_IDS = [
  'deal_creation',
  'initial_contact_3',
  'follow_up_3',
  'invoice_generation',
] as const

export function ConfigureAutomationModal({
  isOpen,
  onClose,
  onSave,
  editingAutomation,
}: ConfigureAutomationModalProps) {
  const [step, setStep] = useState<Step>('select_template')
  const [selectedTemplate, setSelectedTemplate] = useState<AutomationTemplate | null>(null)
  const [formData, setFormData] = useState<AutomationFormData>({
    name: '',
    description: '',
    automation_type: 'initial_contact',
    pipeline_id: '',
    trigger_stage_id: '',
    stop_on_stage_ids: [],
    config: {
      emails: [],
      wait_days: [3, 5, 7],
      exit_on_reply: true,
    },
  })

  // Fetch data
  const { data: pipelines = [] } = usePipelines()
  const { data: stages = [] } = usePipelineStages(formData.pipeline_id ?? null)
  const { data: templates = [] } = useTemplates()
  const { data: users = [] } = useUsers()
  const { data: lists = [] } = useLists()
  const { data: allAutomations = [] } = useAutomations()
  const { data: websitePackages = [] } = usePackages()
  const { data: pricingSettings = [] } = usePricingSettings()

  // What the invoice will ACTUALLY be raised for, worked out the same way the
  // engine works it out at send time, and shown in the editor. The admin used
  // to type an amount here and hope it still matched the website; now they see
  // the published figure and can tell at a glance when nothing resolves.
  const invoiceAmountSource = formData.config.invoice_amount_source || 'programme_deposit'
  const invoiceProgramme = useMemo(
    () => programmeForPipeline(formData.pipeline_id, allAutomations),
    [formData.pipeline_id, allAutomations],
  )
  const invoicePrice = useMemo(() => {
    if (invoiceAmountSource !== 'programme_deposit' && invoiceAmountSource !== 'programme_full') {
      return null
    }
    return resolveProgrammePrice(
      invoiceProgramme,
      invoiceAmountSource === 'programme_deposit' ? 'deposit' : 'full',
      formData.config.invoice_package_key,
      websitePackages,
      pricingSettings,
    )
  }, [
    invoiceAmountSource,
    invoiceProgramme,
    formData.config.invoice_package_key,
    websitePackages,
    pricingSettings,
  ])

  // Deal Creation's value, resolved the same way. Its own form_id names the
  // programme directly, which is more reliable than going via the pipeline —
  // that lookup only works once the form-submission automation is saved.
  const dealValueSource = formData.config.deal_value_source || 'programme_deposit'
  const dealProgramme = useMemo(
    () =>
      programmeForFormId(formData.config.form_id) ??
      programmeForPipeline(formData.pipeline_id, allAutomations),
    [formData.config.form_id, formData.pipeline_id, allAutomations],
  )
  // What the pipeline's Deal Creation automation will put on a new deal. The
  // client's rule: these two are a pair. If Deal Creation is set to the full
  // price, the invoice should bill that, not the deposit — so the editor has
  // to say what the other half is doing rather than leave the admin to guess.
  const dealCreationOnPipeline = useMemo(
    () =>
      allAutomations.find(
        (a) =>
          a.pipeline_id === formData.pipeline_id &&
          a.trigger_type === 'form_submission' &&
          a.is_active &&
          a.id !== editingAutomation?.id,
      ),
    [allAutomations, formData.pipeline_id, editingAutomation?.id],
  )

  const dealCreationValue = useMemo(() => {
    const cfg = dealCreationOnPipeline?.config
    if (!cfg) return null
    const source = cfg.deal_value_source || 'programme_deposit'
    if (source === 'custom') {
      return { amount: Number(cfg.default_deal_value ?? 0) || 0, label: 'a fixed custom amount' }
    }
    const resolved = resolveProgrammePrice(
      programmeForFormId(cfg.form_id) ?? invoiceProgramme,
      source === 'programme_full' ? 'full' : 'deposit',
      cfg.deal_value_package_key,
      websitePackages,
      pricingSettings,
    )
    return {
      amount: resolved.amount,
      label: source === 'programme_full' ? 'the full programme price' : 'the initial deposit',
    }
  }, [dealCreationOnPipeline, invoiceProgramme, websitePackages, pricingSettings])

  // How many deals actually carry the date this automation counts back from.
  //
  // A date-driven automation enrols nobody when the column is empty, and the
  // column IS empty: 0 of 625 deals have a programme start date, 0 have an
  // arrival date, 1 has an interview date. Switching one on and waiting was
  // indistinguishable from it being broken, so the editor says so up front.
  const dateField = formData.config.date_field || 'programme_start_date'
  const { data: datedDealCount } = useQuery({
    queryKey: ['deals-with-date', dateField, formData.pipeline_id],
    enabled: selectedTemplate?.configurable.days_before_date === true,
    queryFn: async () => {
      const supabase = createClient()
      let q = supabase
        .from('deals')
        .select('id', { count: 'exact', head: true })
        .not(dateField, 'is', null)
      if (formData.pipeline_id) q = q.eq('pipeline_id', formData.pipeline_id)
      const { count } = await q
      return count ?? 0
    },
  })

  const dealPrice = useMemo(() => {
    if (dealValueSource === 'custom') return null
    return resolveProgrammePrice(
      dealProgramme,
      dealValueSource === 'programme_full' ? 'full' : 'deposit',
      formData.config.deal_value_package_key,
      websitePackages,
      pricingSettings,
    )
  }, [
    dealValueSource,
    dealProgramme,
    formData.config.deal_value_package_key,
    websitePackages,
    pricingSettings,
  ])
  // Surface form_ids AC has actually fired against us so the recruiter
  // doesn't have to remember the slug. Top 12 most-recent are rendered as
  // one-click chips below the Form ID input.

  // Round-robin candidates for deal_creation: the recruiter pool, chosen per
  // person under Users. This used to be role='recruiter' only, while the
  // server's "nobody ticked" fallback took every recruiter, admin and super
  // admin — so the list here never matched who actually got the leads.
  const recruiters = users.filter(
    (u) => u.in_recruiter_pool && u.is_active && !isExcludedDealOwnerEmail(u.email)
  )

  // The stage a reply should land a player on.
  //
  // "Contact Response" by name first (that is what all three IFG pipelines
  // call it), then the stage typed `contact`. Used to pre-select Goal 1 so a
  // sequence is never built with "stop the emails but leave the deal where it
  // is" by accident — which is what the live Gap Year and Summer Follow Up
  // automations ended up doing. A player wrote back, the emails stopped, the
  // card never moved, and nothing told the recruiter they had replied.
  const replyStage = useMemo(
    () =>
      stages.find((s) => s.name.trim().toLowerCase() === 'contact response') ??
      stages.find((s) => s.stage_type === 'contact') ??
      null,
    [stages],
  )

  /**
   * Can a reply ACTUALLY move the card to the reply stage from here?
   *
   * Since the QA-30 fix a reply only ever moves a deal FORWARD, so a reply
   * exit pointing at an earlier stage is silently impossible. Contact Response
   * sits at position 3 and Follow Up at 5, which means every Follow Up
   * automation was defaulted to a destination it could never reach: the
   * editor warned "Pick Contact Response unless you mean this", the configurer
   * picked it, and nothing happened. QA saw it live — the UNIVERSITY FOLLOW UP
   * MAP has Contact Response set, two players replied on 5 Oct, and neither
   * card moved.
   *
   * Decided on stage ORDER rather than on the template, so it stays right for
   * any pipeline layout and any future template.
   */
  const replyStageReachable = useMemo(() => {
    if (!replyStage) return false
    const trigger = stages.find((st) => st.id === formData.trigger_stage_id)
    // No trigger stage chosen yet: assume reachable so the field defaults the
    // helpful way for the common case (a sequence early in the pipeline).
    if (!trigger) return true
    return replyStage.display_order > trigger.display_order
  }, [replyStage, stages, formData.trigger_stage_id])

  // Other live automations already triggering on the chosen stage.
  //
  // Nothing used to say a word about this. Initial Contact is described as
  // triggering on "enters stage" and Follow Up on "stage change", which reads
  // as two different things, but the engine treats them identically — so
  // pointing both at one stage means a player landing there is enrolled in
  // both and receives three emails from each. Six emails, no warning, and the
  // configurer has no way to know another automation is already there.
  const stageClashes = useMemo(() => {
    if (!formData.trigger_stage_id) return []
    return allAutomations.filter(
      (a) =>
        a.trigger_stage_id === formData.trigger_stage_id &&
        a.id !== editingAutomation?.id &&
        a.is_active,
    )
  }, [allAutomations, formData.trigger_stage_id, editingAutomation])

  // The same question for a form-triggered automation: is another automation
  // already listening to this form?
  //
  // Pointing List Assignment and Deal Creation at one form is legitimate and
  // they cooperate correctly — QA confirmed the lists are added and the deal
  // is not duplicated. But nothing said they were both there, so a configurer
  // had no way to know what else fires on a submission, or to spot the case
  // that is NOT fine: two automations of the same kind on one form.
  const formClashes = useMemo(() => {
    const formId = formData.config.form_id
    if (!formId) return []
    return allAutomations.filter(
      (a) =>
        a.trigger_type === 'form_submission' &&
        (a.config as { form_id?: string } | null)?.form_id === formId &&
        a.id !== editingAutomation?.id &&
        a.is_active,
    )
  }, [allAutomations, formData.config.form_id, editingAutomation])

  // What Goal 1 is actually set to, with the default applied.
  //
  // Derived rather than written into state by an effect, so opening the modal
  // never mutates anything. `undefined` means "the configurer has not touched
  // this field", and only then does the default apply — and only for a NEW
  // automation. An existing one keeps exactly what it was configured with;
  // silently re-pointing a live sequence's destination on open would be worse
  // than the gap this closes. Explicitly choosing "Don't move the deal" stores
  // null, which is respected.
  // ...and only when the reply stage is actually reachable. Defaulting a Follow
  // Up automation to Contact Response wrote a destination that could never be
  // applied, which reads on screen as "this is handled" (QA-19 Issue 1).
  const effectiveExitStageId =
    formData.config.exit_to_stage_id === undefined && !editingAutomation
      ? (replyStageReachable ? replyStage?.id ?? null : null)
      : formData.config.exit_to_stage_id ?? null

  // Reset form when modal opens/closes
  useEffect(() => {
    if (isOpen) {
      if (editingAutomation) {
        // Editing existing automation
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setStep('configure')
        const template = AUTOMATION_TEMPLATES.find(
          (t) => t.type === editingAutomation.automation_type
        )
        setSelectedTemplate(template || null)
        setFormData({
          name: editingAutomation.name,
          description: editingAutomation.description || '',
          automation_type: editingAutomation.automation_type,
          pipeline_id: editingAutomation.pipeline_id || '',
          trigger_stage_id: editingAutomation.trigger_stage_id || '',
          stop_on_stage_ids: editingAutomation.stop_on_stage_ids || [],
          config: editingAutomation.config || {
            emails: [],
            wait_days: [3, 5, 7],
            exit_on_reply: true,
          },
        })
      } else {
        // Creating new automation
        setStep('select_template')
        setSelectedTemplate(null)
        setFormData({
          name: '',
          description: '',
          automation_type: 'initial_contact',
          pipeline_id: '',
          trigger_stage_id: '',
          stop_on_stage_ids: [],
          config: {
            emails: [],
            wait_days: [3, 5, 7],
            exit_on_reply: true,
          },
        })
      }
    }
  }, [isOpen, editingAutomation])

  const handleTemplateSelect = (template: AutomationTemplate) => {
    setSelectedTemplate(template)
    setFormData((prev) => ({
      ...prev,
      name: '',
      description: template.description,
      automation_type: template.type,
      config: {
        ...prev.config,
        wait_days: template.default_steps
          .filter((s) => s.step_type === 'wait')
          .map((s) => s.delay_days || 3),
        round_robin_users: template.configurable.round_robin ? [] : undefined,
        // meeting_scheduler manages its own completion (enrollment ends
        // when the booked meeting is over). Replies to reminders are
        // expected, so don't bail on the first one.
        exit_on_reply: template.type === 'meeting_scheduler' ? false : prev.config.exit_on_reply,
      },
    }))
    setStep('configure')
  }

  const handleSave = () => {
    /**
     * Save what the form is showing.
     *
     * Every control below renders a default when its setting has no value —
     * "Stop on payment" draws itself ticked, Amount Source reads "Programme
     * deposit", Invoice Type reads "Deposit". None of those defaults were
     * written to the saved config unless the person actually clicked the
     * control, and the engine treats a missing setting as off/unset. The
     * screen and the database disagreed, silently:
     *
     *   - stop_on_payment unsaved → the engine reads it as OFF, so players who
     *     have paid keep getting chased. Both live invoice automations were in
     *     this state, one with 8 real players enrolled.
     *   - invoice_amount_source unsaved → the engine's switch falls through to
     *     `default: amount = dealValue`, so the invoice is raised for the full
     *     deal value (£12,000 on a University deal) or £0 when the deal has
     *     none — instead of the deposit the dropdown was displaying.
     *   - create_portal_account / date_field unsaved → the step simply never
     *     does the thing the form said it would.
     *
     * exit_to_stage_id already did this. The rule is now applied to every
     * control that shows a default, gated on the same condition that decides
     * whether the control is rendered at all.
     */
    const config = { ...formData.config, exit_to_stage_id: effectiveExitStageId }

    if (selectedTemplate?.type === 'invoice_generation') {
      config.invoice_amount_source = invoiceAmountSource
      config.invoice_type = config.invoice_type || 'deposit'
    }
    if (selectedTemplate?.type === 'deal_creation') {
      config.deal_value_source = dealValueSource
    }
    if (selectedTemplate?.configurable.stop_on_payment) {
      config.stop_on_payment = config.stop_on_payment ?? true
    }
    if (selectedTemplate?.configurable.create_portal_account) {
      config.create_portal_account = config.create_portal_account ?? true
    }
    if (selectedTemplate?.configurable.days_before_date) {
      config.date_field = config.date_field || 'programme_start_date'
      // "Days Before" decides how far ahead of the date the first reminder
      // goes, and every later one is derived from it. Left unsaved, the
      // compiled sequence collapsed onto the date itself — so the template
      // that promises "30, 14 and 7 days before" sent everything on the day.
      // Same rule as the other controls above: what the form shows is what
      // gets saved.
      config.days_before = config.days_before ?? 30
    }
    if (config.dormant_reminder_enabled) {
      config.dormant_reminder_interval_days = config.dormant_reminder_interval_days ?? 14
    }

    onSave({ ...formData, config })
    onClose()
  }

  const getTemplateIcon = (type: AutomationType) => {
    switch (type) {
      case 'deal_creation':
        return <Plus className="h-5 w-5" />
      case 'initial_contact':
        return <Mail className="h-5 w-5" />
      case 'follow_up':
        return <ArrowRight className="h-5 w-5" />
      case 'application_received':
        return <FileCheck className="h-5 w-5" />
      case 'interview_reminder':
        return <Video className="h-5 w-5" />
      case 'meeting_scheduler':
        return <Video className="h-5 w-5" />
      case 'post_interview':
        return <MessageSquare className="h-5 w-5" />
      case 'deposit_invoice':
        return <ReceiptPoundSterling className="h-5 w-5" />
      case 'payment_overdue':
        return <AlertTriangle className="h-5 w-5" />
      case 'welcome_sequence':
        return <PartyPopper className="h-5 w-5" />
      case 'pre_departure':
        return <Plane className="h-5 w-5" />
      case 'list_assignment':
        return <ListPlus className="h-5 w-5" />
      default:
        return <Zap className="h-5 w-5" />
    }
  }

  const getTemplateColor = (type: AutomationType) => {
    switch (type) {
      case 'deal_creation':
        return 'bg-green-100 dark:bg-green-900/50 text-green-600 dark:text-green-400'
      case 'initial_contact':
        return 'bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-400'
      case 'follow_up':
        return 'bg-purple-100 dark:bg-purple-900/50 text-purple-600 dark:text-purple-400'
      case 'application_received':
        return 'bg-cyan-100 dark:bg-cyan-900/50 text-cyan-600 dark:text-cyan-400'
      case 'interview_reminder':
        return 'bg-indigo-100 dark:bg-indigo-900/50 text-indigo-600 dark:text-indigo-400'
      case 'meeting_scheduler':
        return 'bg-indigo-100 dark:bg-indigo-900/50 text-indigo-600 dark:text-indigo-400'
      case 'post_interview':
        return 'bg-teal-100 dark:bg-teal-900/50 text-teal-600 dark:text-teal-400'
      case 'deposit_invoice':
        return 'bg-amber-100 dark:bg-amber-900/50 text-amber-600 dark:text-amber-400'
      case 'payment_overdue':
        return 'bg-red-100 dark:bg-red-900/50 text-red-600 dark:text-red-400'
      case 'welcome_sequence':
        return 'bg-pink-100 dark:bg-pink-900/50 text-pink-600 dark:text-pink-400'
      case 'pre_departure':
        return 'bg-sky-100 dark:bg-sky-900/50 text-sky-600 dark:text-sky-400'
      case 'list_assignment':
        return 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-600 dark:text-emerald-400'
      default:
        return 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
    }
  }

  const updateWaitDays = (index: number, days: number) => {
    const newWaitDays = [...(formData.config.wait_days || [])]
    newWaitDays[index] = days
    setFormData((prev) => ({
      ...prev,
      config: { ...prev.config, wait_days: newWaitDays },
    }))
  }

  const updateEmailTemplate = (stepIndex: number, templateId: string) => {
    const newEmails = [...(formData.config.emails || [])]
    const existingIndex = newEmails.findIndex((e) => e.step === stepIndex)
    if (existingIndex >= 0) {
      newEmails[existingIndex] = { ...newEmails[existingIndex], template_id: templateId }
    } else {
      newEmails.push({ step: stepIndex, template_id: templateId })
    }
    setFormData((prev) => ({
      ...prev,
      config: { ...prev.config, emails: newEmails },
    }))
  }

  const toggleRoundRobinUser = (userId: string) => {
    const current = formData.config.round_robin_users || []
    const newUsers = current.includes(userId)
      ? current.filter((id) => id !== userId)
      : [...current, userId]
    setFormData((prev) => ({
      ...prev,
      config: { ...prev.config, round_robin_users: newUsers },
    }))
  }

  const toggleExitStage = (stageId: string) => {
    const current = formData.stop_on_stage_ids || []
    const newStages = current.includes(stageId)
      ? current.filter((id) => id !== stageId)
      : [...current, stageId]
    setFormData((prev) => ({
      ...prev,
      stop_on_stage_ids: newStages,
    }))
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh]">
        {step === 'select_template' ? (
          <>
            <DialogHeader>
              <DialogTitle className="font-oswald text-xl uppercase">
                Create Automation
              </DialogTitle>
              <DialogDescription>
                Select a pre-built automation template to get started
              </DialogDescription>
            </DialogHeader>

            <ScrollArea className="max-h-[60vh] pr-4">
              {(() => {
                const favoriteTemplates = FAVORITE_TEMPLATE_IDS
                  .map((id) => AUTOMATION_TEMPLATES.find((t) => t.id === id))
                  .filter((t): t is AutomationTemplate => Boolean(t))
                const otherTemplates = AUTOMATION_TEMPLATES.filter(
                  (t) => !(FAVORITE_TEMPLATE_IDS as readonly string[]).includes(t.id),
                )

                const renderCard = (template: AutomationTemplate) => (
                  <Card
                    key={template.id}
                    className="cursor-pointer transition-all hover:border-blue-300 hover:shadow-md dark:hover:border-blue-600"
                    onClick={() => handleTemplateSelect(template)}
                  >
                    <CardContent className="p-4">
                      <div className="flex items-start gap-4">
                        <div className={cn('p-2 rounded-lg', getTemplateColor(template.type))}>
                          {getTemplateIcon(template.type)}
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center justify-between">
                            <h3 className="font-semibold text-gray-900 dark:text-white">{template.name}</h3>
                            <ChevronRight className="h-4 w-4 text-gray-400" />
                          </div>
                          <p className="text-sm text-muted-foreground mt-1">
                            {template.description}
                          </p>
                          <div className="flex flex-wrap gap-2 mt-2">
                            {template.default_steps
                              .filter((s) => s.step_type === 'send_email')
                              .length > 0 && (
                              <Badge variant="secondary" className="text-xs">
                                <Mail className="h-3 w-3 mr-1" />
                                {template.default_steps.filter((s) => s.step_type === 'send_email').length} email{template.default_steps.filter((s) => s.step_type === 'send_email').length !== 1 ? 's' : ''}
                              </Badge>
                            )}
                            {template.configurable.round_robin && (
                              <Badge variant="secondary" className="text-xs">
                                <Users className="h-3 w-3 mr-1" />
                                Round-robin
                              </Badge>
                            )}
                            {template.configurable.exit_stages && (
                              <Badge variant="secondary" className="text-xs">
                                <GitBranch className="h-3 w-3 mr-1" />
                                Exit conditions
                              </Badge>
                            )}
                            {template.configurable.stop_on_payment && (
                              <Badge variant="secondary" className="text-xs">
                                <CreditCard className="h-3 w-3 mr-1" />
                                Stops on payment
                              </Badge>
                            )}
                            {template.configurable.notify_parent && (
                              <Badge variant="secondary" className="text-xs">
                                <Bell className="h-3 w-3 mr-1" />
                                Parent notification
                              </Badge>
                            )}
                            {template.configurable.create_portal_account && (
                              <Badge variant="secondary" className="text-xs">
                                <UserPlus className="h-3 w-3 mr-1" />
                                Portal account
                              </Badge>
                            )}
                            {template.trigger_type === 'time_before_date' && (
                              <Badge variant="secondary" className="text-xs">
                                <Clock className="h-3 w-3 mr-1" />
                                Time-based
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )

                return (
                  <div className="py-4 space-y-6">
                    {favoriteTemplates.length > 0 && (
                      <div className="space-y-3">
                        <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase">
                          Favorites
                        </h3>
                        <div className="grid gap-3">
                          {favoriteTemplates.map(renderCard)}
                        </div>
                      </div>
                    )}

                    {otherTemplates.length > 0 && (
                      <div className="space-y-3">
                        <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase">
                          All Templates
                        </h3>
                        <div className="grid gap-3">
                          {otherTemplates.map(renderCard)}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })()}
            </ScrollArea>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="font-oswald text-xl uppercase">
                {editingAutomation ? 'Edit Automation' : 'Configure Automation'}
              </DialogTitle>
              <DialogDescription>
                {selectedTemplate?.name || 'Custom Automation'}
              </DialogDescription>
            </DialogHeader>

            <ScrollArea className="max-h-[60vh] pr-4">
              <div className="space-y-6 py-4">
                {/* Basic Info */}
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="name">Automation Name *</Label>
                    <Input
                      id="name"
                      placeholder={`e.g., UK GAP 2026 - ${selectedTemplate?.name || 'Automation'}`}
                      value={formData.name}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, name: e.target.value }))
                      }
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="description">Description</Label>
                    <Textarea
                      id="description"
                      placeholder="Describe what this automation does..."
                      value={formData.description}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, description: e.target.value }))
                      }
                      rows={2}
                    />
                  </div>
                </div>

                <Separator />

                {/* Pipeline & Trigger (hidden for list_assignment) */}
                {selectedTemplate?.type !== 'list_assignment' && (
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase">
                    {selectedTemplate?.type === 'deal_creation' ? 'Pipeline Settings' : 'Trigger Settings'}
                  </h3>

                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label>Pipeline *</Label>
                      <Select
                        value={formData.pipeline_id}
                        onValueChange={(value) =>
                          setFormData((prev) => ({
                            ...prev,
                            pipeline_id: value,
                            trigger_stage_id: '',
                            stop_on_stage_ids: [],
                            config: {
                              ...prev.config,
                              initial_stage_id: '', // Reset initial stage when pipeline changes
                            },
                          }))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select pipeline" />
                        </SelectTrigger>
                        <SelectContent>
                          {pipelines.map((pipeline) => (
                            <SelectItem key={pipeline.id} value={pipeline.id}>
                              {pipeline.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {selectedTemplate?.type === 'deal_creation' && (
                        <p className="text-xs text-muted-foreground">
                          New deals will be created in this pipeline
                        </p>
                      )}
                    </div>

                    {selectedTemplate?.type === 'deal_creation' ? (
                      <>
                        <div className="space-y-2">
                          <Label>Initial Stage</Label>
                          <Select
                            value={formData.config.initial_stage_id || ''}
                            onValueChange={(value) =>
                              setFormData((prev) => ({
                                ...prev,
                                config: { ...prev.config, initial_stage_id: value },
                              }))
                            }
                            disabled={!formData.pipeline_id}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="First stage (default)" />
                            </SelectTrigger>
                            <SelectContent>
                              {stages.map((stage) => (
                                <SelectItem key={stage.id} value={stage.id}>
                                  {stage.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <p className="text-xs text-muted-foreground">
                            New deals will start in this stage (defaults to first stage)
                          </p>
                        </div>

                        {/* Deal value, from the published price rather than a
                            number typed here. This is the first half of the
                            pair: whatever a deal is created at is what the
                            Invoice Generation automation can then bill, by
                            choosing "Deal value" as its own amount source. Set
                            the full price here and the invoice follows. */}
                        <div className="space-y-2">
                          <Label>Default Deal Value</Label>
                          <Select
                            value={dealValueSource}
                            onValueChange={(value) =>
                              setFormData((prev) => ({
                                ...prev,
                                config: {
                                  ...prev.config,
                                  deal_value_source: value as
                                    | 'programme_deposit'
                                    | 'programme_full'
                                    | 'custom',
                                  // A package chosen for one price does not
                                  // carry over to another.
                                  deal_value_package_key: undefined,
                                },
                              }))
                            }
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="programme_deposit">
                                Initial deposit (recommended)
                              </SelectItem>
                              <SelectItem value="programme_full">
                                Full programme price
                              </SelectItem>
                              <SelectItem value="custom">Fixed custom amount</SelectItem>
                            </SelectContent>
                          </Select>
                          <p className="text-xs text-muted-foreground">
                            What each new deal is created with. A recruiter can still
                            override it on the deal itself.
                          </p>
                        </div>

                        {dealPrice && (
                          <ProgrammePriceSummary
                            price={dealPrice}
                            packageKey={formData.config.deal_value_package_key}
                            onPackageKeyChange={(key) =>
                              setFormData((prev) => ({
                                ...prev,
                                config: { ...prev.config, deal_value_package_key: key },
                              }))
                            }
                            fallbackLabel="new deals fall back to the fixed amount below."
                          />
                        )}

                        {(dealValueSource === 'custom' ||
                          (dealPrice !== null && dealPrice.amount === null)) && (
                          <div className="space-y-2">
                            <Label>
                              {dealValueSource === 'custom'
                                ? 'Custom Amount (£)'
                                : 'Fallback Amount (£)'}
                            </Label>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              placeholder="0"
                              value={formData.config.default_deal_value ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value
                                setFormData((prev) => ({
                                  ...prev,
                                  config: {
                                    ...prev.config,
                                    default_deal_value:
                                      raw === '' ? undefined : Number(raw),
                                  },
                                }))
                              }}
                            />
                            <p className="text-xs text-muted-foreground">
                              {dealValueSource === 'custom'
                                ? 'Used for every new deal. Leave blank for £0.'
                                : 'Used only while the published price above cannot be resolved.'}
                            </p>
                          </div>
                        )}

                        {/* No email selector here. First-touch sends are
                            owned by the separate Initial Contact
                            automation (enters_stage → Initial Lead) so we
                            don't duplicate the responsibility — the
                            sequence + reply-driven exit + no-reply
                            fallback all live there. The hint below points
                            the recruiter to that flow. */}
                        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 p-3 text-xs text-muted-foreground">
                          This automation only creates the deal. To send a
                          first-touch email, add an{' '}
                          <span className="font-medium text-slate-700 dark:text-slate-200">
                            Initial Contact
                          </span>{' '}
                          automation on the same pipeline triggered by
                          deals entering the initial stage — it handles the
                          email sequence, reply-driven exit to Contact
                          Response, and the no-reply fallback stage.
                        </div>
                      </>
                    ) : selectedTemplate?.trigger_type === 'time_before_date' ? (
                      // Pre-Departure is driven by a DATE on the deal, not by a
                      // stage. The field was marked required and then ignored:
                      // the daily date job enrols every deal in the pipeline
                      // whose date falls in the window, whatever stage it is in.
                      // So a configurer had to pick a stage that changed
                      // nothing, and would reasonably expect it to scope the
                      // automation (QA-27 Issue 2).
                      <div className="space-y-2">
                        <Label>Trigger</Label>
                        <p className="text-sm text-muted-foreground bg-muted/50 rounded-md p-3">
                          Fires on the date set on the deal, for every deal in this pipeline that
                          has one. No stage selection needed — the date below is what decides who
                          is enrolled and when.
                        </p>
                      </div>
                    ) : selectedTemplate?.trigger_type === 'invoice_created' ||
                       selectedTemplate?.trigger_type === 'invoice_overdue' ||
                       selectedTemplate?.trigger_type === 'payment_received' ? (
                      <div className="space-y-2">
                        <Label>Trigger</Label>
                        <p className="text-sm text-muted-foreground bg-muted/50 rounded-md p-3">
                          Fires automatically when{' '}
                          {selectedTemplate.trigger_type === 'invoice_created'
                            ? 'an invoice is sent'
                            : selectedTemplate.trigger_type === 'invoice_overdue'
                            ? 'an invoice goes overdue'
                            : 'a payment is received'}{' '}
                          for a deal in this pipeline. No stage selection needed.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <Label>
                          {selectedTemplate?.trigger_type === 'enters_stage'
                            ? 'When deal enters stage'
                            : selectedTemplate?.trigger_type === 'stage_change'
                            ? 'When deal moves to stage'
                            : 'Trigger Stage'}{' '}
                          *
                        </Label>
                        <Select
                          value={formData.trigger_stage_id}
                          onValueChange={(value) =>
                            setFormData((prev) => ({ ...prev, trigger_stage_id: value }))
                          }
                          disabled={!formData.pipeline_id}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select stage" />
                          </SelectTrigger>
                          <SelectContent>
                            {stages.map((stage) => (
                              <SelectItem key={stage.id} value={stage.id}>
                                {stage.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        {stageClashes.length > 0 && (
                          <p className="text-xs text-amber-700 dark:text-amber-400 flex items-start gap-1.5">
                            <AlertTriangle className="h-3.5 w-3.5 mt-[1px] shrink-0" />
                            <span>
                              {stageClashes.length === 1
                                ? `"${stageClashes[0].name}" already runs on this stage.`
                                : `${stageClashes.length} automations already run on this stage: ${stageClashes
                                    .map((a) => `"${a.name}"`)
                                    .join(', ')}.`}{' '}
                              A player landing here will be enrolled in both and receive both sets
                              of emails.
                            </span>
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                )}

                {/* Form Configuration (for deal creation and list assignment) */}
                {(selectedTemplate?.type === 'deal_creation' || selectedTemplate?.type === 'list_assignment') && (
                  <>
                    <Separator />
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase flex items-center gap-2">
                        <FileText className="h-4 w-4" />
                        Form Integration
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        Configure the form webhook to create deals from submissions
                      </p>

                      <div className="space-y-2">
                        <Label>
                          Website Form <span className="text-red-500">*</span>
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          Which website form should trigger this automation?
                        </p>
                        <div className="flex flex-wrap gap-2 pt-1">
                          {Object.entries(FORM_LABELS).map(([id, label]) => {
                            const active = formData.config.form_id === id
                            return (
                              <button
                                key={id}
                                type="button"
                                onClick={() =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    config: { ...prev.config, form_id: id },
                                  }))
                                }
                                className={cn(
                                  'inline-flex flex-col items-start rounded-lg border px-3 py-2 text-left transition',
                                  active
                                    ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-500 dark:border-blue-500 dark:bg-blue-950/40'
                                    : 'border-slate-200 bg-slate-50 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700',
                                )}
                              >
                                <span className="text-sm font-medium text-foreground">{label}</span>
                                <code className="font-mono text-[11px] text-muted-foreground">{id}</code>
                              </button>
                            )
                          })}
                        </div>

                        {formClashes.length > 0 && (
                          <p className="text-xs text-amber-700 dark:text-amber-400 flex items-start gap-1.5">
                            <AlertTriangle className="h-3.5 w-3.5 mt-[1px] shrink-0" />
                            <span>
                              {formClashes.length === 1
                                ? `"${formClashes[0].name}" also runs on this form.`
                                : `${formClashes.length} other automations also run on this form: ${formClashes
                                    .map((a) => `"${a.name}"`)
                                    .join(', ')}.`}{' '}
                              Every submission will trigger all of them.
                            </span>
                          </p>
                        )}
                      </div>

                    </div>
                  </>
                )}

                {/* List Assignment (for deal_creation and list_assignment) */}
                {(selectedTemplate?.type === 'deal_creation' || selectedTemplate?.type === 'list_assignment') && (
                  <>
                    <Separator />
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase flex items-center gap-2">
                        <ListPlus className="h-4 w-4" />
                        List Assignment
                      </h3>

                      {/* Static Lists — searchable, grouped multi-select.
                          Replaces the old 2-column checkbox grid that
                          collapsed under its own scroll once the lists
                          table grew past a handful of rows (especially
                          with the per-pipeline mirror lists). */}
                      <div className="space-y-2">
                        <Label>Static Lists</Label>
                        <p className="text-xs text-muted-foreground">
                          Contacts will always be added to these lists
                        </p>
                        <ListMultiSelect
                          lists={lists}
                          selectedIds={formData.config.static_list_ids || []}
                          onChange={(ids) =>
                            setFormData((prev) => ({
                              ...prev,
                              config: { ...prev.config, static_list_ids: ids },
                            }))
                          }
                        />
                      </div>

                      {/* Dynamic List Rules — grouped by field, value picker
                          auto-populated from real form-submission data. The
                          flat array shape is preserved by the editor; we
                          only render the groups. */}
                      <DynamicListRulesEditor
                        formId={formData.config.form_id}
                        rules={formData.config.dynamic_list_rules || []}
                        lists={lists.map((l) => ({ id: l.id, name: l.name }))}
                        onChange={(rules) =>
                          setFormData((prev) => ({
                            ...prev,
                            config: { ...prev.config, dynamic_list_rules: rules },
                          }))
                        }
                      />
                    </div>
                  </>
                )}

                {/* Round Robin (for deal creation) */}
                {selectedTemplate?.configurable.round_robin && (
                  <>
                    <Separator />
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase flex items-center gap-2">
                        <Users className="h-4 w-4" />
                        Deal Owner Assignment
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        Select recruiters to include in round-robin assignment.
                        Leave everyone unchecked to round-robin across everyone
                        in the recruiter pool. Who is in the pool is set per
                        person under Users.
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {recruiters.map((user) => (
                          <div
                            key={user.id}
                            className="flex items-center space-x-2 p-2 rounded-lg border hover:bg-gray-50 dark:hover:bg-slate-800"
                          >
                            <Checkbox
                              id={`user-${user.id}`}
                              checked={formData.config.round_robin_users?.includes(user.id)}
                              onCheckedChange={() => toggleRoundRobinUser(user.id)}
                            />
                            <label
                              htmlFor={`user-${user.id}`}
                              className="text-sm font-medium cursor-pointer flex-1"
                            >
                              {user.full_name || user.email}
                            </label>
                          </div>
                        ))}
                      </div>
                      {formData.config.round_robin_users && formData.config.round_robin_users.length > 0 && (
                        <p className="text-xs text-muted-foreground">
                          {formData.config.round_robin_users.length} recruiter{formData.config.round_robin_users.length !== 1 ? 's' : ''} selected for round-robin assignment
                        </p>
                      )}
                    </div>
                  </>
                )}

                {/* Meeting Scheduler — replaces the generic Workflow Steps
                    section because the shape (1 schedule email + N reminders
                    relative to a future deal date) doesn't fit the
                    emails+wait_days[] config used elsewhere. */}
                {selectedTemplate?.type === 'meeting_scheduler' && (
                  <>
                    <Separator />
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase">
                        Meeting Flow
                      </h3>

                      {/* What this template depends on, said up front. A
                          recruiter could set the whole thing up without being
                          told the reminders have nothing to count back from
                          until a meeting date exists, and then wonder why no
                          reminder ever arrived. */}
                      <div className="rounded-lg border border-amber-200 dark:border-amber-900/40 bg-amber-50/50 dark:bg-amber-950/20 p-3 flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                        <div className="text-xs text-amber-900 dark:text-amber-200 space-y-1">
                          <p className="font-medium">The reminders need a meeting date to exist.</p>
                          <p>
                            They count backwards from the deal&apos;s interview date, which is
                            filled in when the player books through Calendly — so the owner needs
                            a connected Calendly account with booking sync — or set by hand on the
                            deal card. Until there is a date, the booking email goes out and the
                            player simply waits; no reminder is sent.
                          </p>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label>Schedule meeting email *</Label>
                        <TemplateSearchSelect
                          templates={templates}
                          value={formData.config.schedule_email_template_id || ''}
                          onValueChange={(value) =>
                            setFormData((prev) => ({
                              ...prev,
                              config: { ...prev.config, schedule_email_template_id: value },
                            }))
                          }
                          placeholder="Select template that contains the booking link"
                          className="h-9"
                        />
                        <p className="text-xs text-muted-foreground">
                          Sent immediately when the trigger fires. The reminders
                          below fire relative to the meeting date the player
                          picks (saved on the deal as <code>interview_date</code>).
                        </p>
                      </div>

                      <Separator className="my-2" />

                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <Label className="text-sm font-medium">Reminders (optional, max 2)</Label>
                          {(formData.config.reminders?.length || 0) < 2 && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setFormData((prev) => ({
                                  ...prev,
                                  config: {
                                    ...prev.config,
                                    reminders: [
                                      ...(prev.config.reminders || []),
                                      { template_id: '', before_value: 1, before_unit: 'days' },
                                    ],
                                  },
                                }))
                              }
                            >
                              <Plus className="h-3.5 w-3.5 mr-1" /> Add reminder
                            </Button>
                          )}
                        </div>

                        {(formData.config.reminders || []).length === 0 && (
                          <p className="text-xs text-muted-foreground italic">
                            No reminders configured — the schedule email alone will be sent.
                          </p>
                        )}

                        {(formData.config.reminders || []).map((reminder, idx) => (
                          <div
                            key={idx}
                            className="rounded-lg border p-3 space-y-2 bg-gray-50 dark:bg-slate-800/50"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold uppercase text-muted-foreground">
                                Reminder {idx + 1}
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-red-600 hover:text-red-700"
                                onClick={() =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    config: {
                                      ...prev.config,
                                      reminders: (prev.config.reminders || []).filter((_, i) => i !== idx),
                                    },
                                  }))
                                }
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>

                            <div className="space-y-2">
                              <Label className="text-xs">Template</Label>
                              <TemplateSearchSelect
                                templates={templates}
                                value={reminder.template_id}
                                onValueChange={(value) =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    config: {
                                      ...prev.config,
                                      reminders: (prev.config.reminders || []).map((r, i) =>
                                        i === idx ? { ...r, template_id: value } : r,
                                      ),
                                    },
                                  }))
                                }
                                placeholder="Select reminder template"
                                className="h-9"
                              />
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="text-sm text-muted-foreground">Send</span>
                              <Input
                                type="number"
                                min={1}
                                max={365}
                                className="w-20 h-9"
                                value={reminder.before_value}
                                onChange={(e) =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    config: {
                                      ...prev.config,
                                      reminders: (prev.config.reminders || []).map((r, i) =>
                                        i === idx
                                          ? { ...r, before_value: Math.max(1, parseInt(e.target.value) || 1) }
                                          : r,
                                      ),
                                    },
                                  }))
                                }
                              />
                              <Select
                                value={reminder.before_unit}
                                onValueChange={(value: 'hours' | 'days') =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    config: {
                                      ...prev.config,
                                      reminders: (prev.config.reminders || []).map((r, i) =>
                                        i === idx ? { ...r, before_unit: value } : r,
                                      ),
                                    },
                                  }))
                                }
                              >
                                <SelectTrigger className="w-28 h-9">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="hours">hours</SelectItem>
                                  <SelectItem value="days">days</SelectItem>
                                </SelectContent>
                              </Select>
                              <span className="text-sm text-muted-foreground">before meeting</span>
                            </div>
                          </div>
                        ))}
                      </div>

                      {!formData.config.schedule_email_template_id && (
                        <p className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1 mt-2">
                          <AlertTriangle className="h-3 w-3" />
                          Pick a schedule meeting email to enable saving
                        </p>
                      )}
                    </div>
                  </>
                )}

                {/* Email & Wait Configuration */}
                {selectedTemplate?.configurable.emails && selectedTemplate?.type !== 'meeting_scheduler' && (
                  <>
                    <Separator />
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase">
                        Workflow Steps
                      </h3>

                      <div className="space-y-3">
                        {selectedTemplate.default_steps.map((step, index) => {
                          const emailSteps = selectedTemplate.default_steps.filter(
                            (s) => s.step_type === 'send_email'
                          )
                          const waitSteps = selectedTemplate.default_steps.filter(
                            (s) => s.step_type === 'wait'
                          )
                          const emailIndex = emailSteps.indexOf(step)
                          const waitIndex = waitSteps.indexOf(step)

                          return (
                            <div key={index} className="relative">
                              {index < selectedTemplate.default_steps.length - 1 && (
                                <div className="absolute left-[17px] top-[44px] w-0.5 h-[calc(100%-8px)] bg-gray-200 dark:bg-gray-700" />
                              )}

                              <div className="flex items-center gap-3">
                                <div
                                  className={cn(
                                    'w-9 h-9 rounded-full flex items-center justify-center shrink-0',
                                    step.step_type === 'send_email'
                                      ? 'bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-400'
                                      : step.step_type === 'wait'
                                      ? 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
                                      : 'bg-orange-100 dark:bg-orange-900/50 text-orange-600 dark:text-orange-400'
                                  )}
                                >
                                  {step.step_type === 'send_email' ? (
                                    <Mail className="h-4 w-4" />
                                  ) : step.step_type === 'wait' ? (
                                    <Clock className="h-4 w-4" />
                                  ) : (
                                    <ArrowRight className="h-4 w-4" />
                                  )}
                                </div>

                                <div className="flex-1">
                                  {step.step_type === 'send_email' && (
                                    <TemplateSearchSelect
                                      templates={templates}
                                      value={
                                        formData.config.emails?.find(
                                          (e) => e.step === emailIndex
                                        )?.template_id || ''
                                      }
                                      onValueChange={(value) =>
                                        updateEmailTemplate(emailIndex, value)
                                      }
                                      placeholder={`Select Email ${emailIndex + 1} template`}
                                      className="h-9"
                                    />
                                  )}

                                  {step.step_type === 'wait' && (
                                    <div className="flex items-center gap-2">
                                      <span className="text-sm text-muted-foreground">
                                        Wait for
                                      </span>
                                      <Input
                                        type="number"
                                        min={1}
                                        max={30}
                                        className="w-16 h-9"
                                        value={formData.config.wait_days?.[waitIndex] || step.delay_days}
                                        onChange={(e) =>
                                          updateWaitDays(waitIndex, parseInt(e.target.value) || 1)
                                        }
                                      />
                                      <span className="text-sm text-muted-foreground">days</span>
                                    </div>
                                  )}

                                  {step.step_type === 'move_to_stage' && (
                                    <Select
                                      value={formData.config.final_stage_id || ''}
                                      onValueChange={(value) =>
                                        setFormData((prev) => ({
                                          ...prev,
                                          config: { ...prev.config, final_stage_id: value },
                                        }))
                                      }
                                      disabled={!formData.pipeline_id}
                                    >
                                      <SelectTrigger className="h-9">
                                        <SelectValue placeholder="Select final stage" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {stages.map((stage) => (
                                          <SelectItem key={stage.id} value={stage.id}>
                                            {stage.name}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  )}
                                </div>
                              </div>
                            </div>
                          )
                        })}
                      </div>

                      {!formData.config.emails?.some(e => e.template_id) && (
                        <p className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1 mt-2">
                          <AlertTriangle className="h-3 w-3" />
                          Select at least one email template to enable saving
                        </p>
                      )}
                    </div>
                  </>
                )}

                {/* deposit_invoice: two outcomes, two destinations.
                    - Paid stage: deal moves here when an invoice flips to 'paid'.
                    - Unpaid stage: deal moves here if all reminders fire
                      and still no invoice was paid. */}
                {selectedTemplate?.type === 'invoice_generation' && (
                  <>
                    <Separator />
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase">
                        Invoice Settings
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        Configure the invoice this automation will issue when
                        a deal enters the trigger stage. The programme deposit
                        and full price are read from Website &rarr; Pricing and
                        need nothing on the deal; the percentage and deal-value
                        options need the deal to already carry a value.
                      </p>

                      <div className="space-y-2">
                        <Label>Amount Source</Label>
                        <Select
                          value={invoiceAmountSource}
                          onValueChange={(value) =>
                            setFormData((prev) => ({
                              ...prev,
                              config: {
                                ...prev.config,
                                invoice_amount_source: value as
                                  | 'programme_deposit'
                                  | 'programme_full'
                                  | 'deal_value'
                                  | 'percentage'
                                  | 'custom',
                                // The package choice belongs to whichever
                                // published figure is being read. Carrying a
                                // stale key across a switch to 'custom' and
                                // back would silently re-apply a season the
                                // admin had moved off.
                                invoice_package_key: undefined,
                              },
                            }))
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="programme_deposit">
                              Programme deposit (recommended)
                            </SelectItem>
                            <SelectItem value="programme_full">
                              Full programme price
                            </SelectItem>
                            <SelectItem value="deal_value">
                              Deal value (set by Deal Creation)
                            </SelectItem>
                            <SelectItem value="percentage">
                              Percentage of deal value (deposit)
                            </SelectItem>
                            <SelectItem value="custom">
                              Fixed custom amount
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {/* The published figure, shown rather than described.
                          An admin typing £100 into a box had no way to tell it
                          disagreed with the £2,000 the website was charging the
                          same player. Resolved here exactly as the engine
                          resolves it at send time. */}
                      {/* The pair, stated. An admin configuring the invoice
                          cannot see the Deal Creation automation from here, so
                          if that one creates deals at the full price this says
                          so and points at the option that follows it. */}
                      {dealCreationValue && dealCreationValue.amount !== null && (
                        <p className="text-xs text-muted-foreground">
                          Deal Creation on this pipeline creates deals at{' '}
                          <span className="font-medium text-foreground">
                            {formatGBP(dealCreationValue.amount)}
                          </span>{' '}
                          ({dealCreationValue.label}).
                          {invoiceAmountSource !== 'deal_value' && (
                            <> Choose <span className="font-medium text-foreground">Deal value</span> to bill
                            that instead of the figure below.</>
                          )}
                        </p>
                      )}

                      {invoicePrice && (
                        <ProgrammePriceSummary
                          price={invoicePrice}
                          packageKey={formData.config.invoice_package_key}
                          onPackageKeyChange={(key) =>
                            setFormData((prev) => ({
                              ...prev,
                              config: { ...prev.config, invoice_package_key: key },
                            }))
                          }
                          fallbackLabel="the invoice falls back to the fixed amount below."
                        />
                      )}

                      {invoiceAmountSource === 'programme_deposit' && invoicePrice?.amount != null && (() => {
                        const fees = pricingSettings.find((s) => s.programme === invoiceProgramme)
                        if (!fees) return null
                        return (
                          <div className="flex items-start gap-2">
                            <Checkbox
                              id="invoice-add-card-fee"
                              checked={!!formData.config.invoice_add_card_fee}
                              onCheckedChange={(checked) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  config: { ...prev.config, invoice_add_card_fee: checked === true },
                                }))
                              }
                            />
                            <Label htmlFor="invoice-add-card-fee" className="font-normal leading-snug">
                              Add the card fee, as the website does. The invoice will be{' '}
                              <span className="font-medium">
                                {formatGBP(withCardFee(invoicePrice.amount, fees.fee_rate, fees.fee_fixed))}
                              </span>{' '}
                              so the bank receives the full {formatGBP(invoicePrice.amount)}.
                            </Label>
                          </div>
                        )
                      })()}

                      {formData.config.invoice_amount_source === 'percentage' && (
                        <div className="space-y-2">
                          <Label>Percentage of Deal Value (%)</Label>
                          <Input
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            placeholder="25"
                            value={formData.config.invoice_amount_percent ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value
                              setFormData((prev) => ({
                                ...prev,
                                config: {
                                  ...prev.config,
                                  invoice_amount_percent:
                                    raw === '' ? undefined : Number(raw),
                                },
                              }))
                            }}
                          />
                          <p className="text-xs text-muted-foreground">
                            e.g. 25 for a 25% deposit on a £15,000 deal = £3,750.
                          </p>
                        </div>
                      )}

                      {/* Also shown when a published price cannot be
                          resolved: that is precisely when the engine falls
                          back to this figure, so hiding it would leave the
                          admin unable to set the amount that will actually be
                          billed. */}
                      {(invoiceAmountSource === 'custom' ||
                        (invoicePrice !== null && invoicePrice.amount === null)) && (
                        <div className="space-y-2">
                          <Label>
                            {invoiceAmountSource === 'custom'
                              ? 'Custom Amount (£)'
                              : 'Fallback Amount (£)'}
                          </Label>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="0"
                            value={formData.config.invoice_amount_custom ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value
                              setFormData((prev) => ({
                                ...prev,
                                config: {
                                  ...prev.config,
                                  invoice_amount_custom:
                                    raw === '' ? undefined : Number(raw),
                                },
                              }))
                            }}
                          />
                          <p className="text-xs text-muted-foreground">
                            {invoiceAmountSource === 'custom'
                              ? 'Used regardless of the deal value.'
                              : 'Billed only while the published price above cannot be resolved.'}
                          </p>
                        </div>
                      )}

                      <div className="space-y-2">
                        <Label>Invoice Type</Label>
                        <Select
                          value={formData.config.invoice_type || 'deposit'}
                          onValueChange={(value) =>
                            setFormData((prev) => ({
                              ...prev,
                              config: {
                                ...prev.config,
                                invoice_type: value as
                                  | 'deposit'
                                  | 'installment'
                                  | 'full_payment'
                                  | 'meal_plan'
                                  | 'trip'
                                  | 'other',
                              },
                            }))
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="deposit">Deposit</SelectItem>
                            <SelectItem value="installment">Installment</SelectItem>
                            <SelectItem value="full_payment">Full Payment</SelectItem>
                            <SelectItem value="meal_plan">Meal Plan</SelectItem>
                            <SelectItem value="trip">Trip</SelectItem>
                            <SelectItem value="other">Other</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label>Due In (days)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="1"
                          placeholder="7"
                          value={formData.config.invoice_due_in_days ?? ''}
                          onChange={(e) => {
                            const raw = e.target.value
                            setFormData((prev) => ({
                              ...prev,
                              config: {
                                ...prev.config,
                                invoice_due_in_days:
                                  raw === '' ? undefined : Number(raw),
                              },
                            }))
                          }}
                        />
                        <p className="text-xs text-muted-foreground">
                          Invoice due_date = today + this many days. Defaults to 7.
                        </p>
                      </div>

                      <div className="space-y-2">
                        <Label>Invoice Description (optional)</Label>
                        <Input
                          type="text"
                          placeholder="e.g. UK GAP 2026 Programme Deposit"
                          value={formData.config.invoice_description ?? ''}
                          onChange={(e) =>
                            setFormData((prev) => ({
                              ...prev,
                              config: {
                                ...prev.config,
                                invoice_description: e.target.value || undefined,
                              },
                            }))
                          }
                        />
                        <p className="text-xs text-muted-foreground">
                          Shown on the invoice. Leave blank to use the
                          automation name + deal title.
                        </p>
                      </div>

                      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 p-3 text-xs text-muted-foreground">
                        The invoice is created with status <strong>sent</strong>,
                        which automatically chains into any{' '}
                        <span className="font-medium text-slate-700 dark:text-slate-200">
                          Deposit Invoice &amp; Reminder
                        </span>{' '}
                        automation on this pipeline — that handles the
                        payment-link email + reminder cadence.
                      </div>
                    </div>
                  </>
                )}

                {selectedTemplate?.type === 'deposit_invoice' && (
                  <>
                    <Separator />
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase">
                        Outcome Stages
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        Where the deal should land in each outcome.
                      </p>

                      <div className="space-y-2">
                        <Label>Move deal here when invoice is paid</Label>
                        <Select
                          value={formData.config.paid_stage_id || ''}
                          onValueChange={(value) =>
                            setFormData((prev) => ({
                              ...prev,
                              config: { ...prev.config, paid_stage_id: value || null },
                            }))
                          }
                          disabled={!formData.pipeline_id}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select paid stage (e.g. Deposit Paid)" />
                          </SelectTrigger>
                          <SelectContent>
                            {stages.map((stage) => (
                              <SelectItem key={stage.id} value={stage.id}>
                                {stage.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label>Move deal here if all reminders sent without payment</Label>
                        <Select
                          value={formData.config.unpaid_stage_id || ''}
                          onValueChange={(value) =>
                            setFormData((prev) => ({
                              ...prev,
                              config: { ...prev.config, unpaid_stage_id: value || null },
                            }))
                          }
                          disabled={!formData.pipeline_id}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select unpaid stage (e.g. Lost / Overdue)" />
                          </SelectTrigger>
                          <SelectContent>
                            {stages.map((stage) => (
                              <SelectItem key={stage.id} value={stage.id}>
                                {stage.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </>
                )}

                {/* meeting_scheduler has a built-in exit condition (the
                    enrollment completes naturally after the booked meeting
                    ends), so the generic exit-on-reply / stage-based exit
                    UI doesn't apply. Show a short note instead. */}
                {selectedTemplate?.type === 'meeting_scheduler' && (
                  <>
                    <Separator />
                    <div className="space-y-2">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase">
                        Completion
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        This automation finishes automatically once all reminders
                        have been sent <strong>and</strong> the booked meeting time
                        has passed. If the player never books a meeting, the
                        enrollment stays parked indefinitely until they do.
                      </p>
                    </div>
                  </>
                )}

                {/* Exit Goals (specialised) — invoice_generation has
                    payment-driven outcomes, NOT reply-driven ones. A
                    contact emailing back "I'll pay tomorrow" doesn't
                    halt anything; only an actual Stripe payment does
                    (handled in the Payment Trigger card below). So we
                    swap the generic three-goal layout for a two-card
                    one: paid → stage, sequence-ran-out → stage. */}
                {selectedTemplate?.configurable.exit_stages && selectedTemplate?.type === 'invoice_generation' && (
                  <>
                    <Separator />
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase">
                        Exit Goals
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        Two ways this automation ends. Each routes the deal to its own stage.
                      </p>

                      {/* Paid — bound to paid_stage_id. The stop-on-payment
                          handler in process-automations reads this when an
                          invoice flips to status='paid' and moves the deal
                          there before stopping the enrollment. */}
                      <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/40 bg-emerald-50/40 dark:bg-emerald-950/20 p-3 space-y-3">
                        <div className="flex items-start gap-2">
                          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/50">
                            <CreditCard className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-300" />
                          </div>
                          <div className="flex-1">
                            <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                              Goal 1 — Invoice paid
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Positive outcome. Fires the moment the contact pays via Stripe — reminders stop immediately.
                            </p>
                          </div>
                        </div>

                        <div className="pl-9 space-y-1.5">
                          <Label className="text-xs">Move deal to:</Label>
                          <Select
                            value={formData.config.paid_stage_id ?? '__none__'}
                            onValueChange={(value) =>
                              setFormData((prev) => ({
                                ...prev,
                                config: {
                                  ...prev.config,
                                  paid_stage_id: value === '__none__' ? null : value,
                                },
                              }))
                            }
                            disabled={!formData.pipeline_id}
                          >
                            <SelectTrigger className="h-9">
                              <SelectValue placeholder="Don't move the deal" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">Don&apos;t move the deal</SelectItem>
                              {stages.map((stage) => (
                                <SelectItem key={`paid-${stage.id}`} value={stage.id}>
                                  {stage.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <p className="text-[11px] text-muted-foreground">
                            Typically <span className="font-medium">Deposit Paid</span> or <span className="font-medium">Arrival</span>.
                          </p>
                        </div>
                      </div>

                      {/* Unpaid — bound to unpaid_stage_id. Fires when the
                          enrollment naturally completes (all reminders sent)
                          without a paid invoice. The move_deal_on_enrollment_exit
                          trigger reads no_reply_stage_id today; the runtime
                          treats unpaid_stage_id the same way for invoice flows
                          via the same column on AutomationConfig. To keep
                          things working without a runtime change, we ALSO
                          mirror the value into no_reply_stage_id on save —
                          see the onValueChange below. */}
                      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 p-3 space-y-3">
                        <div className="flex items-start gap-2">
                          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-700">
                            <CircleSlash className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300" />
                          </div>
                          <div className="flex-1">
                            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                              Goal 2 — Reminders finished, still unpaid
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Negative outcome. Fires when every reminder has gone out and the contact still hasn&apos;t paid (the due date has passed).
                            </p>
                          </div>
                        </div>

                        <div className="pl-9 space-y-1.5">
                          <Label className="text-xs">Move deal to:</Label>
                          <Select
                            value={formData.config.unpaid_stage_id ?? formData.config.no_reply_stage_id ?? '__none__'}
                            onValueChange={(value) =>
                              setFormData((prev) => ({
                                ...prev,
                                config: {
                                  ...prev.config,
                                  unpaid_stage_id: value === '__none__' ? null : value,
                                  // Mirror onto no_reply_stage_id so the
                                  // existing move_deal_on_enrollment_exit
                                  // trigger picks up the same destination
                                  // when the enrollment completes with no
                                  // payment match — no DB change needed.
                                  no_reply_stage_id: value === '__none__' ? null : value,
                                },
                              }))
                            }
                            disabled={!formData.pipeline_id}
                          >
                            <SelectTrigger className="h-9">
                              <SelectValue placeholder="Don't move the deal" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">Don&apos;t move the deal</SelectItem>
                              {stages.map((stage) => (
                                <SelectItem key={`unpaid-${stage.id}`} value={stage.id}>
                                  {stage.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <p className="text-[11px] text-muted-foreground">
                            Typically <span className="font-medium">Lost</span> or a &quot;Payment Overdue&quot; column.
                          </p>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {/* Exit Goals (generic) — three independent outcome paths
                    for ending the sequence early. All three rely on existing
                    DB triggers (stop_enrollments_on_reply_match +
                    move_deal_on_enrollment_exit) so the modal just sets
                    the config; nothing else needs wiring. Skipped for
                    invoice_generation, which has a specialised version
                    above. */}
                {selectedTemplate?.configurable.exit_stages && selectedTemplate?.type !== 'meeting_scheduler' && selectedTemplate?.type !== 'invoice_generation' && (
                  <>
                    <Separator />
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase">
                        Exit Goals
                      </h3>
                      {/* Counts the goals actually rendered. Stage Reminder no
                          longer offers Goal 3 (migration 202 — a single nudge
                          must not move the player the moment it is sent), so
                          the hard-coded "Three" was describing a third option
                          that is not on screen. */}
                      <p className="text-sm text-muted-foreground">
                        {selectedTemplate?.type === 'stage_reminder' ? 'Two' : 'Three'} independent
                        ways to end this automation early. Each outcome routes the deal to its own
                        stage.
                      </p>

                      {/* Goal 1 — Reply received */}
                      <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/40 bg-emerald-50/40 dark:bg-emerald-950/20 p-3 space-y-3">
                        <div className="flex items-start gap-2">
                          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/50">
                            <CornerUpLeft className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-300" />
                          </div>
                          <div className="flex-1">
                            <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                              Goal 1 — Contact replies
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Positive outcome. Triggered the moment a reply auto-matches one of this sequence&apos;s emails.
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pl-9">
                          <Checkbox
                            id="exit-on-reply"
                            checked={formData.config.exit_on_reply}
                            onCheckedChange={(checked) =>
                              setFormData((prev) => ({
                                ...prev,
                                config: { ...prev.config, exit_on_reply: !!checked },
                              }))
                            }
                          />
                          <label htmlFor="exit-on-reply" className="text-xs cursor-pointer">
                            Stop the sequence when a reply lands
                          </label>
                        </div>

                        <div className="pl-9 space-y-1.5">
                          <Label className="text-xs">Move deal to:</Label>
                          <Select
                            value={effectiveExitStageId ?? '__none__'}
                            onValueChange={(value) =>
                              setFormData((prev) => ({
                                ...prev,
                                config: {
                                  ...prev.config,
                                  exit_to_stage_id: value === '__none__' ? null : value,
                                },
                              }))
                            }
                            disabled={!formData.pipeline_id}
                          >
                            <SelectTrigger className="h-9">
                              <SelectValue placeholder="Don't move the deal" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">Don&apos;t move the deal</SelectItem>
                              {stages.map((stage) => (
                                <SelectItem key={`replied-${stage.id}`} value={stage.id}>
                                  {stage.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {/* Three different things to say here, and the old
                              copy said the first one in all three cases —
                              telling a Follow Up configurer to pick a stage a
                              reply could never move the card to (QA-19). */}
                          {!replyStageReachable ? (
                            <p className="text-[11px] text-muted-foreground flex items-start gap-1">
                              <AlertTriangle className="h-3 w-3 mt-[1px] shrink-0" />
                              <span>
                                This stage comes after{' '}
                                <span className="font-medium">
                                  {replyStage?.name ?? 'Contact Response'}
                                </span>
                                , and a reply only ever moves a deal forward — so a reply here
                                stops the emails and leaves the card where it is. That is
                                deliberate: the reply badge on the card is what tells the
                                recruiter they wrote back. Only pick a stage if you want the
                                reply to push them further along.
                              </span>
                            </p>
                          ) : formData.config.exit_on_reply && !effectiveExitStageId ? (
                            <p className="text-[11px] text-amber-700 dark:text-amber-400 flex items-start gap-1">
                              <AlertTriangle className="h-3 w-3 mt-[1px] shrink-0" />
                              <span>
                                A reply will stop the emails but leave the card where it is, so
                                nothing on the board shows that the player wrote back. Pick{' '}
                                <span className="font-medium">
                                  {replyStage?.name ?? 'Contact Response'}
                                </span>{' '}
                                unless you mean this.
                              </span>
                            </p>
                          ) : (
                            <p className="text-[11px] text-muted-foreground">
                              Typically{' '}
                              <span className="font-medium">
                                {replyStage?.name ?? 'Contact Response'}
                              </span>
                              .
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Goal 2 — Deal advances. Add-condition pattern:
                          one row per picked stage, each row has a
                          dropdown limited to stages not already picked,
                          plus a remove button and an "Add another
                          condition" link below. */}
                      <div className="rounded-lg border border-amber-200 dark:border-amber-900/40 bg-amber-50/40 dark:bg-amber-950/20 p-3 space-y-3">
                        <div className="flex items-start gap-2">
                          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-900/50">
                            <TrendingUp className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300" />
                          </div>
                          <div className="flex-1">
                            <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                              Goal 2 — Deal advances to a downstream stage
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Add the stages that mean the deal has progressed and this sequence should stop immediately. Any one matching = exit.
                            </p>
                          </div>
                        </div>

                        {!formData.pipeline_id ? (
                          <p className="pl-9 text-xs text-muted-foreground italic">
                            Select a pipeline first to choose stages.
                          </p>
                        ) : (
                          <div className="pl-9 space-y-2">
                            {formData.stop_on_stage_ids.length === 0 ? (
                              <p className="text-xs text-muted-foreground italic">
                                No exit stages set. Click below to add one.
                              </p>
                            ) : (
                              formData.stop_on_stage_ids.map((stageId, idx) => {
                                // Each row's dropdown shows the row's
                                // current stage plus any stage NOT picked
                                // by another row, so the same stage can't
                                // be added twice.
                                const otherPicks = formData.stop_on_stage_ids.filter((_, i) => i !== idx)
                                const availableForThisRow = stages.filter(
                                  (s) =>
                                    s.id !== formData.trigger_stage_id &&
                                    (s.id === stageId || !otherPicks.includes(s.id)),
                                )
                                return (
                                  <div key={`stop-${idx}`} className="flex items-center gap-2">
                                    <span className="text-[11px] uppercase tracking-wider text-amber-800/70 dark:text-amber-300/70 w-12 shrink-0">
                                      {idx === 0 ? 'If stage' : 'OR stage'}
                                    </span>
                                    <Select
                                      value={stageId || '__pick__'}
                                      onValueChange={(value) => {
                                        if (value === '__pick__') return
                                        setFormData((prev) => {
                                          const next = [...prev.stop_on_stage_ids]
                                          next[idx] = value
                                          return { ...prev, stop_on_stage_ids: next }
                                        })
                                      }}
                                    >
                                      <SelectTrigger className="h-9 flex-1">
                                        <SelectValue placeholder="Pick a stage" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {availableForThisRow.map((stage) => (
                                          <SelectItem key={stage.id} value={stage.id}>
                                            {stage.name}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="h-9 w-9 text-muted-foreground hover:text-red-600"
                                      onClick={() => {
                                        setFormData((prev) => ({
                                          ...prev,
                                          stop_on_stage_ids: prev.stop_on_stage_ids.filter(
                                            (_, i) => i !== idx,
                                          ),
                                        }))
                                      }}
                                      title="Remove this condition"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </div>
                                )
                              })
                            )}

                            {(() => {
                              const remainingStages = stages.filter(
                                (s) =>
                                  s.id !== formData.trigger_stage_id &&
                                  !formData.stop_on_stage_ids.includes(s.id),
                              )
                              if (remainingStages.length === 0) return null
                              return (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 text-xs text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/40"
                                  onClick={() => {
                                    // Append the first remaining stage so
                                    // the row lands with a real value
                                    // immediately — no empty-row state.
                                    setFormData((prev) => ({
                                      ...prev,
                                      stop_on_stage_ids: [
                                        ...prev.stop_on_stage_ids,
                                        remainingStages[0].id,
                                      ],
                                    }))
                                  }}
                                >
                                  <Plus className="h-3 w-3 mr-1" />
                                  Add another condition
                                </Button>
                              )
                            })()}
                          </div>
                        )}
                      </div>

                      {/* Goal 3 — No-reply / sequence finished.
                          Hidden for Stage Reminder. That template sends ONE
                          nudge, so "the sequence finished with no reply" is
                          true the instant the reminder goes out — the deal was
                          moved before the player had any chance to read it.
                          Worse, the move is not forward-only on this branch, so
                          a stalled deal in Document Collecting was being sent
                          backwards to Dormant. The template's own description
                          says it nudges the player and moves nobody; offering
                          this control contradicted that.

                          The branch stays un-guarded on purpose for the other
                          templates: Initial Contact's whole no-reply path is a
                          move to Dormant, which sits at display_order 0 and is
                          therefore "backwards" by design. */}
                      {selectedTemplate?.type !== 'stage_reminder' && (
                      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 p-3 space-y-3">
                        <div className="flex items-start gap-2">
                          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-700">
                            <CircleSlash className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300" />
                          </div>
                          <div className="flex-1">
                            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                              Goal 3 — Sequence finishes with no reply
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Negative outcome. Fires when every email + wait has run and neither Goal 1 nor Goal 2 ever matched.
                            </p>
                          </div>
                        </div>

                        <div className="pl-9 space-y-1.5">
                          <Label className="text-xs">Move deal to:</Label>
                          <Select
                            value={formData.config.no_reply_stage_id ?? '__none__'}
                            onValueChange={(value) =>
                              setFormData((prev) => ({
                                ...prev,
                                config: {
                                  ...prev.config,
                                  no_reply_stage_id: value === '__none__' ? null : value,
                                },
                              }))
                            }
                            disabled={!formData.pipeline_id}
                          >
                            <SelectTrigger className="h-9">
                              <SelectValue placeholder="Don't move the deal" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">Don&apos;t move the deal</SelectItem>
                              {stages.map((stage) => (
                                <SelectItem key={`noreply-${stage.id}`} value={stage.id}>
                                  {stage.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <p className="text-[11px] text-muted-foreground">
                            Typically <span className="font-medium">Dormant</span>, <span className="font-medium">Dead</span>, or a &quot;No Reply&quot; column.
                          </p>
                        </div>
                      </div>
                      )}
                    </div>
                  </>
                )}

                {/* Dormant Reminder — recurring re-engagement nudge.
                    Only for the contact sequences; anchors on the Goal 3
                    no-reply (Dormant) stage set above. */}
                {(selectedTemplate?.type === 'initial_contact' ||
                  selectedTemplate?.type === 'follow_up') && (
                  <>
                    <Separator />
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase flex items-center gap-2">
                        <Repeat className="h-4 w-4" />
                        Dormant Reminder
                      </h3>

                      <div className="flex items-start gap-2">
                        <Checkbox
                          id="dormant-reminder-enabled"
                          checked={!!formData.config.dormant_reminder_enabled}
                          onCheckedChange={(checked) =>
                            setFormData((prev) => ({
                              ...prev,
                              config: { ...prev.config, dormant_reminder_enabled: !!checked },
                            }))
                          }
                        />
                        <label htmlFor="dormant-reminder-enabled" className="text-sm cursor-pointer">
                          Keep sending a reminder while the deal sits in the no-reply stage
                          <span className="block text-xs text-muted-foreground mt-0.5">
                            On no reply, the deal moves to the Goal 3 stage, gets a reminder
                            immediately, then another on the interval below — repeating until the
                            contact replies or unsubscribes, the deal is moved out, or it&apos;s
                            unenrolled.
                          </span>
                        </label>
                      </div>

                      {formData.config.dormant_reminder_enabled && (
                        <div className="pl-6 space-y-4">
                          {!formData.config.no_reply_stage_id && (
                            <p className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1">
                              <AlertTriangle className="h-3 w-3" />
                              Set the Goal 3 &quot;no reply&quot; stage (e.g. Dormant) above — the
                              reminder anchors on it.
                            </p>
                          )}

                          <div className="space-y-1.5">
                            <Label className="text-xs">Reminder email</Label>
                            <TemplateSearchSelect
                              templates={templates}
                              value={formData.config.dormant_reminder_template_id || ''}
                              onValueChange={(value) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  config: { ...prev.config, dormant_reminder_template_id: value },
                                }))
                              }
                              placeholder="Select reminder template"
                              className="h-9"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-xs">Send a reminder every</Label>
                            <div className="flex items-center gap-2">
                              <Input
                                type="number"
                                min={1}
                                max={365}
                                className="w-20 h-9"
                                value={formData.config.dormant_reminder_interval_days ?? 14}
                                onChange={(e) =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    config: {
                                      ...prev.config,
                                      dormant_reminder_interval_days:
                                        parseInt(e.target.value) || 1,
                                    },
                                  }))
                                }
                              />
                              <span className="text-sm text-muted-foreground">
                                days{' '}
                                <span className="text-xs">(default 14 = a fortnight)</span>
                              </span>
                            </div>
                          </div>

                          {/* QA-18g asked whether the first reminder should go
                              out immediately or after a full interval. Rather
                              than pick for them, it is a choice. */}
                          <div className="flex items-start gap-2">
                            <Checkbox
                              id="dormantFirstImmediate"
                              checked={formData.config.dormant_reminder_first_immediate !== false}
                              onCheckedChange={(checked) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  config: {
                                    ...prev.config,
                                    dormant_reminder_first_immediate: checked === true,
                                  },
                                }))
                              }
                            />
                            <div className="space-y-0.5">
                              <Label htmlFor="dormantFirstImmediate" className="text-xs font-medium">
                                Send the first reminder straight away
                              </Label>
                              <p className="text-[11px] text-muted-foreground">
                                On: a player gets a reminder the moment they go dormant, then one
                                every{' '}
                                {formData.config.dormant_reminder_interval_days ?? 14} days. Off:
                                the first one waits a full{' '}
                                {formData.config.dormant_reminder_interval_days ?? 14} days.
                              </p>
                            </div>
                          </div>

                          {!formData.config.dormant_reminder_template_id && (
                            <p className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1">
                              <AlertTriangle className="h-3 w-3" />
                              Pick a reminder template to enable the dormant reminder.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* Parent Notification (for application_received) */}
                {selectedTemplate?.configurable.notify_parent && (
                  <>
                    <Separator />
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase flex items-center gap-2">
                        <Bell className="h-4 w-4" />
                        Notifications
                      </h3>
                      <div className="flex items-center space-x-2">
                        <Checkbox
                          id="notify-parent"
                          checked={formData.config.notify_parent}
                          onCheckedChange={(checked) =>
                            setFormData((prev) => ({
                              ...prev,
                              config: { ...prev.config, notify_parent: !!checked },
                            }))
                          }
                        />
                        <label htmlFor="notify-parent" className="text-sm cursor-pointer">
                          Also send notification to parent/guardian (if email on file)
                        </label>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        A separate notification email will be sent to the parent&apos;s email address if available on the contact record.
                        Parents whose email is the same as the player&apos;s are skipped, so nobody gets the message twice.
                      </p>

                      {/* The parent's own template. Without one the parent was
                          sent the player's email verbatim — "Hello <player>",
                          written to their child. */}
                      {formData.config.notify_parent && (
                        <div className="space-y-2">
                          <Label>
                            Parent&apos;s email template <span className="text-red-500">*</span>
                          </Label>
                          <TemplateSearchSelect
                            templates={templates}
                            value={formData.config.parent_template_id || ''}
                            onValueChange={(value) =>
                              setFormData((prev) => ({
                                ...prev,
                                config: { ...prev.config, parent_template_id: value || null },
                              }))
                            }
                            placeholder="Select the template written for the parent"
                            className="h-9"
                          />
                          {/* The old wording said "leave blank and the parent
                              gets the player's email re-addressed to them",
                              describing behaviour that is now deliberately
                              impossible — re-addressing the player's email WAS
                              the bug (QA-20 Bug 1). Meanwhile Create Automation
                              sat disabled with nothing on screen saying why. */}
                          <p className="text-xs text-muted-foreground">
                            Required when Notify parent is on. Use{' '}
                            <code>{'{{parent_name}}'}</code> to greet the parent and{' '}
                            <code>{'{{player_name}}'}</code> for their child.
                          </p>
                          {!formData.config.parent_template_id && (
                            <p className="flex items-start gap-1 text-xs text-amber-600 dark:text-amber-400">
                              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                              <span>
                                Choose a parent template, or turn Notify parent off — the parent
                                must not be sent the email written to their child.
                              </span>
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* Stop on Payment (for deposit_invoice) */}
                {selectedTemplate?.configurable.stop_on_payment && (
                  <>
                    <Separator />
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase flex items-center gap-2">
                        <CreditCard className="h-4 w-4" />
                        Payment Trigger
                      </h3>
                      <div className="flex items-center space-x-2">
                        <Checkbox
                          id="stop-on-payment"
                          checked={formData.config.stop_on_payment ?? true}
                          onCheckedChange={(checked) =>
                            setFormData((prev) => ({
                              ...prev,
                              config: { ...prev.config, stop_on_payment: !!checked },
                            }))
                          }
                        />
                        <label htmlFor="stop-on-payment" className="text-sm cursor-pointer">
                          Stop reminders when payment is received
                        </label>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Automation will automatically stop when a Stripe payment is received for this contact&apos;s invoice
                      </p>
                    </div>
                  </>
                )}

                {/* Create Portal Account (for welcome_sequence) */}
                {selectedTemplate?.configurable.create_portal_account && (
                  <>
                    <Separator />
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase flex items-center gap-2">
                        <UserPlus className="h-4 w-4" />
                        Player Portal
                      </h3>
                      <div className="flex items-center space-x-2">
                        <Checkbox
                          id="create-portal-account"
                          checked={formData.config.create_portal_account ?? true}
                          onCheckedChange={(checked) =>
                            setFormData((prev) => ({
                              ...prev,
                              config: { ...prev.config, create_portal_account: !!checked },
                            }))
                          }
                        />
                        <label htmlFor="create-portal-account" className="text-sm cursor-pointer">
                          Create player portal account and send login credentials
                        </label>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        A portal account will be created for the player and login details will be included in the welcome email
                      </p>

                      {/* Activation exit: when the player sets their
                          password, exit this automation and move the deal
                          to the chosen stage. Optional. */}
                      <div className="space-y-2 pt-2">
                        <Label>When player activates portal, move deal to</Label>
                        <Select
                          value={formData.config.activated_stage_id || ''}
                          onValueChange={(value) =>
                            setFormData((prev) => ({
                              ...prev,
                              config: { ...prev.config, activated_stage_id: value || null },
                            }))
                          }
                          disabled={!formData.pipeline_id}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select activated stage (optional)" />
                          </SelectTrigger>
                          <SelectContent>
                            {stages.map((stage) => (
                              <SelectItem key={stage.id} value={stage.id}>
                                {stage.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                          If set, the automation exits as soon as the player sets their portal password and the deal moves to this stage.
                        </p>
                      </div>
                    </div>
                  </>
                )}

                {/* Time-based configuration (for pre_departure) */}
                {selectedTemplate?.configurable.days_before_date && (
                  <>
                    <Separator />
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-300 uppercase flex items-center gap-2">
                        <Clock className="h-4 w-4" />
                        Schedule Settings
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        Emails will be sent relative to the programme start date
                      </p>
                      <div className="space-y-2">
                        <Label>Date Field</Label>
                        <Select
                          value={formData.config.date_field || 'programme_start_date'}
                          onValueChange={(value) =>
                            setFormData((prev) => ({
                              ...prev,
                              config: {
                                ...prev.config,
                                date_field: value as 'programme_start_date' | 'interview_date' | 'arrival_date'
                              },
                            }))
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="programme_start_date">Programme Start Date</SelectItem>
                            <SelectItem value="interview_date">Interview Date</SelectItem>
                            <SelectItem value="arrival_date">Arrival Date</SelectItem>
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                          Which date column on the deal the cron should watch.
                        </p>
                        {datedDealCount === 0 ? (
                          <p className="flex items-start gap-1 text-xs text-amber-600 dark:text-amber-400">
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                            <span>
                              No deal{formData.pipeline_id ? ' in this pipeline' : ''} has this date
                              filled in, so this automation will not reach anybody yet. Set the date
                              on a deal card first.
                            </span>
                          </p>
                        ) : datedDealCount !== undefined ? (
                          <p className="text-xs text-muted-foreground">
                            {datedDealCount} deal{datedDealCount === 1 ? '' : 's'}
                            {formData.pipeline_id ? ' in this pipeline' : ''} currently have this date set.
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-2">
                        <Label>Days Before</Label>
                        <Input
                          type="number"
                          min={0}
                          step={1}
                          value={formData.config.days_before ?? ''}
                          placeholder="e.g. 30"
                          onChange={(e) => {
                            const raw = e.target.value
                            const parsed = raw === '' ? undefined : Math.max(0, Number(raw))
                            setFormData((prev) => ({
                              ...prev,
                              config: {
                                ...prev.config,
                                days_before: Number.isFinite(parsed) ? parsed : undefined,
                              },
                            }))
                          }}
                        />
                        <p className="text-xs text-muted-foreground">
                          Enrol the deal this many days before its target date. The sequence then runs from there.
                        </p>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </ScrollArea>

            <DialogFooter className="gap-2">
              {!editingAutomation && (
                <Button variant="outline" onClick={() => {
                  setStep('select_template')
                  setSelectedTemplate(null)
                }}>
                  Back
                </Button>
              )}
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button
                onClick={handleSave}
                disabled={
                  !formData.name ||
                  (selectedTemplate?.type !== 'list_assignment' && !formData.pipeline_id) ||
                  (selectedTemplate?.type !== 'deal_creation' &&
                    selectedTemplate?.type !== 'list_assignment' &&
                    selectedTemplate?.trigger_type !== 'invoice_created' &&
                    selectedTemplate?.trigger_type !== 'invoice_overdue' &&
                    selectedTemplate?.trigger_type !== 'payment_received' &&
                    // Date-driven: there is no stage to pick, so requiring one
                    // only blocked the save (QA-27 Issue 2).
                    selectedTemplate?.trigger_type !== 'time_before_date' &&
                    !formData.trigger_stage_id) ||
                  (selectedTemplate?.type === 'meeting_scheduler' &&
                    !formData.config.schedule_email_template_id) ||
                  (selectedTemplate?.configurable.emails &&
                    selectedTemplate?.type !== 'meeting_scheduler' &&
                    !formData.config.emails?.some(e => e.template_id)) ||
                  // Notifying the parent REQUIRES a template written for the
                  // parent. Without one the parent is sent the player's email
                  // verbatim — subject prefixed "[Parent Copy]", body still
                  // opening "Hello Hamza" — a message plainly meant for their
                  // child, landing in their inbox. The option existed but was
                  // easy to leave unset, which is the only way this state ever
                  // occurred.
                  (formData.config.notify_parent === true &&
                    !formData.config.parent_template_id)
                }
                className="bg-blue-600 hover:bg-blue-700"
              >
                {editingAutomation ? 'Save Changes' : 'Create Automation'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

// Renders the full webhook URL the client should paste into ActiveCampaign
// or their WordPress form plugin. Token is the form_id; the endpoint switches
// based on form_source so AC and WordPress users each see their correct URL.
//
// FormWebhookUrlBlock now lives in its own file — see
// ./FormWebhookUrlBlock.tsx — so the AutomationDetailSheet can render it
// from the read-only Overview tab too.
