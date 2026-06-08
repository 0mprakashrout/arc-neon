import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: 'Arc Neon — Stablecoin Wallet',
  description: 'Next-gen stablecoin wallet on Arc Testnet. Send, swap, bridge USDC with neon-powered UI.',
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
