export const leadStages = {
  new: "New",
  contacted: "Contacted",
  follow_up_needed: "Follow-up needed",
  interested: "Interested",
  onboarding: "Onboarding",
  converted: "Converted",
  not_interested: "Not interested",
} as const;
export type LeadStage = keyof typeof leadStages;
