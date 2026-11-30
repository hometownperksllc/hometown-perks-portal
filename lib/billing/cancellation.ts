import type { SquareClient } from 'square';

export async function stopRenewal(client: SquareClient, subscriptionId: string) {
  const { subscription } = await client.subscriptions.get({ subscriptionId, include: 'actions' });
  if (subscription?.id !== subscriptionId) throw new Error('Subscription unavailable');
  if (subscription.status === 'CANCELED' || subscription.status === 'COMPLETED') return subscription;

  // Remove the automatic payment source immediately, including on a pending start.
  if (subscription.cardId) {
    await client.subscriptions.update({ subscriptionId, subscription: { version: subscription.version, cardId: null } });
  }
  if (subscription.canceledDate || subscription.actions?.some(action => action.type === 'CANCEL')) return subscription;

  const result = await client.subscriptions.cancel({ subscriptionId });
  if (result.subscription?.id !== subscriptionId) throw new Error('Cancellation unconfirmed');
  return result.subscription;
}
