import type { Metadata } from 'next';
import InquiryInbox from './InquiryInbox';

export const metadata: Metadata = {
  title: 'Advertiser Inquiries',
  robots: { index: false, follow: false },
};

export default function InquiriesPage() {
  return <InquiryInbox />;
}
