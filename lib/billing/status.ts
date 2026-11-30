const enrollmentLabels: Record<string, string> = {
  awaiting_payment: 'Awaiting payment',
  paid_pending_launch: 'Paid, pending launch',
  active: 'Active',
  partially_refunded: 'Partially refunded',
  refunded: 'Refunded',
};

export function enrollmentStatusLabel(status: string) {
  return enrollmentLabels[status] ?? status.replaceAll('_', ' ');
}
