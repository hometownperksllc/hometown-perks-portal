export const agreementStates = {
  pending: "Pending", signed: "Signed", active: "Active", expired: "Expired", terminated: "Terminated", superseded: "Superseded",
} as const;
export type AgreementState = keyof typeof agreementStates;
