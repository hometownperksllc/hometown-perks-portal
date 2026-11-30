import type { Metadata } from 'next';
import ConnectPlateEditor from '../connect-plate/ConnectPlateEditor';

export const metadata: Metadata = { title: 'Edit Connect Plate' };

export default function EditConnectPlatePage() {
  return <ConnectPlateEditor editing />;
}
