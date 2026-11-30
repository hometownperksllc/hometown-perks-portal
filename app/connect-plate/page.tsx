import type { Metadata } from 'next';
import ConnectPlateEditor from './ConnectPlateEditor';

export const metadata: Metadata = { title: 'Connect Plate' };

export default function ConnectPlatePage() {
  return <ConnectPlateEditor />;
}
